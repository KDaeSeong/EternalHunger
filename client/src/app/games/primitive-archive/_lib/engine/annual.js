import { TRIBE_PROJECTS, tribeFoodStock, RIVAL_TRIBES } from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { lineageSummary, tickLineageYear } from '../primitiveArchiveLineage.js';
import { TRIBE_WORK_POLICIES } from '../primitiveArchiveWorkPolicy.js';
import {
  ANNUAL_SUCCESSION_PREPARATION_YEARS, isAnnualMode, isValidAnnualCalendar, createAnnualCalendar,
  advanceAnnualCalendar, syncAnnualCalendarPeople, annualCalendarSummary,
} from '../primitiveArchiveCalendar.js';
import {
  announceAnnualHarvestFailure, isAnnualHarvestFailureYear, pendingAnnualHarvest,
} from '../primitiveArchiveAnnualHarvest.js';
import {
  ANNUAL_GRAIN_TRADE_OFFER, ANNUAL_TRADE_JOBS, ANNUAL_TRADE_PROJECT_ID, annualGrainTradeReserve,
  annualTradeOffer, projectAnnualTradeRoute,
} from '../primitiveArchiveTradeRoute.js';
import {
  OUTPOST_CONSTRUCTION_COST, OUTPOST_DONOR_JOBS, OUTPOST_SITES, getOutpostSite, isAnnualOutpostUnlocked,
  isOutpostDonorJob,
} from '../primitiveArchiveOutpost.js';
import {
  addLog, spendResources, hasResources, materialRequirementRows, withNormalizedAcademicSelections,
  livingParty,
} from './state.js';
import { projectRowsForNormalizedState, formatRequires, formatGains } from './projects.js';
import { autoResearchForDay, autoCivicsForDay } from './advancement.js';
import { annualIrrigationActive } from './production.js';
import { autoAssignTribeWorkers } from './workforce.js';
import { settleTribeDay } from './settlement.js';

export function annualActionStamp(state) {
  return { runId: state.runId, day: state.day, ap: state.ap, updatedAt: state.updatedAt,
    completedYears: state.calendar?.completedYears ?? null };
}

function annualStampMatches(state, expected) {
  return Boolean(expected) && ['runId', 'day', 'ap', 'updatedAt', 'completedYears']
    .every(key => Object.hasOwn(expected, key) && expected[key] === annualActionStamp(state)[key]);
}

function annualStartRequirements(state) {
  return [
    { id: 'SETTLEMENT', kind: 'research', label: '정착 연구', done: Boolean(state.research?.completed?.SETTLEMENT) },
    { id: 'FOOD_STORAGE', kind: 'research', label: '식량 저장 연구', done: Boolean(state.research?.completed?.FOOD_STORAGE) },
    { id: 'shelter', kind: 'camp', label: '대피소 Lv.1', done: Number(state.camp?.shelterLevel || 0) >= 1 },
    { id: 'workforce', kind: 'tribe', label: '공동체 일손 1명', done: Number(state.tribe?.population || 0) >= 1 },
  ];
}

function annualStartReason(state, requirements = annualStartRequirements(state)) {
  return state.ended ? '종료된 문명입니다.'
    : !livingParty(state).length ? '문명을 운영할 활동 인물이 없습니다.'
      : requirements.some((row) => row.kind === 'research' && !row.done)
        ? '정착과 식량 저장 연구가 필요합니다.'
        : requirements.some((row) => !row.done) ? '거처와 공동체 일손이 필요합니다.' : '';
}

export function prepareAnnualWorkforce(state, source, preview = false) {
  const advanced = { ...state, day: state.day + 1, calendar: advanceAnnualCalendar(state) };
  return autoAssignTribeWorkers(advanced, source, 0, preview);
}

function harvestYearOutcome(settled) {
  const receipt = settled.tribe.lastProduction;
  return { grain: receipt.gains.grain || 0, loss: receipt.harvestGrainLoss || 0,
    irrigationGrain: receipt.irrigationGrain || 0, foodStock: tribeFoodStock(settled.inventory), shortage: receipt.shortage,
    projectName: receipt.projectName, projectWork: receipt.projectWork, trade: receipt.tradeRoute || null };
}

