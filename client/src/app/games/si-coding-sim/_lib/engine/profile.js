import { CORE_STAT_DEFS, DOMAIN_SKILL_DEFS, TRAIT_DEFS } from '../siCodingSimData.js';

const COMPLETED_PROJECT_GRADES = ['S', 'A', 'B', 'C', 'FAIL'];

export function createPlayerProfile() {
  return {
    coreStats: {
      analysis: 4,
      implementation: 4,
      debugging: 4,
      refactoring: 3,
      testing: 3,
      communication: 3,
      focus: 4,
    },
    coreXp: Object.fromEntries(CORE_STAT_DEFS.map((item) => [item.key, 0])),
    domainSkills: {
      backend: 1,
      database: 1,
      legacy: 0,
      algorithm: 0,
    },
    domainXp: Object.fromEntries(DOMAIN_SKILL_DEFS.map((item) => [item.key, 0])),
    unlockedTraits: [],
    totalImprovedRuns: 0,
    perfectRuns: 0,
    lastProgressLog: [],
  };
}

export function normalizePlayerProfile(value) {
  const base = createPlayerProfile();
  const src = value && typeof value === 'object' ? value : {};
  return {
    coreStats: normalizeNumberMap(base.coreStats, src.coreStats, 0, 9),
    coreXp: normalizeNumberMap(base.coreXp, src.coreXp, 0, 999),
    domainSkills: normalizeNumberMap(base.domainSkills, src.domainSkills, 0, 5),
    domainXp: normalizeNumberMap(base.domainXp, src.domainXp, 0, 999),
    unlockedTraits: Array.isArray(src.unlockedTraits)
      ? src.unlockedTraits.map((item) => String(item || '')).filter((item) => TRAIT_DEFS[item])
      : [],
    totalImprovedRuns: Math.max(0, Math.round(Number(src.totalImprovedRuns || 0))),
    perfectRuns: Math.max(0, Math.round(Number(src.perfectRuns || 0))),
    lastProgressLog: Array.isArray(src.lastProgressLog) ? src.lastProgressLog.map((item) => String(item || '')).filter(Boolean).slice(0, 8) : [],
  };
}

function normalizeNumberMap(base, value, min, max) {
  const src = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(Object.entries(base).map(([key, fallback]) => [key, clamp(Number(src[key] ?? fallback), min, max)]));
}

export function applyTaskProgress(profileValue, task, previousOutcome, nextOutcome) {
  const profile = normalizePlayerProfile(profileValue);
  const previousScore = Number(previousOutcome?.score || 0);
  const improvedScore = Math.max(0, Number(nextOutcome.score || 0) - previousScore);
  const firstSubmit = !previousOutcome;
  if (!firstSubmit && improvedScore <= 0) {
    return { profile: { ...profile, lastProgressLog: [] }, log: [] };
  }

  const gain = Math.max(1, Math.ceil((firstSubmit ? Math.max(Number(nextOutcome.score || 0), 40) : improvedScore) / 25));
  profile.totalImprovedRuns += 1;
  if (Number(nextOutcome.score || 0) === 100 && previousScore < 100) {
    profile.perfectRuns += 1;
  }

  const log = [];
  const raiseCore = (key, amount) => {
    const count = gainLevel(profile.coreStats, profile.coreXp, key, amount, 9);
    if (count > 0) log.push(`${CORE_STAT_DEFS.find((item) => item.key === key)?.label || key} +${count}`);
  };
  const raiseDomain = (key, amount) => {
    const count = gainLevel(profile.domainSkills, profile.domainXp, key, amount, 5);
    if (count > 0) log.push(`${DOMAIN_SKILL_DEFS.find((item) => item.key === key)?.label || key} +${count}`);
  };

  raiseCore('analysis', gain);
  raiseCore('implementation', gain);
  raiseCore('focus', 1);
  if (taskMatches(task, ['requirements', 'document', 'report', 'notice', 'scope'])) raiseCore('communication', gain);
  if (taskMatches(task, ['hotfix', 'bug', 'fix', 'legacy']) || Number(nextOutcome.score || 0) < 100) raiseCore('debugging', gain);
  if (Number(nextOutcome.score || 0) === 100) {
    raiseCore('testing', gain);
    raiseCore('refactoring', 1);
  }

  if (taskMatches(task, ['backend', 'api', 'service', 'login', 'auth'])) raiseDomain('backend', gain);
  if (taskMatches(task, ['database', 'sql', 'batch', 'db', 'query'])) raiseDomain('database', gain);
  if (taskMatches(task, ['legacy', 'jsp', 'old', 'groupware'])) raiseDomain('legacy', gain);
  if (taskMatches(task, ['algorithm', 'codingtest', 'array', 'sort'])) raiseDomain('algorithm', gain);

  unlockTraitsIfNeeded(profile).forEach((traitKey) => {
    log.push(`특성 해금: ${TRAIT_DEFS[traitKey]?.label || traitKey}`);
  });
  profile.lastProgressLog = log.slice(0, 8);
  return { profile, log: profile.lastProgressLog };
}

