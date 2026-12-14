import { FIXED_EXPENSES } from '../companyReportData.js';
import { normalizeState, getProduct, clamp } from '../companyReportState.js';
import { businessDate, dateValue, formatMoney, addLog } from './calendar.js';
import {
  inventoryRows, orderRows, estimateInventoryNrvRate, priorInventoryWriteDownBalance,
} from './inventory.js';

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

export function advanceMonth(year, month) {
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

export function isShippedOrderInPeriod(state, order, year, month) {
  if (order.status !== 'SHIPPED' && order.status !== 'COMPLETED') return false;
  const period = shippedOrderPeriod(state, order);
  return period.year === year && period.month === month;
}

function isValidPeriod(year, month) {
  return Number.isInteger(Number(year)) && Number(year) > 0
    && Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12;
}

export function capitalMarketClosingForPeriod(state) {
  return state.capitalMarket.stockHistory.find((row) => Number(row?.year) === Number(state.company.year)
    && Number(row?.month) === Number(state.company.month)) || null;
}

export function periodIncomeSummary(state) {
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