function annualHarvestPlan(state, prepared, settled) {
  const failure = pendingAnnualHarvest(state);
  if (!failure) return null;
  const thisYear = failure.year === prepared.calendar.completedYears;
  const next = thisYear ? null : finishSettlementYear(state, settled, 'settlement', true);
  const failureSettlement = thisYear ? settled : !next.ended && livingParty(next).length
    ? settleTribeDay(prepareAnnualWorkforce(next, 'settlement', true), true) : null;
  return { year: failure.year, thisYear, pauseGrainTrade: failure.pauseGrainTrade,
    canChooseTrade: state.annualTradeRoute?.offerId === ANNUAL_GRAIN_TRADE_OFFER.id,
    outlook: failureSettlement ? harvestYearOutcome(failureSettlement) : null };
}

function annualPlan(state, lineage) {
  const prepared = prepareAnnualWorkforce(state, 'settlement', true);
  const settled = settleTribeDay(prepared, true);
  const census = prepared.calendar.lastCensus;
  const receipt = settled.tribe.lastProduction;
  const { assignments, gains: production, foodNeed, foodProvided, shortage } = receipt;
  const education = receipt.education;
  const irrigation = annualIrrigationActive(state)
    ? { grain: production.grain || 0, extraGrain: receipt.irrigationGrain || 0 } : null;
  return { census, assignments, production,
    irrigation, harvest: annualHarvestPlan(state, prepared, settled),
    productionText: formatGains(Object.entries(production)), foodNeed: census.foodNeed,
    foodStock: tribeFoodStock(state.inventory), producedFood: tribeFoodStock(production),
    provided: foodProvided, shortage, remainingFood: tribeFoodStock(settled.inventory),
    educationText: education?.reason || (education ? `공교육 +${education.appliedPoints}CP` : '설정한 공교육이 없습니다.'),
    investmentText: `건설대 ${assignments.builder || 0}명 · 기록대 ${assignments.scholar || 0}명. 사업 작업 +${receipt.projectWork} · 기록대 연구 +${receipt.researchPoints}RP.`,
    successionText: lineage.rows.filter(row => row.warning).length
      ? '활동 20년 이상인 인물이 있습니다. 후계 준비와 실제 인계를 확인하세요.' : '후계 준비·은퇴와 관찰 생애는 연간 기록을 따릅니다.',
    note: `현재 운영 방침으로 배식 ${foodProvided}/${foodNeed}단위를 전망합니다. 교역·사업 보상·가공도 정산 순서대로 반영합니다.` };
}

