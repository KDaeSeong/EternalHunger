import { normalizeState, getProduct } from '../companyReportState.js';
import { receivableRows, formatMoney } from './calendar.js';
import { globalTradeSummary } from './trade.js';
import { inventoryRows, orderRows } from './inventory.js';
import { vatScheduleRows, isShippedOrderInPeriod, periodIncomeSummary } from './accounting.js';
import { capitalMarketSummary } from './capital.js';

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
