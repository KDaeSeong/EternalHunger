import {
  DEFAULT_TASK_PACK_ID, TASK_PACKS, taskPackById, DIFFICULTY_WEIGHT, SUPPORT_ACTION_LABELS,
  CORE_STAT_DEFS, DOMAIN_SKILL_DEFS, TRAIT_DEFS, PROJECT_SEED_GROUPS,
} from '../siCodingSimData.js';
import {
  normalizePlayerProfile, projectGradesWithCurrent, resolvePlayerCareer, getEffectiveReportMinLength,
  isHotfixTask, clamp,
} from './profile.js';
import { getTaskSupportUsage } from './resources.js';
import { normalizeState, getCurrentTask, activeTaskList } from './state.js';
import { buildProjectDocumentMetrics, supportCost } from './assessment.js';
import { scoreState } from './nextProject.js';

export function projectProgressRows(state) {
  const current = normalizeState(state);
  const groups = new Map();
  activeTaskList(current).forEach((task) => {
    const projectName = task.projectName || task.client || '미분류 프로젝트';
    if (!groups.has(projectName)) {
      groups.set(projectName, {
        projectName,
        firstTaskId: task.id,
        totalTasks: 0,
        submittedTasks: 0,
        perfectTasks: 0,
        partialTasks: 0,
        riskyTasks: 0,
        documentTasks: 0,
        executionTasks: 0,
        totalScore: 0,
        active: false,
      });
    }
    const group = groups.get(projectName);
    const outcome = current.taskOutcomes[task.id] || null;
    group.totalTasks += 1;
    group.documentTasks += (task.documentPlay || (task.documents || []).length) ? 1 : 0;
    group.executionTasks += (task.execution?.enabled || (task.execution?.tests || []).length) ? 1 : 0;
    group.active = group.active || task.id === current.currentTaskId;
    if (outcome) {
      const score = Number(outcome.score || 0);
      group.submittedTasks += 1;
      group.totalScore += score;
      if (score === 100) group.perfectTasks += 1;
      else if (score >= 75) group.partialTasks += 1;
      else group.riskyTasks += 1;
    }
  });
  return Array.from(groups.values()).map((group) => ({
    ...group,
    progressPct: Math.round((group.submittedTasks / Math.max(1, group.totalTasks)) * 100),
    averageScore: group.submittedTasks ? Math.round(group.totalScore / group.submittedTasks) : 0,
  }));
}

export function companySupportSummary(state, taskId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === (taskId || current.currentTaskId)) || getCurrentTask(current);
  if (!task) {
    return {
      cashReserve: current.companySupport.cashReserve,
      totalSpent: current.companySupport.totalSpent,
      entries: current.companySupport.entries,
      actions: [],
    };
  }
  const usage = getTaskSupportUsage(current, task.id);
  const outcome = current.taskOutcomes[task.id] || null;
  const revealedHints = Number(current.hintUsage[task.id] || 0);
  const hintCostValue = supportCost(task, 'hint');
  const riskCostValue = supportCost(task, 'risk');
  const openRiskCount = Number(outcome?.riskOpenCount || 0);
  return {
    cashReserve: current.companySupport.cashReserve,
    totalSpent: current.companySupport.totalSpent,
    entries: current.companySupport.entries,
    usage,
    revealedHints,
    openRiskCount,
    actions: [
      {
        key: 'hint',
        title: SUPPORT_ACTION_LABELS.hint.title,
        detail: `${SUPPORT_ACTION_LABELS.hint.detail} 현재 힌트 ${revealedHints}/${task.hints?.length || 0}회, 보전 ${usage.hintCredits || 0}회.`,
        cost: hintCostValue,
        disabled: current.companySupport.cashReserve < hintCostValue || Number(usage.hintCredits || 0) >= Math.max(1, task.hints?.length || 0),
      },
      {
        key: 'risk',
        title: SUPPORT_ACTION_LABELS.risk.title,
        detail: outcome ? `${SUPPORT_ACTION_LABELS.risk.detail} 현재 열린 리스크 ${openRiskCount}건.` : '제출 후 열린 리스크가 생기면 QA 지원을 투입할 수 있습니다.',
        cost: riskCostValue,
        disabled: current.companySupport.cashReserve < riskCostValue || !outcome || openRiskCount <= 0,
      },
    ],
  };
}