export function annualTradeRouteSummary(state) {
  const workforce = isAnnualMode(state) && !state.ended && state.projects?.completed?.[ANNUAL_TRADE_PROJECT_ID]
    ? autoAssignTribeWorkers(state, 'settlement', 1, true) : state;
  const projection = projectAnnualTradeRoute(workforce);
  const project = isAnnualMode(state) ? projectRowsForNormalizedState(state).find(row => row.selected && !row.completed) : null;
  const materials = project && !project.committed ? Object.entries(project.cost).map(([id, required]) => {
    const stock = Number(state.inventory?.[id] || 0);
    return { id, name: itemName(id), stock, required, missing: Math.max(0, required - stock) };
  }) : [];
  const suppliedMaterials = (cost, reward) => materials.flatMap(material => {
    const net = (reward[material.id] || 0) - (cost[material.id] || 0);
    const amount = Math.min(material.missing, net);
    return amount > 0 ? [{ id: material.id, name: material.name, amount }] : [];
  });
  const rivals = RIVAL_TRIBES.filter(row => state.diplomacy?.contacts?.[row.id]?.known).map(row => ({
    id: row.id, name: row.name, costText: formatRequires(row.tradeCost),
    rewardText: formatGains(Object.entries(row.tradeReward)), canPay: hasResources(state.inventory, row.tradeCost),
    supplies: suppliedMaterials(row.tradeCost, row.tradeReward),
  }));
  const grainRival = rivals.find(row => row.id === ANNUAL_GRAIN_TRADE_OFFER.rivalId);
  const grainOffer = projection.unlocked && !state.ended && grainRival ? {
    id: ANNUAL_GRAIN_TRADE_OFFER.id, rivalId: grainRival.id, rivalName: grainRival.name,
    costText: formatRequires(ANNUAL_GRAIN_TRADE_OFFER.cost),
    rewardText: formatGains(Object.entries(ANNUAL_GRAIN_TRADE_OFFER.reward)),
    supplies: suppliedMaterials(ANNUAL_GRAIN_TRADE_OFFER.cost, ANNUAL_GRAIN_TRADE_OFFER.reward),
    reserve: annualGrainTradeReserve(workforce),
  } : null;
  return { unlocked: projection.unlocked, configured: projection.configured,
    rivalId: state.annualTradeRoute?.rivalId || '', fromJobId: state.annualTradeRoute?.fromJobId || 'builder',
    offerId: projection.offer?.id || '', grainOffer,
    canOperate: projection.canOperate, reason: projection.reason,
    project: project ? { id: project.id, name: project.name, available: project.available, committed: project.committed,
      missingPrereqs: project.missingPrereqs, remainingWork: project.work - project.progress, materials } : null,
    rivals,
    jobs: ANNUAL_TRADE_JOBS.map(row => ({ ...row, workers: Number(workforce.tribe?.assignments?.[row.id] || 0) })),
    costText: projection.offer ? formatRequires(projection.offer.cost) : '',
    rewardText: projection.offer ? formatGains(Object.entries(projection.offer.reward)) : '',
    lastReceipt: state.tribe?.lastProduction?.tradeRoute || null,
    lastReceiptRivalName: RIVAL_TRIBES.find(row => row.id === state.tribe?.lastProduction?.tradeRoute?.rivalId)?.name || '',
    lastReceiptJobName: ANNUAL_TRADE_JOBS.find(row => row.id === state.tribe?.lastProduction?.tradeRoute?.fromJobId)?.name || '',
    lastReceiptCostText: formatRequires(state.tribe?.lastProduction?.tradeRoute?.spent || {}),
    lastReceiptRewardText: formatGains(Object.entries(state.tribe?.lastProduction?.tradeRoute?.received || {})) };
}

export function configureAnnualTradeRouteAction(state, { rivalId, fromJobId, offerId = '' } = {}) {
  if (state.ended || !isAnnualMode(state)) return state;
  if (rivalId === '') {
    if (!state.annualTradeRoute) return state;
    const next = { ...state }; delete next.annualTradeRoute;
    return addLog(next, '연간 교역로 운영을 해제했습니다.');
  }
  const offer = annualTradeOffer(RIVAL_TRIBES.find(row => row.id === rivalId), offerId);
  if (!projectAnnualTradeRoute(state).unlocked || !ANNUAL_TRADE_JOBS.some(row => row.id === fromJobId)
    || !offer || !state.diplomacy?.contacts?.[rivalId]?.known) return state;
  if (state.annualTradeRoute?.rivalId === rivalId && state.annualTradeRoute?.fromJobId === fromJobId
    && (state.annualTradeRoute.offerId || '') === offer.id) return state;
  const annualTradeRoute = { version: 1, rivalId, fromJobId, ...(offer.id ? { offerId: offer.id } : {}) };
  return addLog({ ...state, annualTradeRoute }, offer.id
    ? '연간 곡물 교역을 설정했습니다. 두 해치 배식분을 남길 수 있는 해에 교역합니다.'
    : '연간 교역로를 설정했습니다. 다음 1년 운영에서 실제 자재와 일손이 있을 때만 교역합니다.');
}

