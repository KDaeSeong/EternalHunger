import { DEFAULT_TASK_PACK, DIFFICULTY_WEIGHT, SUPPORT_ACTION_LABELS } from '../siCodingSimData.js';
import { adjustResourceDeltaForProfile, clamp } from './profile.js';

export function hintCost(task) {
  const weight = DIFFICULTY_WEIGHT[task.difficulty] || 1;
  return {
    stamina: -Math.ceil(2 * weight),
    mentality: task.difficulty === 'Hard' ? -1 : 0,
    clientTrust: 0,
    techDebt: Math.ceil(1 * weight),
  };
}

export function addResourceDelta(resources, delta) {
  return {
    stamina: clamp(Number(resources.stamina || 0) + Number(delta?.stamina || 0), 0, 100),
    mentality: clamp(Number(resources.mentality || 0) + Number(delta?.mentality || 0), 0, 100),
    clientTrust: clamp(Number(resources.clientTrust || 0) + Number(delta?.clientTrust || 0), 0, 100),
    techDebt: clamp(Number(resources.techDebt || 0) + Number(delta?.techDebt || 0), 0, 999),
  };
}

export function formatResourceDelta(delta) {
  return ['stamina', 'mentality', 'clientTrust', 'techDebt']
    .map((key) => `${resourceLabel(key)} ${Number(delta?.[key] || 0) >= 0 ? '+' : ''}${Number(delta?.[key] || 0)}`)
    .join(' · ');
}

function resourceLabel(key) {
  if (key === 'stamina') return '체력';
  if (key === 'mentality') return '멘탈';
  if (key === 'clientTrust') return '고객신뢰';
  if (key === 'techDebt') return '기술부채';
  return key;
}

export function applyHintSupport(state, task, cost) {
  const support = getTaskSupportUsage(state, task.id);
  const maxCredits = Math.max(1, task.hints?.length || 0);
  if (Number(support.hintCredits || 0) >= maxCredits) {
    return addLog(state, `${task.id}에서는 더 이상 힌트 비용을 보전할 수 없습니다.`);
  }
  const previousCredits = Number(support.hintCredits || 0);
  const revealedHints = Number(state.hintUsage[task.id] || 0);
  const shouldRefundAppliedHint = revealedHints > previousCredits;
  const nextSupport = spendCompanySupport(state.companySupport, task.id, 'hint', cost);
  const nextUsage = {
    ...getTaskSupportUsage({ companySupport: nextSupport }, task.id),
    hintCredits: previousCredits + 1,
  };
  return addLog({
    ...state,
    resources: shouldRefundAppliedHint ? applyResourceDelta(state.resources, invertResourceDelta(hintCost(task))) : state.resources,
    companySupport: setTaskSupportUsage(nextSupport, task.id, nextUsage),
  }, `${task.id} 힌트 비용 1회를 회사 지원으로 보전했습니다.${shouldRefundAppliedHint ? ' 이미 사용한 힌트 비용도 정산했습니다.' : ''}`);
}

export function applyRiskSupport(state, task, cost) {
  const outcome = state.taskOutcomes[task.id] || null;
  const oldRisk = Number(outcome?.riskOpenCount || 0);
  if (!outcome || oldRisk <= 0) {
    return addLog(state, `${task.id}에는 완충할 열린 리스크가 없습니다.`);
  }
  const oldDelta = outcome.resourceDelta || calculateResourceDelta(task, outcome.score, oldRisk, state);
  const nextRisk = Math.max(0, oldRisk - 1);
  const nextDelta = calculateResourceDelta(task, outcome.score, nextRisk, state);
  const adjustment = diffResourceDelta(nextDelta, oldDelta);
  const nextSupport = spendCompanySupport(state.companySupport, task.id, 'risk', cost);
  const support = getTaskSupportUsage({ companySupport: nextSupport }, task.id);
  const nextUsage = {
    ...support,
    riskReliefCredits: Number(support.riskReliefCredits || 0) + 1,
  };
  return addLog({
    ...state,
    resources: applyResourceDelta(state.resources, adjustment),
    companySupport: setTaskSupportUsage(nextSupport, task.id, nextUsage),
    taskOutcomes: {
      ...state.taskOutcomes,
      [task.id]: {
        ...outcome,
        riskOpenCount: nextRisk,
        resourceDelta: nextDelta,
        supportReliefCount: Number(outcome.supportReliefCount || 0) + 1,
      },
    },
  }, `${task.id} QA 지원으로 열린 리스크를 ${oldRisk}건에서 ${nextRisk}건으로 줄였습니다.`);
}