export function projectSeedRoadmap(state) {
  const current = normalizeState(state);
  const evaluation = current.projectEvaluations[0] || null;
  const selectedSeed = current.generatedSeeds.find((seed) => seed.id === current.selectedSeedId) || current.generatedSeeds[0] || null;
  return {
    evaluation,
    followUpPlan: current.followUpPlan,
    generatedSeeds: current.generatedSeeds,
    selectedSeed,
    seedGroups: PROJECT_SEED_GROUPS.map((group) => ({
      id: group.id,
      label: group.label,
      templateCount: group.templates.length,
    })),
  };
}

export function playerProfileSummary(state, taskId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === (taskId || current.currentTaskId)) || getCurrentTask(current);
  const profile = normalizePlayerProfile(current.playerProfile);
  const career = resolvePlayerCareer(profile, projectGradesWithCurrent(current));
  const passiveRows = passiveInsightRows(current, task?.id);
  return {
    totalImprovedRuns: profile.totalImprovedRuns,
    perfectRuns: profile.perfectRuns,
    lastProgressLog: profile.lastProgressLog,
    career,
    statRows: CORE_STAT_DEFS.map((item) => ({
      ...item,
      level: profile.coreStats[item.key] || 0,
      xp: profile.coreXp[item.key] || 0,
    })),
    domainRows: DOMAIN_SKILL_DEFS.map((item) => ({
      ...item,
      level: profile.domainSkills[item.key] || 0,
      xp: profile.domainXp[item.key] || 0,
    })),
    traitRows: Object.entries(TRAIT_DEFS).map(([key, item]) => ({
      key,
      ...item,
      unlocked: profile.unlockedTraits.includes(key),
    })),
    passiveRows,
  };
}

export function passiveInsightRows(state, taskId) {
  const current = normalizeState(state);
  const task = activeTaskList(current).find((item) => item.id === (taskId || current.currentTaskId)) || getCurrentTask(current);
  if (!task) return [];
  const profile = normalizePlayerProfile(current.playerProfile);
  const rows = [];
  const recommendedFile = getRecommendedFile(task, profile);
  if (recommendedFile) {
    rows.push({ id: 'recommended-file', label: '추천 시작 파일', detail: recommendedFile.path || recommendedFile.name || recommendedFile.id });
  }
  const effectiveReportMinLength = getEffectiveReportMinLength(task, current);
  if (effectiveReportMinLength !== Number(task.reportMinLength || 0)) {
    rows.push({ id: 'report-relief', label: '문서화 보정', detail: `보고 최소 길이 ${Number(task.reportMinLength || 0)}자 -> ${effectiveReportMinLength}자` });
  }
  if (profile.unlockedTraits.includes('hotfixConstitution') && isHotfixTask(task)) {
    rows.push({ id: 'hotfix-trait', label: '핫픽스 체질', detail: '긴급 수정 과제의 피로와 기술부채 부담을 줄입니다.' });
  }
  if (profile.unlockedTraits.includes('codeSmellHunter')) {
    rows.push({ id: 'code-smell', label: '코드 스멜 추적자', detail: '부분 성공 이상 제출에서 기술부채 증가를 억제합니다.' });
  }
  Object.entries(task.passiveInsights || {}).forEach(([key, value]) => {
    rows.push({ id: `task-${key}`, label: key, detail: value });
  });
  return rows.slice(0, 8);
}

