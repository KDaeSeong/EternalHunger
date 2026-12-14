import { ITEMS } from '../primitiveArchiveData.js';
import { getTechnology, getCivic, prereqsMet, researchSystemStatus } from '../primitiveArchiveResearch.js';
import { lineageSummary } from '../primitiveArchiveLineage.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { normalizeAutoDayGoal } from '../primitiveArchiveAutoDayGoals.js';
import { normalizeState, addLog, hasResources, getActor, livingParty } from './state.js';
import { projectRows } from './projects.js';
import { activeCivicForState } from './advancement.js';
import { buildEquipmentPool, autoEquipAction } from './equipment.js';
import { pickActorForAuto } from './actionRules.js';
import { restHealValue, foodUnitCount, foodRecoveryTargets, foodRecoveryPriorityText } from './food.js';
import { autoAssignTribeWorkers } from './workforce.js';
import { annualActionStamp, runSettlementYearAction } from './annual.js';
import { autoNightNeedsFire } from './night.js';
import { recipeUnlockInfo } from './camp.js';
import {
  runGatherAction, runHuntAction, runCraftAction, runEatAction, runRestAction, runCampAction,
} from './actions.js';
import { utilityActionRows, runUtilityAction, runSpecializedAction } from './communityActions.js';
import {
  prepareSuccessorAction, projectActionEstimate, runProjectAction, researchActionEstimate,
  runResearchAction, civicActionEstimate, runCivicAction, researchSummary,
} from './researchActions.js';
import { runRecoveryChoiceAction } from './recovery.js';
import {
  pickAutoCareActor, pickAutoRecipe, autoWarmClothingPlan, autoArchiveDevelopmentPlan,
  autoNightHasHypothermiaRisk, autoColdCampKind, autoMealPlan, autoNightRescuePlan,
  autoWorkbenchMorningPlan, pickAutoCampKind, pickAutoZone, pickAutoSpecializedAction,
  pickAutoProductionAction, autoActionSignature, pickAutoFoodSupplyPlan,
} from './autoPlan.js';

function runAutoFoodSupplyAction(state, options) {
  const plan = pickAutoFoodSupplyPlan(state);
  if (!plan) return runGatherAction(state, pickActorForAuto(state, 'gather'), 'forest', options);
  const actor = getActor(state, plan.actorId);
  const riskNote = plan.expectedDamage > 0 ? ` · 반격 후 예상 휴식 ${(plan.expectedDamage / restHealValue(state)).toFixed(1)}회` : '';
  const planned = addLog(state, `식량 확보: ${actor.name}의 ${plan.label} · ${plan.context}. 예상 식량 허기 회복 ${plan.nutrition.toFixed(1)} · 행동 허기 +${plan.hungerAdd}${riskNote}. 실제 수확은 성공 여부에 따라 달라집니다.`);
  if (plan.kind === 'specialized') return runSpecializedAction(planned, plan.actorId, plan.actionId, '', options);
  if (plan.kind === 'hunt') return runHuntAction(planned, plan.actorId, plan.regionId, options);
  return runGatherAction(planned, plan.actorId, plan.regionId, options);
}

