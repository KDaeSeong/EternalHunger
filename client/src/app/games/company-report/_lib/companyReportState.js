import {
  PRODUCTS,
  GLOBAL_MARKETS,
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

export function unshippedOrderUnits(order) {
  if (order?.status !== 'CONFIRMED') return 0;
  const units = Number(order.quantity) - Number(order.shippedQty ?? 0);
  return Number.isSafeInteger(units) && units > 0 ? units : 0;
}

export function allocateOrderStock(inventory, orders) {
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

export function inventoryWithOrderReservations(inventory, orders) {
  const { byProduct } = allocateOrderStock(inventory, orders);
  return Object.fromEntries(Object.entries(inventory).map(([id, stock]) => {
    const reserved = byProduct.get(id) || 0;
    return [id, stock?.reserved === reserved ? stock : { ...stock, reserved }];
  }));
}

export function withOrderReservations(state) {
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

export function normalizeOperatingExpensePeriod(period, company, disclosures = []) {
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

export function monthDays(company) {
  return new Date(Date.UTC(Number(company.year), Number(company.month), 0)).getUTCDate();
}

export function businessDay(company) {
  const day = Number(company.day ?? 1);
  return Number.isFinite(day) ? Math.max(1, Math.min(monthDays(company), Math.floor(day))) : 1;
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

export function getProduct(id) {
  return PRODUCTS.find((product) => product.id === id) || null;
}

export function normalizeGlobalState(value, fallback) {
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

export function normalizeDebtState(value, fallback = {}) {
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

export function normalizeCapitalMarketState(value, fallback) {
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

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(Number(value || 0))));
}
