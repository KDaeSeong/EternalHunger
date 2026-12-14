import {
  TRIBE_JOBS, tribeFoodStock, normalizeResearch, normalizeTribeState,
} from '../primitiveArchiveData.js';
import { getTechnology, researchSystemStatus } from '../primitiveArchiveResearch.js';
import {
  isValidTribeWorkPolicy, normalizeTribeWorkPolicy, tribeWorkPolicyDetails, prioritizeTribeWorkPolicy,
} from '../primitiveArchiveWorkPolicy.js';
import { isAnnualMode, isValidAnnualCalendar } from '../primitiveArchiveCalendar.js';
import { normalizeState, addLog, nextAvailableTech } from './state.js';
import { projectRows, projectRowsForNormalizedState } from './projects.js';
import {
  communityFoodNeed, forecastTribeFood, tribeWorkPolicyUnlocked, tribeWorkPolicyTargets,
} from './production.js';

export function tribeWorkPolicySummary(state, tribe) {
  const id = normalizeTribeWorkPolicy(tribe.workPolicy);
  const unlocked = tribeWorkPolicyUnlocked(state);
  let applicationBlockedReason = '';
  if (unlocked && !state.ended && id !== 'balanced') {
    const assigned = Object.values(tribe.assignments).reduce((sum, count) => sum + Number(count || 0), 0);
    const movable = Math.max(0, tribe.population - assigned)
      + Object.values(tribe.autoAssignments).reduce((sum, count) => sum + Number(count || 0), 0);
    const stored = forecastTribeFood(state, Object.fromEntries(TRIBE_JOBS.map(job => [job.id, 0])), true);
    const reserveNeed = communityFoodNeed(state) * 2;
    const targets = tribeWorkPolicyTargets(state);
    const safeSpecialization = stored.totalShortage <= 0 && stored.partyShortage <= 0
      && (isAnnualMode(state) || stored.days[1].reserve >= reserveNeed);
    applicationBlockedReason = !movable ? '이동할 자동·미배치 일손이 없어 현재 수동 배치를 유지합니다.'
      : !safeSpecialization
        ? '기존 비축의 식량 안전이 부족하여 기존 식량 우선 배치를 적용합니다.'
        : id === 'construction' && targets.projectRemaining <= 0 ? '실제 자재와 남은 작업이 있는 유효한 선택 사업이 없어 기존 배치를 적용합니다.'
          : id === 'research' && targets.researchRemaining <= 0 ? '남은 RP가 있는 유효한 목표 기술이 없어 기존 배치를 적용합니다.' : '';
  }
  return tribeWorkPolicyDetails({ id, unlocked, ended: state.ended, applicationBlockedReason });
}

export function changeTribeWorkPolicyAction(state, policyId) {
  if (state.ended) return addLog(state, '종료된 런에서는 운영 방침을 변경할 수 없습니다.');
  if (typeof policyId !== 'string' || !isValidTribeWorkPolicy(policyId)) return addLog(state, '지원하지 않는 운영 방침입니다.');
  const currentId = normalizeTribeWorkPolicy(state.tribe?.workPolicy);
  if (currentId === policyId) return addLog(state, '현재 선택한 운영 방침입니다.');
  if (policyId !== 'balanced' && !tribeWorkPolicyUnlocked(state)) {
    return addLog(state, '사회 제도 「국가 노동력」을 먼저 확립해야 합니다.');
  }
  const details = tribeWorkPolicyDetails({ id: policyId, unlocked: true, ended: false });
  return addLog({ ...state, tribe: { ...state.tribe, workPolicy: policyId } },
    `공동체 운영 방침: ${details.label}. ${isAnnualMode(state) ? '다음 1년 운영' : '다음 자동 운영 또는 다음 아침 재배치'}부터 적용하며, 실제 일손·식량 안전·자재·남은 필요량을 사용합니다.`);
}

function adjustedTribeJob(tribe, jobId, direction) {
  return { ...tribe,
    assignments: { ...tribe.assignments, [jobId]: Math.max(0, Number(tribe.assignments[jobId] || 0) + direction) },
    autoAssignments: { ...tribe.autoAssignments, [jobId]: 0 },
    assignmentSerial: Number(tribe.assignmentSerial || 0) + 1 };
}

