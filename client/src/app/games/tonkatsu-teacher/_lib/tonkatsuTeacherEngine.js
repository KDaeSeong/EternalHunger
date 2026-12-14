import { DEFAULT_UNLOCKED_COSMETICS } from './tonkatsuTeacherData.js';
import { averageStudents } from './engine/state.js';
import { inventoryCount } from './engine/kitchen.js';
import { mealTokenCount, operationsReportForState, productionReportForState } from './engine/reports.js';

export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  INGREDIENTS,
  METHODS,
  RECIPES,
  STUDENTS,
  DEFAULT_UNLOCKED_RECIPES,
  RESEARCH_PROJECTS,
  FACILITIES,
  COSMETICS,
  COSMETIC_SLOT_LABELS,
  DEFAULT_EQUIPPED_COSMETICS,
  DEFAULT_UNLOCKED_COSMETICS,
  TOURNAMENT_THEMES,
  TOURNAMENT_TIERS,
  JUDGE_AI_CHEFS,
  JUDGE_BATCH_MODE_LABELS,
  JUDGE_HISTORY_MODE_LABELS,
  clamp,
  makeStudents,
} from './tonkatsuTeacherData.js';
export {
  METHOD_LEVEL_THRESHOLDS, createNewState, normalizeState, ingredientName, recipeName, facilityName,
  tournamentTierName, addLog, hasIngredients, spendIngredients, addInventory, getStudent, updateStudent,
  averageStudents, formatNeeds,
} from './engine/state.js';
export {
  buildFacilityContext, methodName, methodLevelFromExperience, methodRows, recipeMethodProfile,
  isRecipeUnlocked, recipeRows, buyIngredientAction, craftRecipeAction, sellRecipeAction, inventoryCount,
} from './engine/kitchen.js';
export { battleForecast, feedStudentAction, battleAction } from './engine/training.js';
export {
  nextDayAction, setBusinessModeAction, upgradeFacilityAction, researchRecipeAction,
  fulfillDailyOrdersAction, facilityRows, researchRows,
} from './engine/business.js';
export { currentTournamentTheme, tournamentPreview, enterTournamentAction } from './engine/tournament.js';
export {
  startJudgeMatchAction, submitJudgePickAction, runJudgeBatchAction, clearJudgeHistoryAction,
  judgeSummary, judgeRecentSummary,
} from './engine/judge.js';
export {
  cosmeticPrice, cosmeticEffectText, cosmeticRows, buyCosmeticAction, equipCosmeticAction,
} from './engine/cosmetics.js';
export { mealTokenCount, operationsReportForState, productionReportForState } from './engine/reports.js';

export function scoreState(state) {
  return Math.max(0, Math.round(
    Number(state.gold || 0)
    + Number(state.reputation || 0) * 12
    + Number(state.floor || 1) * 90
    + Number(state.recipeShards || 0) * 18
    + Number(state.counters.crafted || 0) * 12
    + Number(state.counters.sold || 0) * 18
    + Number(state.counters.victories || 0) * 80
    + Number(state.counters.facilityUpgrades || 0) * 55
    + Number(state.counters.researches || 0) * 90
    + Number(state.counters.tournamentWins || 0) * 220
    + Number(state.counters.judgeMatches || 0) * 8
    + Number(state.counters.judgeCorrect || 0) * 35
    + Number(state.counters.cosmeticsBought || 0) * 35
    + averageStudents(state, 'morale') * 4
  ));
}

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function summaryForState(state) {
  const operationsReport = operationsReportForState(state);
  const productionReport = productionReportForState(state);
  return {
    day: state.day,
    gold: state.gold,
    reputation: state.reputation,
    floor: state.floor,
    recipes: mealTokenCount(state),
    ingredients: inventoryCount(state),
    morale: averageStudents(state, 'morale'),
    facilities: Object.values(state.facilityLevels || {}).reduce((sum, level) => sum + Number(level || 0), 0),
    cosmetics: Array.isArray(state.cosmeticsUnlocked) ? state.cosmeticsUnlocked.length : DEFAULT_UNLOCKED_COSMETICS.length,
    researches: Number(state.counters?.researches || 0),
    tournamentWins: Number(state.counters?.tournamentWins || 0),
    judgeMatches: Number(state.counters?.judgeMatches || 0),
    judgeAccuracy: Number(state.counters?.judgeMatches || 0)
      ? Math.round((Number(state.counters?.judgeCorrect || 0) / Number(state.counters?.judgeMatches || 0)) * 100)
      : 0,
    readinessPct: operationsReport.readinessPct,
    tutorialPct: operationsReport.tutorialPct,
    balanceScore: operationsReport.balanceScore,
    productionScore: productionReport.productionScore,
    productionPhase: productionReport.phase,
    operationStatus: operationsReport.headline,
    score: scoreState(state),
  };
}