export function taskPackAuditReport(state) {
  const current = normalizeState(state);
  const tasks = activeTaskList(current);
  const rows = tasks.map((task) => {
    const documentCount = Array.isArray(task.documents) ? task.documents.length : 0;
    const checkpointCount = Array.isArray(task.documentPlay?.reviewItems) ? task.documentPlay.reviewItems.length : 0;
    const publicTests = Array.isArray(task.execution?.tests) ? task.execution.tests.length : 0;
    const hiddenTests = Array.isArray(task.execution?.hiddenTests) ? task.execution.hiddenTests.length : 0;
    const staticChecks = Array.isArray(task.judge?.checks) ? task.judge.checks.length : 0;
    const editableFiles = (task.files || []).filter((file) => file.editable !== false).length;
    const hintCount = Array.isArray(task.hints) ? task.hints.length : 0;
    const difficultyWeight = DIFFICULTY_WEIGHT[task.difficulty] || 1.25;
    const coverageScore = Math.min(44, staticChecks * 8 + publicTests * 7 + hiddenTests * 5 + checkpointCount * 4);
    const supportScore = Math.min(24, documentCount * 5 + hintCount * 4 + editableFiles * 3);
    const complexityScore = Math.min(32, Math.round(difficultyWeight * 10 + editableFiles * 4 + checkpointCount * 2 + staticChecks * 2));
    const auditScore = clamp(Math.round(coverageScore + supportScore + complexityScore), 0, 100);
    const blockers = [
      staticChecks + publicTests + hiddenTests === 0 ? '검수 규칙 없음' : '',
      checkpointCount === 0 ? '문서 체크 없음' : '',
      hintCount === 0 ? '힌트 없음' : '',
      editableFiles === 0 ? '수정 파일 없음' : '',
    ].filter(Boolean);
    return {
      id: task.id,
      projectName: task.projectName || task.client || '미분류',
      difficulty: task.difficulty || 'Normal',
      modeLabel: task.modeLabel || 'patch',
      documentCount,
      checkpointCount,
      publicTests,
      hiddenTests,
      staticChecks,
      editableFiles,
      hintCount,
      auditScore,
      blockers,
      status: blockers.length ? '보강 필요' : auditScore >= 80 ? '양호' : auditScore >= 62 ? '점검' : '부족',
    };
  });
  const totalTasks = rows.length;
  const difficultyCounts = rows.reduce((acc, row) => {
    acc[row.difficulty] = Number(acc[row.difficulty] || 0) + 1;
    return acc;
  }, {});
  const averageAuditScore = totalTasks
    ? Math.round(rows.reduce((sum, row) => sum + row.auditScore, 0) / totalTasks)
    : 0;
  const docTaskCount = rows.filter((row) => row.documentCount || row.checkpointCount).length;
  const executionTaskCount = rows.filter((row) => row.publicTests || row.hiddenTests || row.staticChecks).length;
  const hintTaskCount = rows.filter((row) => row.hintCount).length;
  const hardRatio = totalTasks ? Math.round((Number(difficultyCounts.Hard || 0) / totalTasks) * 100) : 0;
  const issueRows = rows
    .filter((row) => row.blockers.length || row.auditScore < 70)
    .sort((a, b) => a.auditScore - b.auditScore || a.id.localeCompare(b.id, 'ko-KR'));
  const warnings = [
    hardRatio >= 55 ? `Hard 비중 ${hardRatio}%로 피로도가 높습니다.` : '',
    docTaskCount < Math.ceil(totalTasks * 0.45) ? '문서 체크 과제가 부족합니다.' : '',
    executionTaskCount < totalTasks ? '실행/정적 검수 없는 과제가 있습니다.' : '',
    hintTaskCount < totalTasks ? '힌트가 없는 과제가 있습니다.' : '',
    issueRows.length ? `보강 후보 ${issueRows.length}개가 있습니다.` : '',
  ].filter(Boolean);
  const selectedPack = current.activeTasks.length ? null : taskPackById(current.taskSet?.packId || DEFAULT_TASK_PACK_ID);
  return {
    title: current.taskSet?.title || selectedPack?.title || 'SI Coding Sim 과제팩',
    packLabel: current.activeTasks.length ? '생성 현장' : selectedPack?.label || '',
    totalTasks,
    averageAuditScore,
    docTaskCount,
    executionTaskCount,
    hintTaskCount,
    hardRatio,
    difficultyCounts,
    issueRows,
    rows,
    warnings,
    grade: averageAuditScore >= 85 && !warnings.length ? 'A' : averageAuditScore >= 75 ? 'B' : averageAuditScore >= 62 ? 'C' : 'D',
  };
}

