import { PARTNERS, GLOBAL_MARKETS } from '../companyReportData.js';
import { normalizeState, monthDays, businessDay } from '../companyReportState.js';

const WORK_UNITS_PER_EMPLOYEE_PER_DAY = 125;

// Presentation-only provenance for a freshly written action notice. It must
// not survive serialization or object spreads into a later state.
const ACTION_LOG_EVENT = Symbol('company-report-action-log');

export function businessDate(company) {
  return `${company.year}-${String(company.month).padStart(2, '0')}-${String(businessDay(company)).padStart(2, '0')}`;
}

export function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

export function addDateDays(value, days) {
  const time = dateValue(value);
  return time === null ? '' : new Date(time + days * 86400000).toISOString().slice(0, 10);
}

function productionCapacity(company) {
  const employees = Number(company.employeeCount);
  return Number.isFinite(employees) ? Math.max(0, Math.floor(employees)) * WORK_UNITS_PER_EMPLOYEE_PER_DAY : 0;
}

export function workDaysForUnits(company, units, shippingOnly = false) {
  const capacity = productionCapacity(company) * (shippingOnly ? 2 : 1);
  return capacity > 0 && Number.isFinite(units) && units > 0 ? Math.max(1, Math.ceil(units / capacity)) : Infinity;
}

export function companyAfterWork(company, days) {
  if (!Number.isSafeInteger(days) || days < 1 || days > monthDays(company) - businessDay(company)) return null;
  return { ...company, day: businessDay(company) + days };
}

export function workBlocked(state, days) {
  const required = Number.isFinite(days) ? `${days}일 필요` : '직원과 수량 확인 필요';
  return addLog(state, `이번 달 작업일이 부족해 처리할 수 없습니다. ${required} / 남은 ${monthDays(state.company) - businessDay(state.company)}일. 월말 결산 후 다음 달에 진행하세요.`);
}

export function receivablePaymentTiming(company, row) {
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

export function formatMoney(value) {
  return `${Math.round(Number(value || 0)).toLocaleString('ko-KR')}원`;
}

export function getPartner(id) {
  return PARTNERS.find((partner) => partner.id === id) || null;
}

export function getMarket(id) {
  return GLOBAL_MARKETS.find((market) => market.id === id) || null;
}

export function simpleChecksum(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  return Math.abs(hash).toString(16).padStart(8, '0');
}

export function newCompanyReportLogMessage(previous, current) {
  const event = current?.[ACTION_LOG_EVENT];
  return current !== previous && event && event !== previous?.[ACTION_LOG_EVENT]
    && event.message === current?.log?.[0] ? event.message : '';
}

export function addLog(state, message) {
  const next = {
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 120),
  };
  Object.defineProperty(next, ACTION_LOG_EVENT, { value: Object.freeze({ message }) });
  return next;
}