function runAutoGoalPriorityAction(state, goal, options) {
  if (goal === 'completion') {
    const plan = autoArchiveDevelopmentPlan(state);
    if (!plan) return null;
    const planned = addLog(state, `기초 완주 우선: ${plan.reason}`);
    if (plan.kind === 'craft') return runCraftAction(planned, pickActorForAuto(state, 'craft'), plan.id, options);
    if (plan.kind === 'camp') return runCampAction(planned, pickActorForAuto(state, 'craft'), plan.id, options);
    if (plan.kind === 'hunt') return runHuntAction(planned, plan.actorId, plan.regionId, options);
    return runGatherAction(planned, plan.actorId, plan.regionId, options);
  }

  const actorId = pickActorForAuto(state, 'craft');
  const actor = getActor(state, actorId);
  const canPayStamina = (cost) => Number(actor?.stamina || 0) >= Number(cost || 0);
  if (goal === 'exploration') {
    const survey = utilityActionRows(state, actorId).find((row) => row.id === 'survey');
    if (!survey?.available || !canPayStamina(survey.staminaCost)) return null;
    return runUtilityAction(addLog(state, '탐사 우선: 실제 지도 답사로 미답 지역을 조사합니다.'), actorId, 'survey', options);
  }

  if (goal !== 'development') return null;
  const project = projectRows(state).find((row) => row.selected && row.canWork && row.progress < row.work);
  if (project && canPayStamina(projectActionEstimate(state, actorId, project.id).staminaCost)) {
    return runProjectAction(addLog(state, `장기 발전 우선: 선택한 ${project.name} 공동 사업을 진행합니다.`), actorId, project.id, options);
  }
  if (Number(state.day || 1) >= 2) {
    const tech = getTechnology(state.research.selectedTechId);
    const civic = getCivic(state.civics.selectedCivicId);
    const researchEstimate = researchActionEstimate(state, actorId);
    const civicEstimate = civicActionEstimate(state, actorId);
    const canResearch = tech && !state.research.completed?.[tech.id]
      && Number(state.research.progress?.[tech.id] || 0) < tech.cost
      && prereqsMet(state.research, tech) && researchEstimate.unlocked
      && canPayStamina(researchEstimate.staminaCost);
    const canAdvanceCivic = civic && !state.civics.completed?.[civic.id]
      && Number(state.civics.progress?.[civic.id] || 0) < civic.cost
      && prereqsMet(state.research, civic) && civicEstimate.unlocked
      && canPayStamina(civicEstimate.staminaCost);
    // Alternate paid study priorities when both selected targets can progress.
    if (canAdvanceCivic && (!canResearch || Number(state.ap || 0) % 2 === 0)) {
      return runCivicAction(addLog(state, `장기 발전 우선: 선택한 ${civic.name} 제도를 진행합니다.`), actorId, options);
    }
    if (canResearch) {
      return runResearchAction(addLog(state, `장기 발전 우선: 선택한 ${tech.name} 기술을 연구합니다.`), actorId, options);
    }
  }
  const production = pickAutoProductionAction(state);
  if (!production) return null;
  const productionRow = utilityActionRows(state, production.actorId).find((row) => row.id === production.actionId);
  if (!productionRow?.available
    || Number(getActor(state, production.actorId)?.stamina || 0) < Number(productionRow.staminaCost || 0)) return null;
  return runUtilityAction(addLog(state, `장기 발전 우선: ${productionRow.label} 생산을 진행합니다.`), production.actorId, production.actionId, options);
}

