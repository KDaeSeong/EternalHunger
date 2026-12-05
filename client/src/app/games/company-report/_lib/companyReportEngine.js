import {
  PARTNERS,
  PRODUCTS,
  GLOBAL_MARKETS,
  CAPITAL_DISCLOSURE_TYPES,
  CAPITAL_FINANCING_TYPES,
  FIXED_EXPENSES,
  LEDGER_RESTORE_MODES,
  LEDGER_RESTORE_TABLES,
  LEDGER_TABLE_PARENT_DEPENDENCIES,
} from './companyReportData.js';

const HEDGE_COVERAGE_RATIO = 0.65;
const HEDGE_PREMIUM_RATE = 0.012;
// Fictional, deterministic monthly quotes, not live investment market data.
const FX_MONTHLY_MOVES = [0.025, -0.018, 0.035, -0.026, 0.012, -0.031];
const WORK_UNITS_PER_EMPLOYEE_PER_DAY = 125;
export const COMPANY_SCORE_VERSION = 'operating-performance-v1';
// Presentation-only provenance for a freshly written action notice. It must
// not survive serialization or object spreads into a later state.
const ACTION_LOG_EVENT = Symbol('company-report-action-log');

export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  PARTNERS,
  PRODUCTS,
  GLOBAL_MARKETS,
  CAPITAL_DISCLOSURE_TYPES,
  CAPITAL_FINANCING_TYPES,
  FIXED_EXPENSES,
  LEDGER_RESTORE_MODES,
  LEDGER_RESTORE_TABLES,
  LEDGER_TABLE_PARENT_DEPENDENCIES,
} from './companyReportData.js';

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  return {
    runId: options.runId || `company-${Date.now().toString(36)}`,
    startedAt: now,
    updatedAt: now,
    company: {
      name: '청람',
      year: 2026,
      month: 2,
      day: 1,
      cashKrw: 1500000000,
      paidInCapital: 100000000,
      reputation: 60,
      fanBase: 50000,
      employeeCount: 24,
      status: 'ACTIVE',
    },
    cashFlowPeriod: {
      year: 2026,
      month: 2,
      openingCashKrw: 1500000000,
      coverage: 'full-period',
    },
    operatingExpensePeriod: { year: 2026, month: 2, marketingKrw: 0, disclosureKrw: 0, coverage: 'full-period' },
    inventory: {
      'book-akashi': { onHand: 480, reserved: 0, avgCost: 9000 },
      'event-hwahwa': { onHand: 150, reserved: 0, avgCost: 18000 },
      'goods-aero': { onHand: 650, reserved: 0, avgCost: 7000 },
      'figure-hae': { onHand: 90, reserved: 0, avgCost: 35000 },
      'video-borama': { onHand: 200, reserved: 60, avgCost: 12000 },
      'goods-shiroko': { onHand: 360, reserved: 0, avgCost: 8500 },
      'video-furina': { onHand: 120, reserved: 0, avgCost: 16000 },
    },
    orders: [
      createOrderSeed(1, 'future-book', 'book-akashi', 120, 'COMPLETED', 120),
      createOrderSeed(2, 'blue-collect', 'goods-aero', 250, 'SHIPPED', 250),
      createOrderSeed(3, 'blue-collect', 'figure-hae', 30, 'SHIPPED', 30),
      createOrderSeed(4, 'globe-media', 'video-borama', 60, 'CONFIRMED', 0),
    ],
    receivables: [
      createReceivableSeed(1, 'future-book', 3960000, 3960000, 'COLLECTED'),
      createReceivableSeed(2, 'blue-collect', 9680000, 3000000, 'PARTIAL'),
      createReceivableSeed(3, 'globe-media', 5016000, 0, 'OVERDUE'),
    ],
    vatPayments: [],
    inventoryValuations: [],
    inventoryWriteDowns: [],
    settlements: [
      {
        year: 2026,
        month: 1,
        totalSales: 41089920,
        totalCost: 199400000,
        operatingProfit: -158310080,
        tax: 0,
        netProfit: -158310080,
        netCashflow: -164473568,
      },
    ],
    ledgerSnapshots: [],
    restoreHistory: [],
    reportBookmarks: [],
    exportHistory: [],
    global: {
      exportPlans: [],
      importPlans: [],
      exportResults: [],
      importResults: [],
      foreignReceivables: [],
      hedgeContracts: [],
      exchangeRateLog: GLOBAL_MARKETS.map((market) => ({
        marketId: market.id,
        currency: market.currency,
        year: 2026,
        month: 2,
        exchangeRateKrw: market.exchangeRateKrw,
      })),
      nextExportNo: 1,
      nextImportNo: 1,
      nextForeignArNo: 1,
      nextHedgeNo: 1,
    },
    capitalMarket: {
      listed: true,
      sharePrice: 12800,
      sharesOutstanding: 120000,
      investorTrust: 64,
      disclosureRisk: 14,
      debtKrw: 0,
      debtRepayments: [],
      nextDebtRepaymentNo: 1,
      disclosures: [],
      dividends: [],
      financingPlans: [],
      riskEvents: [],
      stockHistory: [
        { year: 2026, month: 1, sharePrice: 12400, investorTrust: 61, disclosureRisk: 18 },
      ],
      nextDisclosureNo: 1,
      nextDividendNo: 1,
      nextFinancingNo: 1,
      nextRiskNo: 1,
    },
    nextOrderNo: 5,
    nextReceivableNo: 4,
    log: ['청람 경영 원장을 불러왔습니다. 주문, 출고, 회수, 월말 결산을 진행해 보고서를 갱신하세요.'],
  };
}

function unshippedOrderUnits(order) {
  if (order?.status !== 'CONFIRMED') return 0;
  const units = Number(order.quantity) - Number(order.shippedQty ?? 0);
  return Number.isSafeInteger(units) && units > 0 ? units : 0;
}

function allocateOrderStock(inventory, orders) {
  const byProduct = new Map();
  const byOrder = new Map();
  // New orders are prepended. Assign physical stock to earlier confirmed orders first.
  for (let index = orders.length - 1; index >= 0; index--) {
    const order = orders[index];
    const demand = unshippedOrderUnits(order);
    if (!demand) continue;
    const reserved = byProduct.get(order.productId) || 0;
    const available = Math.max(0, Math.floor(Number(inventory[order.productId]?.onHand) || 0) - reserved);
    const units = Math.min(demand, available);
    byProduct.set(order.productId, reserved + units);
    byOrder.set(order.id, units);
  }
  return { byProduct, byOrder };
}

function inventoryWithOrderReservations(inventory, orders) {
  const { byProduct } = allocateOrderStock(inventory, orders);
  return Object.fromEntries(Object.entries(inventory).map(([id, stock]) => {
    const reserved = byProduct.get(id) || 0;
    return [id, stock?.reserved === reserved ? stock : { ...stock, reserved }];
  }));
}

function withOrderReservations(state) {
  return { ...state, inventory: inventoryWithOrderReservations(state.inventory, state.orders) };
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  const rawCompany = value.company && typeof value.company === 'object'
    ? { ...base.company, ...value.company }
    : base.company;
  const company = { ...rawCompany, day: businessDay(rawCompany) };
  return withOrderReservations({
    ...base,
    ...value,
    company,
    cashFlowPeriod: normalizeCashFlowPeriod(value.cashFlowPeriod, company),
    operatingExpensePeriod: normalizeOperatingExpensePeriod(value.operatingExpensePeriod, company, value.capitalMarket?.disclosures),
    inventory: value.inventory && typeof value.inventory === 'object' ? { ...base.inventory, ...value.inventory } : base.inventory,
    orders: Array.isArray(value.orders) ? value.orders : base.orders,
    receivables: Array.isArray(value.receivables) ? value.receivables : base.receivables,
    // Payment records affect outstanding tax; only the UI may limit displayed rows.
    vatPayments: Array.isArray(value.vatPayments) ? value.vatPayments : base.vatPayments,
    inventoryValuations: Array.isArray(value.inventoryValuations) ? value.inventoryValuations.slice(0, 72) : base.inventoryValuations,
    inventoryWriteDowns: Array.isArray(value.inventoryWriteDowns) ? value.inventoryWriteDowns.slice(0, 36) : base.inventoryWriteDowns,
    settlements: Array.isArray(value.settlements) ? value.settlements : base.settlements,
    ledgerSnapshots: Array.isArray(value.ledgerSnapshots) ? value.ledgerSnapshots : [],
    restoreHistory: Array.isArray(value.restoreHistory) ? value.restoreHistory.slice(0, 12) : [],
    reportBookmarks: Array.isArray(value.reportBookmarks) ? value.reportBookmarks.slice(0, 12) : [],
    exportHistory: Array.isArray(value.exportHistory) ? value.exportHistory.slice(0, 12) : [],
    global: normalizeGlobalState(value.global, base.global),
    capitalMarket: normalizeCapitalMarketState(value.capitalMarket, base.capitalMarket),
    log: Array.isArray(value.log) ? value.log.slice(0, 120) : base.log,
  });
}

function normalizeCashFlowPeriod(period, company) {
  const year = Number(company.year);
  const month = Number(company.month);
  if (Number(period?.year) === year
    && Number(period?.month) === month
    && typeof period?.openingCashKrw === 'number'
    && Number.isFinite(period.openingCashKrw)
    && ['full-period', 'since-load'].includes(period.coverage)) {
    return { year, month, openingCashKrw: period.openingCashKrw, coverage: period.coverage };
  }
  // Old saves lack a period opening balance. Preserve their cash and history,
  // and measure only subsequent changes instead of inventing past payments.
  return { year, month, openingCashKrw: Number(company.cashKrw || 0), coverage: 'since-load' };
}

function normalizeOperatingExpensePeriod(period, company, disclosures = []) {
  const year = Number(company.year);
  const month = Number(company.month);
  const validAmount = (amount) => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0;
  if (Number(period?.year) === year
    && Number(period?.month) === month
    && validAmount(period?.marketingKrw)
    && validAmount(period?.disclosureKrw)
    && ['full-period', 'recorded-only'].includes(period.coverage)) {
    return { year, month, marketingKrw: period.marketingKrw, disclosureKrw: period.disclosureKrw, coverage: period.coverage };
  }
  // Older saves have dated paid disclosures but no campaign cost history.
  // Recover only known payments, before the display cap; never infer costs
  // from cash gaps or logs, or pretend the retained rows cover the whole month.
  const disclosureKrw = (Array.isArray(disclosures) ? disclosures : [])
    .filter((row) => row && Number(row.year) === year && Number(row.month) === month && validAmount(row.costKrw))
    .reduce((sum, row) => sum + row.costKrw, 0);
  return { year, month, marketingKrw: 0, disclosureKrw, coverage: 'recorded-only' };
}

function monthDays(company) {
  return new Date(Date.UTC(Number(company.year), Number(company.month), 0)).getUTCDate();
}

function businessDay(company) {
  const day = Number(company.day ?? 1);
  return Number.isFinite(day) ? Math.max(1, Math.min(monthDays(company), Math.floor(day))) : 1;
}

function businessDate(company) {
  return `${company.year}-${String(company.month).padStart(2, '0')}-${String(businessDay(company)).padStart(2, '0')}`;
}

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

function addDateDays(value, days) {
  const time = dateValue(value);
  return time === null ? '' : new Date(time + days * 86400000).toISOString().slice(0, 10);
}

function productionCapacity(company) {
  const employees = Number(company.employeeCount);
  return Number.isFinite(employees) ? Math.max(0, Math.floor(employees)) * WORK_UNITS_PER_EMPLOYEE_PER_DAY : 0;
}

function workDaysForUnits(company, units, shippingOnly = false) {
  const capacity = productionCapacity(company) * (shippingOnly ? 2 : 1);
  return capacity > 0 && Number.isFinite(units) && units > 0 ? Math.max(1, Math.ceil(units / capacity)) : Infinity;
}

function companyAfterWork(company, days) {
  if (!Number.isSafeInteger(days) || days < 1 || days > monthDays(company) - businessDay(company)) return null;
  return { ...company, day: businessDay(company) + days };
}

function workBlocked(state, days) {
  const required = Number.isFinite(days) ? `${days}일 필요` : '직원과 수량 확인 필요';
  return addLog(state, `이번 달 작업일이 부족해 처리할 수 없습니다. ${required} / 남은 ${monthDays(state.company) - businessDay(state.company)}일. 월말 결산 후 다음 달에 진행하세요.`);
}

function receivablePaymentTiming(company, row) {
  let dueDate = '';
  let timingCoverage = 'legacy-undated';
  if (row.paymentTermsVersion === 1) {
    const terms = Number(row.termDays);
    if (dateValue(row.issuedDate) !== null && Number.isSafeInteger(terms) && terms >= 0 && terms <= 3650) {
      dueDate = addDateDays(row.issuedDate, terms);
      timingCoverage = row.dueDate === dueDate ? 'contract-dated' : 'recovered-from-contract';
    } else timingCoverage = 'invalid';
  } else if (row.dueDate != null && row.dueDate !== '') {
    if (dateValue(row.dueDate) !== null) { dueDate = row.dueDate; timingCoverage = 'dated-legacy'; }
    else timingCoverage = 'invalid';
  }
  const daysUntilDue = dueDate ? Math.round((dateValue(dueDate) - dateValue(businessDate(company))) / 86400000) : null;
  return { dueDate, daysUntilDue, timingCoverage,
    timingEligible: timingCoverage !== 'invalid' && (daysUntilDue === null || daysUntilDue <= 0) };
}

export function calendarSummary(state) {
  const current = normalizeState(state);
  const today = businessDate(current.company);
  const waiting = receivableRows(current).filter((row) => row.remaining > 0 && row.daysUntilDue > 0)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  const daysRemaining = monthDays(current.company) - current.company.day;
  return {
    currentDate: today, daysInMonth: monthDays(current.company), daysRemaining,
    productionUnitsPerDay: productionCapacity(current.company),
    shipmentUnitsPerDay: productionCapacity(current.company) * 2,
    nextCollectionDate: waiting[0]?.dueDate || '',
    nextCollectionInDays: waiting[0]?.daysUntilDue || 0,
    canAdvanceToNextCollection: Boolean(waiting[0] && waiting[0].daysUntilDue <= daysRemaining),
    collectibleCount: receivableRows(current).filter((row) => row.canCollect).length,
  };
}