export function adjustTribeJobAction(state, jobId, delta) {
  const current = normalizeState(state);
  if (current.ended) return current;
  const job = TRIBE_JOBS.find((row) => row.id === jobId);
  if (!job || !Number.isFinite(Number(delta)) || Number(delta) === 0) return current;
  const unlocked = !job.techId || Boolean(current.research.completed?.[job.techId]);
  if (Number(delta) > 0 && !unlocked) return addLog(current, `${getTechnology(job.techId)?.name || job.techId} 연구가 필요합니다.`);
  const tribe = normalizeTribeState(current.tribe);
  const assigned = Object.values(tribe.assignments).reduce((sum, count) => sum + Number(count || 0), 0);
  const direction = Number(delta) > 0 ? 1 : -1;
  if (direction > 0 && assigned >= tribe.population) return addLog(current, '배치할 수 있는 미배치 부족원이 없습니다.');
  if (direction < 0 && Number(tribe.assignments[job.id] || 0) <= 0) return addLog(current, `${job.name}에서 뺄 부족원이 없습니다.`);
  const nextCount = Math.max(0, Number(tribe.assignments[job.id] || 0) + direction);
  return addLog({
    ...current,
    tribe: adjustedTribeJob(tribe, job.id, direction),
  }, `${job.name} 배치 ${direction > 0 ? '+' : '-'}1. 현재 ${nextCount}명입니다.`);
}

export function workerTransferReason(state, fromJobId, toJobId) {
  if (!state || typeof state !== 'object' || state.ended) return '종료되었거나 유효하지 않은 공동체입니다.';
  if (!Array.isArray(state.party) || !state.party.some(actor => Number.isFinite(actor?.hp) && actor.hp > 0)) return '운영할 생존 대원이 없습니다.';
  if (!Number.isSafeInteger(state.day) || state.day < 1 || !Number.isFinite(state.ap)
    || !Number.isSafeInteger(state.day + 1)) return '현재 공동체 시각이나 행동력이 유효하지 않습니다.';
  if (Object.hasOwn(state, 'calendar') && (!isValidAnnualCalendar(state.calendar, state)
    || !Number.isSafeInteger(state.calendar?.completedYears + 1))) return '현재 연간 달력이 유효하지 않습니다.';
  if (!state.inventory || typeof state.inventory !== 'object'
    || Object.values(state.inventory).some(value => !Number.isFinite(value) || value < 0)) return '현재 자원 재고가 유효하지 않습니다.';
  const tribe = state.tribe;
  if (!Number.isSafeInteger(tribe?.population) || tribe.population < 1 || tribe.population > 24) return '일손 인구가 유효하지 않습니다.';
  let assigned = 0;
  for (const job of TRIBE_JOBS) {
    const count = tribe.assignments?.[job.id];
    const auto = tribe.autoAssignments?.[job.id] ?? 0;
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(auto) || auto < 0 || auto > count) return '현재 일손 배치 수량이 유효하지 않습니다.';
    assigned += count;
  }
  if (assigned > tribe.population) return '현재 일손 배치가 인구를 초과합니다.';
  const target = TRIBE_JOBS.find(job => job.id === toJobId);
  if (!target || (fromJobId !== 'unassigned' && !TRIBE_JOBS.some(job => job.id === fromJobId))) return '지원하지 않는 직업입니다.';
  if (fromJobId === toJobId) return '서로 다른 출발지와 도착지를 선택하세요.';
  if (target.techId && !state.research?.completed?.[target.techId]) return '도착 직업의 선행 연구가 필요합니다.';
  if (fromJobId === 'unassigned' ? assigned >= tribe.population : tribe.assignments[fromJobId] < 1) return '옮길 실제 일손이 없습니다.';
  return '';
}

export function transferredTribeWorker(state, fromJobId, toJobId) {
  const original = state.tribe;
  let tribe = fromJobId === 'unassigned' ? original : adjustedTribeJob(original, fromJobId, -1);
  tribe = adjustedTribeJob(tribe, toJobId, 1);
  return { ...state, tribe: { ...tribe, assignmentSerial: Number(original.assignmentSerial || 0) + 1 } };
}

export function transferTribeWorkerAction(state, fromJobId, toJobId) {
  if (workerTransferReason(state, fromJobId, toJobId)) return state;
  const next = transferredTribeWorker(state, fromJobId, toJobId);
  const source = TRIBE_JOBS.find(job => job.id === fromJobId)?.name || '미배치 일손';
  const target = TRIBE_JOBS.find(job => job.id === toJobId).name;
  return addLog(next, `일손 이동: ${source} 1명 → ${target}. 편집한 직업의 배치를 수동으로 유지합니다.`);
}