export function setAnnualHarvestTradePauseAction(state, pauseGrainTrade) {
  const failure = pendingAnnualHarvest(state);
  if (state.ended || !failure || typeof pauseGrainTrade !== 'boolean' || pauseGrainTrade === failure.pauseGrainTrade
    || state.annualTradeRoute?.offerId !== ANNUAL_GRAIN_TRADE_OFFER.id) return state;
  return addLog({ ...state, annualHarvestFailure: { ...failure, pauseGrainTrade } }, pauseGrainTrade
    ? `정착 ${failure.year}년 곡물 교역을 쉬고 식량을 비축합니다.`
    : `정착 ${failure.year}년에도 배식 안전 기준을 지키며 곡물 교역을 이어갑니다.`);
}

function withAnnualOutpost(state, regionId, fromJobId) {
  if (state.annualOutpost) return { ...state, annualOutpost: { ...state.annualOutpost, fromJobId } };
  return { ...state, inventory: spendResources(state.inventory, OUTPOST_CONSTRUCTION_COST), annualOutpost: {
    version: 1, regionId, fromJobId, builtYear: state.calendar.completedYears, paid: { ...OUTPOST_CONSTRUCTION_COST },
  } };
}

export function configureAnnualOutpostAction(state, request) {
  if (!request || state.ended || !livingParty(state).length || !isAnnualOutpostUnlocked(state)) return state;
  const { regionId, fromJobId } = request;
  const site = getOutpostSite(regionId);
  if (!site || state.exploration?.revealed?.[regionId] !== true) return state;
  const current = state.annualOutpost;
  if (current) {
    if (regionId !== current.regionId || fromJobId === current.fromJobId
      || (fromJobId !== '' && !isOutpostDonorJob(fromJobId))) return state;
    const job = OUTPOST_DONOR_JOBS.find(row => row.id === fromJobId);
    return addLog(withAnnualOutpost(state, regionId, fromJobId), job
      ? `${site.name} 거점에 다음 정산부터 ${job.name} 일손 1명을 배정했습니다.` : `${site.name} 거점 운영을 쉬기로 했습니다.`);
  }
  if (!isOutpostDonorJob(fromJobId) || !hasResources(state.inventory, OUTPOST_CONSTRUCTION_COST)) return state;
  const job = OUTPOST_DONOR_JOBS.find(row => row.id === fromJobId);
  return addLog(withAnnualOutpost(state, regionId, fromJobId),
    `${site.name} 지방 거점을 건설했습니다. ${formatRequires(OUTPOST_CONSTRUCTION_COST)} 투입 · 다음 정산부터 ${job.name} 일손 1명 배정.`);
}

function outpostYearProduction(state) {
  return settleTribeDay(prepareAnnualWorkforce(state, 'settlement', true), true).tribe.lastProduction;
}

export function annualOutpostSummary(state) {
  if (!isAnnualMode(state)) return null;
  const current = state.annualOutpost ?? null;
  const unlocked = isAnnualOutpostUnlocked(state);
  const cost = materialRequirementRows(state.inventory, OUTPOST_CONSTRUCTION_COST);
  const canPlan = unlocked && !state.ended && livingParty(state).length > 0
    && (current || cost.every(item => item.met));
  const baseline = canPlan ? outpostYearProduction(current ? withAnnualOutpost(state, current.regionId, '') : state) : null;
  const sites = OUTPOST_SITES.filter(site => !current || current.regionId === site.regionId).map(site => {
    const revealed = state.exploration?.revealed?.[site.regionId] === true;
    const operations = baseline && revealed ? OUTPOST_DONOR_JOBS.map(job => {
      const plan = outpostYearProduction(withAnnualOutpost(state, site.regionId, job.id));
      return { fromJobId: job.id, jobName: job.name, receipt: plan.outpost,
        receivedText: formatGains(Object.entries(plan.outpost.received)),
        previousWorkers: baseline.assignments[job.id], availableWorkers: plan.assignments[job.id],
        projectWork: [baseline.projectWork, plan.projectWork], researchPoints: [baseline.researchPoints, plan.researchPoints],
        educationPoints: [baseline.education?.appliedPoints || 0, plan.education?.appliedPoints || 0] };
    }) : [];
    return { regionId: site.regionId, name: site.name, stockText: formatGains(Object.entries(site.yield)), revealed, operations };
  });
  const receipt = state.tribe?.lastProduction?.outpost ?? null;
  return { current, unlocked, ended: state.ended, cost, costText: formatRequires(OUTPOST_CONSTRUCTION_COST),
    tradeFirst: Boolean(state.annualTradeRoute), sites, receipt,
    receiptJobName: OUTPOST_DONOR_JOBS.find(job => job.id === receipt?.fromJobId)?.name || '',
    receiptText: receipt ? formatGains(Object.entries(receipt.received)) : '' };
}

