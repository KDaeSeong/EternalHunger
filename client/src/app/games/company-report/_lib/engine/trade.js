import { GLOBAL_MARKETS } from '../companyReportData.js';
import { inventoryWithOrderReservations, normalizeState, getProduct, clamp } from '../companyReportState.js';
import {
  businessDate, workDaysForUnits, companyAfterWork, workBlocked, formatMoney, getMarket, addLog,
} from './calendar.js';

const HEDGE_COVERAGE_RATIO = 0.65;
const HEDGE_PREMIUM_RATE = 0.012;

// Fictional, deterministic monthly quotes, not live investment market data.
const FX_MONTHLY_MOVES = [0.025, -0.018, 0.035, -0.026, 0.012, -0.031];

function positiveRate(value, fallback) {
  return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;
}

function currentExchangeRate(state, market) {
  const period = Number(state?.company?.year || 2026) * 12 + Number(state?.company?.month || 2);
  let latestPeriod = -Infinity;
  let rate = market.exchangeRateKrw;
  for (const row of (Array.isArray(state?.global?.exchangeRateLog) ? state.global.exchangeRateLog : [])) {
    const rowPeriod = Number(row?.year) * 12 + Number(row?.month);
    if (row?.marketId === market.id && Number(row.month) >= 1 && Number(row.month) <= 12
      && rowPeriod <= period && rowPeriod > latestPeriod && positiveRate(row.exchangeRateKrw, 0)) {
      latestPeriod = rowPeriod;
      rate = Number(row.exchangeRateKrw);
    }
  }
  return rate;
}

export function nextExchangeRateLog(state, nextDate) {
  const periodIndex = nextDate.year * 12 + nextDate.month;
  const quotes = GLOBAL_MARKETS.map((market, index) => {
    const move = FX_MONTHLY_MOVES[(periodIndex + index * 2) % FX_MONTHLY_MOVES.length];
    return {
      marketId: market.id, currency: market.currency, ...nextDate,
      exchangeRateKrw: Math.max(0.0001, Math.round(currentExchangeRate(state, market) * (1 + move) * 10000) / 10000),
    };
  });
  return [...quotes, ...state.global.exchangeRateLog].slice(0, 24);
}

function exportPlanTerms(state, plan, market, product) {
  const soldUnits = Math.max(1, Math.round(Number(plan.plannedUnits || 0) * Math.min(1.15, (market.demand + Number(state.company.reputation || 0)) / 165)));
  const salesKrw = Math.round(product.unitPrice * soldUnits * (1 + market.demand / 230));
  const bookRate = positiveRate(plan.exchangeRateKrw, market.exchangeRateKrw);
  return { soldUnits, salesKrw, foreignAmount: salesKrw / bookRate };
}

function importPlanTerms(plan, market, product) {
  const units = Math.max(1, Math.round(Number(plan.plannedUnits || 0)));
  const foreignUnitCostKrw = product.unitCost * (0.72 + market.tariffRate / 100);
  const bookRate = positiveRate(plan.exchangeRateKrw, market.exchangeRateKrw);
  return { units, foreignUnitCostKrw, foreignAmount: units * foreignUnitCostKrw / bookRate, bookRate };
}

function foreignReceivableTerms(row) {
  const remainingKrw = Math.max(0, Number(row.amountKrw || 0) - Number(row.collectedKrw || 0));
  // Old won-only invoices have no historical currency quantity. Keep their
  // cash amounts fixed rather than fabricating a past conversion rate.
  const hasCurrencyAmount = Number.isFinite(Number(row.foreignAmount)) && Number(row.foreignAmount) > 0
    && positiveRate(row.exchangeRateKrw, 0) && Number(row.amountKrw) > 0;
  return {
    remainingKrw,
    foreignAmount: hasCurrencyAmount ? Number(row.foreignAmount) * remainingKrw / Number(row.amountKrw) : 0,
  };
}