export function runNextAutoArchiveAction(state, options = {}) {
  const living = livingParty(state);
  const careActorId = pickAutoCareActor(state);
  const careActor = getActor(state, careActorId);
  const foodStock = foodUnitCount(state);
  const hungry = foodRecoveryTargets(state).filter((member) => Number(member.hunger || 0) >= 46);
  const nightNeedsFuel = autoNightNeedsFire(state) && Number(state.camp.fuel || 0) <= 0;
  const hungerEmergency = living.some((member) => Number(member.hunger || 0) >= 75);
  if (nightNeedsFuel && hasResources(state.inventory, { wood: 1 }) && autoNightHasHypothermiaRisk(state)) {
    const planned = addLog(state, '저체온 위험: 식사만으로 막기 어려운 밤 추위가 예상되어, 실제 나무를 써서 모닥불 연료를 먼저 준비합니다.');
    return runCampAction(planned, pickActorForAuto(state, 'craft'), 'fuel', options);
  }
  const canTreat = Number(state.inventory.herb_tonic || 0) > 0
    || (recipeUnlockInfo(state, 'herb_tonic').unlocked && hasResources(state.inventory, { herb: 2, berry: 1 }));
  if (living.some((member) => Number(member.hp || 0) <= 30) && canTreat) {
    return runRecoveryChoiceAction(state, careActorId, 'field_tonic', options);
  }
  if (nightNeedsFuel && !hungerEmergency) {
    if (hasResources(state.inventory, { wood: 1 })) {
      const planned = addLog(state, '밤 대비: 대피소와 보온 장비만으로 추위를 막기 어려워 모닥불 연료를 준비합니다.');
      return runCampAction(planned, pickActorForAuto(state, 'craft'), 'fuel', options);
    }
    if (Number(state.ap || 0) >= 2 && !hungry.length) {
      const logging = pickAutoSpecializedAction(state, ['logging']);
      if (logging) return runSpecializedAction(state, logging.actorId, logging.actionId, '', options);
      return runGatherAction(state, pickActorForAuto(state, 'gather'), 'forest', options);
    }
  }
  const coldCampKind = hungerEmergency && !autoNightHasHypothermiaRisk(state) ? '' : autoColdCampKind(state);
  if (coldCampKind) {
    const planned = addLog(state, '밤 대비: 현재 보온으로 추위를 막기 어려워 캠프를 보강합니다.');
    return runCampAction(planned, pickActorForAuto(state, 'craft'), coldCampKind, options);
  }
  const workbenchMorning = autoWorkbenchMorningPlan(state);
  if (workbenchMorning) {
    const planned = addLog(state, workbenchMorning.reason);
    if (workbenchMorning.kind === 'camp') return runCampAction(planned, pickActorForAuto(state, 'craft'), 'workbench', options);
    return runGatherAction(planned, workbenchMorning.actorId, workbenchMorning.regionId, options);
  }
  const meal = autoMealPlan(state, careActorId);
  const rescue = autoNightRescuePlan(state, meal);
  if (rescue) return runRestAction(addLog(state, rescue.reason), rescue.actorId, options);
  if (meal) {
    if (meal.kind === 'camp') return runCampAction(state, meal.actorId, meal.campKind, options);
    if (meal.kind === 'ration_break') return runRecoveryChoiceAction(state, meal.actorId, 'ration_break', options);
    const recipient = getActor(state, meal.actorId);
    const priority = foodRecoveryPriorityText(recipient);
    const planned = priority ? addLog(state, `${priority} 식사합니다. 위독한 굶주린 대원을 먼저 보호합니다.`) : state;
    return runEatAction(planned, meal.actorId, options);
  }
  // Rest is only a short-term rescue when the remaining paid actions can
  // cover tonight's damage. Otherwise hunger still needs real procurement.
  if (hungerEmergency) return runAutoFoodSupplyAction(state, options);
  if (Number(careActor?.hp || 0) <= 45 || Number(careActor?.stamina || 0) <= 28 || Number(careActor?.bodyTemp ?? 37) <= 34.4) {
    return runRestAction(state, careActorId, options);
  }

  // Once urgent hunger and recovery are handled, finish affordable basic
  // facilities before repeating expeditions forever with production locked.
  const researchGateCampKind = researchSystemStatus(state).unlocked ? '' : pickAutoCampKind(state);
  if (['fire', 'shelter', 'workbench'].includes(researchGateCampKind)) {
    return runCampAction(state, pickActorForAuto(state, 'craft'), researchGateCampKind, options);
  }
  if (hungry.length && foodStock < living.length + 2) {
    return runAutoFoodSupplyAction(state, options);
  }

  const needsResearchShelter = Number(state.camp.fireLevel || 0) >= 1
    && Number(state.camp.shelterLevel || 0) < 1;
  if (needsResearchShelter) {
    if (Number(state.inventory.hide || 0) < 1) {
      return runHuntAction(state, pickActorForAuto(state, 'hunt'), 'plains', options);
    }
    if (Number(state.inventory.wood || 0) < 3 || Number(state.inventory.fiber || 0) < 2) {
      return runGatherAction(state, pickActorForAuto(state, 'gather'), 'forest', options);
    }
  }

  const survivalEmergency = living.some(member => Number(member.hunger || 0) >= 75
    || Number(member.hp || 0) <= 30 || Number(member.bodyTemp ?? 37) <= 34.4)
    || autoNightHasHypothermiaRisk(state);
  const heirCandidate = !survivalEmergency && lineageSummary(state).rows.find(row => row.warning && row.canPrepare);
  if (heirCandidate) return prepareSuccessorAction(state, heirCandidate.actorId, options);

  const studyThreshold = Math.max(1, Math.floor(Number(state.apMax || state.ap || 1) / 2));
  const developmentWindow = Number(state.ap || 0) > studyThreshold;
  const campKind = developmentWindow ? pickAutoCampKind(state) : '';
  if (campKind === 'fuel') return runCampAction(state, pickActorForAuto(state, 'craft'), campKind, options);
  const clothingPlan = developmentWindow ? autoWarmClothingPlan(state) : null;
  if (clothingPlan) {
    const crafted = runCraftAction(addLog(state, clothingPlan.reason), pickActorForAuto(state, 'craft'), clothingPlan.id, options);
    // Fit only a genuinely produced garment; failed crafting keeps its cost
    // and failure result rather than being hidden by a no-op equipment log.
    return Number(crafted.inventory[clothingPlan.itemId] || 0) > Number(state.inventory[clothingPlan.itemId] || 0)
      ? autoEquipAction(crafted, 'weather') : crafted;
  }
  const autoGoal = normalizeAutoDayGoal(options.autoGoal);
  if (autoGoal !== 'default') {
    if (foodStock < living.length + 1) return runAutoFoodSupplyAction(state, options);
    const goalAction = runAutoGoalPriorityAction(state, autoGoal, options);
    if (goalAction) return goalAction;
  }
  const archivePlan = developmentWindow ? autoArchiveDevelopmentPlan(state) : null;
  if (archivePlan) {
    const planned = addLog(state, archivePlan.reason);
    if (archivePlan.kind === 'craft') return runCraftAction(planned, pickActorForAuto(state, 'craft'), archivePlan.id, options);
    if (archivePlan.kind === 'camp') return runCampAction(planned, pickActorForAuto(state, 'craft'), archivePlan.id, options);
    if (archivePlan.kind === 'hunt') return runHuntAction(planned, archivePlan.actorId, archivePlan.regionId, options);
    return runGatherAction(planned, archivePlan.actorId, archivePlan.regionId, options);
  }
  const recipe = developmentWindow ? pickAutoRecipe(state) : null;
  if (recipe && Number(state.counters?.craft || 0) < Number(state.counters?.gather || 0) + 2) {
    return runCraftAction(state, pickActorForAuto(state, 'craft'), recipe.id, options);
  }
  if (campKind) return runCampAction(state, pickActorForAuto(state, 'craft'), campKind, options);

  const specializedPriorities = [];
  if (Number(state.inventory.wood || 0) < 6 || Number(state.inventory.resin || 0) < 1) specializedPriorities.push('logging');
  if (Number(state.inventory.herb || 0) < 3) specializedPriorities.push('herbal');
  if (Number(state.inventory.grain || 0) < 3 || (state.research.completed?.WATERMILL && Number(state.inventory.milled_grain || 0) < 4)) specializedPriorities.push('farm');
  if (Number(state.inventory.fish || 0) < 2) specializedPriorities.push('fish');
  if (Number(state.inventory.milk || 0) + Number(state.inventory.meat || 0) < 3) specializedPriorities.push('herd');
  if (Number(state.inventory.meat || 0) < 2 || Number(state.inventory.hide || 0) < 2 || Number(state.inventory.sinew || 0) < 1) specializedPriorities.push('trap');
  if (Number(state.inventory.stone || 0) < 6 || Number(state.inventory.flint || 0) < 2 || (state.research.completed?.BRONZE_WORKING && Number(state.inventory.metal_ore || 0) < 2)) specializedPriorities.push('mine');
  if (Number(state.inventory.stone || 0) < 8 || Number(state.inventory.clay || 0) < 2) specializedPriorities.push('quarry');
  const specialized = developmentWindow
    ? pickAutoSpecializedAction(state, specializedPriorities)
    : null;
  if (specialized) {
    return runSpecializedAction(state, specialized.actorId, specialized.actionId, '', options);
  }

  const production = developmentWindow ? pickAutoProductionAction(state) : null;
  if (production) {
    return runUtilityAction(state, production.actorId, production.actionId, options);
  }

  const research = researchSummary(state);
  const activeCivic = activeCivicForState(state);
  const researchStatus = researchSystemStatus(state);
  if (
    researchStatus.actionUnlocked
    && activeCivic
    && Number(state.day || 1) >= 2 && Number(state.day || 1) % 2 === 0
    && Number(state.ap || 0) === studyThreshold
  ) {
    return runCivicAction(state, pickActorForAuto(state, 'craft'), options);
  }
  if (
    researchStatus.actionUnlocked
    && research.selected && !research.selected.completed
    && Number(state.day || 1) >= 2 && Number(state.ap || 0) <= studyThreshold
  ) {
    return runResearchAction(state, pickActorForAuto(state, 'craft'), options);
  }

  if (foodStock < living.length + 1) {
    return runAutoFoodSupplyAction(state, options);
  }
  return runGatherAction(state, pickActorForAuto(state, 'gather'), pickAutoZone(state, 'gather'), options);
}