export function annualSettlementSummary(state) {
  const annualMode = isAnnualMode(state);
  const calendar = annualCalendarSummary(state);
  const startRequirements = annualMode ? [] : annualStartRequirements(state);
  const startReason = annualMode ? '이미 연간 운영 중입니다.' : annualStartReason(state, startRequirements);
  const advanceReason = !annualMode ? '먼저 연간 운영으로 전환해야 합니다.'
    : state.ended ? '종료된 문명입니다.' : !livingParty(state).length ? '문명을 운영할 활동 인물이 없습니다.'
      : !calendar.enabled || !Number.isSafeInteger(calendar.year) || !Number.isSafeInteger(state.day + 1) ? '연간 달력을 확인해야 합니다.' : '';
  const lineage = calendar.enabled ? lineageSummary(state) : null;
  return { ...calendar, mode: annualMode ? 'annual' : 'daily', annualMode,
    startRequirements,
    canStart: !startReason, startReason, canAdvance: !advanceReason, advanceReason,
    plan: !advanceReason ? annualPlan(state, lineage) : null, lastReceipt: calendar.receipt,
    workPolicy: TRIBE_WORK_POLICIES.find(policy => policy.id === (state.tribe?.workPolicy || 'balanced')),
    handovers: lineage ? annualHandoverRows(state, lineage) : [],
    timingText: `${state.annualTradeRoute ? '시작 비축과 일손 확인 → 가능한 연간 교역 및 일손 1명 전용 → ' : ''}${state.annualOutpost ? '지방 거점 일손 배정·자재 반입 → ' : ''}직업 생산 → 건설·전승 → 공교육 → 기록대 연구 → 전체 인구 배식 → 가공 → 시설 자동 연구·사회 제도 → 세대 인계 순서로 한 해를 정산합니다.` };
}

export function annualOperationsSummary(state, summary = annualSettlementSummary(state)) {
  const { plan, lastReceipt, census } = summary;
  const issues = plan?.shortage > 0 ? [{ id: 'ration', tabId: 'tribe',
    text: `다음 연간 배식이 ${plan.shortage}단위 부족할 전망입니다. 1년 운영을 선택하면 사기와 성장 감소를 반영해 정산합니다.` }] : [];
  return { enabled: true, ended: state.ended, day: state.day, tone: issues.length ? 'warning' : 'ready',
    summaryText: plan ? `다음 한 해 생산 ${plan.producedFood} / 전체 인구 배식 ${plan.foodNeed}단위` : summary.advanceReason,
    timingText: summary.timingText, issues, investments: [],
    rows: [...(census ? [{ id: 'stock', title: '전체 공동체 비축', text: `작업자 ${census.workers}명 · 준비 후계 ${census.prepared}명 · 은퇴자 ${census.retired}명 · 활동 인물 ${census.active}명 · 식량 ${tribeFoodStock(state.inventory)}단위` }] : []),
      ...(plan ? [{ id: 'annual', title: '다음 한 해 전망', text: `${plan.productionText} · 배식 ${plan.provided}/${plan.foodNeed} · 부족 ${plan.shortage}단위` }] : []),
      { id: 'receipt', title: '최근 연간 정산', text: lastReceipt
        ? `${state.calendar.completedYears}년차 · ${formatGains(Object.entries(lastReceipt.gains || {}))} · 배식 ${lastReceipt.foodProvided}/${lastReceipt.foodNeed} · 부족 ${lastReceipt.shortage}` : '아직 연간 정산 기록이 없습니다.' }] };
}