function tradeExposureRows(state) {
  const rows = [];
  for (const [kind, plans] of [['EXPORT_PLAN', state.global.exportPlans], ['IMPORT_PLAN', state.global.importPlans]]) {
    for (const plan of plans.filter((row) => row.status === 'ACTIVE')) {
      const market = getMarket(plan.marketId);
      const product = getProduct(plan.productId);
      if (!market || !product) continue;
      const terms = kind === 'EXPORT_PLAN' ? exportPlanTerms(state, plan, market, product) : importPlanTerms(plan, market, product);
      if (Number.isFinite(terms.foreignAmount) && terms.foreignAmount > 0) {
        rows.push({ kind, sourceId: plan.id, marketId: market.id, currency: market.currency,
          foreignAmount: terms.foreignAmount, exchangeRateKrw: currentExchangeRate(state, market) });
      }
    }
  }
  for (const row of state.global.foreignReceivables) {
    const market = getMarket(row.marketId);
    const terms = foreignReceivableTerms(row);
    if (market && terms.foreignAmount > 0) rows.push({
      kind: 'FOREIGN_RECEIVABLE', sourceId: row.id, marketId: market.id, currency: market.currency,
      foreignAmount: terms.foreignAmount, exchangeRateKrw: currentExchangeRate(state, market),
    });
  }
  return rows;
}

function exposureKey(row) { return `${row.kind}:${row.sourceId}`; }

function hedgeCoverageRows(state) {
  const exposures = tradeExposureRows(state);
  const exposureByKey = new Map(exposures.map((row) => [exposureKey(row), row]));
  const covered = new Map();
  for (const contract of state.global.hedgeContracts.filter((row) => row.status === 'ACTIVE')) {
    for (const row of (Array.isArray(contract.allocations) ? contract.allocations : [])) {
      const source = exposureByKey.get(exposureKey(row));
      if (row.status === 'ACTIVE' && source?.marketId === row.marketId && positiveRate(row.exchangeRateKrw, 0)
        && Number.isFinite(row.foreignAmount) && row.foreignAmount > 0) {
        const key = exposureKey(row);
        covered.set(key, (covered.get(key) || 0) + row.foreignAmount);
      }
    }
  }
  return exposures.map((row) => {
    const protectedForeignAmount = Math.min(row.foreignAmount * HEDGE_COVERAGE_RATIO, covered.get(exposureKey(row)) || 0);
    const availableForeignAmount = Math.max(0, row.foreignAmount * HEDGE_COVERAGE_RATIO - protectedForeignAmount);
    return { ...row, protectedForeignAmount, availableForeignAmount,
      availableNotionalKrw: availableForeignAmount * row.exchangeRateKrw >= 1 ? Math.round(availableForeignAmount * row.exchangeRateKrw) : 0 };
  });
}

function settleLinkedHedges(state, completedExposures) {
  const completed = new Map(completedExposures.map((row) => [exposureKey(row), row]));
  const used = new Map();
  let cashEffectKrw = 0;
  const hedgeContracts = state.global.hedgeContracts.map((contract) => {
    if (contract.status !== 'ACTIVE') return contract;
    const sourceAllocations = Array.isArray(contract.allocations) ? contract.allocations : [];
    if (!sourceAllocations.length) return {
      ...contract, status: 'SETTLED', settlementKrw: 0, settlementYear: state.company.year,
      settlementMonth: state.company.month, settlementReason: 'UNLINKED_LEGACY',
    };
    let changed = false;
    const allocations = sourceAllocations.map((row) => {
      const source = completed.get(exposureKey(row));
      if (row.status !== 'ACTIVE' || !source || source.marketId !== row.marketId) return row;
      changed = true;
      const key = exposureKey(row);
      // Recheck actual delivered currency and total coverage at settlement:
      // forecasts, edited saves and duplicate links cannot overhedge delivery.
      const remainingLimit = Math.max(0, source.foreignAmount * HEDGE_COVERAGE_RATIO - (used.get(key) || 0));
      const deliveredAmount = Number.isFinite(row.foreignAmount) ? Math.max(0, row.foreignAmount) : 0;
      const settledForeignAmount = Math.min(deliveredAmount, remainingLimit);
      used.set(key, (used.get(key) || 0) + settledForeignAmount);
      const lockedRate = positiveRate(row.exchangeRateKrw, source.exchangeRateKrw);
      const direction = source.kind === 'IMPORT_PLAN' ? 1 : -1;
      const settlementKrw = Math.round(settledForeignAmount * (source.exchangeRateKrw - lockedRate) * direction) || 0;
      cashEffectKrw += settlementKrw;
      return { ...row, status: 'SETTLED', settledForeignAmount, settlementKrw,
        settledExchangeRateKrw: source.exchangeRateKrw, settlementYear: state.company.year, settlementMonth: state.company.month };
    });
    if (!changed) return contract;
    const settled = allocations.every((row) => row.status === 'SETTLED');
    return { ...contract, allocations, status: settled ? 'SETTLED' : 'ACTIVE',
      settlementKrw: allocations.reduce((sum, row) => sum + Number(row.settlementKrw || 0), 0),
      ...(settled ? { settlementYear: state.company.year, settlementMonth: state.company.month } : {}) };
  });
  return { hedgeContracts, cashEffectKrw };
}