export function runAutoDayAction(state, options = {}) {
  if (isAnnualMode(state)) return runSettlementYearAction(state, annualActionStamp(state), options);
  let next = normalizeState(state);
  if (next.ended || Number(next.ap || 0) <= 0) return next;
  const autoOptions = { ...options, autoWorkforce: true };
  next = autoAssignTribeWorkers(next);
  const hasEquipmentPool = Object.entries(buildEquipmentPool(next))
    .some(([itemId, qty]) => Number(qty || 0) > 0 && ITEMS[itemId]?.type === 'equip');
  if (hasEquipmentPool) {
    next = autoEquipAction(next, Number(next.weather?.cold || 0) >= 5 ? 'weather' : 'role');
  }

  const startDay = next.day;
  let steps = 0;
  while (!next.ended && Number(next.ap || 0) > 0 && next.day === startDay && steps < 16) {
    const before = autoActionSignature(next);
    next = runNextAutoArchiveAction(next, autoOptions);
    steps += 1;
    if (autoActionSignature(next) === before) {
      next = runGatherAction(next, pickActorForAuto(next, 'gather'), pickAutoZone(next, 'gather'), autoOptions);
      steps += 1;
      if (autoActionSignature(next) === before) break;
    }
  }

  // Counted for the account reward: runs mostly played automatically grant
  // credits but no LP (see the reward contract's assistedAutoDayShare).
  if (steps > 0) {
    next = { ...next, counters: { ...next.counters, autoDays: Number(next.counters?.autoDays || 0) + 1 } };
  }
  return addLog(next, `하루 자동 운영 완료: ${steps}회 행동 처리, Day ${next.day}, AP ${next.ap}/${next.apMax}.`);
}