export function startAnnualSettlementAction(state, expected, { observedLifetimeYears = 60 } = {}) {
  if (!annualStampMatches(state, expected) || state.calendar !== undefined || annualStartReason(state)
    || ![60, 80, null].includes(observedLifetimeYears)) return state;
  return addLog({ ...state, calendar: createAnnualCalendar(state, { observedLifetimeYears }) },
    '연간 공동체 운영으로 전환했습니다. 한 번의 운영은 한 해이며 기존 일일 기록과 인물의 신체 상태를 보존합니다.');
}

function annualWorkPolicyMetrics(settled) {
  const { gains, shortage, projectWork, researchPoints } = settled.tribe.lastProduction;
  return { foodProduction: tribeFoodStock(gains), foodStock: tribeFoodStock(settled.inventory),
    shortage, projectWork, researchPoints, gains: { ...gains } };
}

function finishSettlementYear(previous, settled, source, preview = false) {
  let next = settled;
  if (!preview) {
    const receipt = settled.tribe.lastProduction;
    const actual = annualWorkPolicyMetrics(settled);
    const balanced = receipt.workPolicy === 'balanced' ? actual : annualWorkPolicyMetrics(settleTribeDay(
      prepareAnnualWorkforce({ ...previous, tribe: { ...previous.tribe, workPolicy: 'balanced' } }, source, true), true));
    const policyComparison = { version: 1, foodProduction: actual.foodProduction, foodStock: actual.foodStock, balanced };
    next = { ...settled, tribe: { ...settled.tribe, lastProduction: { ...receipt, policyComparison } } };
  }
  next = autoCivicsForDay(autoResearchForDay(next));
  next = tickLineageYear(next);
  next = syncAnnualCalendarPeople({ ...next, ap: next.apMax });
  next = withNormalizedAcademicSelections(next);
  const trade = next.tribe.lastProduction.tradeRoute;
  if (trade?.offerId === ANNUAL_GRAIN_TRADE_OFFER.id && trade.status === 'applied') {
    const announced = announceAnnualHarvestFailure(next);
    if (announced !== next) next = preview ? announced
      : addLog(announced, `정착 ${announced.annualHarvestFailure.year}년 흉작 예고. 그 전에 한 해 동안 대응을 준비할 수 있습니다.`);
  }
  return preview ? next : addLog(next, `공동체 ${next.calendar.completedYears}년차 운영 완료. 실제 생산·건설·교육·연구·배식·가공과 세대 기록을 정산했습니다.`);
}

function canSettleAnnualYear(state, expected) {
  return isAnnualMode(state) && annualStampMatches(state, expected) && !state.ended && livingParty(state).length > 0;
}

export function runSettlementYearAction(state, expected, options = {}) {
  if (!canSettleAnnualYear(state, expected)) return state;
  const source = options.autoWorkforce ? 'auto' : 'settlement';
  return finishSettlementYear(state, settleTribeDay(prepareAnnualWorkforce(state, source)), source);
}

const PROJECT_TRADE_FORECAST_YEARS = 5;

function selectedTradeProject(state, rivalId) {
  if (!isAnnualMode(state) || state.ended || !isValidAnnualCalendar(state.calendar, state)
    || !projectAnnualTradeRoute(state).unlocked || !RIVAL_TRIBES.some(row => row.id === rivalId)
    || state.diplomacy?.contacts?.[rivalId]?.known !== true) return null;
  return projectRowsForNormalizedState(state).find(row => row.selected && row.available);
}