export function createExportPlanAction(state, marketId, productId, plannedUnits) {
  const current = normalizeState(state);
  const market = getMarket(marketId);
  const product = getProduct(productId);
  const units = Math.max(1, Math.round(Number(plannedUnits || 1)));
  if (!market || !product) return current;
  const plan = {
    id: `EX-${current.company.year}-${String(current.global.nextExportNo).padStart(4, '0')}`,
    marketId: market.id,
    productId: product.id,
    plannedUnits: units,
    exchangeRateKrw: currentExchangeRate(current, market),
    status: 'ACTIVE',
    year: current.company.year,
    month: current.company.month,
  };
  return addLog({
    ...current,
    global: {
      ...current.global,
      exportPlans: [plan, ...current.global.exportPlans],
      nextExportNo: Number(current.global.nextExportNo || 1) + 1,
    },
  }, `${market.name} 수출 계획 ${plan.id}를 등록했습니다. ${product.name} ${units}개.`);
}

export function createImportPlanAction(state, marketId, productId, plannedUnits) {
  const current = normalizeState(state);
  const market = getMarket(marketId);
  const product = getProduct(productId);
  const units = Math.max(1, Math.round(Number(plannedUnits || 1)));
  if (!market || !product) return current;
  const plan = {
    id: `IM-${current.company.year}-${String(current.global.nextImportNo).padStart(4, '0')}`,
    marketId: market.id,
    productId: product.id,
    plannedUnits: units,
    exchangeRateKrw: currentExchangeRate(current, market),
    status: 'ACTIVE',
    year: current.company.year,
    month: current.company.month,
  };
  return addLog({
    ...current,
    global: {
      ...current.global,
      importPlans: [plan, ...current.global.importPlans],
      nextImportNo: Number(current.global.nextImportNo || 1) + 1,
    },
  }, `${market.name} 수입 계획 ${plan.id}를 등록했습니다. ${product.name} ${units}개.`);
}

export function createHedgeContractAction(state) {
  const current = normalizeState(state);
  const allocations = hedgeCoverageRows(current).filter((row) => row.availableNotionalKrw > 0)
    .map((row) => ({ kind: row.kind, sourceId: row.sourceId, marketId: row.marketId, currency: row.currency,
      foreignAmount: row.availableForeignAmount, exchangeRateKrw: row.exchangeRateKrw, status: 'ACTIVE' }));
  if (!allocations.length) return addLog(current, '환헤지할 미보호 외화 거래가 없습니다. 수출입 계획을 등록하거나 외화채권을 확인하세요.');
  const notionalKrw = allocations.reduce((sum, row) => sum + Math.round(row.foreignAmount * row.exchangeRateKrw), 0);
  const premiumKrw = Math.round(notionalKrw * HEDGE_PREMIUM_RATE);
  if (Number(current.company.cashKrw || 0) < premiumKrw) return addLog(current, '현금이 부족해 환헤지 프리미엄을 납부할 수 없습니다.');
  const hedge = {
    id: `HG-${current.company.year}-${String(current.global.nextHedgeNo).padStart(4, '0')}`,
    notionalKrw,
    premiumKrw,
    coverageRatio: HEDGE_COVERAGE_RATIO,
    allocations,
    status: 'ACTIVE',
    year: current.company.year,
    month: current.company.month,
  };
  return addLog({
    ...current,
    company: { ...current.company, cashKrw: Number(current.company.cashKrw || 0) - premiumKrw },
    global: {
      ...current.global,
      hedgeContracts: [hedge, ...current.global.hedgeContracts],
      nextHedgeNo: Number(current.global.nextHedgeNo || 1) + 1,
    },
  }, `${hedge.id} 환헤지 계약을 체결했습니다. 외화 거래 ${allocations.length}건의 65% 보호 / 프리미엄 ${formatMoney(premiumKrw)}. 해당 거래 정산·회수 때 환율 변화에 따라 손익을 반영합니다.`);
}