function gainLevel(profileSection, xpSection, key, amount, maxLevel) {
  if (!Object.prototype.hasOwnProperty.call(profileSection, key) || !amount) return 0;
  let levelUps = 0;
  xpSection[key] = Math.max(0, Number(xpSection[key] || 0)) + Math.max(0, Number(amount || 0));
  while (profileSection[key] < maxLevel) {
    const threshold = Math.max(2, Number(profileSection[key] || 0) + 2);
    if (xpSection[key] < threshold) break;
    xpSection[key] -= threshold;
    profileSection[key] += 1;
    levelUps += 1;
  }
  return levelUps;
}

function unlockTraitsIfNeeded(profile) {
  const unlocked = [];
  const maybeUnlock = (traitKey, condition) => {
    if (condition && !profile.unlockedTraits.includes(traitKey)) {
      profile.unlockedTraits.push(traitKey);
      unlocked.push(traitKey);
    }
  };
  maybeUnlock('requirementDetective', profile.totalImprovedRuns >= 1 || profile.coreStats.analysis >= 5);
  maybeUnlock('hawkEye', profile.perfectRuns >= 1 || profile.coreStats.debugging >= 5);
  maybeUnlock('testMind', profile.coreStats.testing >= 5);
  maybeUnlock('legacyArchaeologist', profile.domainSkills.legacy >= 1 && profile.totalImprovedRuns >= 2);
  maybeUnlock('hotfixConstitution', profile.coreStats.focus >= 5 && profile.totalImprovedRuns >= 2);
  maybeUnlock('codeSmellHunter', profile.coreStats.refactoring >= 4 && profile.perfectRuns >= 2);
  return unlocked;
}

export function normalizeArchivedProjectGrades(value) {
  const grades = {};
  for (const grade of COMPLETED_PROJECT_GRADES) {
    const count = value?.[grade];
    if (Number.isSafeInteger(count) && count > 0) grades[grade] = count;
  }
  return grades;
}

export function projectGradesWithCurrent(state) {
  const grade = state.projectEvaluations[0]?.grade;
  const counts = state.archivedProjectGrades;
  if (!COMPLETED_PROJECT_GRADES.includes(grade)) return counts;
  return { ...counts, [grade]: (counts[grade] || 0) + 1 };
}

