import { RECIPES, PERK_DEFS } from './primitiveArchiveData.js';
import {
  itemName, subjectParticle, objectParticle, topicParticle, directionParticle,
} from './primitiveArchiveText.js';
import { researchSystemStatus, civicsSystemStatus } from './primitiveArchiveResearch.js';
import {
  perkLevel, DEVELOPER_ACTION_IDS, normalizeDeveloperTools, createNewState, normalizeState, addLog,
  materialRequirementRows, materialRequirementText,
} from './engine/state.js';
import { recipeUnlockInfo } from './engine/camp.js';
import { archiveVictorySummary, scoreState } from './engine/reports.js';

export { itemName, subjectParticle, objectParticle, topicParticle, directionParticle, researchSystemStatus, civicsSystemStatus };
export { founderHistoryRows } from './primitiveArchiveFounders.js';
export { lineageSummary } from './primitiveArchiveLineage.js';
export { ancestralFaithRows, ancestralFaithSummary } from './primitiveArchiveAncestralFaith.js';
export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  BASE_LOG_LIMIT,
  ARCHIVE_LOG_LIMIT_BONUS,
  ARCHIVE_VICTORY_DAY,
  EQUIPMENT_SLOT_LABELS,
  EQUIPMENT_SLOTS,
  STUDENTS,
  DIALOGUES,
  ZONES,
  WORLD_REGIONS,
  TRIBE_PROJECTS,
  TRIBE_JOBS,
  RIVAL_TRIBES,
  SEASONS,
  ITEMS,
  RECIPES,
  TECH_TREE,
  TECHNOLOGY_TREE,
  CIVIC_TREE,
  TECH_TIER_DEFS,
  CIVIC_TIER_DEFS,
  PERK_DEFS,
  WEATHER,
  DIFFICULTY_PRESETS,
  clamp,
  difficultyRows,
  initExplorationState,
  initDiplomacyState,
  initProjectState,
  initResearchState,
  initCivicState,
  initTribeState,
  rollWeather,
  seasonForDay,
} from './primitiveArchiveData.js';
export {
  createNewState, normalizeState, logCapacity, addLog, spendResources, addItems, hasResources,
  passiveStackCount, averageParty, hasLivingPartyMember, averageBodyTemp, getActor, updateActor,
} from './engine/state.js';
export { hasCompletedProject, projectRows, formatRequires, formatGains } from './engine/projects.js';
export {
  inventoryWeight, totalCarryWeight, partyInsulation, equipmentRows, equipmentChoicesForSlot,
  equipmentInventoryRows, setEquipmentSlotAction, autoEquipAction, clearAllEquipmentAction,
} from './engine/equipment.js';
export { actionChance, campFireActive } from './engine/actionRules.js';
export { tribeCapacity } from './engine/production.js';
export {
  changeTribeWorkPolicyAction, adjustTribeJobAction, transferTribeWorkerAction,
} from './engine/workforce.js';
export {
  annualTradeRouteSummary, configureAnnualTradeRouteAction, setAnnualHarvestTradePauseAction,
  configureAnnualOutpostAction, annualOutpostSummary, annualSettlementSummary,
  startAnnualSettlementAction, runSettlementYearAction, annualProjectTradeComparison,
  annualGrainTradeComparison, annualHarvestResponseComparison, ANNUAL_OPERATION_LIMIT,
  runSettlementYearsAction,
} from './engine/annual.js';
export { survivalSupplySummary, settlementOperationsSummary, nightSurvivalRows } from './engine/night.js';
export { afterAction, settlementDayStatus, runSettlementDayAction, advanceDay } from './engine/day.js';
export {
  contactRivalTribeForRegion, canSelectActionZone, regionRows, huntFailureDamage, regionalActionChance,
} from './engine/regions.js';
export { recipeUnlockInfo, campActionRows, campFacilityRows } from './engine/camp.js';
export {
  safeGatherActionRows, runSafeGatherAction, runGatherAction, runHuntAction, runCraftAction,
  runEatAction, runRestAction, runCampAction,
} from './engine/actions.js';
export {
  specializedActionRows, utilityActionRows, runUtilityAction, runSpecializedAction,
} from './engine/communityActions.js';
export {
  prepareSuccessorAction, projectActionEstimate, runProjectAction, researchActionEstimate,
  runResearchAction, selectCivicAction, civicActionEstimate, runCivicAction, techRows, civicRows,
  researchSummary, civicsSummary, researchInspirationRows, civicsInspirationRows, researchPlannerRows,
  civicsPlannerRows,
} from './engine/researchActions.js';
export {
  eventChainRows, recoveryChoiceRows, runRecoveryChoiceAction, runEventChainAction,
} from './engine/recovery.js';
export { autoWarmClothingPlan, autoArchiveDevelopmentPlan } from './engine/autoPlan.js';
export { runAutoDayAction } from './engine/autoDay.js';
export {
  archiveObjectiveRows, archiveVictorySummary, runRecordStatus, createArchiveOverview, scoreState,
  getPlayTimeSec, recentExplorationEvents, summaryForState, getRunProgressReport,
  archiveCompletionReportForState,
} from './engine/reports.js';
export { actionForecastRows } from './engine/forecast.js';
export {
  getPartyCap, recruitablePartyRows, recruitPartyMemberAction, retireFounderAction, ancestralRiteAction,
} from './engine/companions.js';
export {
  configureTribeEducationAction, tribeEducationSummary, educationTraditionSummary,
  reserveEducationTraditionAction, cancelEducationTraditionAction, configureTribeProcessAction,
  tribeProcessingSummary,
} from './engine/productionSettings.js';
export { tribeSummary, annualWorkPolicyComparison, workerAllocationComparison } from './engine/community.js';
export { rivalTribeRows, runDiplomacyAction } from './engine/diplomacy.js';
export {
  selectProjectAction, projectTraditionSummary, reserveProjectTraditionAction,
  processingTraditionSummary, reserveProcessingTraditionAction, explorationSummary, selectRegionAction,
  civilizationMilestoneRows, selectTechAction, monumentLegacySummary, assignMonumentLegacyAction,
  runMonumentResearchAction,
} from './engine/traditions.js';

