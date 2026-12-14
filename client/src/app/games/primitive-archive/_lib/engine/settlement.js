import {
  consumeTribeFood, tribeFoodStock, clamp, normalizeProjectState, normalizeResearch, normalizeTribeState,
} from '../primitiveArchiveData.js';
import { getTechnology, prereqsMet, researchSystemStatus } from '../primitiveArchiveResearch.js';
import { lineageHousehold, settleLineageHousehold } from '../primitiveArchiveLineage.js';
import { projectTraditionBonus, settleProjectTradition } from '../primitiveArchiveProjectTradition.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { projectAnnualTradeRoute, recordProjectTradeFunding } from '../primitiveArchiveTradeRoute.js';
import { getOutpostSite, planAnnualOutpost } from '../primitiveArchiveOutpost.js';
import { addLog, spendResources, addItems, hasResources, nextAvailableTech } from './state.js';
import {
  completeProjectIfReady, projectRows, projectRowsForNormalizedState, formatGains,
} from './projects.js';
import { addResearchProgress } from './advancement.js';
import {
  tribeProductionForDay, growthTargetForPopulation, tribeCapacity, productionPeriod,
  settleTribeEducation, settleTribeProcessing,
} from './production.js';

export function settleTribeDay(state, preview = false) {
  const configuredTribe = normalizeTribeState(state.tribe);
  const period = productionPeriod(state);
  const trade = isAnnualMode(state) && state.annualTradeRoute
    ? projectAnnualTradeRoute({ ...state, tribe: configuredTribe }, period) : null;
  const availableWorkers = trade?.canOperate ? trade.assignments : configuredTribe.assignments;
  const outpost = isAnnualMode(state) && state.annualOutpost
    ? planAnnualOutpost(state.annualOutpost, availableWorkers, period) : null;
  const assignments = outpost?.assignments ?? availableWorkers;
  const tribe = assignments === configuredTribe.assignments ? configuredTribe : { ...configuredTribe, assignments };
  if (trade?.canOperate) state = { ...state, inventory: trade.inventory };
  // Production uses the projects that were complete before this year's construction.
  const { gains, irrigationGrain, harvestGrainLoss } = tribeProductionForDay(tribe.assignments, period, state);
  const deliveries = Object.entries(outpost?.receipt.received ?? {});
  let next = { ...state, inventory: addItems(state.inventory, [...Object.entries(gains), ...deliveries]) };
  let projectWork = 0;
  let projectBaseWork = 0;
  let projectTraditionWork = 0;
  let projectName = '';
  let projectStarted = false;
  const builders = Number(tribe.assignments.builder || 0);
  const selectedAtStart = (preview ? projectRowsForNormalizedState(next) : projectRows(next)).find((project) => project.selected);
  const selectedProject = selectedAtStart && !selectedAtStart.completed ? selectedAtStart : null;
  const progressBefore = Number(selectedAtStart?.progress || 0);
  let committedAtSettlement = Boolean(selectedAtStart?.committed);
  if (builders > 0 && selectedProject?.available) {
    const projectState = normalizeProjectState(next.projects);
    let committed = Boolean(projectState.resourceCommitted?.[selectedProject.id]);
    if (!committed && hasResources(next.inventory, selectedProject.cost || {})) {
      const tradeFunding = recordProjectTradeFunding(next, selectedProject, trade?.receipt, builders);
      next = {
        ...next,
        inventory: spendResources(next.inventory, selectedProject.cost || {}),
        projects: {
          ...projectState,
          resourceCommitted: { ...projectState.resourceCommitted, [selectedProject.id]: true },
          ...(tradeFunding ? { tradeFunding } : {}),
        },
      };
      committed = true;
      committedAtSettlement = true;
      projectStarted = true;
      next = addLog(next, `건설대가 ${selectedProject.name} 자재를 자동 투입했습니다. ${selectedProject.costText}.`);
    }
    if (committed) {
      const currentProjects = normalizeProjectState(next.projects);
      projectBaseWork = Math.min(
        builders,
        Math.max(0, Number(selectedProject.work || 0) - Number(currentProjects.progress?.[selectedProject.id] || 0)),
      );
      projectTraditionWork = projectTraditionBonus(next, { projectId: selectedProject.id, baseWork: projectBaseWork,
        progressBefore, work: selectedProject.work });
      projectWork = projectBaseWork + projectTraditionWork;
      projectName = selectedProject.name;
      next = {
        ...next,
        projects: {
          ...currentProjects,
          progress: {
            ...currentProjects.progress,
            [selectedProject.id]: Math.min(
              selectedProject.work,
              Number(currentProjects.progress?.[selectedProject.id] || 0) + projectWork,
            ),
          },
        },
      };
      next = settleProjectTradition(next, { projectId: selectedProject.id, completed: false, available: true,
        builders, committed, baseWork: projectBaseWork, bonusWork: projectTraditionWork,
        progressBefore, progressAfter: Number(next.projects.progress[selectedProject.id] || 0) });
      next = completeProjectIfReady(next, selectedProject, '건설대');
    }
  }
  next = settleProjectTradition(next, { projectId: selectedAtStart?.id || '', completed: Boolean(selectedAtStart?.completed),
    available: Boolean(selectedAtStart?.available), builders, committed: committedAtSettlement,
    baseWork: projectBaseWork, bonusWork: projectTraditionWork, progressBefore,
    progressAfter: Number(next.projects.progress?.[selectedAtStart?.id] || 0) });

  const educationResult = settleTribeEducation(next, tribe);
  next = educationResult.state;
  const scholars = Number(tribe.assignments.scholar || 0) - educationResult.teachers;
  let researchPoints = 0;
  let researchRequested = 0;
  if (scholars > 0 && researchSystemStatus(next).unlocked) {
    const research = normalizeResearch(next.research);
    const selected = getTechnology(research.selectedTechId);
    const tech = selected && !research.completed?.[selected.id] && prereqsMet(research, selected)
      ? selected
      : nextAvailableTech(research);
    if (tech) {
      researchRequested = scholars;
      const progressBefore = Number(research.progress?.[tech.id] || 0);
      next = addResearchProgress(next, tech.id, researchRequested, '기록대 연구', { silent: true });
      researchPoints = Math.max(0, Number(next.research.progress?.[tech.id] || 0) - progressBefore);
    }
  }

  const foodNeed = isAnnualMode(state) ? state.calendar.lastCensus.foodNeed
    : Math.ceil(tribe.population / 4) + lineageHousehold(next).extraRations;
  const food = consumeTribeFood(next.inventory, foodNeed);
  const fullyFed = food.shortage <= 0;
  const moraleDelta = fullyFed ? (tribeFoodStock(food.inventory) >= foodNeed ? 2 : 1) : -10;
  const morale = clamp(Number(tribe.morale || 0) + moraleDelta, 0, 100);
  const growthTarget = growthTargetForPopulation(tribe.population);
  const capacity = tribeCapacity(next);
  const growthGain = fullyFed ? 1 + (morale >= 65 ? 1 : 0) : -2;
  let growthProgress = Math.max(0, Number(tribe.growthProgress || 0) + growthGain);
  let population = tribe.population;
  let grew = false;
  if (population < capacity && growthProgress >= growthTarget) {
    growthProgress -= growthTarget;
    population += 1;
    grew = true;
  } else if (population >= capacity) {
    growthProgress = Math.min(growthProgress, Math.max(0, growthTarget - 1));
  }

  const nextTribe = {
    ...tribe,
    assignments: configuredTribe.assignments,
    population,
    morale,
    growthProgress,
    lastGrowthDay: grew ? Number(next.day || 1) : tribe.lastGrowthDay,
    lastProduction: {
      day: Number(next.day || 1),
      workPolicy: tribe.workPolicy,
      assignments: { ...tribe.assignments },
      ...(trade?.receipt ? { tradeRoute: trade.receipt } : {}),
      ...(outpost ? { outpost: outpost.receipt } : {}),
      ...(irrigationGrain > 0 ? { irrigationGrain } : {}),
      ...(harvestGrainLoss > 0 ? { harvestGrainLoss } : {}),
      gains,
      foodNeed,
      foodProvided: food.provided,
      foodSpent: food.spent,
      shortage: food.shortage,
      projectWork,
      projectBaseWork,
      projectTraditionWork,
      projectName,
      projectStarted,
      researchPoints,
      researchRequested,
      ...(educationResult.receipt ? { education: educationResult.receipt } : {}),
    },
    productionSerial: Number(tribe.productionSerial || 0) + 1,
    growthSerial: Number(tribe.growthSerial || 0) + (grew ? 1 : 0),
  };
  next = { ...next, inventory: food.inventory, tribe: nextTribe };
  if (!isAnnualMode(next)) next = settleLineageHousehold(next, food.shortage);
  next = settleTribeProcessing(next);
  const projectText = projectWork > 0 ? ` · 건설 ${projectName} +${projectWork}` : '';
  const researchText = researchPoints > 0 ? ` · 연구 +${researchPoints}RP` : '';
  const educationText = educationResult.receipt
    ? ` · 공교육 ${educationResult.receipt.teachers}명 · 종이 ${educationResult.receipt.spent.paper || 0}장 · 사회 제도 +${educationResult.receipt.appliedPoints}CP` : '';
  const processingReceipt = next.tribe.lastProduction.processing;
  const processingText = processingReceipt ? ` · 공동체 가공 ${processingReceipt.batches}묶음 (${processingReceipt.reason})` : '';
  const outpostText = deliveries.length ? ` · ${getOutpostSite(outpost.receipt.regionId).name} 거점 반입 ${formatGains(deliveries)}` : '';
  next = addLog(
    next,
    `${isAnnualMode(state) ? '공동체 연간' : '부족 일일'} 정산: ${formatGains(Object.entries(gains))}${outpostText} · 식량 ${food.provided}/${foodNeed}${projectText}${researchText}${educationText}${processingText} · 사기 ${morale}.`,
  );
  if (!fullyFed) next = addLog(next, `부족 식량 부족: ${food.shortage}단위가 모자라 사기와 성장도가 감소했습니다.`);
  if (grew) next = addLog(next, `부족 성장: 새 부족원이 합류했습니다. 인구 ${population}/${capacity}.`);
  return next;
}
