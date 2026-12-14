import { DEFAULT_TASK_PACK_ID, TASK_PACKS, taskPackById, BASE_RESOURCES } from '../siCodingSimData.js';
import { createPlayerProfile, normalizePlayerProfile, normalizeArchivedProjectGrades } from './profile.js';
import { normalizeTaskSet } from './generatedTasks.js';
import { createCompanySupportState, normalizeCompanySupport } from './resources.js';

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  const pack = taskPackById(options.taskPackId || DEFAULT_TASK_PACK_ID);
  const firstTask = pack.tasks[0];
  return {
    runId: options.runId || `si-${Date.now().toString(36)}`,
    startedAt: now,
    updatedAt: now,
    currentTaskId: firstTask?.id || '',
    activeTasks: [],
    taskSet: {
      id: 'initial',
      packId: pack.id,
      title: pack.title,
      summary: `${pack.label} 원본 task-pack에서 가져온 과제 세트입니다.`,
      sourceSeedId: '',
      rewardScore: pack.rewardScore,
    },
    resources: { ...BASE_RESOURCES },
    workspaceFiles: firstTask ? { [firstTask.id]: createTaskWorkspace(firstTask) } : {},
    reports: {},
    hintUsage: {},
    companySupport: createCompanySupportState(pack.rewardScore),
    documentReviewByTask: {},
    taskOutcomes: {},
    playerProfile: createPlayerProfile(),
    archivedProjectGrades: {},
    projectEvaluations: [],
    followUpPlan: null,
    generatedSeeds: [],
    selectedSeedId: '',
    log: ['SI 코딩 시뮬레이터 현장이 시작됐습니다. 문서와 코드를 보고 패치한 뒤 검수를 실행하세요.'],
  };
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  return {
    ...base,
    ...value,
    activeTasks: Array.isArray(value.activeTasks) && value.activeTasks.length ? value.activeTasks : [],
    taskSet: normalizeTaskSet(value.taskSet),
    resources: { ...base.resources, ...(value.resources || {}) },
    workspaceFiles: value.workspaceFiles && typeof value.workspaceFiles === 'object' ? value.workspaceFiles : base.workspaceFiles,
    reports: value.reports && typeof value.reports === 'object' ? value.reports : {},
    hintUsage: value.hintUsage && typeof value.hintUsage === 'object' ? value.hintUsage : {},
    companySupport: normalizeCompanySupport(value.companySupport),
    documentReviewByTask: value.documentReviewByTask && typeof value.documentReviewByTask === 'object' ? normalizeDocumentReviewByTask(value.documentReviewByTask) : {},
    taskOutcomes: value.taskOutcomes && typeof value.taskOutcomes === 'object' ? value.taskOutcomes : {},
    playerProfile: normalizePlayerProfile(value.playerProfile),
    archivedProjectGrades: normalizeArchivedProjectGrades(value.archivedProjectGrades),
    projectEvaluations: Array.isArray(value.projectEvaluations) ? value.projectEvaluations.slice(0, 1) : [],
    followUpPlan: value.followUpPlan && typeof value.followUpPlan === 'object' ? value.followUpPlan : null,
    generatedSeeds: Array.isArray(value.generatedSeeds) ? value.generatedSeeds : [],
    selectedSeedId: String(value.selectedSeedId || ''),
    log: Array.isArray(value.log) ? value.log.slice(0, 120) : base.log,
  };
}

export function getCurrentTask(state) {
  const current = normalizeState(state);
  const tasks = activeTaskList(current);
  return tasks.find((task) => task.id === current.currentTaskId) || tasks[0] || null;
}

export function getActiveTasks(state) {
  return activeTaskList(normalizeState(state));
}

export function taskPackRows(state) {
  const current = normalizeState(state);
  const activePackId = current.activeTasks.length ? '' : current.taskSet?.packId || DEFAULT_TASK_PACK_ID;
  return TASK_PACKS.map((pack) => ({
    id: pack.id,
    label: pack.label,
    title: pack.title,
    version: pack.version,
    taskCount: pack.tasks.length,
    rewardScore: pack.rewardScore,
    selected: pack.id === activePackId,
  }));
}

export function activeTaskList(state) {
  if (Array.isArray(state?.activeTasks) && state.activeTasks.length) return state.activeTasks;
  return taskPackById(state?.taskSet?.packId || DEFAULT_TASK_PACK_ID).tasks;
}

export function createTaskWorkspace(task) {
  return Object.fromEntries((task.files || []).map((file) => [file.id, String(file.content || '')]));
}

export function outcomeStatus(score) {
  if (score === 100) return '완벽';
  if (score >= 75) return '부분 통과';
  return '위험';
}

function normalizeDocumentReviewByTask(value) {
  return Object.fromEntries(Object.entries(value || {}).map(([taskId, entry]) => {
    if (Array.isArray(entry)) return [taskId, entry.map((item) => String(item || '').trim()).filter(Boolean)];
    if (entry && typeof entry === 'object' && Array.isArray(entry.selectedIds)) {
      return [taskId, entry.selectedIds.map((item) => String(item || '').trim()).filter(Boolean)];
    }
    return [taskId, []];
  }));
}