const DEVELOPER_ACTION_LABELS = {
  gather: '\uCC44\uC9D1',
  hunt: '\uC0AC\uB0E5',
  craft: '\uC81C\uC791',
  logging: '\uBC8C\uBAA9',
  herbal: '\uC57D\uCD08 \uCC44\uC9D1',
  trap: '\uB36B \uC0AC\uB0E5',
  farm: '\uB18D\uC5C5',
  herd: '\uBAA9\uCD95',
  fish: '\uC5B4\uB85C',
  mine: '\uCC44\uAD11',
  quarry: '\uCC44\uC11D',
};

const DEVELOPER_ACTION_ICONS = {
  gather: 'primitive-gather',
  hunt: 'primitive-hunt',
  craft: 'primitive-craft',
  logging: 'primitive-logging',
  herbal: 'primitive-herbalism',
  trap: 'primitive-trapping',
  farm: 'primitive-farm',
  herd: 'primitive-herd',
  fish: 'primitive-fishing',
  mine: 'primitive-mining',
  quarry: 'primitive-quarry',
};

export function developerToolsSummary(state) {
  const devTools = normalizeDeveloperTools(state?.devTools);
  return {
    ...devTools,
    rows: DEVELOPER_ACTION_IDS.map((actionId) => ({
      id: actionId,
      label: DEVELOPER_ACTION_LABELS[actionId],
      action: DEVELOPER_ACTION_ICONS[actionId],
      value: Number(devTools.actionBonuses[actionId] || 0),
      valuePct: Math.round(Number(devTools.actionBonuses[actionId] || 0) * 100),
    })),
  };
}

export function updateDeveloperToolsAction(state, patch = {}) {
  const current = normalizeState(state);
  const devTools = normalizeDeveloperTools({
    ...current.devTools,
    ...patch,
    actionBonuses: { ...current.devTools.actionBonuses, ...(patch.actionBonuses || {}) },
  });
  return { ...current, devTools };
}

export function resetDeveloperToolsAction(state) {
  const current = normalizeState(state);
  return { ...current, devTools: normalizeDeveloperTools({ used: current.devTools.used }) };
}

export function recipeRows(state) {
  return RECIPES.map((recipe) => {
    const materialRows = materialRequirementRows(state?.inventory, recipe.requires);
    return {
      ...recipe,
      ...recipeUnlockInfo(state, recipe.id),
      materialRows,
      materialsReady: materialRows.every((row) => row.met),
      materialText: materialRequirementText(materialRows),
    };
  });
}

