import { TRIBE_PROJECTS, TRIBE_JOBS, tribeFoodStock, normalizeTribeState } from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { getTechnology, getCivic, researchSystemStatus } from '../primitiveArchiveResearch.js';
import { TRIBE_WORK_POLICIES } from '../primitiveArchiveWorkPolicy.js';
import { isAnnualMode, isValidAnnualCalendar } from '../primitiveArchiveCalendar.js';
import { normalizeState, livingParty } from './state.js';
import { projectRows, formatGains } from './projects.js';
import {
  annualIrrigationActive, tribeProductionForDay, growthTargetForPopulation, tribeCapacity,
  productionPeriod, communityFoodNeed, forecastTribeFood,
} from './production.js';
import {
  tribeWorkPolicySummary, workerTransferReason, transferredTribeWorker, autoAssignTribeWorkers,
} from './workforce.js';
import { settleTribeDay } from './settlement.js';
import { prepareAnnualWorkforce } from './annual.js';
import { settlementEveningPlan } from './night.js';
import { tribeEducationSummaryFor, tribeProcessingSummaryFor } from './productionSettings.js';

export function tribeSummary(state) {
  const current = normalizeState(state);
  const jobEditBlockedReason = current.ended ? '종료된 런에서는 직업 배치를 변경할 수 없습니다.' : '';
  const tribe = normalizeTribeState(current.tribe);
  const processing = tribeProcessingSummaryFor(current, tribe);
  const education = tribeEducationSummaryFor(current, tribe);
  const assigned = Object.values(tribe.assignments).reduce((sum, count) => sum + Number(count || 0), 0);
  const unassigned = Math.max(0, tribe.population - assigned);
  const capacity = tribeCapacity(current);
  const growthTarget = growthTargetForPopulation(tribe.population);
  const selectedProject = projectRows(current).find((project) => project.selected && !project.completed);
  const researchStatus = researchSystemStatus(current);
  const nextDay = productionPeriod(current, 1);
  const { gains: nextProduction } = tribeProductionForDay(tribe.assignments, nextDay, current);
  const jobs = TRIBE_JOBS.map((job) => {
    const count = Number(tribe.assignments[job.id] || 0);
    const unlockTech = job.techId ? getTechnology(job.techId) || getCivic(job.techId) : null;
    const unlocked = !job.techId || Boolean(current.research.completed?.[job.techId]);
    const lockedReason = unlocked ? '' : `${unlockTech?.name || job.techId} 연구 필요`;
    let dailyText = job.outputText;
    if (!['builder', 'scholar', 'artisan'].includes(job.id) && unlocked) {
      const { gains } = tribeProductionForDay({ [job.id]: count }, nextDay, current);
      dailyText = formatGains(Object.entries(gains));
    }
    if (job.id === 'builder') {
      dailyText = selectedProject
        ? selectedProject.committed || selectedProject.hasCost
          ? `${selectedProject.name} +${count} 작업/${isAnnualMode(current) ? '년' : '일'}`
          : `${selectedProject.name} 자재 부족`
        : '진행할 프로젝트 없음';
    }
    if (job.id === 'scholar') dailyText = researchStatus.unlocked
      ? `일반 연구 최대 +${education.generalScholars}RP/${isAnnualMode(current) ? '년' : '일'}${education.teachers ? ` · 교원 ${education.teachers}명 별도 운영` : ''}` : '연구 체계 잠김';
    if (job.id === 'artisan') dailyText = processing.statusText;
    if (!unlocked) dailyText = lockedReason;
    return {
      ...job,
      count,
      autoCount: tribe.autoAssignments[job.id],
      manualCount: count - tribe.autoAssignments[job.id],
      unlocked,
      lockedReason,
      canAdd: !current.ended && unlocked && unassigned > 0,
      canRemove: !current.ended && count > 0,
      dailyText,
      outputText: isAnnualMode(current) ? dailyText : job.outputText,
    };
  });
  return {
    ...tribe,
    workPolicy: tribeWorkPolicySummary(current, tribe),
    processing,
    education,
    assigned,
    unassigned,
    capacity,
    atCapacity: tribe.population >= capacity,
    growthTarget,
    growthPct: Math.min(100, Math.round((tribe.growthProgress / Math.max(1, growthTarget)) * 100)),
    foodNeed: communityFoodNeed(current),
    foodStock: tribeFoodStock(current.inventory),
    foodForecast: forecastTribeFood(current),
    jobEditBlockedReason,
    jobs,
    nextProduction,
    nextProductionText: formatGains(Object.entries(nextProduction)),
    lastProductionText: Number(tribe.productionSerial || 0) > 0
      ? formatGains(Object.entries(tribe.lastProduction?.gains || {}))
      : isAnnualMode(current) ? '아직 연간 정산 전' : '아직 일일 정산 전',
  };
}