export function settleGlobalTradeAction(state) {
  const current = normalizeState(state);
  const activeExports = current.global.exportPlans.filter((plan) => plan.status === 'ACTIVE');
  const activeImports = current.global.importPlans.filter((plan) => plan.status === 'ACTIVE');
  if (!activeExports.length && !activeImports.length) return addLog(current, '정산할 활성 수출입 계획이 없습니다.');

  const workUnits = activeExports.reduce((sum, plan) => {
    const market = getMarket(plan.marketId);
    const product = getProduct(plan.productId);
    return sum + (market && product ? exportPlanTerms(current, plan, market, product).soldUnits : 0);
  }, 0) + activeImports.reduce((sum, plan) => sum + Math.max(1, Number(plan.plannedUnits || 1)), 0);
  const workDays = workDaysForUnits(current.company, workUnits);
  const workingCompany = companyAfterWork(current.company, workDays);
  if (!workingCompany) return workBlocked(current, workDays);

  let cashKrw = Number(current.company.cashKrw || 0);
  let nextForeignNo = Number(current.global.nextForeignArNo || 1);
  let nextInventory = JSON.parse(JSON.stringify(current.inventory));
  const exportResults = [];
  const importResults = [];
  const foreignReceivables = [];
  const completedExposures = [];

  for (const plan of activeExports) {
    const market = getMarket(plan.marketId);
    const product = getProduct(plan.productId);
    if (!market || !product) continue;
    const { soldUnits, salesKrw, foreignAmount } = exportPlanTerms(current, plan, market, product);
    const exchangeRateKrw = currentExchangeRate(current, market);
    const exportCostKrw = Math.round(product.unitCost * soldUnits + market.logisticsCostPerUnitKrw * soldUnits + market.localizationCostKrw);
    if (cashKrw < exportCostKrw) return addLog(current, `${plan.id} 정산에 필요한 현금 ${formatMoney(exportCostKrw)}이 부족합니다.`);
    cashKrw -= exportCostKrw;
    const receivableAmountKrw = Math.max(0, Math.round(foreignAmount * exchangeRateKrw));
    const fxGainLossKrw = receivableAmountKrw - salesKrw;
    const foreignAr = {
      id: `FAR-${current.company.year}-${String(nextForeignNo).padStart(4, '0')}`,
      marketId: market.id,
      productId: product.id,
      amountKrw: receivableAmountKrw,
      collectedKrw: 0,
      currency: market.currency,
      foreignAmount,
      exchangeRateKrw,
      status: 'OPEN',
      year: current.company.year,
      month: current.company.month,
    };
    nextForeignNo += 1;
    foreignReceivables.push(foreignAr);
    completedExposures.push({ kind: 'EXPORT_PLAN', sourceId: plan.id, marketId: market.id, foreignAmount, exchangeRateKrw });
    exportResults.push({
      id: `EXR-${plan.id}`,
      planId: plan.id,
      marketId: market.id,
      productId: product.id,
      soldUnits,
      salesKrw,
      exportCostKrw,
      fxGainLossKrw,
      receivableAmountKrw,
      exchangeRateKrw,
      year: current.company.year,
      month: current.company.month,
    });
  }

  for (const plan of activeImports) {
    const market = getMarket(plan.marketId);
    const product = getProduct(plan.productId);
    if (!market || !product) continue;
    const { units, foreignUnitCostKrw, foreignAmount, bookRate } = importPlanTerms(plan, market, product);
    const exchangeRateKrw = currentExchangeRate(current, market);
    const landedUnitCostKrw = Math.round(foreignUnitCostKrw * exchangeRateKrw / bookRate + market.logisticsCostPerUnitKrw);
    const landedCostKrw = landedUnitCostKrw * units;
    if (cashKrw < landedCostKrw) return addLog(current, `${plan.id} 수입 입고에 필요한 현금 ${formatMoney(landedCostKrw)}이 부족합니다.`);
    cashKrw -= landedCostKrw;
    const stock = nextInventory[product.id] || { onHand: 0, reserved: 0, avgCost: product.unitCost };
    const nextQty = Number(stock.onHand || 0) + units;
    const totalCost = Number(stock.onHand || 0) * Number(stock.avgCost ?? product.unitCost) + landedCostKrw;
    nextInventory[product.id] = { ...stock, onHand: nextQty, avgCost: Math.round(totalCost / Math.max(1, nextQty)) };
    completedExposures.push({ kind: 'IMPORT_PLAN', sourceId: plan.id, marketId: market.id, foreignAmount, exchangeRateKrw });
    importResults.push({
      id: `IMR-${plan.id}`,
      planId: plan.id,
      marketId: market.id,
      productId: product.id,
      units,
      landedUnitCostKrw,
      landedCostKrw,
      exchangeRateKrw,
      year: current.company.year,
      month: current.company.month,
    });
  }

  const hedgeSettlement = settleLinkedHedges(current, completedExposures);
  cashKrw += hedgeSettlement.cashEffectKrw;
  return addLog({
    ...current,
    company: {
      ...workingCompany,
      cashKrw,
      reputation: clamp(Number(current.company.reputation || 0) + exportResults.length * 2 + importResults.length, 0, 100),
      fanBase: Number(current.company.fanBase || 0) + exportResults.reduce((sum, row) => sum + row.soldUnits * 12, 0),
    },
    inventory: inventoryWithOrderReservations(nextInventory, current.orders),
    global: {
      ...current.global,
      exportPlans: current.global.exportPlans.map((plan) => plan.status === 'ACTIVE' ? { ...plan, status: 'COMPLETED' } : plan),
      importPlans: current.global.importPlans.map((plan) => plan.status === 'ACTIVE' ? { ...plan, status: 'COMPLETED' } : plan),
      exportResults: [...exportResults, ...current.global.exportResults],
      importResults: [...importResults, ...current.global.importResults],
      foreignReceivables: [...foreignReceivables, ...current.global.foreignReceivables],
      hedgeContracts: hedgeSettlement.hedgeContracts,
      nextForeignArNo: nextForeignNo,
    },
  }, `글로벌 수출입 정산 완료. 수출 ${exportResults.length}건, 수입 ${importResults.length}건, ${workDays}일 작업 → ${businessDate(workingCompany)}, 환헤지 정산손익 ${formatMoney(hedgeSettlement.cashEffectKrw)}.`);
}