export function resolvePlayerCareer(profileValue, gradeCounts) {
  const profile = normalizePlayerProfile(profileValue);
  const completedProjects = Object.values(gradeCounts).reduce((total, count) => total + count, 0);
  const successProjects = (gradeCounts.S || 0) + (gradeCounts.A || 0);
  const failProjects = gradeCounts.FAIL || 0;
  const reputationScore = Math.max(-50, profile.totalImprovedRuns * 8 + profile.perfectRuns * 10 + successProjects * 18 - failProjects * 12);
  let rank = { code: 'ENTRY', title: '초급 투입', summary: '첫 현장 결과가 커리어 보정의 기준이 됩니다.' };
  if (reputationScore >= 120 || profile.perfectRuns >= 4) rank = { code: 'PRINCIPAL', title: '수석 / PM 후보', summary: '차기 현장의 시작 자원 보정이 가장 큽니다.' };
  else if (reputationScore >= 80 || profile.perfectRuns >= 3) rank = { code: 'SENIOR', title: '고급 개발자', summary: '어려운 현장에서도 안정적인 시작 보정을 받습니다.' };
  else if (reputationScore >= 50 || successProjects >= 2) rank = { code: 'TROUBLESHOOTER', title: '현장 해결사', summary: '장애 수습과 고도화 연결에서 신뢰를 얻었습니다.' };
  else if (reputationScore >= 25 || completedProjects >= 2) rank = { code: 'MID', title: '중급 개발자', summary: '단순 투입을 넘어 맞는 구간을 스스로 잡기 시작했습니다.' };
  else if (reputationScore >= 8 || completedProjects >= 1 || profile.totalImprovedRuns >= 2) rank = { code: 'JUNIOR', title: '주니어 개발자', summary: '기본 신뢰 보정이 열렸습니다.' };

  return {
    reputationScore,
    reputationLabel: reputationScore >= 90 ? '전략 파트너' : reputationScore >= 45 ? '핵심 협력사' : reputationScore >= 15 ? '안정 운영 벤더' : reputationScore >= 0 ? '일반 협력사' : '위기 거래처',
    completedProjects,
    successProjects,
    failProjects,
    rankCode: rank.code,
    rankTitle: rank.title,
    rankSummary: rank.summary,
    nextStartBonus: resolveCareerBonus(rank.code),
  };
}

function resolveCareerBonus(rankCode) {
  switch (rankCode) {
    case 'PRINCIPAL':
      return { stamina: 5, mentality: 3, clientTrust: 5, techDebt: -2 };
    case 'SENIOR':
      return { stamina: 4, mentality: 2, clientTrust: 4, techDebt: -2 };
    case 'TROUBLESHOOTER':
      return { stamina: 3, mentality: 2, clientTrust: 3, techDebt: -1 };
    case 'MID':
      return { stamina: 2, mentality: 1, clientTrust: 2, techDebt: -1 };
    case 'JUNIOR':
      return { stamina: 1, mentality: 0, clientTrust: 1, techDebt: 0 };
    default:
      return { stamina: 0, mentality: 0, clientTrust: 0, techDebt: 0 };
  }
}

export function getEffectiveReportMinLength(task, state) {
  const base = Number(task?.reportMinLength || 0);
  if (!base) return 0;
  const profile = normalizePlayerProfile(state?.playerProfile);
  const relief = Math.min(6, Math.max(0, Number(profile.coreStats.communication || 0) - 3));
  return Math.min(base, Math.max(12, base - relief));
}

export function adjustResourceDeltaForProfile(delta, task, score, profileValue) {
  const profile = normalizePlayerProfile(profileValue);
  const next = { ...delta };
  if (profile.coreStats.implementation >= 6 && score >= 75) next.clientTrust += 1;
  if (profile.coreStats.communication >= 5 && next.clientTrust < 0) next.clientTrust += 1;
  if (profile.coreStats.refactoring >= 5 || profile.unlockedTraits.includes('codeSmellHunter')) {
    next.techDebt = Math.max(next.techDebt - 1, score === 100 ? -999 : 0);
  }
  if (profile.unlockedTraits.includes('hotfixConstitution') && isHotfixTask(task)) {
    next.stamina += 1;
    next.mentality += 1;
  }
  if (profile.unlockedTraits.includes('testMind') && score === 100) {
    next.clientTrust += 1;
    next.techDebt -= 1;
  }
  return next;
}

export function isHotfixTask(task) {
  return taskMatches(task, ['hotfix', 'urgent', 'bug', 'fix', 'patch']);
}

function taskMatches(task, keywords) {
  const source = [
    task?.id,
    task?.projectName,
    task?.client,
    task?.difficulty,
    task?.modeLabel,
    task?.summary,
    ...(task?.tags || []),
    ...(task?.files || []).map((file) => `${file.name || ''} ${file.path || ''} ${file.language || ''}`),
  ].join(' ').toLowerCase();
  return keywords.some((keyword) => source.includes(String(keyword).toLowerCase()));
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(Number(value || 0))));
}