function pickAutoFoodJob(state, assignments, jobUnlocked, firstOffset = 1) {
  const before = forecastTribeFood(state, assignments, true, firstOffset);
  if (before.totalShortage <= 0 && before.partyShortage <= 0) return '';
  return ['farmer', 'forager', 'fisher', 'herder', 'trapper', 'hunter', 'herbalist']
    .filter(jobUnlocked)
    .map((id) => {
      const after = forecastTribeFood(state, { ...assignments, [id]: Number(assignments[id] || 0) + 1 }, true, firstOffset);
      return {
        id,
        shortageGain: before.totalShortage - after.totalShortage,
        firstDayGain: before.days[0].shortage - after.days[0].shortage,
        partyGain: before.partyShortage - after.partyShortage,
        firstPartyGain: before.days[0].partyShortage - after.days[0].partyShortage,
      };
    })
    .filter((job) => job.shortageGain > 0 || job.partyGain > 0)
    .sort((a, b) => b.shortageGain - a.shortageGain || b.firstDayGain - a.firstDayGain
      || b.partyGain - a.partyGain || b.firstPartyGain - a.firstPartyGain)[0]?.id || '';
}

export function autoAssignTribeWorkers(state, assignmentSource = 'auto', forecastOffset = 1, preview = false) {
  const forecast = (assignments, includeParty = false) => forecastTribeFood(state, assignments, includeParty, forecastOffset);
  const tribe = normalizeTribeState(state.tribe);
  // Only automatic workers and genuinely unassigned newcomers are movable.
  // Re-plan them daily so idle construction and stale production do not keep
  // scarce workers away from food. Manual and legacy-save workers stay put.
  const assignments = Object.fromEntries(TRIBE_JOBS.map((job) => [
    job.id, tribe.assignments[job.id] - tribe.autoAssignments[job.id],
  ]));
  const assigned = Object.values(assignments).reduce((sum, count) => sum + Number(count || 0), 0);
  let unassigned = Math.max(0, Number(tribe.population || 0) - assigned);
  if (!unassigned) return state;

  const added = Object.fromEntries(TRIBE_JOBS.map((job) => [job.id, 0]));
  const population = Number(tribe.population || 1);
  const foodBefore = forecast(tribe.assignments, true);
  const foodShortageBefore = foodBefore.totalShortage;
  let foodWorkers = 0;
  const canStudy = researchSystemStatus(state).unlocked
    && Boolean(nextAvailableTech(normalizeResearch(state.research)));
  const jobUnlocked = (jobId) => {
    const job = TRIBE_JOBS.find((row) => row.id === jobId);
    return !job?.techId || Boolean(state.research?.completed?.[job.techId]);
  };
  // Surplus must already exist: do not borrow production from the workers
  // being allocated, a future expedition, or a meal that has not been paid.
  // Cover both living companions and two tribe settlements, with two more
  // tribe portions in reserve, before expanding material and knowledge work.
  const storedFood = forecast(Object.fromEntries(TRIBE_JOBS.map((job) => [job.id, 0])), true);
  const reserveNeed = communityFoodNeed(state) * 2;
  const canDiversify = storedFood.totalShortage <= 0 && storedFood.partyShortage <= 0
    && storedFood.days[1].reserve >= reserveNeed;
  const targets = {
    forager: canDiversify ? 2 : Math.max(2, Math.ceil(population * 0.3)),
    hunter: canDiversify ? 1 : Math.max(1, Math.ceil(population * 0.15)),
    logger: jobUnlocked('logger') ? 1 : 0,
    herbalist: jobUnlocked('herbalist') ? 1 : 0,
    trapper: jobUnlocked('trapper') ? 1 : 0,
    farmer: jobUnlocked('farmer') ? Math.max(1, Math.ceil(population * 0.2)) : 0,
    herder: jobUnlocked('herder') ? 1 : 0,
    fisher: jobUnlocked('fisher') ? 1 : 0,
    miner: jobUnlocked('miner') ? 1 : 0,
    quarryman: jobUnlocked('quarryman') ? 1 : 0,
    scholar: canStudy ? Math.max(1, Math.floor(population * 0.2)) : 0,
    builder: 0,
  };
  const selectedProject = (preview ? projectRowsForNormalizedState(state) : projectRows(state)).find((project) => project.selected && project.canWork);
  if (selectedProject) targets.builder = Math.max(1, Math.ceil(population / 5));
  const priority = canDiversify
    ? ['forager', 'hunter', 'builder', 'logger', 'herbalist', 'miner', 'quarryman', 'scholar', 'farmer', 'fisher', 'herder', 'trapper']
    : ['forager', 'hunter', 'builder', 'logger', 'herbalist', 'farmer', 'fisher', 'herder', 'trapper', 'miner', 'quarryman', 'scholar'];
  const policyId = normalizeTribeWorkPolicy(tribe.workPolicy);
  // Annual specialization can use only labor left after the ordinary food
  // priority, once start-of-year stock covers the next two whole censuses.
  const safeSpecialization = canDiversify || (isAnnualMode(state) && storedFood.totalShortage <= 0 && storedFood.partyShortage <= 0);
  const policyPlan = policyId === 'balanced' ? { priority, targets, applied: 'balanced' }
    : prioritizeTribeWorkPolicy({ id: policyId, unlocked: tribeWorkPolicyUnlocked(state), safeReserve: safeSpecialization,
      population, priority, targets, ...tribeWorkPolicyTargets(state) });

  while (unassigned > 0) {
    // Feed both the tribe and living companions before development jobs.
    const foodJobId = pickAutoFoodJob(state, assignments, jobUnlocked, forecastOffset);
    let jobId = foodJobId || policyPlan.priority.find((candidate) => (
      jobUnlocked(candidate) && Number(assignments[candidate] || 0) < Number(policyPlan.targets[candidate] || 0)
    ));
    // Daily tribe rations also share this inventory with the student party.
    // Keep the existing low-stock reserve priority beyond the current hunger
    // forecast, which cannot promise future expedition gains or meal actions.
    const foodPressure = forecast(assignments).totalShortage > 0
      || tribeFoodStock(state.inventory) < communityFoodNeed(state) * 2;
    if (!jobId && foodPressure && jobUnlocked('farmer')) jobId = 'farmer';
    if (!jobId && foodPressure) jobId = 'forager';
    if (!jobId && canStudy && policyPlan.applied !== 'research') jobId = 'scholar';
    if (!jobId) jobId = 'hunter';
    assignments[jobId] = Number(assignments[jobId] || 0) + 1;
    added[jobId] = Number(added[jobId] || 0) + 1;
    if (foodJobId) foodWorkers += 1;
    unassigned -= 1;
  }

  if (TRIBE_JOBS.every((job) => assignments[job.id] === tribe.assignments[job.id]
    && added[job.id] === tribe.autoAssignments[job.id])) return state;
  const labels = Object.fromEntries(TRIBE_JOBS.map((job) => [job.id, job.name]));
  const summary = TRIBE_JOBS
    .map((job) => [job.id, assignments[job.id] - tribe.assignments[job.id]])
    .filter(([, count]) => count !== 0)
    .map(([jobId, count]) => `${labels[jobId]} ${count > 0 ? '+' : ''}${count}`)
    .join(' \u00B7 ');
  const foodNote = foodWorkers > 0 && foodShortageBefore > 0
    ? ` 식량 부족 예방: 현재 재고·배치 기준 ${isAnnualMode(state) ? '2년' : '2일'} 부족 ${foodShortageBefore} → ${forecast(assignments).totalShortage}단위.`
    : foodWorkers > 0 ? isAnnualMode(state) ? ' 식량 공급 우선: 자동 일손으로 앞으로 두 해의 전체 인구 배식을 먼저 확보합니다.' : ' 식량 공급 우선: 자동 일손으로 앞으로 이틀의 부족 식사를 먼저 확보합니다.' : '';
  const partyNote = foodWorkers > 0 && foodBefore.partyShortage > 0
    ? ` 파티 식량 대비: 앞으로 이틀의 허기 회복 부족 ${Math.max(...foodBefore.days.map((row) => row.partyShortage))} → ${Math.max(...forecast(assignments, true).days.map((row) => row.partyShortage))}. 부족 식사 뒤 남는 실제 음식만 계산합니다.`
    : '';
  const surplusNote = canDiversify
    ? ` 비축 식량 기반 분업: 현재 비축분으로 ${isAnnualMode(state) ? '두 해의 전체 인구 배식과' : '이틀의 부족·파티 식량과'} 부족 예비식 ${reserveNeed}단위를 확보하여 자재·기록 작업을 우선합니다.`
    : '';
  return addLog({
    ...state,
    tribe: {
      ...tribe,
      assignments,
      autoAssignments: added,
      assignmentSerial: Number(tribe.assignmentSerial || 0) + 1,
    },
  }, `${isAnnualMode(state) ? '연간 공동체 일손 배치' : assignmentSource === 'settlement' ? '정착지 직업 배치' : '하루 자동 운영 직업 배치'}: ${summary}.${foodNote}${partyNote}${surplusNote}${policyPlan.applied === 'balanced' ? '' : ` ${policyPlan.applied === 'construction' ? '건설' : '기록'} 우선: 남은 필요량 안에서 실제 자동 일손을 집중했습니다.`}`);
}
