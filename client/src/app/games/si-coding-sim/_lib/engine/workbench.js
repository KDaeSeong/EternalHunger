import { taskPackById, BASE_RESOURCES, SUPPORT_ACTION_LABELS } from '../siCodingSimData.js';
import { applyTaskProgress, projectGradesWithCurrent } from './profile.js';
import {
  hintCost, applyHintSupport, applyRiskSupport, applyResourceDelta, createCompanySupportState,
  getTaskSupportUsage, addLog,
} from './resources.js';
import {
  normalizeState, getCurrentTask, activeTaskList, createTaskWorkspace, outcomeStatus,
} from './state.js';
import { evaluateTask, buildDocumentReviewProgress, supportCost } from './assessment.js';

export function selectTaskPackAction(state, packId) {
  const current = normalizeState(state);
  const pack = taskPackById(packId);
  const firstTask = pack.tasks[0] || null;
  if (!firstTask) return addLog(current, `${pack.label} 과제팩에 표시할 과제가 없습니다.`);
  return addLog({
    ...current,
    activeTasks: [],
    taskSet: {
      id: 'initial',
      packId: pack.id,
      title: pack.title,
      summary: `${pack.label} 원본 task-pack에서 가져온 과제 세트입니다.`,
      sourceSeedId: '',
      rewardScore: pack.rewardScore,
    },
    currentTaskId: firstTask.id,
    resources: { ...BASE_RESOURCES },
    workspaceFiles: { [firstTask.id]: createTaskWorkspace(firstTask) },
    reports: {},
    hintUsage: {},
    companySupport: createCompanySupportState(pack.rewardScore),
    documentReviewByTask: {},
    taskOutcomes: {},
    archivedProjectGrades: projectGradesWithCurrent(current),
    projectEvaluations: [],
    followUpPlan: null,
    generatedSeeds: [],
    selectedSeedId: '',
  }, `${pack.label} 과제팩으로 전환했습니다. 과제 ${pack.tasks.length}개를 불러왔습니다.`);
}

export function taskRows(state) {
  const current = normalizeState(state);
  return activeTaskList(current).map((task) => {
    const outcome = current.taskOutcomes[task.id] || null;
    const hints = Number(current.hintUsage[task.id] || 0);
    return {
      id: task.id,
      projectName: task.projectName,
      client: task.client,
      difficulty: task.difficulty,
      modeLabel: task.modeLabel,
      tags: task.tags || [],
      score: outcome?.score ?? null,
      status: outcome ? outcomeStatus(outcome.score) : '미제출',
      hints,
      hintCount: Array.isArray(task.hints) ? task.hints.length : 0,
      documentCount: Array.isArray(task.documents) ? task.documents.length : 0,
      checkpointCount: Array.isArray(task.documentPlay?.reviewItems) ? task.documentPlay.reviewItems.length : 0,
      executionCount: Array.isArray(task.execution?.tests) ? task.execution.tests.length : 0,
      hiddenExecutionCount: Array.isArray(task.execution?.hiddenTests) ? task.execution.hiddenTests.length : 0,
      checkCount: Array.isArray(task.judge?.checks) ? task.judge.checks.length : 0,
    };
  });
}

export function selectTaskAction(state, taskId) {
  const current = normalizeState(state);
  const tasks = activeTaskList(current);
  const task = tasks.find((item) => item.id === taskId) || tasks[0];
  if (!task) return current;
  const workspaceFiles = {
    ...current.workspaceFiles,
    [task.id]: current.workspaceFiles[task.id] || createTaskWorkspace(task),
  };
  return addLog({
    ...current,
    currentTaskId: task.id,
    workspaceFiles,
  }, `${task.id} 과제를 열었습니다.`);
}

export function resetTaskAction(state, taskId) {
  const current = normalizeState(state);
  const tasks = activeTaskList(current);
  const task = tasks.find((item) => item.id === (taskId || current.currentTaskId)) || tasks[0];
  if (!task) return current;
  return addLog({
    ...current,
    workspaceFiles: {
      ...current.workspaceFiles,
      [task.id]: createTaskWorkspace(task),
    },
    reports: {
      ...current.reports,
      [task.id]: '',
    },
    documentReviewByTask: {
      ...current.documentReviewByTask,
      [task.id]: [],
    },
  }, `${task.id} 작업 파일을 원본 상태로 되돌렸습니다.`);
}

export function updateFileAction(state, taskId, fileId, content) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === taskId) || getCurrentTask(current);
  if (!task || !fileId) return current;
  return {
    ...current,
    updatedAt: new Date().toISOString(),
    workspaceFiles: {
      ...current.workspaceFiles,
      [task.id]: {
        ...(current.workspaceFiles[task.id] || createTaskWorkspace(task)),
        [fileId]: String(content ?? ''),
      },
    },
  };
}