export function submissionComparisonReport(state) {
  const current = normalizeState(state);
  const tasks = activeTaskList(current);
  const outcomes = Object.values(current.taskOutcomes || {});
  const submittedTasks = outcomes.length;
  const totalTasks = tasks.length;
  const averageScore = submittedTasks
    ? Math.round(outcomes.reduce((sum, outcome) => sum + Number(outcome.score || 0), 0) / submittedTasks)
    : 0;
  const fullPassCount = outcomes.filter((outcome) => Number(outcome.score || 0) === 100).length;
  const riskOpenCount = outcomes.reduce((sum, outcome) => sum + Number(outcome.riskOpenCount || 0), 0);
  const documentMetrics = buildProjectDocumentMetrics(current);
  const documentPenalty = documentMetrics.missingRequiredCount + Math.max(0, documentMetrics.wrongSelectedCount - documentMetrics.allowedWrongCount);
  const completionPct = Math.round((submittedTasks / Math.max(1, totalTasks)) * 100);
  const score = scoreState(current);
  const resourceScore = Math.round(
    Number(current.resources.stamina || 0) * 0.18
    + Number(current.resources.mentality || 0) * 0.18
    + Number(current.resources.clientTrust || 0) * 0.42
    - Number(current.resources.techDebt || 0) * 0.22
  );
  const deliveryScore = clamp(Math.round(
    completionPct * 0.32
    + averageScore * 0.34
    + (fullPassCount / Math.max(1, totalTasks)) * 100 * 0.18
    + resourceScore * 0.16
    - riskOpenCount * 2
    - documentPenalty * 4
  ), 0, 100);
  const benchmarkRows = [
    {
      id: 'community',
      label: '커뮤니티 평균',
      target: 62,
      detail: '절반 이상 제출, 평균 70점대, 리스크 일부 허용',
    },
    {
      id: 'experienced',
      label: '숙련자 기준',
      target: 78,
      detail: '대부분 제출, 문서 누락 0~1개, 열린 리스크 3개 이하',
    },
    {
      id: 'delivery',
      label: '납품 안정권',
      target: 88,
      detail: '전 과제 제출, 평균 90점 이상, 신뢰와 기술부채 안정',
    },
  ].map((row) => ({
    ...row,
    delta: deliveryScore - row.target,
    status: deliveryScore >= row.target ? '도달' : '미달',
  }));
  const metricRows = [
    { id: 'completion', label: '제출률', value: `${submittedTasks}/${totalTasks}`, target: '100%', ok: submittedTasks === totalTasks },
    { id: 'average', label: '평균 점수', value: `${averageScore}점`, target: '90점+', ok: averageScore >= 90 },
    { id: 'perfect', label: '완전 통과', value: `${fullPassCount}/${totalTasks}`, target: '전 과제', ok: fullPassCount === totalTasks },
    { id: 'risk', label: '열린 리스크', value: `${riskOpenCount}건`, target: '3건 이하', ok: riskOpenCount <= 3 },
    { id: 'docs', label: '문서 누락', value: `${documentPenalty}건`, target: '0건', ok: documentPenalty === 0 },
    { id: 'resources', label: '자원 상태', value: `체력 ${current.resources.stamina} / 신뢰 ${current.resources.clientTrust} / 부채 ${current.resources.techDebt}`, target: '신뢰 60+ / 부채 45-', ok: current.resources.clientTrust >= 60 && current.resources.techDebt <= 45 },
  ];
  const recommendations = [
    submittedTasks < totalTasks ? '미제출 과제를 먼저 제출해 비교 표본을 채우세요.' : '',
    averageScore < 90 ? '부분 통과 과제는 실패 규칙부터 다시 확인하는 편이 좋습니다.' : '',
    documentPenalty > 0 ? '문서 체크포인트의 필수 요구와 함정 선택을 재검토하세요.' : '',
    riskOpenCount > 3 ? '회사 지원의 QA 완충을 리스크 큰 과제에 먼저 쓰세요.' : '',
    current.resources.techDebt > 45 ? '기술부채가 높아 다음 현장 시작 자원이 나빠질 수 있습니다.' : '',
  ].filter(Boolean);
  return {
    deliveryScore,
    score,
    submittedTasks,
    totalTasks,
    averageScore,
    fullPassCount,
    riskOpenCount,
    documentPenalty,
    completionPct,
    benchmarkRows,
    metricRows,
    recommendations,
    tier: deliveryScore >= 88 ? '납품 안정권' : deliveryScore >= 78 ? '숙련자권' : deliveryScore >= 62 ? '평균권' : '연습권',
  };
}