function forecastAnnualTradeProjects(state, projectId, choices, harvestYear) {
  const branches = choices.map(({ id, label, state: initial }) => ({ id, label,
    state: initial, startedYear: null, completedYear: null,
    researchPoints: 0, stoneReceived: 0, firstReceipt: null, harvest: null }));
  const preparationYears = harvestYear ? harvestYear - state.calendar.completedYears - 1 : 0;
  const limit = PROJECT_TRADE_FORECAST_YEARS + preparationYears;
  let years = 0;
  let stop = null;
  while (years < limit) {
    const year = state.calendar.completedYears + years + 1;
    if (!Number.isSafeInteger(year) || branches.some(branch => branch.state.ended || !livingParty(branch.state).length
      || !Number.isSafeInteger(branch.state.day + 1))) {
      stop = { kind: 'ended', year };
      break;
    }
    const settlements = branches.map(branch => settleTribeDay(prepareAnnualWorkforce(branch.state, 'settlement', true), true));
    if (year === harvestYear) branches.forEach((branch, index) => { branch.harvest = harvestYearOutcome(settlements[index]); });
    const shortages = settlements.flatMap((settled, index) => settled.tribe.lastProduction.shortage > 0
      ? [{ job: branches[index].label, amount: settled.tribe.lastProduction.shortage }] : []);
    if (shortages.length) {
      stop = { kind: 'food', year, shortages };
      break;
    }
    for (const [index, branch] of branches.entries()) {
      const settled = settlements[index];
      const receipt = settled.tribe.lastProduction;
      branch.firstReceipt ||= { tradeRoute: receipt.tradeRoute, builders: receipt.assignments.builder || 0,
        projectWork: receipt.projectWork, researchPoints: receipt.researchPoints };
      branch.researchPoints += receipt.researchPoints;
      branch.stoneReceived += receipt.tradeRoute?.received?.stone || 0;
      if (!branch.state.projects.resourceCommitted?.[projectId] && settled.projects.resourceCommitted?.[projectId]) branch.startedYear = year;
      if (settled.projects.completed?.[projectId]) branch.completedYear ??= year;
      branch.state = finishSettlementYear(branch.state, settled, 'settlement', true);
    }
    years++;
  }
  return { limit, years, stop, branches };
}

export function annualProjectTradeComparison(state, rivalId) {
  const project = selectedTradeProject(state, rivalId);
  if (!project) return null;
  const { branches, ...timeline } = forecastAnnualTradeProjects(state, project.id, ANNUAL_TRADE_JOBS.map(job => ({
    id: job.id, label: job.name, state: configureAnnualTradeRouteAction(state, { rivalId, fromJobId: job.id }),
  })));
  return { ...timeline, projectId: project.id, rivalId,
    options: branches.map(branch => ({ jobId: branch.id, jobName: branch.label,
      completedYear: branch.completedYear, researchPoints: branch.researchPoints, firstReceipt: branch.firstReceipt,
      progress: Number(branch.state.projects.progress?.[project.id] || 0),
      funding: branch.state.projects.tradeFunding?.[project.id] || null })) };
}

export function annualGrainTradeComparison(state, fromJobId) {
  const { id: offerId, rivalId } = ANNUAL_GRAIN_TRADE_OFFER;
  const job = ANNUAL_TRADE_JOBS.find(row => row.id === fromJobId);
  const project = job && selectedTradeProject(state, rivalId);
  if (!project) return null;
  const { branches, ...timeline } = forecastAnnualTradeProjects(state, project.id, [
    { id: 'reserve', label: '비축 유지', state: configureAnnualTradeRouteAction(state, { rivalId: '' }) },
    { id: 'grain', label: `곡물 교역 · ${job.name}`, state: configureAnnualTradeRouteAction(state, { rivalId, fromJobId, offerId }) },
  ]);
  return { ...timeline, kind: 'grain', projectId: project.id, projectName: project.name, alreadyStarted: project.committed,
    rivalId, fromJobId,
    options: branches.map(branch => ({ id: branch.id, label: branch.label,
      foodStock: tribeFoodStock(branch.state.inventory), stoneReceived: branch.stoneReceived,
      startedYear: branch.startedYear, completedYear: branch.completedYear,
      progress: Number(branch.state.projects.progress?.[project.id] || 0),
      firstTrade: branch.firstReceipt?.tradeRoute || null })) };
}

