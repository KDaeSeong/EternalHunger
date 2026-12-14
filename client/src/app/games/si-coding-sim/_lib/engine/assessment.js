import { SUPPORT_ACTIONS } from '../siCodingSimData.js';
import { getEffectiveReportMinLength } from './profile.js';
import { calculateResourceDelta } from './resources.js';
import { normalizeState, activeTaskList, createTaskWorkspace } from './state.js';

export function evaluateTask(task, state) {
  const workspace = state.workspaceFiles[task.id] || createTaskWorkspace(task);
  const report = state.reports[task.id] || '';
  const source = `${Object.values(workspace).join('\n\n')}\n\n${report}`;
  const results = (task.judge?.checks || []).map((check, index) => {
    const passed = (check.rules || []).every((rule) => evaluateRule(rule, source));
    return {
      label: check.label || check.title || `검수 ${index + 1}`,
      passed,
      rules: check.rules || [],
    };
  });
  const effectiveReportMinLength = getEffectiveReportMinLength(task, state);
  if (effectiveReportMinLength > 0) {
    results.push({
      label: `작업 보고 ${task.reportMinLength}자 이상`,
      passed: report.trim().length >= effectiveReportMinLength,
      rules: [{ type: 'reportMinLength', value: effectiveReportMinLength }],
    });
  }
  const documentResult = buildDocumentReviewResult(task, state);
  if (documentResult) results.push(documentResult);
  const passCount = results.filter((result) => result.passed).length;
  const score = results.length ? Math.round((passCount / results.length) * 100) : 0;
  const riskOpenCount = results.length - passCount;
  const resourceDelta = calculateResourceDelta(task, score, riskOpenCount, state);
  return {
    taskId: task.id,
    score,
    passCount,
    totalChecks: results.length,
    riskOpenCount,
    results,
    resourceDelta,
  };
}

export function buildDocumentReviewProgress(task, state) {
  const reviewItems = task?.documentPlay?.reviewItems || [];
  const selectedIds = new Set(state?.documentReviewByTask?.[task?.id] || []);
  const requiredItems = reviewItems.filter((item) => item.required);
  const checkedRequired = requiredItems.filter((item) => selectedIds.has(item.id));
  const missingRequired = requiredItems.filter((item) => !selectedIds.has(item.id));
  const wrongSelected = reviewItems.filter((item) => selectedIds.has(item.id) && !item.required);
  const allowWrongSelections = Number(task?.documentPlay?.allowWrongSelections || 0);
  return {
    totalCount: reviewItems.length,
    selectedIds: Array.from(selectedIds),
    selectedCount: selectedIds.size,
    requiredCount: requiredItems.length,
    checkedRequiredCount: checkedRequired.length,
    missingRequired,
    missingRequiredCount: missingRequired.length,
    wrongSelected,
    wrongSelectedCount: wrongSelected.length,
    allowWrongSelections,
    passed: missingRequired.length === 0 && wrongSelected.length <= allowWrongSelections,
  };
}

function buildDocumentReviewResult(task, state) {
  if (!task?.documentPlay) return null;
  const progress = buildDocumentReviewProgress(task, state);
  const missingLabels = progress.missingRequired.map((item) => item.title).join(', ');
  const wrongLabels = progress.wrongSelected.map((item) => item.title).join(', ');
  const detailParts = [
    `핵심 요구 ${progress.checkedRequiredCount}/${progress.requiredCount}`,
    progress.missingRequiredCount ? `누락: ${missingLabels}` : '',
    progress.wrongSelectedCount ? `재확인: ${wrongLabels}` : '',
  ].filter(Boolean);
  return {
    label: task.documentPlay.title || '문서 핵심 요구 확인',
    passed: progress.passed,
    resultType: 'document',
    missingRequiredCount: progress.missingRequiredCount,
    wrongSelectedCount: progress.wrongSelectedCount,
    rules: [{ type: 'documentReview', value: detailParts.join(' · ') }],
  };
}

export function buildProjectDocumentMetrics(state) {
  const current = normalizeState(state);
  return activeTaskList(current).reduce((summary, task) => {
    if (!task.documentPlay) return summary;
    const progress = buildDocumentReviewProgress(task, current);
    summary.taskCount += 1;
    summary.requiredCount += progress.requiredCount;
    summary.checkedRequiredCount += progress.checkedRequiredCount;
    summary.missingRequiredCount += progress.missingRequiredCount;
    summary.wrongSelectedCount += progress.wrongSelectedCount;
    summary.allowedWrongCount += progress.allowWrongSelections;
    if (progress.passed) summary.passedTaskCount += 1;
    return summary;
  }, {
    taskCount: 0,
    passedTaskCount: 0,
    requiredCount: 0,
    checkedRequiredCount: 0,
    missingRequiredCount: 0,
    wrongSelectedCount: 0,
    allowedWrongCount: 0,
  });
}

function evaluateRule(rule, sourceInput) {
  const source = String(sourceInput || '');
  const lowerSource = source.toLowerCase();
  if (rule.type === 'includes') {
    return includesText(source, lowerSource, rule.value);
  }
  if (rule.type === 'notIncludes') {
    return !includesText(source, lowerSource, rule.value);
  }
  if (rule.type === 'anyIncludes') {
    return (rule.values || []).some((value) => includesText(source, lowerSource, value));
  }
  return false;
}

function includesText(source, lowerSource, value) {
  const text = String(value || '');
  if (!text) return true;
  return source.includes(text) || lowerSource.includes(text.toLowerCase());
}

export function supportCost(task, action) {
  const byDifficulty = SUPPORT_ACTIONS[action]?.costPtByDifficulty || {};
  return Number(byDifficulty[task?.difficulty] || byDifficulty.Normal || 10);
}