export function buyPerkAction(state, perkId) {
  const current = normalizeState(state);
  const perk = PERK_DEFS.find((item) => item.id === perkId);
  if (!perk) return current;
  const level = perkLevel(current.meta, perk.id);
  if (level >= perk.maxLevel) return addLog(current, '이미 최대 레벨인 특전입니다.');
  if (Number(current.meta.perkPoints || 0) < perk.cost) return addLog(current, '특전 포인트가 부족합니다.');
  return addLog({
    ...current,
    meta: {
      ...current.meta,
      perkPoints: Number(current.meta.perkPoints || 0) - perk.cost,
      ownedPerks: { ...current.meta.ownedPerks, [perk.id]: level + 1 },
    },
  }, `${perk.name} 특전을 구매했습니다. 다음 탐험부터 적용됩니다.`);
}

const DEVELOPER_RUN_SETTLEMENT_NOTE = '개발자 보정을 사용한 런이라 특전과 누적 점수에 반영하지 않았습니다.';

export function settleRunAction(state) {
  const current = normalizeState(state);
  if (current.meta.lastSettledRunId === current.runId) return addLog(current, '이미 정산한 런입니다.');
  const score = scoreState(current);
  const adjusted = current.devTools.used;
  const award = adjusted ? 0 : Math.max(1, Math.floor(score / 850));
  return addLog({
    ...current,
    ended: true,
    meta: {
      ...current.meta,
      perkPoints: Number(current.meta.perkPoints || 0) + award,
      lifetimeScore: Number(current.meta.lifetimeScore || 0) + (adjusted ? 0 : score),
      runsCompleted: Number(current.meta.runsCompleted || 0) + 1,
      lastAward: award,
      lastSettledRunId: current.runId,
    },
  }, adjusted
    ? `런 정산 완료. 점수 ${score.toLocaleString('ko-KR')} / ${DEVELOPER_RUN_SETTLEMENT_NOTE}`
    : `런 정산 완료. 점수 ${score.toLocaleString('ko-KR')} / 특전 +${award}`);
}

export function completeArchiveAction(state) {
  const current = normalizeState(state);
  if (current.victory) return addLog(current, '이미 아카이브를 완성한 런입니다.');
  const victory = archiveVictorySummary(current);
  if (!victory.canComplete) {
    const pending = victory.rows.filter((row) => !row.done).map((row) => row.label).join(', ');
    return addLog(current, `아카이브 완성 조건이 부족합니다. 남은 목표: ${pending || '없음'}.`);
  }
  const nextForScore = { ...current, victory: true };
  const score = scoreState(nextForScore);
  const adjusted = current.devTools.used;
  const award = adjusted ? 0 : Math.max(3, Math.floor(score / 700));
  return addLog({
    ...nextForScore,
    ended: true,
    meta: {
      ...current.meta,
      perkPoints: Number(current.meta.perkPoints || 0) + award,
      lifetimeScore: Number(current.meta.lifetimeScore || 0) + (adjusted ? 0 : score),
      runsCompleted: Number(current.meta.runsCompleted || 0) + 1,
      lastAward: award,
      lastSettledRunId: current.runId,
    },
  }, adjusted
    ? `아카이브 완성. 점수 ${score.toLocaleString('ko-KR')} / ${DEVELOPER_RUN_SETTLEMENT_NOTE}`
    : `아카이브 완성. 점수 ${score.toLocaleString('ko-KR')} / 특전 +${award}`);
}

export function startNewRunFromMeta(state, options = {}) {
  const current = normalizeState(state);
  // A new run keeps the developer's slider values for convenience but starts with
  // the tools off and a clean record flag.
  return createNewState({
    ...options,
    meta: current.meta,
    devTools: { ...current.devTools, enabled: false, used: false },
  });
}

export function perkRows(state) {
  const current = normalizeState(state);
  return PERK_DEFS.map((perk) => {
    const level = perkLevel(current.meta, perk.id);
    return {
      ...perk,
      level,
      maxed: level >= perk.maxLevel,
      canBuy: level < perk.maxLevel && Number(current.meta.perkPoints || 0) >= perk.cost,
    };
  });
}