export function collectForeignReceivableAction(state, foreignArId) {
  const current = normalizeState(state);
  const row = current.global.foreignReceivables.find((item) => item.id === foreignArId);
  if (!row) return current;
  const { remainingKrw, foreignAmount } = foreignReceivableTerms(row);
  if (!remainingKrw) return addLog(current, '이미 회수 완료된 외화채권입니다.');
  const market = getMarket(row.marketId);
  const exchangeRateKrw = market ? currentExchangeRate(current, market) : 0;
  const collectionCashKrw = foreignAmount > 0 && exchangeRateKrw > 0 ? Math.round(foreignAmount * exchangeRateKrw) : remainingKrw;
  const collectionFxGainLossKrw = collectionCashKrw - remainingKrw;
  const hedgeSettlement = settleLinkedHedges(current, [{ kind: 'FOREIGN_RECEIVABLE', sourceId: row.id,
    marketId: row.marketId, foreignAmount, exchangeRateKrw }]);
  return addLog({
    ...current,
    company: { ...current.company, cashKrw: Number(current.company.cashKrw || 0) + collectionCashKrw + hedgeSettlement.cashEffectKrw },
    global: {
      ...current.global,
      foreignReceivables: current.global.foreignReceivables.map((item) => item.id === row.id ? {
        ...item, collectedKrw: item.amountKrw, status: 'COLLECTED', collectionCashKrw,
        collectionFxGainLossKrw, collectedExchangeRateKrw: exchangeRateKrw,
        collectedYear: current.company.year, collectedMonth: current.company.month,
      } : item),
      hedgeContracts: hedgeSettlement.hedgeContracts,
    },
  }, `${market?.name || '해외 시장'} 외화채권 ${formatMoney(collectionCashKrw)}을 회수했습니다. 환차손익 ${formatMoney(collectionFxGainLossKrw)} / 환헤지 정산손익 ${formatMoney(hedgeSettlement.cashEffectKrw)}.`);
}