export function advanceBusinessDayAction(state, days = 1) {
  const current = normalizeState(state);
  const count = Number(days);
  if (!Number.isSafeInteger(count) || count < 1) return addLog(current, '진행할 날짜를 확인하세요. 하루 이상 정수로 입력하세요.');
  const company = companyAfterWork(current.company, count);
  if (!company) return workBlocked(current, count);
  const next = { ...current, company };
  return addLog(next, `${businessDate(company)} 일정 진행 완료. 회수 가능 채권 ${calendarSummary(next).collectibleCount}건. 생산·출고와 월말 고정비는 별도로 처리합니다.`);
}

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

function nextExchangeRateLog(state, nextDate) {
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

export function createOrderAction(state, partnerId, productId, quantity) {
  const current = normalizeState(state);
  const partner = getPartner(partnerId);
  const product = getProduct(productId);
  const qty = Number(quantity);
  if (!partner || !product) return current;
  if (!Number.isSafeInteger(qty) || qty < 1) return addLog(current, '주문 수량을 확인하세요. 1 이상의 정수가 필요합니다.');
  const availableCredit = partner.creditLimit - outstandingByPartner(current, partner.id);
  const receivableAmount = Math.round(product.unitPrice * qty * 1.1);
  if (receivableAmount > availableCredit) return addLog(current, `${partner.name} 여신 한도가 부족해 주문을 받을 수 없습니다.`);
  const order = {
    id: `SO-${current.company.year}-${String(current.nextOrderNo).padStart(4, '0')}`,
    no: `SO-${current.company.year}-${String(current.nextOrderNo).padStart(4, '0')}`,
    partnerId: partner.id,
    productId: product.id,
    quantity: qty,
    shippedQty: 0,
    unitPrice: product.unitPrice,
    unitCost: product.unitCost,
    status: 'CONFIRMED',
    year: current.company.year,
    month: current.company.month,
  };
  return addLog(withOrderReservations({
    ...current,
    orders: [order, ...current.orders],
    nextOrderNo: Number(current.nextOrderNo || 1) + 1,
  }), `${partner.name} 주문 ${order.no}를 생성했습니다. ${product.name} ${qty}개.`);
}

export function shipOrderAction(state, orderId) {
  const current = normalizeState(state);
  const order = current.orders.find((item) => item.id === orderId);
  if (!order) return current;
  if (order.status === 'SHIPPED' || order.status === 'COMPLETED') return addLog(current, '이미 출고된 주문입니다.');
  const stock = current.inventory[order.productId] || { onHand: 0, reserved: 0, avgCost: order.unitCost };
  const remaining = unshippedOrderUnits(order);
  if (!remaining) return addLog(current, '출고할 남은 주문 수량이 없습니다.');
  const reserved = allocateOrderStock(current.inventory, current.orders).byOrder.get(order.id) || 0;
  if (reserved < remaining) return addLog(current, `재고가 부족해 출고할 수 없습니다. 주문 예약 ${reserved}/${remaining}개. 생산 입고 후 다시 시도하세요.`);
  const receivableAmount = Math.round(order.unitPrice * remaining * 1.1);
  // Queued orders are not invoices yet. Recheck the actual unpaid exposure
  // when shipping, including VAT, rather than trusting the order-time limit.
  const partner = getPartner(order.partnerId);
  const availableCredit = Number(partner?.creditLimit || 0) - outstandingByPartner(current, order.partnerId);
  if (receivableAmount > availableCredit) {
    return addLog(current, `${partner?.name || '거래처'} 여신 한도가 부족해 출고를 보류했습니다. 남은 한도 ${formatMoney(Math.max(0, availableCredit))}, 이번 출고 ${formatMoney(receivableAmount)}. 먼저 미수금을 회수해 주세요.`);
  }
  const days = workDaysForUnits(current.company, remaining, true);
  const company = companyAfterWork(current.company, days);
  if (!company) return workBlocked(current, days);
  const issuedDate = businessDate(company);
  const termDays = Number(partner.termDays || 0);
  const receivable = {
    id: `AR-${current.company.year}-${String(current.nextReceivableNo).padStart(4, '0')}`,
    partnerId: order.partnerId,
    orderId: order.id,
    amount: receivableAmount,
    collected: 0,
    status: 'OPEN',
    year: current.company.year,
    month: current.company.month,
    issuedDate,
    dueDate: addDateDays(issuedDate, termDays),
    termDays,
    paymentTermsVersion: 1,
  };
  return addLog(withOrderReservations({
    ...current,
    company,
    inventory: {
      ...current.inventory,
      [order.productId]: { ...stock, onHand: stock.onHand - remaining },
    },
    orders: current.orders.map((item) => item.id === order.id ? {
      ...item,
      shippedQty: item.quantity,
      // Freeze the inventory's actual cost at shipment. Later purchasing or
      // valuation changes the remaining stock, not this completed sale.
      unitCost: Number(stock.avgCost ?? item.unitCost ?? 0),
      shippedYear: Number(current.company.year),
      shippedMonth: Number(current.company.month),
      shippedDate: issuedDate,
      status: 'SHIPPED',
    } : item),
    receivables: [receivable, ...current.receivables],
    nextReceivableNo: Number(current.nextReceivableNo || 1) + 1,
  }), `${order.no} 출고 완료 (${issuedDate}, ${days}일 작업). 매출채권 ${formatMoney(receivableAmount)} / 결제일 ${receivable.dueDate} (${termDays}일 조건).`);
}

export function collectReceivableAction(state, receivableId) {
  const current = normalizeState(state);
  const receivable = current.receivables.find((item) => item.id === receivableId);
  if (!receivable) return current;
  const remaining = Math.max(0, Number(receivable.amount || 0) - Number(receivable.collected || 0));
  if (!remaining) return addLog(current, '이미 회수 완료된 채권입니다.');
  const timing = receivablePaymentTiming(current.company, receivable);
  if (timing.timingCoverage === 'invalid') return addLog(current, '채권의 청구일·결제일 기록을 확인할 수 없습니다. 날짜 기록을 확인한 뒤 회수하세요.');
  if (!timing.timingEligible) return addLog(current, `결제일 ${timing.dueDate}까지 아직 ${timing.daysUntilDue}일 남아 채권을 회수할 수 없습니다. 일정 진행이나 월말 결산으로 날짜를 진행하세요.`);
  return addLog({
    ...current,
    company: { ...current.company, cashKrw: Number(current.company.cashKrw || 0) + remaining },
    receivables: current.receivables.map((item) => item.id === receivable.id ? { ...item, collected: item.amount, status: 'COLLECTED', collectedDate: businessDate(current.company) } : item),
  }, `${getPartner(receivable.partnerId)?.name || '거래처'} 채권 ${formatMoney(remaining)}을 회수했습니다.`);
}

export function inboundInventoryAction(state, productId, quantity) {
  const current = normalizeState(state);
  const product = getProduct(productId);
  const qty = Number(quantity);
  if (!product) return current;
  if (!Number.isSafeInteger(qty) || qty < 1) return addLog(current, '생산 수량을 확인하세요. 1 이상의 정수가 필요합니다.');
  const cost = product.unitCost * qty;
  if (Number(current.company.cashKrw || 0) < cost) return addLog(current, '현금이 부족해 생산 입고를 진행할 수 없습니다.');
  const days = workDaysForUnits(current.company, qty);
  const company = companyAfterWork(current.company, days);
  if (!company) return workBlocked(current, days);
  const stock = current.inventory[product.id] || { onHand: 0, reserved: 0, avgCost: product.unitCost };
  const totalCost = stock.onHand * stock.avgCost + cost;
  const nextQty = stock.onHand + qty;
  return addLog(withOrderReservations({
    ...current,
    company: { ...company, cashKrw: Number(current.company.cashKrw || 0) - cost },
    inventory: {
      ...current.inventory,
      [product.id]: { ...stock, onHand: nextQty, avgCost: Math.round(totalCost / Math.max(1, nextQty)) },
    },
  }), `${product.name} ${qty}개를 생산 입고했습니다. ${days}일 작업 → ${businessDate(company)} / ${formatMoney(cost)} 지출.`);
}

export function closeInventoryValuationAction(state) {
  const current = normalizeState(state);
  const year = Number(current.company.year || 2026);
  const month = Number(current.company.month || 1);
  const existingRows = current.inventoryValuations.filter((row) => !(row.year === year && row.month === month));
  const existingWriteDowns = current.inventoryWriteDowns.filter((row) => !(row.year === year && row.month === month));
  let inventory = JSON.parse(JSON.stringify(current.inventory));
  let totalWriteDown = 0;
  let totalReversal = 0;
  const valuationRows = inventoryRows(current).map((row) => {
    const onHand = Number(row.onHand || 0);
    const avgCost = Number(row.avgCost ?? row.unitCost ?? 0);
    const bookAmount = Number(row.amount || 0);
    const nrvRate = estimateInventoryNrvRate(row, current);
    const nrvUnitAmount = Math.round(avgCost * nrvRate);
    const nrvTotalAmount = Math.round(nrvUnitAmount * onHand);
    const priorBalance = priorInventoryWriteDownBalance(current, row.id, year, month);
    let writeDownAmount = 0;
    let reversalAmount = 0;
    let closingAmount = bookAmount;
    let valuationStatus = 'BOOKED';
    if (onHand > 0 && nrvTotalAmount < bookAmount) {
      writeDownAmount = bookAmount - nrvTotalAmount;
      totalWriteDown += writeDownAmount;
      closingAmount = bookAmount - writeDownAmount;
      valuationStatus = 'WRITE_DOWN';
    } else if (onHand > 0 && nrvTotalAmount > bookAmount && priorBalance > 0) {
      reversalAmount = Math.min(priorBalance, nrvTotalAmount - bookAmount);
      totalReversal += reversalAmount;
      closingAmount = bookAmount + reversalAmount;
      valuationStatus = 'REVERSAL';
    }
    const closingAvgCost = onHand > 0 ? Math.round(closingAmount / Math.max(1, onHand)) : avgCost;
    inventory = {
      ...inventory,
      [row.id]: {
        ...(inventory[row.id] || {}),
        onHand,
        reserved: Number(row.reserved || 0),
        avgCost: closingAvgCost,
      },
    };
    return {
      id: `VAL-${year}-${String(month).padStart(2, '0')}-${row.id}`,
      year,
      month,
      productId: row.id,
      productName: row.name,
      onHand,
      avgUnitCostBefore: avgCost,
      bookAmountBefore: bookAmount,
      nrvUnitAmount,
      nrvTotalAmount,
      writeDownAmount,
      reversalAmount,
      closingAvgUnitCost: closingAvgCost,
      closingInventoryAmount: closingAmount,
      valuationStatus,
    };
  });
  const writeDownRows = valuationRows
    .filter((row) => row.writeDownAmount > 0 || row.reversalAmount > 0)
    .map((row) => ({
      id: `WD-${row.year}-${String(row.month).padStart(2, '0')}-${row.productId}`,
      year: row.year,
      month: row.month,
      productId: row.productId,
      productName: row.productName,
      eventType: row.writeDownAmount > 0 ? 'WRITE_DOWN' : 'REVERSAL',
      writeDownAmount: row.writeDownAmount,
      reversalAmount: row.reversalAmount,
      netEffectAmount: row.writeDownAmount - row.reversalAmount,
      note: row.writeDownAmount > 0 ? `${row.productName} NRV 손상 반영` : `${row.productName} NRV 회복에 따른 손상 환입`,
    }));
  return addLog({
    ...current,
    inventory,
    inventoryValuations: [...valuationRows, ...existingRows].slice(0, 72),
    inventoryWriteDowns: [...writeDownRows, ...existingWriteDowns].slice(0, 36),
    company: {
      ...current.company,
      reputation: clamp(Number(current.company.reputation || 0) + (totalWriteDown > 0 ? -1 : totalReversal > 0 ? 1 : 0), 0, 100),
    },
  }, `${year}-${String(month).padStart(2, '0')} 재고평가 완료. 손상 ${formatMoney(totalWriteDown)} / 환입 ${formatMoney(totalReversal)}.`);
}

export function payVatAction(state, targetYear, targetMonth, paymentAmount = null) {
  const current = normalizeState(state);
  const year = Number(targetYear || current.company.year || 2026);
  const month = Math.max(1, Math.min(12, Number(targetMonth || current.company.month || 1)));
  const schedule = vatScheduleRows(current, year).find((row) => row.targetMonth === month);
  if (!schedule || schedule.invoiceVatAmount <= 0) return addLog(current, '납부할 부가세가 없습니다.');
  const amount = Math.max(0, Math.round(Number(paymentAmount == null ? schedule.remainingAmount : paymentAmount)));
  if (!amount) return addLog(current, '부가세 납부액을 입력하세요.');
  if (amount > schedule.remainingAmount) return addLog(current, `부가세 납부액이 잔액을 초과했습니다. 잔액 ${formatMoney(schedule.remainingAmount)}.`);
  if (Number(current.company.cashKrw || 0) < amount) return addLog(current, '현금이 부족해 부가세를 납부할 수 없습니다.');
  const payment = {
    id: `VAT-${year}-${String(month).padStart(2, '0')}-${Date.now().toString(36)}-${current.vatPayments.length + 1}`,
    targetYear: year,
    targetMonth: month,
    paymentDate: businessDate(current.company),
    payableBefore: schedule.remainingAmount,
    paymentAmount: amount,
    remainingAfter: Math.max(0, schedule.remainingAmount - amount),
    paymentMethod: 'BANK',
    referenceNo: `AUTO-${current.company.year}${String(current.company.month).padStart(2, '0')}`,
    note: `${year}-${String(month).padStart(2, '0')} 부가세 납부`,
  };
  return addLog({
    ...current,
    company: {
      ...current.company,
      cashKrw: Number(current.company.cashKrw || 0) - amount,
    },
    vatPayments: [payment, ...current.vatPayments],
  }, `${year}-${String(month).padStart(2, '0')} 부가세 ${formatMoney(amount)} 납부 완료.`);
}

export function marketingCampaignAction(state, productId) {
  const current = normalizeState(state);
  const product = getProduct(productId);
  if (!product) return current;
  const cost = 12000000 + product.hype * 80000;
  if (Number(current.company.cashKrw || 0) < cost) return addLog(current, '현금이 부족해 캠페인을 집행할 수 없습니다.');
  return addLog({
    ...current,
    company: {
      ...current.company,
      cashKrw: Number(current.company.cashKrw || 0) - cost,
      reputation: clamp(Number(current.company.reputation || 0) + Math.ceil(product.hype / 28), 0, 100),
      fanBase: Number(current.company.fanBase || 0) + product.hype * 90,
    },
    operatingExpensePeriod: {
      ...current.operatingExpensePeriod,
      marketingKrw: current.operatingExpensePeriod.marketingKrw + cost,
    },
  }, `${product.name} 캠페인을 집행했습니다. 평판과 팬덤이 상승했습니다.`);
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

export function createDisclosureAction(state, disclosureTypeId) {
  const current = normalizeState(state);
  const type = CAPITAL_DISCLOSURE_TYPES.find((item) => item.id === disclosureTypeId) || CAPITAL_DISCLOSURE_TYPES[0];
  if (Number(current.company.cashKrw || 0) < type.costKrw) return addLog(current, '현금이 부족해 공시 대응을 진행할 수 없습니다.');
  const disclosure = {
    id: `DSC-${current.company.year}-${String(current.capitalMarket.nextDisclosureNo).padStart(4, '0')}`,
    type: type.id,
    label: type.label,
    costKrw: type.costKrw,
    trustDelta: type.trustDelta,
    riskDelta: type.riskDelta,
    year: current.company.year,
    month: current.company.month,
  };
  return addLog({
    ...current,
    company: { ...current.company, cashKrw: Number(current.company.cashKrw || 0) - type.costKrw },
    operatingExpensePeriod: {
      ...current.operatingExpensePeriod,
      disclosureKrw: current.operatingExpensePeriod.disclosureKrw + type.costKrw,
    },
    capitalMarket: {
      ...current.capitalMarket,
      investorTrust: clamp(Number(current.capitalMarket.investorTrust || 0) + type.trustDelta, 0, 100),
      disclosureRisk: clamp(Number(current.capitalMarket.disclosureRisk || 0) + type.riskDelta, 0, 100),
      disclosures: [disclosure, ...current.capitalMarket.disclosures].slice(0, 16),
      nextDisclosureNo: Number(current.capitalMarket.nextDisclosureNo || 1) + 1,
    },
  }, `${type.label} 공시 대응을 진행했습니다. 투자자 신뢰 ${type.trustDelta >= 0 ? '+' : ''}${type.trustDelta}.`);
}

export function decideDividendAction(state) {
  const current = normalizeState(state);
  const amountKrw = Math.round(Number(current.capitalMarket.sharesOutstanding || 0) * 120);
  if (Number(current.company.cashKrw || 0) < amountKrw) return addLog(current, '현금이 부족해 배당을 결정할 수 없습니다.');
  const dividend = {
    id: `DIV-${current.company.year}-${String(current.capitalMarket.nextDividendNo).padStart(4, '0')}`,
    amountKrw,
    perShareKrw: 120,
    year: current.company.year,
    month: current.company.month,
  };
  return addLog({
    ...current,
    company: { ...current.company, cashKrw: Number(current.company.cashKrw || 0) - amountKrw },
    capitalMarket: {
      ...current.capitalMarket,
      investorTrust: clamp(Number(current.capitalMarket.investorTrust || 0) + 3, 0, 100),
      dividends: [dividend, ...current.capitalMarket.dividends].slice(0, 12),
      nextDividendNo: Number(current.capitalMarket.nextDividendNo || 1) + 1,
    },
  }, `주당 ${formatMoney(dividend.perShareKrw)} 배당을 결정했습니다. 총 ${formatMoney(amountKrw)}.`);
}

export function raiseCapitalAction(state, financingTypeId) {
  const current = normalizeState(state);
  const type = CAPITAL_FINANCING_TYPES.find((item) => item.id === financingTypeId);
  if (!type) return addLog(current, '선택한 자금 조달 상품을 찾을 수 없어 처리할 수 없습니다. 상품을 다시 선택하세요.');
  const plan = {
    id: `FIN-${current.company.year}-${String(current.capitalMarket.nextFinancingNo).padStart(4, '0')}`,
    type: type.id,
    label: type.label,
    cashKrw: type.cashKrw,
    debtKrw: type.debtKrw || 0,
    shareDelta: type.shareDelta || 0,
    year: current.company.year,
    month: current.company.month,
  };
  return addLog({
    ...current,
    company: { ...current.company, cashKrw: Number(current.company.cashKrw || 0) + type.cashKrw },
    capitalMarket: {
      ...current.capitalMarket,
      sharesOutstanding: Number(current.capitalMarket.sharesOutstanding || 0) + Number(type.shareDelta || 0),
      debtKrw: Number(current.capitalMarket.debtKrw || 0) + Number(type.debtKrw || 0),
      investorTrust: clamp(Number(current.capitalMarket.investorTrust || 0) + type.trustDelta, 0, 100),
      disclosureRisk: clamp(Number(current.capitalMarket.disclosureRisk || 0) + type.riskDelta, 0, 100),
      financingPlans: [plan, ...current.capitalMarket.financingPlans].slice(0, 12),
      nextFinancingNo: Number(current.capitalMarket.nextFinancingNo || 1) + 1,
    },
  }, `${type.label}으로 ${formatMoney(type.cashKrw)}을 조달했습니다.`);
}

export function repayDebtAction(state, amountKrw) {
  const current = normalizeState(state);
  const amount = ['number', 'string'].includes(typeof amountKrw) ? Number(amountKrw) : NaN;
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return addLog(current, '상환 금액은 1원 이상의 정수로 입력하세요.');
  }
  const debtBeforeKrw = current.capitalMarket.debtKrw;
  const cashBeforeKrw = Number(current.company.cashKrw);
  if (!Number.isSafeInteger(debtBeforeKrw) || debtBeforeKrw < amount) {
    return addLog(current, '상환 금액이 남은 부채 원금을 초과해 처리할 수 없습니다.');
  }
  if (!Number.isSafeInteger(cashBeforeKrw) || cashBeforeKrw < amount) {
    return addLog(current, '현금이 부족해 부채 원금을 상환할 수 없습니다.');
  }
  if (!Number.isSafeInteger(current.capitalMarket.nextDebtRepaymentNo) || current.capitalMarket.nextDebtRepaymentNo >= Number.MAX_SAFE_INTEGER) {
    return addLog(current, '상환 기록 번호가 유효하지 않아 처리할 수 없습니다.');
  }
  const repayment = {
    id: `DEBT-${current.company.year}-${String(current.capitalMarket.nextDebtRepaymentNo).padStart(4, '0')}`,
    amountKrw: amount,
    year: current.company.year,
    month: current.company.month,
    day: businessDay(current.company),
    debtBeforeKrw,
    debtAfterKrw: debtBeforeKrw - amount,
    cashBeforeKrw,
    cashAfterKrw: cashBeforeKrw - amount,
  };
  return addLog({
    ...current,
    company: { ...current.company, cashKrw: repayment.cashAfterKrw },
    capitalMarket: {
      ...current.capitalMarket,
      debtKrw: repayment.debtAfterKrw,
      debtRepayments: [repayment, ...current.capitalMarket.debtRepayments],
      nextDebtRepaymentNo: current.capitalMarket.nextDebtRepaymentNo + 1,
    },
  }, `부채 원금 ${formatMoney(amount)} 상환 완료. 남은 부채 ${formatMoney(repayment.debtAfterKrw)} / 현금 ${formatMoney(repayment.cashAfterKrw)}.`);
}

export function closeCapitalMarketAction(state) {
  const current = normalizeState(state);
  const period = `${current.company.year}-${String(current.company.month).padStart(2, '0')}`;
  if (capitalMarketClosingForPeriod(current)) {
    return addLog(current, `${period} 자본시장은 이미 월마감했습니다. 다음 달에 새 실적을 반영할 수 있습니다.`);
  }
  const income = periodIncomeSummary(current);
  const trust = Number(current.capitalMarket.investorTrust || 0);
  const risk = Number(current.capitalMarket.disclosureRisk || 0);
  // Exports already belong to this period's income. Historical settlements and
  // cumulative exports must not reward an idle or losing current month.
  const salesMomentum = Math.min(8, Math.round(income.sales / 25000000));
  const profitSignal = income.netProfit >= 0 ? 2 : -3;
  const trustDelta = profitSignal + salesMomentum - Math.round(risk / 28);
  const nextTrust = clamp(trust + trustDelta, 0, 100);
  const priceMovePct = (nextTrust - trust) * 0.018 + salesMomentum * 0.006 - risk * 0.0015;
  const nextSharePrice = Math.max(1000, Math.round(Number(current.capitalMarket.sharePrice || 1000) * (1 + priceMovePct)));
  const stockPoint = {
    year: current.company.year,
    month: current.company.month,
    sharePrice: nextSharePrice,
    investorTrust: nextTrust,
    disclosureRisk: clamp(risk - 1, 0, 100),
    salesKrw: income.sales,
    netProfitKrw: income.netProfit,
    salesMomentum,
    profitSignal,
  };
  return addLog({
    ...current,
    capitalMarket: {
      ...current.capitalMarket,
      sharePrice: nextSharePrice,
      investorTrust: nextTrust,
      disclosureRisk: stockPoint.disclosureRisk,
      stockHistory: [stockPoint, ...current.capitalMarket.stockHistory].slice(0, 18),
    },
  }, `자본시장 월마감 완료 (${period}). 매출 ${formatMoney(income.sales)} / 순손익 ${formatMoney(income.netProfit)} 기준. 주가 ${formatMoney(nextSharePrice)}, 투자자 신뢰 ${nextTrust}.`);
}

export function monthEndCloseAction(state) {
  const current = normalizeState(state);
  const income = periodIncomeSummary(current);
  const { year, month, inventoryWriteDownNet, operatingProfit, tax, netProfit } = income;
  const expense = income.fixedExpenses;
  const beforeClosing = reportSummary(current);
  // Production, collections, campaigns and disclosures already change cash.
  // Closing pays only fixed costs and profit tax, not COGS or paid costs again.
  const closingCashKrw = Number(current.company.cashKrw || 0) - expense - tax;
  const settlement = {
    year,
    month,
    totalSales: income.sales,
    totalCost: income.totalCost,
    localSales: income.localSales,
    localCogs: income.localCogs,
    exportSalesKrw: income.exportSalesKrw,
    exportCostKrw: income.exportCostKrw,
    inventoryWriteDownNet,
    operatingProfit,
    fxGainLossKrw: income.fxGainLossKrw,
    hedgePremiumExpensesKrw: income.hedgePremiumExpensesKrw,
    hedgeSettlementKrw: income.hedgeSettlementKrw,
    financialResultKrw: income.financialResultKrw,
    financialIncomeCoverage: income.financialIncomeCoverage,
    profitBeforeTax: income.profitBeforeTax,
    tax,
    netProfit,
    openingCashKrw: current.cashFlowPeriod.openingCashKrw,
    closingCashKrw,
    closingAssetsKrw: beforeClosing.assets - expense - tax,
    closingReceivableKrw: beforeClosing.receivableAmount,
    fixedExpensesPaidKrw: expense,
    marketingExpensesPaidKrw: income.marketingExpenses,
    disclosureExpensesPaidKrw: income.disclosureExpenses,
    operatingExpensesPaidKrw: income.paidOperatingExpenses,
    operatingExpenseCoverage: income.operatingExpenseCoverage,
    cashflowCoverage: current.cashFlowPeriod.coverage,
    netCashflow: closingCashKrw - current.cashFlowPeriod.openingCashKrw,
  };
  const nextDate = advanceMonth(year, month);
  return addLog({
    ...current,
    company: {
      ...current.company,
      year: nextDate.year,
      month: nextDate.month,
      day: 1,
      cashKrw: closingCashKrw,
      reputation: clamp(Number(current.company.reputation || 0) + (netProfit >= 0 ? 1 : -2), 0, 100),
    },
    cashFlowPeriod: { ...nextDate, openingCashKrw: closingCashKrw, coverage: 'full-period' },
    operatingExpensePeriod: { ...nextDate, marketingKrw: 0, disclosureKrw: 0, coverage: 'full-period' },
    global: { ...current.global, exchangeRateLog: nextExchangeRateLog(current, nextDate) },
    settlements: [settlement, ...current.settlements].slice(0, 18),
  }, `${year}-${String(month).padStart(2, '0')} 월말 결산 완료. 순손익 ${formatMoney(netProfit)}. 고정비 ${formatMoney(expense)} / 이익세 ${formatMoney(tax)} 지급, 남은 현금 ${formatMoney(closingCashKrw)}.${current.cashFlowPeriod.coverage === 'since-load' ? ' 현금흐름은 불러온 뒤의 변화만 포함합니다.' : ''}`);
}

export function createLedgerSnapshotAction(state) {
  const current = normalizeState(state);
  const payload = snapshotPayload(current);
  const checksum = simpleChecksum(JSON.stringify(payload));
  const snapshot = {
    id: `SNAP-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    label: `${current.company.year}-${String(current.company.month).padStart(2, '0')} 원장 스냅샷`,
    checksum,
    manifestChecksum: ledgerManifestChecksum(payload, LEDGER_RESTORE_TABLES),
    operatingExpenseChecksum: simpleChecksum(JSON.stringify(payload.operatingExpensePeriod)),
    debtStateChecksum: simpleChecksum(JSON.stringify(debtSnapshotPayload(payload.capitalMarket))),
    rowCount: ledgerRowCount(current),
    payload,
  };
  return addLog({
    ...current,
    ledgerSnapshots: [snapshot, ...current.ledgerSnapshots].slice(0, 8),
  }, `${snapshot.label}을 생성했습니다. checksum ${checksum}.`);
}

export function restoreLatestSnapshotAction(state) {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  if (!snapshot?.payload) return addLog(current, '복원할 원장 스냅샷이 없습니다.');
  if (!validOperatingExpenseSnapshot(snapshot)) return addLog(current, '복원 차단: 스냅샷의 지급비용 집계가 손상되어 복원할 수 없습니다.');
  if (!validDebtSnapshot(snapshot)) return addLog(current, '복원 차단: 스냅샷의 부채·원금 상환 기록이 손상되어 복원할 수 없습니다.');
  const restored = normalizeState({
    ...current,
    ...snapshot.payload,
    cashFlowPeriod: snapshot.payload.cashFlowPeriod ?? null,
    operatingExpensePeriod: snapshot.payload.operatingExpensePeriod ?? null,
    capitalMarket: { ...snapshot.payload.capitalMarket, ...normalizeDebtState(snapshot.payload.capitalMarket) },
    ledgerSnapshots: current.ledgerSnapshots,
    restoreHistory: current.restoreHistory,
  });
  return addLog(restored, `${snapshot.label} 기준으로 원장 상태를 복원했습니다.`);
}

export function dryRunLedgerRestoreAction(state, restoreMode = 'FULL_LEDGER', tablesText = '') {
  const current = normalizeState(state);
  const plan = ledgerRestorePlan(current, restoreMode, tablesText);
  const historyItem = {
    id: `DRY-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    type: 'DRY_RUN',
    restoreMode: plan.restoreMode,
    status: plan.dryRunStatus,
    targetTableCount: plan.targetTables.length,
    deleteOrder: plan.deleteOrder,
    insertOrder: plan.insertOrder,
    cycleDetected: plan.cycleDetected,
    message: plan.message,
    checksum: plan.snapshotChecksum,
  };
  return addLog({
    ...current,
    restoreHistory: [historyItem, ...current.restoreHistory].slice(0, 12),
  }, `원장 복원 dry-run: ${plan.dryRunStatus} / ${plan.message}`);
}

export function restoreLedgerSnapshotAction(state, restoreMode = 'FULL_LEDGER', tablesText = '') {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  if (!snapshot?.payload) return addLog(current, '복원할 원장 스냅샷이 없습니다.');
  const plan = ledgerRestorePlan(current, restoreMode, tablesText);
  if (!plan.restorable) return addLog(current, `물리 복원 차단: ${plan.message}`);

  const payload = snapshot.payload;
  const targetTableNames = new Set(plan.targetTables.map((row) => row.tableName));
  const restoredPayload = restoreMode !== 'SELECTED_TABLES'
    ? payload
    : LEDGER_RESTORE_TABLES.reduce((next, table) => {
      if (!targetTableNames.has(table.tableName)) return next;
      return setPathValue(next, table.key, cloneValue(getPathValue(payload, table.key)));
    }, {});

  const restored = normalizeState({
    ...current,
    ...restoredPayload,
    cashFlowPeriod: targetTableNames.has('company_info')
      ? payload.cashFlowPeriod ?? null
      : current.cashFlowPeriod,
    operatingExpensePeriod: targetTableNames.has('company_info')
      ? normalizeOperatingExpensePeriod(payload.operatingExpensePeriod, payload.company || current.company, payload.capitalMarket?.disclosures)
      : current.operatingExpensePeriod,
    global: {
      ...current.global,
      ...(restoredPayload.global || {}),
    },
    capitalMarket: {
      ...current.capitalMarket,
      ...(restoredPayload.capitalMarket || {}),
      // Cash and debt must return to the same ledger point. Missing legacy
      // repayment history is empty, not a reason to retain newer repayments.
      ...(targetTableNames.has('company_info') ? normalizeDebtState(payload.capitalMarket) : {}),
    },
    ledgerSnapshots: current.ledgerSnapshots,
    restoreHistory: current.restoreHistory,
    reportBookmarks: current.reportBookmarks,
    exportHistory: current.exportHistory,
  });
  const afterPlan = ledgerRestorePlan(restored, restoreMode, tablesText);
  const historyItem = {
    id: `RST-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    type: 'RESTORE',
    restoreMode: plan.restoreMode,
    status: afterPlan.afterDiffStatus === 'MATCH' ? 'SUCCESS' : 'CHECK',
    physicalRestore: restoreMode !== 'CORE_STATE',
    dryRunPassed: plan.dryRunStatus === 'READY',
    beforeDiffStatus: plan.beforeDiffStatus,
    afterDiffStatus: afterPlan.afterDiffStatus,
    targetTableCount: plan.targetTables.length,
    deletedRowCount: plan.deletedRowCount,
    insertedRowCount: plan.insertedRowCount,
    deleteOrder: plan.deleteOrder,
    insertOrder: plan.insertOrder,
    cycleDetected: plan.cycleDetected,
    checksum: plan.snapshotChecksum,
  };
  return addLog({
    ...restored,
    restoreHistory: [historyItem, ...current.restoreHistory].slice(0, 12),
  }, `${plan.restoreModeLabel} 완료. 대상 ${plan.targetTables.length}개 테이블, ${plan.insertedRowCount} rows 복원.`);
}

export function bookmarkCurrentReportAction(state) {
  const current = normalizeState(state);
  const summary = reportSummary(current);
  const management = managementReport(current);
  const latest = summary.latestSettlement;
  const hasClosingBalance = ['closingCashKrw', 'closingAssetsKrw', 'closingReceivableKrw']
    .every((key) => Number.isFinite(latest?.[key]));
  const label = latest
    ? `${latest.year}-${String(latest.month).padStart(2, '0')} 결산 리포트`
    : `${current.company.year}-${String(current.company.month).padStart(2, '0')} 진행 리포트`;
  const bookmark = {
    id: `BM-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    label,
    favorite: true,
    year: latest?.year || current.company.year,
    month: latest?.month || current.company.month,
    sales: latest?.totalSales ?? management.income.sales,
    operatingProfit: latest?.operatingProfit ?? management.income.operatingProfit,
    netProfit: latest?.netProfit ?? management.income.netProfit,
    cashKrw: hasClosingBalance ? latest.closingCashKrw : current.company.cashKrw,
    assets: hasClosingBalance ? latest.closingAssetsKrw : summary.assets,
    receivableAmount: hasClosingBalance ? latest.closingReceivableKrw : summary.receivableAmount,
    balanceScope: hasClosingBalance ? 'closing' : 'bookmark-time',
    score: scoreState(current),
    scoreVersion: COMPANY_SCORE_VERSION,
    note: latest && !hasClosingBalance
      ? '손익은 결산 기준이며, 현금·자산·채권은 북마크 시점 기준입니다.'
      : management.recommendations[0] || '특이사항 없음',
  };
  return addLog({
    ...current,
    reportBookmarks: [bookmark, ...current.reportBookmarks.filter((item) => item.label !== label)].slice(0, 12),
  }, `${label}를 북마크했습니다.`);
}

export function ledgerDiffRows(state) {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  if (!snapshot?.payload) return [];
  const before = ledgerComparableSummary(snapshot.payload);
  const after = ledgerComparableSummary(snapshotPayload(current));
  return [
    textDiffRow('월', before.period, after.period),
    moneyDiffRow('현금', before.cashKrw, after.cashKrw),
    moneyDiffRow('상장 부채', before.debtKrw, after.debtKrw),
    numberDiffRow('원금 상환', before.debtRepaymentCount, after.debtRepaymentCount, '건'),
    moneyDiffRow('재고 장부', before.inventoryAmount, after.inventoryAmount),
    moneyDiffRow('채권 잔액', before.receivableAmount, after.receivableAmount),
    moneyDiffRow('외화채권', before.foreignReceivableAmount, after.foreignReceivableAmount),
    moneyDiffRow('시가총액', before.marketCapKrw, after.marketCapKrw),
    numberDiffRow('주문', before.orderCount, after.orderCount, '건'),
    numberDiffRow('출고 주문', before.shippedOrders, after.shippedOrders, '건'),
    numberDiffRow('미수 채권', before.openReceivables, after.openReceivables, '건'),
    numberDiffRow('VAT 납부', before.vatPaymentCount, after.vatPaymentCount, '건'),
    moneyDiffRow('재고 손상 순액', before.inventoryWriteDownAmount, after.inventoryWriteDownAmount),
    numberDiffRow('수출 결과', before.exportResultCount, after.exportResultCount, '건'),
    numberDiffRow('수입 결과', before.importResultCount, after.importResultCount, '건'),
    numberDiffRow('결산', before.settlementCount, after.settlementCount, '건'),
    numberDiffRow('평판', before.reputation, after.reputation),
    numberDiffRow('팬덤', before.fanBase, after.fanBase, '명'),
    numberDiffRow('투자자 신뢰', before.investorTrust, after.investorTrust),
    numberDiffRow('공시위험', before.disclosureRisk, after.disclosureRisk),
  ];
}

export function ledgerRestorePlan(state, restoreMode = 'FULL_LEDGER', tablesText = '') {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  const mode = LEDGER_RESTORE_MODES.some((item) => item.id === restoreMode) ? restoreMode : 'FULL_LEDGER';
  const modeLabel = LEDGER_RESTORE_MODES.find((item) => item.id === mode)?.label || mode;
  if (!snapshot?.payload) {
    return {
      restoreMode: mode,
      restoreModeLabel: modeLabel,
      dryRunStatus: 'BLOCKED',
      restorable: false,
      physicalRestore: mode !== 'CORE_STATE',
      beforeDiffStatus: 'NO_SNAPSHOT',
      afterDiffStatus: 'NO_SNAPSHOT',
      message: '복원할 스냅샷이 없습니다.',
      warnings: ['먼저 원장 스냅샷을 생성하세요.'],
      targetTables: [],
      deleteOrder: [],
      insertOrder: [],
      cycleDetected: false,
      missingDependencies: [],
      tableDiffs: [],
      deletedRowCount: 0,
      insertedRowCount: 0,
      snapshotChecksum: '',
      recalculatedSnapshotChecksum: '',
      currentChecksum: '',
    };
  }

  const selection = resolveRestoreTables(mode, tablesText);
  const snapshotChecksum = snapshot.manifestChecksum || snapshot.checksum || simpleChecksum(JSON.stringify(snapshot.payload || {}));
  const fullManifestChecksum = ledgerManifestChecksum(snapshot.payload, LEDGER_RESTORE_TABLES);
  const snapshotChecksumValid = snapshot.manifestChecksum ? snapshot.manifestChecksum === fullManifestChecksum : true;
  const operatingExpenseChecksumValid = validOperatingExpenseSnapshot(snapshot);
  const debtStateChecksumValid = validDebtSnapshot(snapshot);
  const debtStateChanged = selection.tables.some((table) => table.tableName === 'company_info')
    && JSON.stringify(debtSnapshotPayload(snapshot.payload.capitalMarket)) !== JSON.stringify(debtSnapshotPayload(current.capitalMarket));
  const operatingExpenseChanged = selection.tables.some((table) => table.tableName === 'company_info')
    && snapshot.payload.operatingExpensePeriod
    && JSON.stringify(snapshot.payload.operatingExpensePeriod) !== JSON.stringify(current.operatingExpensePeriod);
  const currentPayload = snapshotPayload(current);
  // Keep the original checksum check above. Compare derived reservations using
  // the orders that will actually be present after this selection is restored.
  const restoreOrders = selection.tables.some(table => table.key === 'orders') ? snapshot.payload.orders : current.orders;
  const restorePayload = snapshot.payload.inventory ? { ...snapshot.payload,
    inventory: inventoryWithOrderReservations(snapshot.payload.inventory, restoreOrders ?? []) } : snapshot.payload;
  const recalculatedSnapshotChecksum = ledgerManifestChecksum(restorePayload, selection.tables);
  const currentChecksum = ledgerManifestChecksum(currentPayload, selection.tables);
  const tableDiffs = selection.tables.map((table) => tableDiffFor(restorePayload, currentPayload, table));
  const changedCount = tableDiffs.filter((row) => row.diffStatus !== 'MATCH').length;
  const restoreOrder = buildLedgerRestoreOrder(selection.tables);
  const warnings = [
    ...selection.warnings,
    ...(!snapshotChecksumValid ? ['스냅샷 manifest checksum이 전체 row JSON 재계산값과 다릅니다.'] : []),
    ...(!operatingExpenseChecksumValid ? ['스냅샷의 지급비용 집계가 손상되어 복원할 수 없습니다.'] : []),
    ...(!debtStateChecksumValid ? ['스냅샷의 부채·원금 상환 기록이 손상되어 복원할 수 없습니다.'] : []),
    ...(debtStateChanged ? ['부채 잔액·원금 상환 기록을 현금과 함께 복원합니다.'] : []),
    ...(operatingExpenseChanged ? ['월간 지급비용 집계가 스냅샷과 다릅니다.'] : []),
    ...(restoreOrder.cycleDetected ? ['FK 의존성 그래프에 순환이 감지되어 자동 물리 복원 전 별도 검토가 필요합니다.'] : []),
    ...restoreOrder.missingDependencies.map((entry) => `${entry.tableName} 복원 시 부모 테이블 ${entry.missing.join(', ')}이(가) 선택되지 않았습니다.`),
    ...(changedCount ? [`현재 원장과 스냅샷 사이에 ${changedCount}개 테이블 차이가 있습니다.`] : operatingExpenseChanged || debtStateChanged ? [] : ['현재 원장과 선택 스냅샷이 이미 일치합니다.']),
  ];
  const blocked = Boolean(selection.blocked || !snapshotChecksumValid || !operatingExpenseChecksumValid || !debtStateChecksumValid || restoreOrder.cycleDetected);
  const changed = changedCount > 0 || Boolean(operatingExpenseChanged) || debtStateChanged;
  const deletedRowCount = tableDiffs.reduce((sum, row) => sum + row.currentRowCount, 0);
  const insertedRowCount = tableDiffs.reduce((sum, row) => sum + row.snapshotRowCount, 0);
  return {
    restoreMode: mode,
    restoreModeLabel: modeLabel,
    dryRunStatus: blocked ? 'BLOCKED' : 'READY',
    restorable: !blocked,
    physicalRestore: mode !== 'CORE_STATE',
    beforeDiffStatus: changed ? 'DIFF' : 'MATCH',
    afterDiffStatus: changed ? 'PENDING_RESTORE' : 'MATCH',
    message: blocked
      ? selection.message || '복원 검증에 실패했습니다.'
      : `${modeLabel} dry-run 준비 완료. 삭제 ${deletedRowCount} rows / 삽입 ${insertedRowCount} rows 예정.`,
    warnings,
    targetTables: selection.tables.map((table) => ({
      tableName: table.tableName,
      label: table.label,
      snapshotRowCount: tableRows(snapshot.payload, table).length,
      currentRowCount: tableRows(snapshotPayload(current), table).length,
    })),
    deleteOrder: restoreOrder.deleteOrder,
    insertOrder: restoreOrder.insertOrder,
    cycleDetected: restoreOrder.cycleDetected,
    missingDependencies: restoreOrder.missingDependencies,
    tableDiffs,
    deletedRowCount,
    insertedRowCount,
    snapshotChecksum,
    recalculatedSnapshotChecksum,
    currentChecksum,
  };
}

export function createProgressExportAction(state) {
  const current = normalizeState(state);
  const summary = reportSummary(current);
  const management = managementReport(current);
  const diffRows = ledgerDiffRows(current);
  const calendar = calendarSummary(current);
  const content = [
    `Company Report Export / ${current.company.name}`,
    `Period: ${current.company.year}-${String(current.company.month).padStart(2, '0')}`,
    `Business Date: ${calendar.currentDate}`,
    `Remaining Work Days: ${calendar.daysRemaining}`,
    `Production Units Per Day: ${calendar.productionUnitsPerDay}`,
    `Collectible Invoices: ${calendar.collectibleCount}`,
    `Next Collection Date: ${calendar.nextCollectionDate || 'none'}`,
    `Score: ${scoreState(current)}`,
    `Score Rule: ${COMPANY_SCORE_VERSION}`,
    `Cash: ${formatMoney(current.company.cashKrw)}`,
    `Period Cash Change: ${formatMoney(management.cashFlow.periodNetCashflow)}`,
    `Cash Flow Coverage: ${management.cashFlow.cashflowCoverage}`,
    `Assets: ${formatMoney(summary.assets)}`,
    `Receivables: ${formatMoney(summary.receivableAmount)}`,
    `Foreign Receivables: ${formatMoney(summary.foreignReceivableAmount)}`,
    `Unpaid VAT: ${formatMoney(summary.vatPayableAmount)}`,
    `Sales: ${formatMoney(management.income.sales)}`,
    `Marketing Expenses: ${formatMoney(management.income.marketingExpenses)}`,
    `Disclosure Expenses: ${formatMoney(management.income.disclosureExpenses)}`,
    `Paid Operating Expenses: ${formatMoney(management.income.paidOperatingExpenses)}`,
    `Operating Expense Coverage: ${management.income.operatingExpenseCoverage}`,
    `Operating Profit: ${formatMoney(management.income.operatingProfit)}`,
    `FX Gain/Loss: ${formatMoney(management.income.fxGainLossKrw)}`,
    `Hedge Premiums: ${formatMoney(management.income.hedgePremiumExpensesKrw)}`,
    `Hedge Settlement: ${formatMoney(management.income.hedgeSettlementKrw)}`,
    `Financial Result: ${formatMoney(management.income.financialResultKrw)}`,
    `Profit Before Tax: ${formatMoney(management.income.profitBeforeTax)}`,
    `Net Profit: ${formatMoney(management.income.netProfit)}`,
    `Global Export Sales: ${formatMoney(management.global.exportSalesKrw)}`,
    `Market Cap: ${formatMoney(management.capital.marketCapKrw)}`,
    `Investor Trust: ${management.capital.investorTrust}`,
    `Snapshots: ${current.ledgerSnapshots.length}`,
    diffRows.length ? 'Ledger Diff:' : 'Ledger Diff: no snapshot',
    ...diffRows.map((row) => `- ${row.label}: ${row.before} -> ${row.after} (${row.deltaText})`),
  ].join('\n');
  const exportItem = {
    id: `EXP-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    exportType: 'MANAGEMENT_REPORT',
    itemCount: content.split('\n').length,
    exportNote: `${current.company.year}-${String(current.company.month).padStart(2, '0')} 진행 보고서`,
    checksum: simpleChecksum(content),
    content,
  };
  return addLog({
    ...current,
    exportHistory: [exportItem, ...current.exportHistory].slice(0, 12),
  }, `진행 보고서를 내보냈습니다. checksum ${exportItem.checksum}.`);
}

export function inventoryRows(state) {
  const current = normalizeState(state);
  return PRODUCTS.map((product) => {
    const stock = current.inventory[product.id] || { onHand: 0, reserved: 0, avgCost: product.unitCost };
    return {
      ...product,
      ...stock,
      available: Math.max(0, Number(stock.onHand || 0) - stock.reserved),
      amount: Number(stock.onHand || 0) * Number(stock.avgCost ?? product.unitCost ?? 0),
    };
  });
}

export function inventoryValuationRows(state) {
  return normalizeState(state).inventoryValuations
    .map((row) => ({
      ...row,
      productName: row.productName || getProduct(row.productId)?.name || row.productId,
    }))
    .sort((a, b) => b.year - a.year || b.month - a.month || String(a.productName).localeCompare(String(b.productName)));
}

export function inventoryWriteDownRows(state) {
  return normalizeState(state).inventoryWriteDowns
    .map((row) => ({
      ...row,
      productName: row.productName || getProduct(row.productId)?.name || row.productId,
    }))
    .sort((a, b) => b.year - a.year || b.month - a.month || String(a.productName).localeCompare(String(b.productName)));
}

export function vatPaymentRows(state) {
  return normalizeState(state).vatPayments
    .slice()
    .sort((a, b) => b.targetYear - a.targetYear || b.targetMonth - a.targetMonth || String(b.id).localeCompare(String(a.id)));
}

export function vatScheduleRows(state, year = null) {
  const current = normalizeState(state);
  const targetYear = Number(year || current.company.year || 2026);
  const orders = orderRows(current).filter((order) => order.status === 'SHIPPED' || order.status === 'COMPLETED');
  const schedule = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const invoiceVatAmount = orders
      .filter((order) => isShippedOrderInPeriod(current, order, targetYear, month))
      .reduce((sum, order) => sum + Math.round(Number(order.unitPrice || 0) * Number(order.shippedQty || order.quantity || 0) * 0.1), 0);
    const paidAmount = current.vatPayments
      .filter((payment) => Number(payment.targetYear || 0) === targetYear && Number(payment.targetMonth || 0) === month)
      .reduce((sum, payment) => sum + Number(payment.paymentAmount || 0), 0);
    const remainingAmount = Math.max(0, invoiceVatAmount - paidAmount);
    const due = advanceMonth(targetYear, month);
    const dueDate = `${due.year}-${String(due.month).padStart(2, '0')}-25`;
    const overdue = dateValue(businessDate(current.company)) > dateValue(dueDate);
    const status = invoiceVatAmount <= 0
      ? 'NO_TAX'
      : remainingAmount <= 0
        ? 'PAID'
        : overdue
          ? 'OVERDUE'
          : 'DUE';
    return {
      id: `${targetYear}-${String(month).padStart(2, '0')}`,
      targetYear,
      targetMonth: month,
      dueDate,
      invoiceVatAmount,
      paidAmount,
      remainingAmount,
      status,
      note: status === 'NO_TAX' ? '발급된 세금계산서 부가세가 없습니다.' : status === 'PAID' ? '납부 완료' : status === 'OVERDUE' ? '납부 예정일 경과' : '납부 예정',
    };
  });
  if (year != null) return schedule;
  // The playable schedule keeps this year's full calendar plus older unpaid
  // invoices. Calendar rollover cannot erase a liability or its payment action.
  const priorYears = [...new Set(orders.map((order) => shippedOrderPeriod(current, order).year))]
    .filter((priorYear) => Number.isInteger(priorYear) && priorYear > 0 && priorYear < targetYear)
    .sort((a, b) => a - b);
  return [
    ...priorYears.flatMap((priorYear) => vatScheduleRows(current, priorYear).filter((row) => row.remainingAmount > 0)),
    ...schedule,
  ];
}

export function orderRows(state) {
  const current = normalizeState(state);
  const { byOrder } = allocateOrderStock(current.inventory, current.orders);
  return current.orders.map((order) => {
    const product = getProduct(order.productId);
    const partner = getPartner(order.partnerId);
    const amount = Number(order.unitPrice || 0) * Number(order.quantity || 0);
    return {
      ...order,
      productName: product?.name || order.productId,
      partnerName: partner?.name || order.partnerId,
      remainingUnits: unshippedOrderUnits(order),
      reservedUnits: byOrder.get(order.id) || 0,
      amount,
      vatAmount: Math.round(amount * 0.1),
      totalAmount: Math.round(amount * 1.1),
    };
  });
}

export function receivableRows(state) {
  const current = normalizeState(state);
  return current.receivables.map((ar) => {
    const remaining = Math.max(0, Number(ar.amount || 0) - Number(ar.collected || 0));
    const timing = receivablePaymentTiming(current.company, ar);
    const status = remaining <= 0 ? 'COLLECTED' : timing.daysUntilDue > 0 ? 'WAITING'
      : timing.daysUntilDue < 0 ? 'OVERDUE' : ar.status;
    const timingLabel = remaining <= 0 ? '회수 완료' : timing.timingCoverage === 'invalid' ? '날짜 확인 필요'
      : timing.daysUntilDue === null ? '기한 미상 · 이전 기록' : timing.daysUntilDue > 0
        ? `${timing.dueDate} · ${timing.daysUntilDue}일 뒤 회수` : `${timing.dueDate} · 회수 가능`;
    return { ...ar, ...timing, status, timingLabel,
      partnerName: getPartner(ar.partnerId)?.name || ar.partnerId,
      remaining, canCollect: remaining > 0 && timing.timingEligible };
  });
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

export function capitalMarketSummary(state) {
  const current = normalizeState(state);
  const marketCapKrw = Number(current.capitalMarket.sharePrice || 0) * Number(current.capitalMarket.sharesOutstanding || 0);
  const latestStock = current.capitalMarket.stockHistory[0] || null;
  const previousStock = current.capitalMarket.stockHistory[1] || null;
  const priceDelta = latestStock && previousStock ? Number(latestStock.sharePrice || 0) - Number(previousStock.sharePrice || 0) : 0;
  const debtKrw = current.capitalMarket.debtKrw;
  const cashKrw = Number(current.company.cashKrw);
  const repayableDebtKrw = Number.isSafeInteger(debtKrw) && Number.isSafeInteger(cashKrw)
    ? Math.max(0, Math.min(debtKrw, cashKrw)) : 0;
  const alerts = [];
  if (Number(current.capitalMarket.disclosureRisk || 0) >= 35) alerts.push('공시위험이 높습니다. 감사 대응이나 정정 공시가 필요합니다.');
  if (Number(current.capitalMarket.investorTrust || 0) < 45) alerts.push('투자자 신뢰가 낮습니다. 실적 발표 또는 배당 정책을 검토하세요.');
  if (Number(current.capitalMarket.debtKrw || 0) > marketCapKrw * 0.3) alerts.push('상장 부채 비중이 커졌습니다. 추가 차입은 보수적으로 봐야 합니다.');
  if (!alerts.length) alerts.push('상장 상태가 안정권입니다. 글로벌 매출 확대와 정기 공시를 유지하세요.');
  return {
    closingPeriod: `${current.company.year}-${String(current.company.month).padStart(2, '0')}`,
    closedThisMonth: Boolean(capitalMarketClosingForPeriod(current)),
    marketCapKrw,
    sharePrice: Number(current.capitalMarket.sharePrice || 0),
    sharesOutstanding: Number(current.capitalMarket.sharesOutstanding || 0),
    investorTrust: Number(current.capitalMarket.investorTrust || 0),
    disclosureRisk: Number(current.capitalMarket.disclosureRisk || 0),
    debtKrw,
    repayableDebtKrw,
    debtRepaymentCount: current.capitalMarket.debtRepayments.length,
    priceDelta,
    disclosureCount: current.capitalMarket.disclosures.length,
    dividendCount: current.capitalMarket.dividends.length,
    financingCount: current.capitalMarket.financingPlans.length,
    stockHistoryCount: current.capitalMarket.stockHistory.length,
    alerts,
  };
}

export function reportSummary(state) {
  const current = normalizeState(state);
  const inventoryAmount = inventoryRows(current).reduce((sum, row) => sum + row.amount, 0);
  const receivableAmount = receivableRows(current).reduce((sum, row) => sum + row.remaining, 0);
  const global = globalTradeSummary(current);
  const capital = capitalMarketSummary(current);
  const latestSettlement = current.settlements[0] || null;
  const vatPayableAmount = vatScheduleRows(current).reduce((sum, row) => sum + Number(row.remainingAmount || 0), 0);
  const inventoryWriteDownBalance = current.inventoryWriteDowns.reduce((sum, row) => sum + Number(row.writeDownAmount || 0) - Number(row.reversalAmount || 0), 0);
  const assets = Number(current.company.cashKrw || 0) + inventoryAmount + receivableAmount + global.openForeignReceivableKrw;
  // Profit tax is paid immediately by monthEndCloseAction, including older
  // web saves. Only unpaid VAT and the existing modeled debts remain due.
  const liabilities = Math.max(0, receivableAmount * 0.08 + vatPayableAmount + capital.debtKrw);
  const equity = assets - liabilities;
  const sales = periodIncomeSummary(current).sales;
  return {
    assets,
    liabilities,
    equity,
    inventoryAmount,
    vatPayableAmount,
    inventoryWriteDownBalance,
    receivableAmount,
    foreignReceivableAmount: global.openForeignReceivableKrw,
    latestSettlement,
    sales,
    openReceivables: receivableRows(current).filter((row) => row.remaining > 0).length,
    shippedOrders: orderRows(current).filter((row) => row.status === 'SHIPPED' || row.status === 'COMPLETED').length,
  };
}

function topRowsFromMap(map, formatter = (value) => value) {
  return [...map.entries()]
    .map(([label, value]) => ({ label, value, formatted: formatter(value) }))
    .sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
}

export function managementReport(state) {
  const current = normalizeState(state);
  const summary = reportSummary(current);
  const global = globalTradeSummary(current);
  const capital = capitalMarketSummary(current);
  const receivables = receivableRows(current);
  const income = periodIncomeSummary(current);
  const shipped = current.orders.filter((order) => isShippedOrderInPeriod(current, order, income.year, income.month));
  const categorySales = new Map();
  const characterSales = new Map();
  const productSales = new Map();
  const addProductSales = (productId, salesAmount, productName) => {
    const product = getProduct(productId);
    categorySales.set(product?.category || 'UNKNOWN', (categorySales.get(product?.category || 'UNKNOWN') || 0) + salesAmount);
    characterSales.set(product?.character || 'UNKNOWN', (characterSales.get(product?.character || 'UNKNOWN') || 0) + salesAmount);
    const name = product?.name || productName || productId;
    productSales.set(name, (productSales.get(name) || 0) + salesAmount);
  };
  shipped.forEach((order) => addProductSales(order.productId, Number(order.unitPrice || 0) * Number(order.shippedQty || order.quantity || 0), order.productName));
  current.global.exportResults
    .filter((row) => Number(row.year) === income.year && Number(row.month) === income.month)
    .forEach((row) => addProductSales(row.productId, Number(row.salesKrw || 0)));
  const { cogs, fixedExpenses, operatingProfit } = income;
  const collectedCash = receivables.reduce((sum, row) => sum + Number(row.collected || 0), 0);
  const overdueAmount = receivables.filter((row) => row.status === 'OVERDUE').reduce((sum, row) => sum + Number(row.remaining || 0), 0);
  const inventoryMonths = cogs > 0
    ? Number((summary.inventoryAmount / cogs).toFixed(2))
    : summary.inventoryAmount > 0 ? null : 0;
  const cashRunwayMonths = Number((Number(current.company.cashKrw || 0) / Math.max(1, fixedExpenses)).toFixed(2));
  const receivableRatio = summary.assets ? Number(((summary.receivableAmount / summary.assets) * 100).toFixed(1)) : 0;
  const vatRows = vatScheduleRows(current);
  const overdueVatAmount = vatRows.filter((row) => row.status === 'OVERDUE').reduce((sum, row) => sum + Number(row.remainingAmount || 0), 0);
  const currentInventoryWriteDownNet = current.inventoryWriteDowns
    .filter((row) => Number(row.year || 0) === Number(current.company.year || 0))
    .reduce((sum, row) => sum + Number(row.netEffectAmount || 0), 0);
  const totalInventoryUnits = inventoryRows(current)
    .reduce((sum, row) => sum + Math.max(0, Number(row.onHand || 0)), 0);
  const inventoryOverstock = totalInventoryUnits >= 2400;
  const fxExposure = Number(global.unhedgedTradePlanCount || 0) >= 2;
  const recommendations = [];

  if (income.operatingExpenseCoverage === 'recorded-only') recommendations.push('이전 저장 자료에는 운영비 기록이 부족해, 이번 달 손익에 기록이 남은 지급비용만 반영합니다.');
  if (income.financialIncomeCoverage === 'recorded-only') recommendations.push('이전 환헤지 정산에 날짜 기록이 없어, 금융손익은 정산 월이 확인되는 기록만 반영합니다.');
  if (operatingProfit < 0) recommendations.push('영업손실 상태입니다. 고정비 또는 저마진 상품 비중을 먼저 점검하세요.');
  if (receivableRatio >= 25) recommendations.push('매출채권 비중이 높습니다. 결제일이 지난 채권은 회수하고, 아직 기한이 남은 대금은 현금 계획에 반영하세요.');
  if (overdueAmount > 0) recommendations.push('연체 채권이 있습니다. 신용한도와 신규 주문 승인 기준을 보수적으로 두세요.');
  if (inventoryMonths === null) recommendations.push('이번 달 출고가 없어 재고 회전 월수를 계산할 수 없습니다. 주문 출고나 수출 정산 후 확인하세요.');
  else if (inventoryMonths >= 2) recommendations.push('재고 회전이 느립니다. 캠페인이나 출고 주문으로 재고를 줄일 필요가 있습니다.');
  if (summary.vatPayableAmount > 0) recommendations.push('부가세 미납 잔액이 있습니다. 결산 전 VAT 예정표를 확인하고 납부를 반영하세요.');
  if (overdueVatAmount > 0) recommendations.push('기한이 지난 부가세가 있습니다. 현금 유출 계획을 조정하세요.');
  if (currentInventoryWriteDownNet > 0) recommendations.push('재고 손상 순액이 누적되고 있습니다. 저회전 상품 입고와 캠페인을 재점검하세요.');
  if (cashRunwayMonths < 6) recommendations.push('현금 런웨이가 짧습니다. 생산 입고보다 채권 회수와 흑자 주문을 우선하세요.');
  if (!current.ledgerSnapshots.length) recommendations.push('장부 스냅샷이 없습니다. 주요 액션 전후로 스냅샷을 남기면 복원 실험이 가능합니다.');
  if (global.activeExports || global.activeImports) recommendations.push('활성 수출입 계획이 있습니다. 글로벌 정산으로 해외 매출과 수입 재고를 원장에 반영하세요.');
  if (fxExposure) recommendations.push('미헤지 수출입 계획이 2건 이상입니다. 정산 전에 환헤지 계약으로 노출을 줄이세요.');
  if (inventoryOverstock) recommendations.push('총 재고가 과잉 기준을 넘었습니다. 추가 입고보다 출고와 캠페인을 우선하세요.');
  if (global.openForeignReceivableKrw > summary.assets * 0.18) recommendations.push('외화채권 비중이 큽니다. 환헤지 또는 외화채권 회수를 먼저 처리하는 편이 좋습니다.');
  if (capital.disclosureRisk >= 35) recommendations.push('공시위험이 높습니다. 자본시장 월마감 전 공시 대응을 실행하세요.');
  if (!recommendations.length) recommendations.push('재무 구조가 안정권입니다. 주문 확대나 캠페인 테스트를 진행해도 됩니다.');

  return {
    income: {
      ...income,
      grossMarginPct: income.sales ? Number(((income.grossProfit / income.sales) * 100).toFixed(1)) : 0,
    },
    cashFlow: {
      cash: Number(current.company.cashKrw || 0),
      openingCashKrw: current.cashFlowPeriod.openingCashKrw,
      periodNetCashflow: Number(current.company.cashKrw || 0) - current.cashFlowPeriod.openingCashKrw,
      cashflowCoverage: current.cashFlowPeriod.coverage,
      collectedCash,
      receivableAmount: summary.receivableAmount,
      overdueAmount,
      cashRunwayMonths,
    },
    balance: {
      assets: summary.assets,
      liabilities: summary.liabilities,
      equity: summary.equity,
      inventoryAmount: summary.inventoryAmount,
      inventoryMonths,
      receivableRatio,
      vatPayableAmount: summary.vatPayableAmount,
      inventoryWriteDownBalance: summary.inventoryWriteDownBalance,
      currentInventoryWriteDownNet,
    },
    productRows: topRowsFromMap(productSales, formatMoney).slice(0, 5),
    categoryRows: topRowsFromMap(categorySales, formatMoney),
    characterRows: topRowsFromMap(characterSales, formatMoney).slice(0, 5),
    riskRows: [
      {
        action: cashRunwayMonths < 4 ? 'company-liquidity-risk' : 'company-liquidity-recovery',
        label: '현금 런웨이',
        tone: cashRunwayMonths < 4 ? 'warning' : 'safe',
        value: `${cashRunwayMonths}개월`,
      },
      {
        action: receivableRatio >= 25 ? 'company-receivable-risk' : 'company-receivable-recovery',
        label: '매출채권 비중',
        tone: receivableRatio >= 25 ? 'warning' : 'safe',
        value: `${receivableRatio}%`,
      },
      {
        action: overdueAmount > 0 ? 'company-receivable-risk' : 'company-receivable-recovery',
        label: '연체 채권',
        tone: overdueAmount > 0 ? 'warning' : 'safe',
        value: formatMoney(overdueAmount),
      },
      {
        action: inventoryOverstock ? 'company-inventory-risk' : 'company-inventory-recovery',
        label: '총 재고',
        tone: inventoryOverstock ? 'warning' : 'safe',
        value: `${totalInventoryUnits.toLocaleString('ko-KR')}개`,
      },
      {
        action: inventoryMonths === null || inventoryMonths >= 2 ? 'company-inventory-risk' : 'company-inventory-recovery',
        label: '재고 회전 월수',
        tone: inventoryMonths === null || inventoryMonths >= 2 ? 'warning' : 'safe',
        value: inventoryMonths === null ? '집계 전 · 출고 없음' : `${inventoryMonths}개월`,
      },
      {
        action: 'tax',
        label: 'VAT 미납',
        tone: summary.vatPayableAmount > 0 ? 'warning' : 'safe',
        value: formatMoney(summary.vatPayableAmount),
      },
      {
        action: summary.inventoryWriteDownBalance > 0 ? 'inventory-write-down' : 'valuation',
        label: '재고 손상잔액',
        tone: summary.inventoryWriteDownBalance > 0 ? 'warning' : 'safe',
        value: formatMoney(summary.inventoryWriteDownBalance),
      },
      {
        action: fxExposure ? 'company-fx-risk' : 'company-fx-recovery',
        label: '미헤지 수출입',
        tone: fxExposure ? 'warning' : 'safe',
        value: `${global.unhedgedTradePlanCount}건`,
      },
      {
        action: 'collection',
        label: '외화채권',
        tone: global.openForeignReceivableKrw > 0 ? 'warning' : 'safe',
        value: formatMoney(global.openForeignReceivableKrw),
      },
      {
        action: capital.disclosureRisk >= 35 ? 'company-risk' : 'company-recovery',
        label: '공시위험',
        tone: capital.disclosureRisk >= 35 ? 'warning' : 'safe',
        value: `${capital.disclosureRisk}/100`,
      },
      {
        action: 'snapshot',
        label: '장부 스냅샷',
        tone: current.ledgerSnapshots.length ? 'safe' : 'warning',
        value: `${current.ledgerSnapshots.length}개`,
      },
    ],
    global,
    capital,
    recommendations,
  };
}

export function reportHistoryTrend(state) {
  const current = normalizeState(state);
  const management = managementReport(current);
  const settlementRows = [...current.settlements]
    .sort((a, b) => Number(a.year || 0) - Number(b.year || 0) || Number(a.month || 0) - Number(b.month || 0))
    .map((settlement) => ({
      id: `${settlement.year}-${String(settlement.month).padStart(2, '0')}`,
      year: Number(settlement.year || 0),
      month: Number(settlement.month || 0),
      period: `${settlement.year}-${String(settlement.month).padStart(2, '0')}`,
      sales: Number(settlement.totalSales || 0),
      cost: Number(settlement.totalCost || 0),
      operatingProfit: Number(settlement.operatingProfit || 0),
      netProfit: Number(settlement.netProfit || 0),
      netCashflow: Number(settlement.netCashflow || 0),
      cashflowCoverage: settlement.cashflowCoverage || 'legacy',
      source: 'settlement',
    }));
  const latestSettlement = settlementRows[settlementRows.length - 1] || null;
  const livePeriod = `${current.company.year}-${String(current.company.month).padStart(2, '0')}`;
  const liveRow = {
    id: `live-${livePeriod}`,
    year: Number(current.company.year || 0),
    month: Number(current.company.month || 0),
    period: livePeriod,
    sales: Number(management.income.sales || 0),
    cost: Number(management.income.totalCost || 0),
    operatingProfit: Number(management.income.operatingProfit || 0),
    netProfit: Number(management.income.netProfit || 0),
    netCashflow: management.cashFlow.periodNetCashflow,
    cashflowCoverage: management.cashFlow.cashflowCoverage,
    source: 'live',
  };
  const hasLiveSettlement = latestSettlement
    && latestSettlement.year === liveRow.year
    && latestSettlement.month === liveRow.month;
  const baseRows = hasLiveSettlement ? settlementRows : [...settlementRows, liveRow];
  const rows = baseRows.map((row, index) => {
    const previous = baseRows[index - 1] || null;
    const salesDelta = previous ? row.sales - previous.sales : 0;
    const profitDelta = previous ? row.operatingProfit - previous.operatingProfit : 0;
    const cashflowComparable = previous?.cashflowCoverage === 'full-period'
      && row.cashflowCoverage === 'full-period';
    const cashflowDelta = previous
      ? cashflowComparable ? row.netCashflow - previous.netCashflow : null
      : 0;
    return {
      ...row,
      salesDelta,
      profitDelta,
      cashflowDelta,
      cashflowComparable,
      marginPct: row.sales ? Number(((row.operatingProfit / row.sales) * 100).toFixed(1)) : 0,
      trend: profitDelta > 0 ? '개선' : profitDelta < 0 ? '악화' : '유지',
    };
  });
  const latest = rows[rows.length - 1] || liveRow;
  const previous = rows[rows.length - 2] || null;
  const snapshotRows = current.ledgerSnapshots.slice(0, 6).map((snapshot) => ({
    id: snapshot.id,
    label: snapshot.label,
    createdAt: snapshot.createdAt,
    rowCount: snapshot.rowCount,
    checksum: snapshot.checksum,
  }));
  const bookmarkRows = current.reportBookmarks.slice(0, 6).map((bookmark) => ({
    id: bookmark.id,
    label: bookmark.label,
    note: bookmark.note,
    score: Number(bookmark.score || 0),
    ...(typeof bookmark.scoreVersion === 'string' ? { scoreVersion: bookmark.scoreVersion } : {}),
    assets: Number(bookmark.assets || 0),
    receivableAmount: Number(bookmark.receivableAmount || 0),
    favorite: Boolean(bookmark.favorite),
  }));
  const exportRows = current.exportHistory.slice(0, 6).map((item) => ({
    id: item.id,
    exportType: item.exportType,
    exportNote: item.exportNote,
    checksum: item.checksum,
    itemCount: item.itemCount,
  }));
  const positiveProfitMonths = rows.filter((row) => row.operatingProfit >= 0).length;
  const archiveScore = Math.max(0, Math.min(100, Math.round(
    rows.length * 12
    + current.reportBookmarks.length * 6
    + current.exportHistory.length * 5
    + current.ledgerSnapshots.length * 5
    + positiveProfitMonths * 4
    + (latest?.operatingProfit > 0 ? 8 : 0)
  )));
  const recommendations = [];
  if (rows.length < 3) recommendations.push('월말 결산을 3개월 이상 쌓으면 매출/이익 추세 판단이 훨씬 안정됩니다.');
  if (!current.reportBookmarks.length) recommendations.push('중요한 결산 시점은 리포트 북마크로 남겨 두면 장기 비교가 쉬워집니다.');
  if (!current.exportHistory.length) recommendations.push('진행 보고서 내보내기를 실행하면 저장형 리포트 이력이 누적됩니다.');
  if (!current.ledgerSnapshots.length) recommendations.push('스냅샷이 없으면 복원 비교 기준이 약합니다. 큰 액션 전후로 스냅샷을 남기세요.');
  if (previous && latest.operatingProfit < previous.operatingProfit) recommendations.push('최근 영업이익이 전월보다 악화되었습니다. 고정비와 미수 채권 회수를 먼저 점검하세요.');
  if (!recommendations.length) recommendations.push('리포트 이력은 안정적으로 쌓이고 있습니다. 다음 결산 전 글로벌/자본시장 이벤트를 추가해 장기 변동성을 확인하세요.');
  return {
    rows: rows.slice(-8).reverse(),
    latest,
    previous,
    archiveScore,
    positiveProfitMonths,
    snapshotRows,
    bookmarkRows,
    exportRows,
    recommendations,
  };
}

export function scoreState(state) {
  const current = normalizeState(state);
  const report = reportSummary(current);
  const management = managementReport(current);
  const latest = report.latestSettlement;
  return Math.max(0, Math.round(
    Number(current.company.reputation || 0) * 18
    + Number(current.company.fanBase || 0) / 300
    + management.global.exportProfitKrw / 350000
    + report.shippedOrders * 120
    + (latest ? Number(latest.netProfit || 0) / 250000 : 0)
    - report.openReceivables * 80
    - Number(report.vatPayableAmount || 0) / 900000
    - Number(report.inventoryWriteDownBalance || 0) / 500000
  ));
}

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function summaryForState(state) {
  const current = normalizeState(state);
  const report = reportSummary(current);
  const trend = reportHistoryTrend(current);
  return {
    year: current.company.year,
    month: current.company.month,
    cashKrw: current.company.cashKrw,
    assets: report.assets,
    receivables: report.receivableAmount,
    foreignReceivables: report.foreignReceivableAmount,
    inventory: report.inventoryAmount,
    vatPayable: report.vatPayableAmount,
    inventoryWriteDownBalance: report.inventoryWriteDownBalance,
    vatPayments: current.vatPayments.length,
    inventoryValuations: current.inventoryValuations.length,
    snapshots: current.ledgerSnapshots.length,
    bookmarks: current.reportBookmarks.length,
    exports: current.exportHistory.length,
    reportArchiveScore: trend.archiveScore,
    reportPeriods: trend.rows.length,
    globalExports: current.global.exportResults.length,
    globalImports: current.global.importResults.length,
    investorTrust: current.capitalMarket.investorTrust,
    disclosureRisk: current.capitalMarket.disclosureRisk,
    score: scoreState(current),
    scoreVersion: COMPANY_SCORE_VERSION,
  };
}

export function formatMoney(value) {
  return `${Math.round(Number(value || 0)).toLocaleString('ko-KR')}원`;
}

function createOrderSeed(id, partnerId, productId, quantity, status, shippedQty) {
  const product = getProduct(productId);
  return {
    id: `SO-2026-${String(id).padStart(4, '0')}`,
    no: `SO-2026-${String(id).padStart(4, '0')}`,
    partnerId,
    productId,
    quantity,
    shippedQty,
    unitPrice: product?.unitPrice || 0,
    unitCost: product?.unitCost || 0,
    status,
    year: 2026,
    month: 2,
  };
}

function createReceivableSeed(id, partnerId, amount, collected, status) {
  return {
    id: `AR-2026-${String(id).padStart(4, '0')}`,
    partnerId,
    orderId: `SO-2026-${String(id).padStart(4, '0')}`,
    amount,
    collected,
    status,
    year: 2026,
    month: 2,
  };
}

function getPartner(id) {
  return PARTNERS.find((partner) => partner.id === id) || null;
}

function getProduct(id) {
  return PRODUCTS.find((product) => product.id === id) || null;
}

function getMarket(id) {
  return GLOBAL_MARKETS.find((market) => market.id === id) || null;
}

function estimateInventoryNrvRate(row, state) {
  const product = getProduct(row.id || row.productId);
  const hype = Number(product?.hype || row.hype || 50);
  const onHand = Number(row.onHand || 0);
  const reserved = Number(row.reserved || 0);
  const turnoverPressure = onHand > Math.max(120, reserved * 4) ? 0.1 : onHand < reserved + 40 ? -0.04 : 0;
  const hypeDiscount = hype < 35 ? 0.12 : hype < 50 ? 0.06 : hype >= 70 ? -0.05 : 0;
  const reputationLift = Number(state.company?.reputation || 50) >= 68 ? -0.03 : 0;
  return Math.max(0.62, Math.min(1.08, 1 - turnoverPressure - hypeDiscount - reputationLift));
}

function priorInventoryWriteDownBalance(state, productId, year, month) {
  return normalizeState(state).inventoryWriteDowns
    .filter((row) => row.productId === productId)
    .filter((row) => Number(row.year || 0) < year || (Number(row.year || 0) === year && Number(row.month || 0) < month))
    .reduce((sum, row) => sum + Number(row.writeDownAmount || 0) - Number(row.reversalAmount || 0), 0);
}

function outstandingByPartner(state, partnerId) {
  return receivableRows(state)
    .filter((row) => row.partnerId === partnerId)
    .reduce((sum, row) => sum + row.remaining, 0);
}

function advanceMonth(year, month) {
  if (month >= 12) return { year: year + 1, month: 1 };
  return { year, month: month + 1 };
}

function shippedOrderPeriod(state, order) {
  if (isValidPeriod(order.shippedYear, order.shippedMonth)) {
    return { year: Number(order.shippedYear), month: Number(order.shippedMonth) };
  }
  // Before shipment dates were stored on orders, the linked invoice already
  // recorded the real shipment month. Keep order-month fallback for old seeds
  // or imported rows with no linked invoice; never rewrite their history.
  const invoice = order.id && state.receivables.find((row) => row.orderId === order.id && isValidPeriod(row.year, row.month));
  const period = invoice || order;
  return { year: Number(period.year), month: Number(period.month) };
}

function isShippedOrderInPeriod(state, order, year, month) {
  if (order.status !== 'SHIPPED' && order.status !== 'COMPLETED') return false;
  const period = shippedOrderPeriod(state, order);
  return period.year === year && period.month === month;
}

function isValidPeriod(year, month) {
  return Number.isInteger(Number(year)) && Number(year) > 0
    && Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12;
}

function capitalMarketClosingForPeriod(state) {
  return state.capitalMarket.stockHistory.find((row) => Number(row?.year) === Number(state.company.year)
    && Number(row?.month) === Number(state.company.month)) || null;
}

function periodIncomeSummary(state) {
  const year = Number(state.company.year);
  const month = Number(state.company.month);
  const monthOrders = state.orders.filter((order) => isShippedOrderInPeriod(state, order, year, month));
  const monthExports = state.global.exportResults.filter((row) => Number(row.year) === year && Number(row.month) === month);
  const localSales = monthOrders.reduce((sum, order) => sum + Number(order.unitPrice || 0) * Number(order.shippedQty || order.quantity || 0), 0);
  const localCogs = monthOrders.reduce((sum, order) => sum + Number(order.unitCost || 0) * Number(order.shippedQty || order.quantity || 0), 0);
  const exportSalesKrw = monthExports.reduce((sum, row) => sum + Number(row.salesKrw || 0), 0);
  const exportCostKrw = monthExports.reduce((sum, row) => sum + Number(row.exportCostKrw || 0), 0);
  const fixedExpenses = FIXED_EXPENSES.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const inventoryWriteDownNet = state.inventoryWriteDowns
    .filter((row) => Number(row.year) === year && Number(row.month) === month)
    .reduce((sum, row) => sum + Number(row.netEffectAmount || 0), 0);
  const sales = localSales + exportSalesKrw;
  const cogs = localCogs + exportCostKrw;
  const grossProfit = sales - cogs;
  const marketingExpenses = state.operatingExpensePeriod.marketingKrw;
  const disclosureExpenses = state.operatingExpensePeriod.disclosureKrw;
  const paidOperatingExpenses = marketingExpenses + disclosureExpenses;
  const operatingProfit = grossProfit - fixedExpenses - paidOperatingExpenses - inventoryWriteDownNet;
  const inPeriod = (row, yearKey, monthKey) => Number(row[yearKey]) === year && Number(row[monthKey]) === month;
  const hedgePremiumExpensesKrw = state.global.hedgeContracts.filter((row) => inPeriod(row, 'year', 'month'))
    .reduce((sum, row) => sum + Math.max(0, Number(row.premiumKrw || 0)), 0);
  let hedgeSettlementKrw = 0;
  for (const contract of state.global.hedgeContracts) {
    if (Array.isArray(contract.allocations) && contract.allocations.length) {
      hedgeSettlementKrw += contract.allocations.filter((row) => row.status === 'SETTLED' && inPeriod(row, 'settlementYear', 'settlementMonth'))
        .reduce((sum, row) => sum + Number(row.settlementKrw || 0), 0);
    } else if (contract.status === 'SETTLED' && inPeriod(contract, 'settlementYear', 'settlementMonth')) {
      hedgeSettlementKrw += Number(contract.settlementKrw || 0);
    }
  }
  const fxGainLossKrw = monthExports.reduce((sum, row) => sum + Number(row.fxGainLossKrw || 0), 0)
    + state.global.foreignReceivables.filter((row) => inPeriod(row, 'collectedYear', 'collectedMonth'))
      .reduce((sum, row) => sum + Number(row.collectionFxGainLossKrw || 0), 0);
  const financialResultKrw = fxGainLossKrw + hedgeSettlementKrw - hedgePremiumExpensesKrw;
  const profitBeforeTax = operatingProfit + financialResultKrw;
  const financialIncomeCoverage = state.global.hedgeContracts.some((row) => row.status === 'SETTLED'
    && Number(row.settlementKrw || 0) !== 0 && (!row.settlementYear || !row.settlementMonth)) ? 'recorded-only' : 'full-period';
  const tax = profitBeforeTax > 0 ? Math.round(profitBeforeTax * 0.22) : 0;
  return {
    year, month, localSales, localCogs, exportSalesKrw, exportCostKrw,
    sales, cogs, grossProfit, fixedExpenses, totalCost: cogs + fixedExpenses + paidOperatingExpenses,
    marketingExpenses, disclosureExpenses, paidOperatingExpenses,
    operatingExpenseCoverage: state.operatingExpensePeriod.coverage,
    inventoryWriteDownNet, operatingProfit, fxGainLossKrw, hedgePremiumExpensesKrw, hedgeSettlementKrw,
    financialResultKrw, financialIncomeCoverage, profitBeforeTax, tax, netProfit: profitBeforeTax - tax,
  };
}

function validOperatingExpenseSnapshot(snapshot) {
  if (!Object.hasOwn(snapshot, 'operatingExpenseChecksum')) return true;
  return typeof snapshot.operatingExpenseChecksum === 'string'
    && snapshot.operatingExpenseChecksum === simpleChecksum(JSON.stringify(snapshot.payload?.operatingExpensePeriod ?? null));
}

function debtSnapshotPayload(capitalMarket) {
  return {
    debtKrw: capitalMarket?.debtKrw ?? 0,
    debtRepayments: capitalMarket?.debtRepayments ?? [],
    nextDebtRepaymentNo: capitalMarket?.nextDebtRepaymentNo ?? 1,
  };
}

function validDebtSnapshot(snapshot) {
  if (!Object.hasOwn(snapshot, 'debtStateChecksum')) {
    const capital = snapshot.payload?.capitalMarket || {};
    return !Object.hasOwn(capital, 'debtRepayments') && !Object.hasOwn(capital, 'nextDebtRepaymentNo');
  }
  return typeof snapshot.debtStateChecksum === 'string'
    && snapshot.debtStateChecksum === simpleChecksum(JSON.stringify(debtSnapshotPayload(snapshot.payload?.capitalMarket)));
}

function snapshotPayload(state) {
  return {
    company: { ...state.company },
    cashFlowPeriod: { ...state.cashFlowPeriod },
    operatingExpensePeriod: { ...state.operatingExpensePeriod },
    inventory: JSON.parse(JSON.stringify(state.inventory)),
    orders: JSON.parse(JSON.stringify(state.orders)),
    receivables: JSON.parse(JSON.stringify(state.receivables)),
    vatPayments: JSON.parse(JSON.stringify(state.vatPayments || [])),
    inventoryValuations: JSON.parse(JSON.stringify(state.inventoryValuations || [])),
    inventoryWriteDowns: JSON.parse(JSON.stringify(state.inventoryWriteDowns || [])),
    settlements: JSON.parse(JSON.stringify(state.settlements)),
    global: JSON.parse(JSON.stringify(state.global)),
    capitalMarket: JSON.parse(JSON.stringify(state.capitalMarket)),
    nextOrderNo: state.nextOrderNo,
    nextReceivableNo: state.nextReceivableNo,
  };
}

function ledgerComparableSummary(payload) {
  const inventoryEntries = Object.values(payload.inventory || {});
  const receivableEntries = Object.values(payload.receivables || {});
  const orderEntries = Object.values(payload.orders || {});
  const vatPaymentEntries = Object.values(payload.vatPayments || {});
  const inventoryWriteDownEntries = Object.values(payload.inventoryWriteDowns || {});
  const company = payload.company || {};
  const global = normalizeGlobalState(payload.global, createNewState().global);
  const capitalMarket = normalizeCapitalMarketState(payload.capitalMarket, createNewState().capitalMarket);
  const foreignReceivableAmount = global.foreignReceivables.reduce((sum, row) => sum + Math.max(0, Number(row.amountKrw || 0) - Number(row.collectedKrw || 0)), 0);
  const marketCapKrw = Number(capitalMarket.sharePrice || 0) * Number(capitalMarket.sharesOutstanding || 0);
  return {
    period: `${company.year || '-'}-${String(company.month || 0).padStart(2, '0')}`,
    cashKrw: Number(company.cashKrw || 0),
    debtKrw: capitalMarket.debtKrw,
    debtRepaymentCount: capitalMarket.debtRepayments.length,
    inventoryAmount: inventoryEntries.reduce((sum, row) => sum + Number(row.onHand || 0) * Number(row.avgCost || 0), 0),
    receivableAmount: receivableEntries.reduce((sum, row) => sum + Math.max(0, Number(row.amount || 0) - Number(row.collected || 0)), 0),
    foreignReceivableAmount,
    marketCapKrw,
    orderCount: orderEntries.length,
    shippedOrders: orderEntries.filter((row) => row.status === 'SHIPPED' || row.status === 'COMPLETED').length,
    openReceivables: receivableEntries.filter((row) => Math.max(0, Number(row.amount || 0) - Number(row.collected || 0)) > 0).length,
    exportResultCount: global.exportResults.length,
    importResultCount: global.importResults.length,
    settlementCount: Array.isArray(payload.settlements) ? payload.settlements.length : 0,
    vatPaymentCount: vatPaymentEntries.length,
    inventoryWriteDownAmount: inventoryWriteDownEntries.reduce((sum, row) => sum + Number(row.netEffectAmount || 0), 0),
    reputation: Number(company.reputation || 0),
    fanBase: Number(company.fanBase || 0),
    investorTrust: Number(capitalMarket.investorTrust || 0),
    disclosureRisk: Number(capitalMarket.disclosureRisk || 0),
  };
}

function resolveRestoreTables(restoreMode, tablesText = '') {
  if (restoreMode !== 'SELECTED_TABLES') return { tables: LEDGER_RESTORE_TABLES, warnings: [], blocked: false, message: '' };
  const requested = String(tablesText || '')
    .split(/[,\n]/)
    .map((value) => value.trim())
    .filter(Boolean);
  if (!requested.length) {
    return {
      tables: [],
      warnings: ['선택 테이블 복원은 최소 1개 이상의 테이블명을 입력해야 합니다.'],
      blocked: true,
      message: '선택된 복원 테이블이 없습니다.',
    };
  }
  const tableByName = new Map(LEDGER_RESTORE_TABLES.map((table) => [table.tableName, table]));
  const missing = requested.filter((name) => !tableByName.has(name));
  const tables = requested.map((name) => tableByName.get(name)).filter(Boolean);
  return {
    tables,
    warnings: missing.length ? [`스냅샷 복원 대상이 아닌 테이블: ${missing.join(', ')}`] : [],
    blocked: Boolean(missing.length),
    message: missing.length ? '지원하지 않는 테이블이 포함되어 있습니다.' : '',
  };
}

function buildLedgerRestoreOrder(tables) {
  const selectedNames = tables.map((table) => table.tableName);
  const selected = new Set(selectedNames);
  const availableTables = new Set(LEDGER_RESTORE_TABLES.map((table) => table.tableName));
  const parentDependencies = new Map();
  const missingDependencies = [];

  selectedNames.forEach((tableName) => {
    const parents = (LEDGER_TABLE_PARENT_DEPENDENCIES[tableName] || []).filter((parent) => availableTables.has(parent));
    const selectedParents = parents.filter((parent) => selected.has(parent));
    const missing = parents.filter((parent) => !selected.has(parent));
    parentDependencies.set(tableName, selectedParents);
    if (missing.length) missingDependencies.push({ tableName, missing });
  });

  const insertOrder = [];
  const visiting = new Set();
  const visited = new Set();
  let cycleDetected = false;

  const visit = (tableName) => {
    if (visited.has(tableName)) return;
    if (visiting.has(tableName)) {
      cycleDetected = true;
      return;
    }
    visiting.add(tableName);
    (parentDependencies.get(tableName) || []).forEach(visit);
    visiting.delete(tableName);
    visited.add(tableName);
    if (!insertOrder.includes(tableName)) insertOrder.push(tableName);
  };

  selectedNames.forEach(visit);

  const stableInsertOrder = cycleDetected ? selectedNames : insertOrder;
  return {
    insertOrder: stableInsertOrder,
    deleteOrder: [...stableInsertOrder].reverse(),
    cycleDetected,
    missingDependencies,
  };
}

function getPathValue(source, path) {
  return String(path || '').split('.').reduce((current, key) => (current == null ? undefined : current[key]), source);
}

function setPathValue(source, path, value) {
  const keys = String(path || '').split('.').filter(Boolean);
  if (!keys.length) return source;
  const next = { ...source };
  let cursor = next;
  keys.forEach((key, index) => {
    if (index === keys.length - 1) {
      cursor[key] = value;
      return;
    }
    cursor[key] = { ...(cursor[key] || {}) };
    cursor = cursor[key];
  });
  return next;
}

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function tableRows(payload, table) {
  const value = getPathValue(payload, table.key);
  if (table.kind === 'object') return value && typeof value === 'object' ? [{ _pk: table.tableName, ...value }] : [];
  if (table.kind === 'objectMap') {
    return Object.entries(value || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, row]) => ({ _pk: key, ...(row || {}) }));
  }
  if (Array.isArray(value)) return value.map((row, index) => ({ _pk: row?.id || row?.no || row?.yearMonth || String(index), ...(row || {}) }));
  return [];
}

function rowKey(row) {
  return String(row?._pk || row?.id || row?.no || JSON.stringify(row));
}

function rowChecksum(row) {
  return simpleChecksum(JSON.stringify(row));
}

function tableChecksum(payload, table) {
  const rows = tableRows(payload, table);
  return simpleChecksum(rows.map((row) => `${rowKey(row)}:${rowChecksum(row)}`).join('\n'));
}

function ledgerManifestChecksum(payload, tables = LEDGER_RESTORE_TABLES) {
  return simpleChecksum(tables.map((table) => `${table.tableName}:${tableRows(payload, table).length}:${tableChecksum(payload, table)}`).join('\n'));
}

function tableDiffFor(snapshotPayloadValue, currentPayloadValue, table) {
  const snapshotRows = tableRows(snapshotPayloadValue, table);
  const currentRows = tableRows(currentPayloadValue, table);
  const currentByKey = new Map(currentRows.map((row) => [rowKey(row), rowChecksum(row)]));
  const snapshotByKey = new Map(snapshotRows.map((row) => [rowKey(row), rowChecksum(row)]));
  let missingInCurrentCount = 0;
  let changedRowCount = 0;
  snapshotByKey.forEach((checksum, key) => {
    if (!currentByKey.has(key)) {
      missingInCurrentCount += 1;
      return;
    }
    if (currentByKey.get(key) !== checksum) changedRowCount += 1;
  });
  let extraInCurrentCount = 0;
  currentByKey.forEach((_, key) => {
    if (!snapshotByKey.has(key)) extraInCurrentCount += 1;
  });
  const diffStatus = missingInCurrentCount || extraInCurrentCount || changedRowCount ? 'DIFF' : 'MATCH';
  return {
    tableName: table.tableName,
    label: table.label,
    snapshotRowCount: snapshotRows.length,
    currentRowCount: currentRows.length,
    missingInCurrentCount,
    extraInCurrentCount,
    changedRowCount,
    snapshotChecksum: tableChecksum(snapshotPayloadValue, table),
    currentChecksum: tableChecksum(currentPayloadValue, table),
    diffStatus,
  };
}

function ledgerRowCount(state) {
  return currentArrayCount(state.orders)
    + currentArrayCount(state.receivables)
    + currentArrayCount(state.vatPayments)
    + currentArrayCount(state.inventoryValuations)
    + currentArrayCount(state.inventoryWriteDowns)
    + Object.keys(state.inventory || {}).length
    + currentArrayCount(state.settlements)
    + currentArrayCount(state.global?.exportPlans)
    + currentArrayCount(state.global?.importPlans)
    + currentArrayCount(state.global?.exportResults)
    + currentArrayCount(state.global?.importResults)
    + currentArrayCount(state.global?.foreignReceivables)
    + currentArrayCount(state.global?.hedgeContracts)
    + currentArrayCount(state.capitalMarket?.disclosures)
    + currentArrayCount(state.capitalMarket?.dividends)
    + currentArrayCount(state.capitalMarket?.financingPlans)
    + currentArrayCount(state.capitalMarket?.stockHistory)
    + 1;
}

function currentArrayCount(value) {
  return Array.isArray(value) ? value.length : 0;
}

function normalizeGlobalState(value, fallback) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    ...fallback,
    ...source,
    // These are financial source rows, not display logs. Truncation silently
    // erased pending work, income and outstanding receivables after 12-18 rows.
    exportPlans: Array.isArray(source.exportPlans) ? [...source.exportPlans] : fallback.exportPlans,
    importPlans: Array.isArray(source.importPlans) ? [...source.importPlans] : fallback.importPlans,
    exportResults: Array.isArray(source.exportResults) ? [...source.exportResults] : fallback.exportResults,
    importResults: Array.isArray(source.importResults) ? [...source.importResults] : fallback.importResults,
    foreignReceivables: Array.isArray(source.foreignReceivables) ? [...source.foreignReceivables] : fallback.foreignReceivables,
    hedgeContracts: Array.isArray(source.hedgeContracts) ? [...source.hedgeContracts] : fallback.hedgeContracts,
    exchangeRateLog: Array.isArray(source.exchangeRateLog) ? source.exchangeRateLog.slice(0, 24) : fallback.exchangeRateLog,
    nextExportNo: Number(source.nextExportNo || fallback.nextExportNo || 1),
    nextImportNo: Number(source.nextImportNo || fallback.nextImportNo || 1),
    nextForeignArNo: Number(source.nextForeignArNo || fallback.nextForeignArNo || 1),
    nextHedgeNo: Number(source.nextHedgeNo || fallback.nextHedgeNo || 1),
  };
}

function normalizeDebtState(value, fallback = {}) {
  const source = value && typeof value === 'object' ? value : {};
  const debtRepayments = Array.isArray(source.debtRepayments)
    ? source.debtRepayments.map((row) => ({ ...row })) : [];
  const lastReceiptNo = debtRepayments.reduce((highest, row) => {
    const parsed = Number(String(row.id || '').match(/^DEBT-\d+-(\d+)$/)?.[1] || 0);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? Math.max(highest, parsed) : highest;
  }, 0);
  const savedNext = Number(source.nextDebtRepaymentNo);
  return {
    debtKrw: Math.max(0, Math.round(Number(source.debtKrw ?? fallback.debtKrw ?? 0))),
    debtRepayments,
    nextDebtRepaymentNo: Math.max(lastReceiptNo + 1, Number.isSafeInteger(savedNext) && savedNext > 0 ? savedNext : 1),
  };
}

function normalizeCapitalMarketState(value, fallback) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    ...fallback,
    ...source,
    sharePrice: Math.max(1000, Math.round(Number(source.sharePrice || fallback.sharePrice || 1000))),
    sharesOutstanding: Math.max(1, Math.round(Number(source.sharesOutstanding || fallback.sharesOutstanding || 1))),
    investorTrust: clamp(source.investorTrust ?? fallback.investorTrust, 0, 100),
    disclosureRisk: clamp(source.disclosureRisk ?? fallback.disclosureRisk, 0, 100),
    ...normalizeDebtState(source, fallback),
    disclosures: Array.isArray(source.disclosures) ? source.disclosures.slice(0, 16) : fallback.disclosures,
    dividends: Array.isArray(source.dividends) ? source.dividends.slice(0, 12) : fallback.dividends,
    financingPlans: Array.isArray(source.financingPlans) ? source.financingPlans.slice(0, 12) : fallback.financingPlans,
    riskEvents: Array.isArray(source.riskEvents) ? source.riskEvents.slice(0, 12) : fallback.riskEvents,
    stockHistory: Array.isArray(source.stockHistory) ? source.stockHistory.slice(0, 18) : fallback.stockHistory,
    nextDisclosureNo: Number(source.nextDisclosureNo || fallback.nextDisclosureNo || 1),
    nextDividendNo: Number(source.nextDividendNo || fallback.nextDividendNo || 1),
    nextFinancingNo: Number(source.nextFinancingNo || fallback.nextFinancingNo || 1),
    nextRiskNo: Number(source.nextRiskNo || fallback.nextRiskNo || 1),
  };
}

function moneyDiffRow(label, before, after) {
  const delta = Number(after || 0) - Number(before || 0);
  return {
    label,
    before: formatMoney(before),
    after: formatMoney(after),
    deltaValue: delta,
    deltaText: `${delta >= 0 ? '+' : ''}${formatMoney(delta)}`,
  };
}

function numberDiffRow(label, before, after, suffix = '') {
  const delta = Number(after || 0) - Number(before || 0);
  const format = (value) => `${Math.round(Number(value || 0)).toLocaleString('ko-KR')}${suffix}`;
  return {
    label,
    before: format(before),
    after: format(after),
    deltaValue: delta,
    deltaText: `${delta >= 0 ? '+' : ''}${format(delta)}`,
  };
}

function textDiffRow(label, before, after) {
  return {
    label,
    before,
    after,
    deltaValue: before === after ? 0 : 1,
    deltaText: before === after ? '변동 없음' : '변경',
  };
}

function simpleChecksum(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  return Math.abs(hash).toString(16).padStart(8, '0');
}

export function newCompanyReportLogMessage(previous, current) {
  const event = current?.[ACTION_LOG_EVENT];
  return current !== previous && event && event !== previous?.[ACTION_LOG_EVENT]
    && event.message === current?.log?.[0] ? event.message : '';
}

function addLog(state, message) {
  const next = {
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 120),
  };
  Object.defineProperty(next, ACTION_LOG_EVENT, { value: Object.freeze({ message }) });
  return next;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(Number(value || 0))));
}