export function annualHarvestResponseComparison(state) {
  const failure = pendingAnnualHarvest(state);
  if (!failure || state.ended || !isValidAnnualCalendar(state.calendar, state)
    || state.annualTradeRoute?.offerId !== ANNUAL_GRAIN_TRADE_OFFER.id) return null;
  const project = selectedTradeProject(state, ANNUAL_GRAIN_TRADE_OFFER.rivalId);
  const { branches, ...timeline } = forecastAnnualTradeProjects(state, project?.id, [
    { id: 'pause', label: '흉작 해 교역 쉬기', state: setAnnualHarvestTradePauseAction(state, true) },
    { id: 'trade', label: '곡물 교역 계속', state: setAnnualHarvestTradePauseAction(state, false) },
  ], failure.year);
  return { ...timeline, year: failure.year, projectName: project?.name || '', alreadyStarted: Boolean(project?.committed),
    options: branches.map(branch => ({ id: branch.id, label: branch.label, harvest: branch.harvest,
      startedYear: branch.startedYear, completedYear: branch.completedYear })) };
}

function annualHandoverRows(state, lineage) {
  const members = new Map(lineage.rows.map(row => [row.actorId, row]));
  const handovers = lineage.rows.flatMap(row => {
    const heir = members.get(row.successorId);
    if (!heir || heir.enteredDay <= state.calendar.startedDay) return [];
    return [{ actorId: row.actorId, name: row.name, successorName: heir.name,
      year: heir.enteredDay - state.calendar.startedDay }];
  });
  const recentYear = Math.max(0, ...handovers.map(row => row.year));
  return handovers.filter(row => row.year === recentYear);
}

export const ANNUAL_OPERATION_LIMIT = 5;

export function runSettlementYearsAction(state, expected) {
  const records = [];
  if (!canSettleAnnualYear(state, expected)) return { state, records, stops: [] };
  let current = state;
  let lineage = lineageSummary(current);
  for (let step = 0; step < ANNUAL_OPERATION_LIMIT; step++) {
    const year = current.calendar.completedYears + 1;
    if (isAnnualHarvestFailureYear(current, year)) return { state: current, records, stops: [{ kind: 'harvest', year }] };
    const due = lineage.rows.filter(row => row.warning && !row.successorId
      && row.annual.serviceYears === ANNUAL_SUCCESSION_PREPARATION_YEARS);
    if (due.length) return { state: current, records, stops: [{ kind: 'succession', year: year - 1, people: due }] };
    const settled = settleTribeDay(prepareAnnualWorkforce(current, 'settlement'));
    const { foodNeed, foodProvided, shortage } = settled.tribe.lastProduction;
    // Keep the current year intact if the actual economy would leave a ration unpaid.
    if (shortage > 0) return { state: current, records, stops: [{ kind: 'food', year, foodNeed, foodProvided, shortage }] };
    const next = finishSettlementYear(current, settled, 'settlement');
    records.push({ year, receipt: next.tribe.lastProduction });
    const stops = [];
    if (!current.annualHarvestFailure && next.annualHarvestFailure) stops.push({ kind: 'harvest-warning', year: next.annualHarvestFailure.year });
    const projects = TRIBE_PROJECTS.filter(project => next.projects?.completed?.[project.id] && !current.projects?.completed?.[project.id]);
    if (projects.length) stops.push({ kind: 'project', year, projects: projects.map(({ id, name }) => ({ id, name })) });
    const nextLineage = lineageSummary(next);
    const previouslyReady = new Set(lineage.rows.filter(row => row.canPrepare).map(row => row.actorId));
    const ready = nextLineage.rows.filter(row => row.warning && !row.successorId
      && (row.annual.serviceYears === ANNUAL_SUCCESSION_PREPARATION_YEARS || (row.canPrepare && !previouslyReady.has(row.actorId))));
    if (ready.length) stops.push({ kind: 'succession', year, people: ready });
    const handovers = annualHandoverRows(next, nextLineage).filter(row => row.year === year);
    if (handovers.length) stops.push({ kind: 'handover', year, people: handovers });
    if (next.ended) stops.push({ kind: 'ended', year });
    if (stops.length) return { state: next, records, stops };
    current = next;
    lineage = nextLineage;
  }
  return { state: current, records, stops: [{ kind: 'limit', year: current.calendar.completedYears }] };
}