export function globalMarketRows(state = null) {
  return GLOBAL_MARKETS.map((market) => {
    const exchangeRateKrw = currentExchangeRate(state, market);
    return { ...market, exchangeRateKrw,
      exchangeRateLabel: `${market.currency} ${exchangeRateKrw.toLocaleString('ko-KR', { maximumFractionDigits: 4 })}원`,
      demandLabel: `${market.demand}/100`, tariffLabel: `${market.tariffRate}%` };
  });
}

export function globalReceivableRows(state) {
  const current = normalizeState(state);
  return current.global.foreignReceivables.map((row) => ({
    ...row,
    marketName: getMarket(row.marketId)?.name || row.marketId,
    productName: getProduct(row.productId)?.name || row.productId,
    remainingKrw: Math.max(0, Number(row.amountKrw || 0) - Number(row.collectedKrw || 0)),
  }));
}

export function globalTradeSummary(state) {
  const current = normalizeState(state);
  const exportSalesKrw = current.global.exportResults.reduce((sum, row) => sum + Number(row.salesKrw || 0), 0);
  const exportCostKrw = current.global.exportResults.reduce((sum, row) => sum + Number(row.exportCostKrw || 0), 0);
  const importLandedCostKrw = current.global.importResults.reduce((sum, row) => sum + Number(row.landedCostKrw || 0), 0);
  const openForeignReceivableKrw = globalReceivableRows(current).reduce((sum, row) => sum + Number(row.remainingKrw || 0), 0);
  const activeHedges = current.global.hedgeContracts
    .filter((hedge) => hedge.status === 'ACTIVE' && Array.isArray(hedge.allocations)
      && hedge.allocations.some((row) => row.status === 'ACTIVE'));
  const coverage = hedgeCoverageRows(current);
  const hedgeNotionalKrw = coverage.reduce((sum, row) => sum + Math.round(row.protectedForeignAmount * row.exchangeRateKrw), 0);
  const totalForeignExposureKrw = coverage.reduce((sum, row) => sum + Math.round(row.foreignAmount * row.exchangeRateKrw), 0);
  const hedgeableNotionalKrw = coverage.reduce((sum, row) => sum + row.availableNotionalKrw, 0);
  const activeExports = current.global.exportPlans.filter((plan) => plan.status === 'ACTIVE').length;
  const activeImports = current.global.importPlans.filter((plan) => plan.status === 'ACTIVE').length;
  const activeTradePlanCount = activeExports + activeImports;
  return {
    activeExports,
    activeImports,
    activeTradePlanCount,
    activeHedgeCount: activeHedges.length,
    unhedgedTradePlanCount: coverage.filter((row) => row.kind !== 'FOREIGN_RECEIVABLE' && row.availableNotionalKrw > 0).length,
    completedExports: current.global.exportResults.length,
    completedImports: current.global.importResults.length,
    exportSalesKrw,
    exportCostKrw,
    exportProfitKrw: exportSalesKrw - exportCostKrw,
    importLandedCostKrw,
    openForeignReceivableKrw,
    collectedForeignReceivableKrw: current.global.foreignReceivables.reduce((sum, row) => sum + Number(row.collectedKrw || 0), 0),
    hedgeNotionalKrw,
    hedgeableNotionalKrw,
    totalForeignExposureKrw,
    unhedgedExposureKrw: Math.max(0, totalForeignExposureKrw - hedgeNotionalKrw),
    legacyUnlinkedHedgeCount: current.global.hedgeContracts.filter((row) => row.status === 'ACTIVE' && !row.allocations?.length).length,
    hedgeCount: current.global.hedgeContracts.length,
  };
}
