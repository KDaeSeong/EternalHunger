import { DEFAULT_TASK_PACK_ID, taskPackById } from './siCodingSimData.js';
import { normalizePlayerProfile, projectGradesWithCurrent, resolvePlayerCareer } from './engine/profile.js';
import { normalizeState, activeTaskList } from './engine/state.js';
import { buildProjectDocumentMetrics } from './engine/assessment.js';
import { scoreState } from './engine/nextProject.js';
import {
  taskPackAuditReport, submissionComparisonReport, portingCompletionReport,
} from './engine/reports.js';

export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  DEFAULT_TASK_PACK_ID,
  TASK_PACKS,
  DEFAULT_TASK_PACK,
  TASKS,
  taskPackById,
  BASE_RESOURCES,
  DIFFICULTY_WEIGHT,
  SUPPORT_ACTIONS,
  SUPPORT_ACTION_LABELS,
  CORE_STAT_DEFS,
  DOMAIN_SKILL_DEFS,
  TRAIT_DEFS,
  PROJECT_SEED_GROUPS,
} from './siCodingSimData.js';
export {
  createNewState, normalizeState, getCurrentTask, getActiveTasks, taskPackRows,
} from './engine/state.js';
export {
  selectTaskPackAction, taskRows, selectTaskAction, resetTaskAction, updateFileAction,
  updateReportAction, revealHintAction, applyCompanySupportAction, toggleDocumentReviewAction,
  submitTaskAction, getFileContent, getRevealedHints, getReportText, getDocumentReviewProgress,
} from './engine/workbench.js';
export {
  evaluateProjectAction, selectProjectSeedAction, startSelectedProjectSeedAction, scoreState,
} from './engine/nextProject.js';
export {
  projectProgressRows, companySupportSummary, projectSeedRoadmap, playerProfileSummary,
  passiveInsightRows, taskPackAuditReport, submissionComparisonReport, portingCompletionReport,
} from './engine/reports.js';

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function summaryForState(state) {
  const current = normalizeState(state);
  const tasks = activeTaskList(current);
  const outcomes = Object.values(current.taskOutcomes || {});
  const averageScore = outcomes.length
    ? Math.round(outcomes.reduce((sum, outcome) => sum + Number(outcome.score || 0), 0) / outcomes.length)
    : 0;
  const profile = normalizePlayerProfile(current.playerProfile);
  const career = resolvePlayerCareer(profile, projectGradesWithCurrent(current));
  const taskPack = taskPackById(current.taskSet?.packId || DEFAULT_TASK_PACK_ID);
  const audit = taskPackAuditReport(current);
  const comparison = submissionComparisonReport(current);
  const porting = portingCompletionReport(current);
  return {
    currentTaskId: current.currentTaskId,
    taskPackId: current.activeTasks.length ? current.taskSet?.id || '' : taskPack.id,
    taskPackLabel: current.activeTasks.length ? current.taskSet?.title || '생성 현장' : taskPack.label,
    taskSetTitle: current.taskSet?.title || '',
    submittedTasks: outcomes.length,
    totalTasks: tasks.length,
    averageScore,
    documentMissing: buildProjectDocumentMetrics(current).missingRequiredCount,
    supportReserve: current.companySupport.cashReserve,
    supportSpent: current.companySupport.totalSpent,
    nextSeedCount: current.generatedSeeds.length,
    selectedSeed: current.generatedSeeds.find((seed) => seed.id === current.selectedSeedId)?.projectName || '',
    stamina: current.resources.stamina,
    mentality: current.resources.mentality,
    clientTrust: current.resources.clientTrust,
    techDebt: current.resources.techDebt,
    careerRank: career.rankTitle,
    reputation: career.reputationLabel,
    improvedRuns: profile.totalImprovedRuns,
    perfectRuns: profile.perfectRuns,
    taskPackAuditScore: audit.averageAuditScore,
    taskPackAuditGrade: audit.grade,
    deliveryScore: comparison.deliveryScore,
    deliveryTier: comparison.tier,
    portingCompletionPct: porting.completionPct,
    portingReady: porting.ready,
    score: scoreState(current),
  };
}