export function updateReportAction(state, taskId, report) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === taskId) || getCurrentTask(current);
  if (!task) return current;
  return {
    ...current,
    updatedAt: new Date().toISOString(),
    reports: {
      ...current.reports,
      [task.id]: String(report ?? ''),
    },
  };
}

export function revealHintAction(state, taskId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === (taskId || current.currentTaskId)) || getCurrentTask(current);
  if (!task) return current;
  const hints = Array.isArray(task.hints) ? task.hints : [];
  const revealed = Number(current.hintUsage[task.id] || 0);
  if (revealed >= hints.length) return addLog(current, '이미 모든 힌트를 열었습니다.');
  const support = getTaskSupportUsage(current, task.id);
  const covered = Number(support.hintCredits || 0) > revealed;
  const resources = covered ? current.resources : applyResourceDelta(current.resources, hintCost(task));
  return addLog({
    ...current,
    resources,
    hintUsage: {
      ...current.hintUsage,
      [task.id]: revealed + 1,
    },
  }, `${task.id} 힌트 ${revealed + 1}/${hints.length}을 확인했습니다.${covered ? ' 회사 지원으로 비용을 보전했습니다.' : ''}`);
}

export function applyCompanySupportAction(state, taskId, action) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === (taskId || current.currentTaskId)) || getCurrentTask(current);
  const actionKey = String(action || '').trim();
  if (!task || !SUPPORT_ACTION_LABELS[actionKey]) return current;
  const cost = supportCost(task, actionKey);
  if (current.companySupport.cashReserve < cost) {
    return addLog(current, `회사 지원 예비비가 부족합니다. 필요 ${cost}pt, 보유 ${current.companySupport.cashReserve}pt.`);
  }

  if (actionKey === 'hint') {
    return applyHintSupport(current, task, cost);
  }
  if (actionKey === 'risk') {
    return applyRiskSupport(current, task, cost);
  }
  return current;
}

export function toggleDocumentReviewAction(state, taskId, itemId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === (taskId || current.currentTaskId)) || getCurrentTask(current);
  if (!task || !itemId) return current;
  const validIds = new Set((task.documentPlay?.reviewItems || []).map((item) => item.id));
  if (!validIds.has(itemId)) return current;
  const selected = new Set(current.documentReviewByTask[task.id] || []);
  if (selected.has(itemId)) selected.delete(itemId);
  else selected.add(itemId);
  return {
    ...current,
    updatedAt: new Date().toISOString(),
    documentReviewByTask: {
      ...current.documentReviewByTask,
      [task.id]: Array.from(selected),
    },
  };
}

export function submitTaskAction(state, taskId) {
  let current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === (taskId || current.currentTaskId)) || getCurrentTask(current);
  if (!task) return current;
  const outcome = evaluateTask(task, current);
  const previous = current.taskOutcomes[task.id];
  const resources = applyResourceDelta(current.resources, outcome.resourceDelta);
  const progress = applyTaskProgress(current.playerProfile, task, previous, outcome);
  current = {
    ...current,
    resources,
    playerProfile: progress.profile,
    taskOutcomes: {
      ...current.taskOutcomes,
      [task.id]: {
        ...outcome,
        submittedAt: new Date().toISOString(),
      },
    },
  };
  if (progress.log.length) {
    current = addLog(current, `성장 적용: ${progress.log.join(', ')}`);
  }
  const improved = previous ? Math.max(0, outcome.score - Number(previous.score || 0)) : outcome.score;
  return addLog(current, `${task.id} 검수 ${outcome.score}점. ${outcomeStatus(outcome.score)}${improved ? `, 개선 +${improved}` : ''}.`);
}

export function getFileContent(state, taskId, fileId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === taskId) || getCurrentTask(current);
  if (!task || !fileId) return '';
  const workspace = current.workspaceFiles[task.id] || createTaskWorkspace(task);
  return workspace[fileId] ?? '';
}

export function getRevealedHints(state, taskId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === taskId) || getCurrentTask(current);
  if (!task) return [];
  const revealed = Number(current.hintUsage[task.id] || 0);
  return (task.hints || []).slice(0, revealed);
}

export function getReportText(state, taskId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === taskId) || getCurrentTask(current);
  if (!task) return '';
  return current.reports[task.id] || '';
}

export function getDocumentReviewProgress(state, taskId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === taskId) || getCurrentTask(current);
  return buildDocumentReviewProgress(task, current);
}
