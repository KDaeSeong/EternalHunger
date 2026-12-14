import { PRODUCTS } from '../companyReportData.js';
import {
  unshippedOrderUnits, allocateOrderStock, withOrderReservations, normalizeState, getProduct,
} from '../companyReportState.js';
import {
  businessDate, addDateDays, workDaysForUnits, companyAfterWork, workBlocked, receivablePaymentTiming,
  receivableRows, formatMoney, getPartner, addLog,
} from './calendar.js';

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

export function estimateInventoryNrvRate(row, state) {
  const product = getProduct(row.id || row.productId);
  const hype = Number(product?.hype || row.hype || 50);
  const onHand = Number(row.onHand || 0);
  const reserved = Number(row.reserved || 0);
  const turnoverPressure = onHand > Math.max(120, reserved * 4) ? 0.1 : onHand < reserved + 40 ? -0.04 : 0;
  const hypeDiscount = hype < 35 ? 0.12 : hype < 50 ? 0.06 : hype >= 70 ? -0.05 : 0;
  const reputationLift = Number(state.company?.reputation || 50) >= 68 ? -0.03 : 0;
  return Math.max(0.62, Math.min(1.08, 1 - turnoverPressure - hypeDiscount - reputationLift));
}

export function priorInventoryWriteDownBalance(state, productId, year, month) {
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