export function calculateResourceDelta(task, score, riskOpenCount, state = null) {
  const weight = DIFFICULTY_WEIGHT[task.difficulty] || 1;
  let delta;
  if (score === 100) {
    delta = {
      stamina: -Math.ceil(5 * weight),
      mentality: -Math.ceil(2 * weight),
      clientTrust: Math.ceil(6 * weight),
      techDebt: -Math.ceil(2 * weight),
    };
  } else if (score >= 75) {
    delta = {
      stamina: -Math.ceil(9 * weight),
      mentality: -Math.ceil(5 * weight),
      clientTrust: Math.max(-1, 2 - riskOpenCount),
      techDebt: Math.ceil(4 * weight + riskOpenCount),
    };
  } else {
    delta = {
      stamina: -Math.ceil(13 * weight),
      mentality: -Math.ceil(8 * weight),
      clientTrust: -Math.ceil(5 * weight + riskOpenCount),
      techDebt: Math.ceil(8 * weight + riskOpenCount * 2),
    };
  }
  return adjustResourceDeltaForProfile(delta, task, score, state?.playerProfile);
}

function invertResourceDelta(delta) {
  return Object.fromEntries(Object.entries(delta || {}).map(([key, value]) => [key, -Number(value || 0)]));
}

function diffResourceDelta(nextDelta, previousDelta) {
  const keys = new Set([...Object.keys(nextDelta || {}), ...Object.keys(previousDelta || {})]);
  return Object.fromEntries(Array.from(keys).map((key) => [key, Number(nextDelta?.[key] || 0) - Number(previousDelta?.[key] || 0)]));
}

export function applyResourceDelta(resources, delta) {
  return {
    stamina: clamp(Number(resources.stamina || 0) + Number(delta.stamina || 0), 0, 100),
    mentality: clamp(Number(resources.mentality || 0) + Number(delta.mentality || 0), 0, 100),
    clientTrust: clamp(Number(resources.clientTrust || 0) + Number(delta.clientTrust || 0), 0, 100),
    techDebt: clamp(Number(resources.techDebt || 0) + Number(delta.techDebt || 0), 0, 999),
  };
}

export function createCompanySupportState(rewardScore = DEFAULT_TASK_PACK.rewardScore) {
  return {
    cashReserve: Math.max(24, Math.round(Number(rewardScore || DEFAULT_TASK_PACK.rewardScore || 80) * 0.4)),
    totalSpent: 0,
    usageByTask: {},
    entries: [],
  };
}

export function normalizeCompanySupport(value) {
  const base = createCompanySupportState();
  if (!value || typeof value !== 'object') return base;
  const usageByTask = value.usageByTask && typeof value.usageByTask === 'object' ? value.usageByTask : {};
  return {
    cashReserve: clamp(Number(value.cashReserve ?? base.cashReserve), 0, 999),
    totalSpent: Math.max(0, Math.round(Number(value.totalSpent || 0))),
    usageByTask: Object.fromEntries(Object.entries(usageByTask).map(([taskId, usage]) => [taskId, normalizeTaskSupportUsage(usage)])),
    entries: Array.isArray(value.entries) ? value.entries.slice(0, 12) : [],
  };
}

function normalizeTaskSupportUsage(value) {
  const src = value && typeof value === 'object' ? value : {};
  return {
    hintCredits: Math.max(0, Math.round(Number(src.hintCredits || 0))),
    riskReliefCredits: Math.max(0, Math.round(Number(src.riskReliefCredits || 0))),
    spent: Math.max(0, Math.round(Number(src.spent || 0))),
    purchases: Array.isArray(src.purchases) ? src.purchases.slice(0, 8) : [],
  };
}

export function getTaskSupportUsage(state, taskId) {
  return normalizeTaskSupportUsage(state?.companySupport?.usageByTask?.[taskId]);
}

function setTaskSupportUsage(companySupport, taskId, usage) {
  return {
    ...companySupport,
    usageByTask: {
      ...(companySupport.usageByTask || {}),
      [taskId]: normalizeTaskSupportUsage(usage),
    },
  };
}

function spendCompanySupport(companySupport, taskId, action, amount) {
  const meta = SUPPORT_ACTION_LABELS[action] || { title: action, detail: '' };
  const usage = getTaskSupportUsage({ companySupport }, taskId);
  const purchase = {
    id: `SUP-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    action,
    title: meta.title,
    amount,
    detail: meta.detail,
    createdAt: new Date().toISOString(),
  };
  const nextUsage = {
    ...usage,
    spent: Number(usage.spent || 0) + amount,
    purchases: [purchase, ...(usage.purchases || [])].slice(0, 8),
  };
  return setTaskSupportUsage({
    ...companySupport,
    cashReserve: clamp(Number(companySupport.cashReserve || 0) - amount, 0, 999),
    totalSpent: Math.max(0, Math.round(Number(companySupport.totalSpent || 0) + amount)),
    entries: [purchase, ...(companySupport.entries || [])].slice(0, 12),
  }, taskId, nextUsage);
}

export function addLog(state, message) {
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 120),
  };
}