export function annualWorkPolicyComparison(state) {
  const reason = !isAnnualMode(state) ? '연간 공동체 운영에서 비교할 수 있습니다.'
    : !isValidAnnualCalendar(state.calendar, state) ? '유효한 연간 달력이 필요합니다.'
      : state.ended || !livingParty(state).length ? '운영 가능한 생존 공동체가 필요합니다.'
        : Object.values(state.inventory || {}).some(value => !Number.isFinite(value) || value < 0)
          ? '비축 수량을 확인해야 합니다.' : '';
  const result = { available: !reason, reason, periodLabel: `${Number(state?.calendar?.completedYears || 0) + 1}년차`,
    assumptions: ['같은 비축과 수동 배치를 유지하고 다음 연도의 실제 자동 배치·공동 정산을 비교합니다.',
      '시설 자동 연구·제도와 세대 인계는 제외합니다. 전망은 실행이나 장기 성과 보장이 아닙니다.'], policies: [], warnings: [] };
  if (reason) return result;
  for (const { id, label } of TRIBE_WORK_POLICIES) {
    const input = { ...state, tribe: { ...state.tribe, workPolicy: id } };
    const next = settleTribeDay(prepareAnnualWorkforce(input, 'settlement', true), true);
    const receipt = next.tribe.lastProduction;
    const values = [
      ['foodProduction', '생산 식량', '단위', tribeFoodStock(receipt.gains)],
      ['foodAvailable', '시작 비축 + 직업 생산 식량', '단위', tribeFoodStock(state.inventory) + tribeFoodStock(receipt.gains)],
      ['foodStock', '정산 후 식량', '단위', tribeFoodStock(next.inventory)],
      ['shortage', '배식 부족', '단위', receipt.shortage],
      ['projectWork', '실제 사업 작업', '작업', receipt.projectWork],
      ['researchPoints', '실제 기록대 연구', 'RP', receipt.researchPoints],
    ];
    if (state.annualTradeRoute) values.push(['tradeWorkers', '연간 교역에 쓴 일손', '명', receipt.tradeRoute?.workers || 0]);
    for (const [resourceId, quantity] of Object.entries(receipt.gains || {})) {
      values.push([`production:${resourceId}`, `${itemName(resourceId)} 생산`, '개', quantity]);
    }
    for (const [resourceId, quantity] of Object.entries(next.inventory || {})) {
      values.push([`stock:${resourceId}`, `${itemName(resourceId)} 정산 후`, '개', quantity]);
    }
    result.policies.push({ id, label, assignments: { ...receipt.assignments }, receipt,
      inventory: { ...next.inventory }, rows: values.map(([key, name, unit, value]) => ({ id: key, label: name, unit, value: Number(value || 0) })) });
  }
  const keys = new Map(result.policies.flatMap(policy => policy.rows.map(row => [row.id, row])));
  const baseline = new Map(result.policies[0].rows.map(row => [row.id, row.value]));
  for (const policy of result.policies) {
    const own = new Map(policy.rows.map(row => [row.id, row.value]));
    policy.rows = [...keys.values()].map(row => {
      const value = own.get(row.id) || 0;
      return { ...row, value, delta: value - (baseline.get(row.id) || 0) };
    });
  }
  if (result.policies.slice(1).every(policy => policy.rows.every(row => row.delta === 0))) {
    result.warnings.push('이번 정산의 산출은 같습니다. 안전 비축·고정 수동 배치·해금과 목표의 남은 작업 조건 때문에 자동 일손을 바꿀 여지가 없을 수 있습니다.');
  }
  return result;
}