export function portingCompletionReport(state) {
  const current = normalizeState(state);
  const audit = taskPackAuditReport(current);
  const comparison = submissionComparisonReport(current);
  const seedRoadmap = projectSeedRoadmap(current);
  const activeTasks = activeTaskList(current);
  const totalSourceTasks = TASK_PACKS.reduce((sum, pack) => sum + pack.tasks.length, 0);
  const executionRows = audit.rows.filter((row) => row.publicTests || row.hiddenTests || row.staticChecks);
  const documentRows = audit.rows.filter((row) => row.documentCount || row.checkpointCount);
  const hardRows = audit.rows.filter((row) => row.difficulty === 'Hard');

  const rows = [
    {
      id: 'source-packs',
      label: '원본 현장팩',
      value: `${TASK_PACKS.length}팩 · ${totalSourceTasks}과제`,
      detail: `현재 현장 ${activeTasks.length}과제를 포함해 Step U~AQ/AR 계열을 전환했습니다.`,
      ready: TASK_PACKS.length >= 10 && totalSourceTasks >= activeTasks.length,
    },
    {
      id: 'browser-sandbox',
      label: '브라우저 샌드박스 판정',
      value: `실행형 ${executionRows.length}/${audit.totalTasks}`,
      detail: `공개 테스트, 숨김 테스트, 정적 문자열 판정을 브라우저 플레이 루프 안에서 재현합니다.`,
      ready: executionRows.length > 0 && audit.averageAuditScore >= 70,
    },
    {
      id: 'community-challenge',
      label: '커뮤니티 챌린지 기준',
      value: `${comparison.benchmarkRows.length}개 기준선`,
      detail: '커뮤니티 평균, 숙련자 기준, 납품 안정권을 전적 기록용 요약과 같은 지표로 비교합니다.',
      ready: comparison.benchmarkRows.length >= 3 && comparison.metricRows.length >= 6,
    },
    {
      id: 'long-term-balance',
      label: '장기 밸런스 확장',
      value: `${seedRoadmap.seedGroups.length}계열 · Hard ${hardRows.length}개`,
      detail: `후속 현장 후보, 회사 지원, 문서/실행 과제 비율을 장기 피로도 기준으로 감시합니다.`,
      ready: seedRoadmap.seedGroups.length >= 4 && documentRows.length > 0 && hardRows.length > 0,
    },
  ];
  const readyRows = rows.filter((row) => row.ready).length;
  const completionPct = Math.round((readyRows / Math.max(1, rows.length)) * 100);
  const recommendations = [
    comparison.completionPct < 100 ? '미제출 과제를 제출하면 커뮤니티 기준선 비교가 더 정확해집니다.' : '',
    audit.warnings.length ? audit.warnings[0] : '',
    seedRoadmap.followUpPlan ? '프로젝트 종료 후 생성된 후보로 장기 밸런스를 계속 확인할 수 있습니다.' : '프로젝트 종료 판정을 실행하면 후속 현장 후보가 열립니다.',
  ].filter(Boolean);

  return {
    completionPct,
    ready: completionPct >= 100,
    headline: `이식 감사 ${completionPct}% · 과제팩 ${TASK_PACKS.length}개 · 납품 ${comparison.deliveryScore}점`,
    rows,
    recommendations: [...new Set(recommendations)].slice(0, 4),
  };
}

function getRecommendedFile(task, profileValue) {
  const profile = normalizePlayerProfile(profileValue);
  if (profile.coreStats.analysis < 5 && !profile.unlockedTraits.includes('requirementDetective')) return null;
  const editableFiles = (task?.files || []).filter((file) => file.editable !== false);
  if (!editableFiles.length) return null;
  const counts = Object.create(null);
  (task?.judge?.checks || []).forEach((check) => {
    (check.rules || []).forEach((rule) => {
      if (rule.fileId) counts[rule.fileId] = (counts[rule.fileId] || 0) + 1;
    });
  });
  return editableFiles
    .map((file) => ({ file, count: counts[file.id] || 0 }))
    .sort((a, b) => b.count - a.count)[0]?.file || editableFiles[0];
}
