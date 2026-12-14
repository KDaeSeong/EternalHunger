import { CAPITAL_DISCLOSURE_TYPES, CAPITAL_FINANCING_TYPES } from '../companyReportData.js';
import { normalizeState, businessDay, clamp } from '../companyReportState.js';
import { formatMoney, addLog } from './calendar.js';
import { capitalMarketClosingForPeriod, periodIncomeSummary } from './accounting.js';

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