export function workerAllocationComparison(state, options = {}) {
  const validOptions = options !== null && typeof options === 'object' && !Array.isArray(options);
  const { fromJobId = 'unassigned', toJobId = '' } = validOptions ? options : {};
  const mode = isAnnualMode(state) ? 'annual' : 'daily';
  const periodLabel = mode === 'annual' ? `${Number(state?.calendar?.completedYears || 0) + 1}년차` : `${Number(state?.day || 1) + 1}일차`;
  const jobs = TRIBE_JOBS.map(job => ({ id: job.id, name: job.name,
    count: Number.isSafeInteger(state?.tribe?.assignments?.[job.id]) ? state.tribe.assignments[job.id] : 0,
    unlocked: !job.techId || Boolean(state?.research?.completed?.[job.techId]) }));
  const irrigation = annualIrrigationActive(state)
    ? { canMoveFarmer: jobs.some(job => job.id === 'farmer' && job.unlocked && job.count > 0) } : null;
  const assumptions = mode === 'annual'
    ? ['다음 연간 달력과 전체 인구 조사 후 실제 자동 일손 재배치를 반영합니다.', '생산·사업 자재와 완성 보상·교육·연구·배식·성장·가공을 같은 순서로 비교합니다. 시설 자동 연구·제도와 연간 세대 인계는 제외합니다.']
    : ['현재 생존자와 후계·은퇴 가구를 고정하고 실제 자동 배치와 현재 비축의 저녁 배식·연료 보충 뒤 다음 아침 경제를 비교합니다.', '미래 밤 피해·사망·새 날씨·후계 인계·시설 자동 연구와 제도는 제외합니다. 공동 정산 안의 성장과 가구 배식 결과는 포함합니다.'];
  const reason = !validOptions ? '일손 비교 요청이 유효하지 않습니다.' : workerTransferReason(state, fromJobId, toJobId);
  const base = { available: !reason, reason, mode, periodLabel, assumptions, jobs, irrigation, fromJobId, toJobId, before: null, after: null, rows: [], warnings: [] };
  if (reason) return base;
  const prepare = (input) => {
    if (mode === 'annual') return prepareAnnualWorkforce(input, 'settlement', true);
    const assigned = autoAssignTribeWorkers(input, 'settlement', 1, true);
    return { ...settlementEveningPlan(assigned).state, day: input.day + 1 };
  };
  const project = (input) => {
    const prepared = prepare(input);
    const next = settleTribeDay(prepared, true);
    const receipt = next.tribe.lastProduction;
    const selectedProject = TRIBE_PROJECTS.find(row => row.id === prepared.projects.selectedProjectId);
    const projectSpent = receipt.projectStarted ? { ...selectedProject?.cost } : {};
    const projectReward = selectedProject && !prepared.projects.completed?.[selectedProject.id]
      && next.projects.completed?.[selectedProject.id] ? { ...selectedProject.reward } : {};
    return { assignments: { ...prepared.tribe.assignments }, inventory: { ...next.inventory },
      population: next.tribe.population, morale: next.tribe.morale, growthProgress: next.tribe.growthProgress,
      projectProgress: { ...next.projects.progress }, researchProgress: { ...next.research.progress },
      civicsProgress: { ...next.civics.progress }, projectSpent, projectReward,
      receipt, foodStock: tribeFoodStock(next.inventory) };
  };
  const before = project(state);
  const after = project(transferredTribeWorker(state, fromJobId, toJobId));
  const rows = [];
  const append = (id, group, label, unit, beforeValue, afterValue, always = false) => {
    const first = Number(beforeValue ?? 0);
    const second = Number(afterValue ?? 0);
    if (!Number.isFinite(first) || !Number.isFinite(second) || !Number.isFinite(second - first)) return;
    if (always || first || second) rows.push({ id, group, label, unit, before: first, after: second, delta: second - first });
  };
  for (const id of new Set([...Object.keys(before.receipt.gains), ...Object.keys(after.receipt.gains)])) {
    append(`production:${id}`, 'production', itemName(id), '개', before.receipt.gains[id], after.receipt.gains[id]);
  }
  if (irrigation) append('irrigationGrain', 'production', '관개로 늘어난 곡물', '개', before.receipt.irrigationGrain, after.receipt.irrigationGrain, true);
  for (const id of new Set([...Object.keys(before.inventory), ...Object.keys(after.inventory)])) {
    append(`resource:${id}`, 'resources', itemName(id), '개', before.inventory[id], after.inventory[id]);
  }
  for (const [field, label] of [['projectSpent', '사업 착수 소비'], ['projectReward', '사업 완성 보상']]) {
    for (const id of new Set([...Object.keys(before[field]), ...Object.keys(after[field])])) {
      append(`${field}:${id}`, 'operations', `${label} · ${itemName(id)}`, '개', before[field][id], after[field][id]);
    }
  }
  for (const [field, label] of [['spent', '가공 소비'], ['gains', '가공 산출']]) {
    const first = before.receipt.processing?.[field] || {};
    const second = after.receipt.processing?.[field] || {};
    for (const id of new Set([...Object.keys(first), ...Object.keys(second)])) {
      append(`processing:${field}:${id}`, 'operations', `${label} · ${itemName(id)}`, '개', first[id], second[id]);
    }
  }
  const metrics = [
    ['foodNeed', '공동 배식 필요', '단위'], ['foodProvided', '실제 공동 배식', '단위'], ['shortage', '공동 배식 부족', '단위'],
    ['projectBaseWork', '사업 기본 작업', '작업'], ['projectTraditionWork', '사업 전승 작업', '작업'], ['projectWork', '사업 실제 작업', '작업'],
    ['researchRequested', '기록대 요청 연구', 'RP'], ['researchPoints', '기록대 실제 연구', 'RP'],
  ];
  for (const [id, label, unit] of metrics) append(id, 'operations', label, unit, before.receipt[id], after.receipt[id], true);
  append('foodStock', 'operations', '정산 후 식량 비축', '단위', before.foodStock, after.foodStock, true);
  append('teachers', 'operations', '실제 교원', '명', before.receipt.education?.teachers, after.receipt.education?.teachers, true);
  append('paperSpent', 'operations', '교육 종이 소비', '장', before.receipt.education?.spent?.paper, after.receipt.education?.spent?.paper, true);
  append('educationPoints', 'operations', '공교육 실제 진척', 'CP', before.receipt.education?.appliedPoints, after.receipt.education?.appliedPoints, true);
  append('processingBatches', 'operations', '실제 가공', '묶음', before.receipt.processing?.batches, after.receipt.processing?.batches, true);
  for (const key of ['population', 'morale', 'growthProgress']) append(key, 'operations', { population: '정산 후 일손 인구', morale: '정산 후 사기', growthProgress: '정산 후 성장 진척' }[key], key === 'population' ? '명' : '점', before[key], after[key], true);
  const warnings = [];
  if (before.receipt.shortage || after.receipt.shortage) warnings.push('공동 배식 부족이 있는 비교안은 실제 사기·성장·가구에 불이익을 줍니다.');
  const focusRows = irrigation && fromJobId === 'farmer' && toJobId === 'builder'
    ? ['production:grain', 'irrigationGrain', 'foodStock', 'shortage', 'projectWork']
      .map(id => rows.find(row => row.id === id)).filter(Boolean)
    : [];
  const orderedRows = focusRows.length ? [...focusRows, ...rows.filter(row => !focusRows.includes(row))] : rows;
  return { ...base, before, after, rows: orderedRows, warnings };
}
