import { normalizeState, clamp } from './companyReportState.js';
import { calendarSummary, formatMoney, simpleChecksum, addLog } from './engine/calendar.js';
import { nextExchangeRateLog } from './engine/trade.js';
import { advanceMonth, periodIncomeSummary } from './engine/accounting.js';
import { reportSummary, managementReport, reportHistoryTrend, scoreState } from './engine/reports.js';
import { ledgerDiffRows } from './engine/ledger.js';

export {
  createNewState,
  normalizeState,
} from './companyReportState.js';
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
export {
  calendarSummary, advanceBusinessDayAction, receivableRows, formatMoney, newCompanyReportLogMessage,
} from './engine/calendar.js';
export {
  createExportPlanAction, createImportPlanAction, createHedgeContractAction, settleGlobalTradeAction,
  collectForeignReceivableAction, globalMarketRows, globalReceivableRows, globalTradeSummary,
} from './engine/trade.js';
export {
  createOrderAction, shipOrderAction, collectReceivableAction, inboundInventoryAction, inventoryRows,
  inventoryValuationRows, inventoryWriteDownRows, orderRows,
} from './engine/inventory.js';
export {
  closeInventoryValuationAction, payVatAction, marketingCampaignAction, vatPaymentRows, vatScheduleRows,
} from './engine/accounting.js';
export {
  createDisclosureAction, decideDividendAction, raiseCapitalAction, repayDebtAction,
  closeCapitalMarketAction, capitalMarketSummary,
} from './engine/capital.js';
export { reportSummary, managementReport, reportHistoryTrend, scoreState } from './engine/reports.js';
export {
  createLedgerSnapshotAction, restoreLatestSnapshotAction, dryRunLedgerRestoreAction,
  restoreLedgerSnapshotAction, ledgerDiffRows, ledgerRestorePlan,
} from './engine/ledger.js';

export const COMPANY_SCORE_VERSION = 'operating-performance-v1';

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
