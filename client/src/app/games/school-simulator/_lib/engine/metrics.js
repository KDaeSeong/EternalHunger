import { SCHOOL_VISIONS } from '../schoolSimulatorData.js';

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(Number(value || 0))));
}

export function average(values) {
  const list = values.filter((value) => Number.isFinite(Number(value)));
  if (!list.length) return 0;
  return list.reduce((sum, value) => sum + Number(value || 0), 0) / list.length;
}

export function visionById(visionId) {
  return SCHOOL_VISIONS.find((vision) => vision.id === visionId) || SCHOOL_VISIONS[0];
}

export function gradeFromScore(score) {
  if (score >= 88) return 'S';
  if (score >= 76) return 'A';
  if (score >= 64) return 'B';
  if (score >= 50) return 'C';
  return 'D';
}

function subjectAverageRaw(state) {
  const scores = [];
  (state.students || []).forEach((student) => {
    Object.values(student.subjectScores || {}).forEach((score) => scores.push(Number(score)));
  });
  return average(scores) || average((state.students || []).map((student) => student.understanding));
}

function teacherStabilityRaw(state) {
  const teachers = state.teachers || [];
  if (!teachers.length) return 50;
  return clamp(average(teachers.map((teacher) => (
    (100 - Number(teacher.fatigue || 0)) * 0.3
    + Number(teacher.morale || 50) * 0.45
    + Number(teacher.teachingSkill || 50) * 0.25
  ))), 0, 100);
}

function budgetScoreRaw(state) {
  const budget = Number(state.school?.budget || 0);
  if (budget >= 30000) return 90;
  if (budget >= 18000) return 78;
  if (budget >= 10000) return 65;
  if (budget >= 5000) return 50;
  if (budget >= 1000) return 35;
  return 15;
}

function longTermMetricsRaw(state) {
  const school = state.school || {};
  const rep = school.reputation || {};
  const culture = school.culture || {};
  const admissions = school.admissions || {};
  const students = state.students || [];
  const avgStress = average(students.map((student) => student.stress));
  const avgSatisfaction = average(students.map((student) => student.satisfaction));
  const avgRelation = average(students.map((student) => student.relationStability));
  const avgAutonomy = average(students.map((student) => student.autonomyParticipation));
  const subjectAverage = subjectAverageRaw(state);
  const competitionScore = clamp(Number(admissions.competitionRate || 1) * 18, 0, 100);
  const intakeScore = Number(admissions.nextIntakeQuality || 50);
  const brandScore = Number(admissions.brandAwareness || admissions.inboundInterest || 50);

  return {
    academic: clamp(Number(rep.academic || 50) * 0.35 + Number(culture.academic || 50) * 0.25 + subjectAverage * 0.4, 0, 100),
    wellbeing: clamp(Number(rep.wellbeing || 50) * 0.3 + Number(culture.welfare || 50) * 0.3 + avgSatisfaction * 0.2 + (100 - avgStress) * 0.2, 0, 100),
    autonomy: clamp(Number(rep.autonomy || 50) * 0.35 + Number(culture.autonomy || 50) * 0.4 + avgAutonomy * 0.25, 0, 100),
    community: clamp(Number(rep.community || 50) * 0.35 + Number(culture.community || 50) * 0.35 + avgRelation * 0.3, 0, 100),
    finance: clamp(Number(rep.finance || 50) * 0.45 + budgetScoreRaw(state) * 0.55, 0, 100),
    admissions: clamp(competitionScore * 0.35 + intakeScore * 0.35 + brandScore * 0.3, 0, 100),
    teacher: teacherStabilityRaw(state),
    career: clamp(average(students.map((student) => student.careerReadiness)), 0, 100),
    safety: clamp(Number(rep.safety || 50) * 0.7 + (100 - Number(school.riskLevel || 0)) * 0.3, 0, 100),
    avgStress: clamp(avgStress, 0, 100),
  };
}

function evaluateLongTermRaw(state) {
  const vision = visionById(state.school?.vision || 'balanced_growth');
  const metrics = longTermMetricsRaw(state);
  const totalWeight = Object.values(vision.weights).reduce((sum, weight) => sum + Number(weight || 0), 0);
  const weighted = Object.entries(vision.weights).reduce((sum, [key, weight]) => sum + Number(metrics[key] || 0) * Number(weight || 0), 0);
  const score = clamp(weighted / Math.max(1, totalWeight), 0, 100);
  const grade = gradeFromScore(score);
  return {
    visionId: vision.id,
    visionLabel: vision.label,
    score,
    grade,
    metrics,
    goal: vision.goal,
    short: vision.short,
    note: grade === 'S'
      ? '목표 학교상에 매우 근접했습니다.'
      : grade === 'A'
        ? '장기 방향이 안정적으로 자리 잡고 있습니다.'
        : grade === 'B'
          ? '기본 노선은 유지되지만 취약 영역 보강이 필요합니다.'
          : grade === 'C'
            ? '장기 목표 달성까지 구조적 보완이 필요합니다.'
            : '학교의 장기 목표가 흔들리고 있습니다. 우선순위를 재정렬해야 합니다.',
  };
}

function longTermRisksRaw(state, evaluation) {
  const metrics = evaluation.metrics;
  const school = state.school || {};
  const teachers = state.teachers || [];
  const admissions = school.admissions || {};
  const risks = [];
  const addRisk = (level, title, detail, action) => risks.push({ level, title, detail, action });

  if (Number(school.budget || 0) < 1000) addRisk('critical', '재정 파탄 위험', '가용 예산이 1,000 미만입니다.', '유지비와 장기 투자를 즉시 조정하세요.');
  else if (Number(school.budget || 0) < 5000) addRisk('warn', '재정 압박', '예산 여력이 낮습니다.', '시설 확장보다 유지·회복 중심 운영이 안전합니다.');
  if (metrics.avgStress >= 78 || metrics.wellbeing < 42) addRisk('critical', '학생 회복 한계', '학생 스트레스가 높거나 복지 지표가 낮습니다.', '상담·휴식·시험 피드백 루프가 필요합니다.');
  else if (metrics.avgStress >= 65 || metrics.wellbeing < 55) addRisk('warn', '학생 피로 누적', '성적 압박과 행사 일정을 조절해야 합니다.', '회복형 프로그램을 붙이세요.');

  const attritionCount = teachers.filter((teacher) => Number(teacher.fatigue || 0) >= 78 && Number(teacher.morale || 100) <= 45).length;
  if (attritionCount >= 3 || metrics.teacher < 42) addRisk('critical', '교사 이탈 위험', '핵심 교사 소진이 커졌습니다.', '회복일, 유지 면담, 보직 부담 조정이 필요합니다.');
  else if (attritionCount >= 1 || metrics.teacher < 55) addRisk('warn', '교사 피로 경보', '일부 교사의 피로와 이탈 위험이 보입니다.', '협업·휴식 루프를 확인하세요.');
  if (Number(admissions.competitionRate || 0) < 1.2 || metrics.admissions < 40) addRisk('critical', '입학 기반 붕괴 위험', '지원자 수와 입학 매력이 낮습니다.', '홍보, 동문 성과, 학교 비전을 다시 연결하세요.');
  else if (Number(admissions.competitionRate || 0) < 2 || metrics.admissions < 55) addRisk('warn', '모집 경쟁력 약화', '학교 브랜드와 모집 전략의 방향성이 약합니다.', '공개수업·성취 발표를 활용하세요.');
  if (metrics.safety < 45 || Number(school.riskLevel || 0) >= 70) addRisk('critical', '안전 신뢰도 위기', '학교 리스크와 안전 평판이 위험 구간입니다.', '시설 보수와 갈등 대응을 우선하세요.');
  else if (metrics.safety < 58 || Number(school.riskLevel || 0) >= 50) addRisk('warn', '운영 리스크 상승', '작은 사건이 누적되고 있습니다.', '시설·관계·보고 체계를 점검하세요.');
  if (!risks.length) addRisk('good', '중대 위기 없음', '현재 장기 목표를 위협하는 핵심 위기는 없습니다.', '다음 학기 투자를 준비해도 좋습니다.');
  return risks;
}

function updateLongTermAchievementsRaw(state, longTerm, evaluation) {
  const achievements = Array.isArray(longTerm.achievements) ? [...longTerm.achievements] : [];
  const hasAchievement = (id) => achievements.some((item) => item.id === id);
  const addAchievement = (id, label) => {
    if (!hasAchievement(id)) achievements.unshift({ id, label, year: state.school.year, semester: state.school.semester, week: state.school.week });
  };
  if (evaluation.score >= 70) addAchievement('longterm_b', '장기 평가 70점 돌파');
  if (evaluation.score >= 82) addAchievement('longterm_a', '장기 평가 A권 진입');
  if (Number(evaluation.metrics.teacher || 0) >= 75) addAchievement('teacher_stable', '교사 유지 안정권 진입');
  if (Number(evaluation.metrics.admissions || 0) >= 75) addAchievement('admissions_power', '모집 경쟁력 우수권 진입');
  if (Number(evaluation.metrics.wellbeing || 0) >= 75) addAchievement('welfare_model', '복지·회복 모델학교 신호 확보');
  return achievements.slice(0, 10);
}

export function withLongTermState(state) {
  const visionId = visionById(state.school?.vision || 'balanced_growth').id;
  const baseLongTerm = state.longTerm && typeof state.longTerm === 'object' ? state.longTerm : {};
  const shaped = {
    ...state,
    school: { ...state.school, vision: visionId },
    longTerm: {
      targetYears: Math.max(1, Number(baseLongTerm.targetYears || 3)),
      visionHistory: Array.isArray(baseLongTerm.visionHistory) ? baseLongTerm.visionHistory.slice(0, 12) : [],
      evaluationHistory: Array.isArray(baseLongTerm.evaluationHistory) ? baseLongTerm.evaluationHistory.slice(0, 12) : [],
      achievements: Array.isArray(baseLongTerm.achievements) ? baseLongTerm.achievements.slice(0, 10) : [],
      lastRecordedSemesterKey: typeof baseLongTerm.lastRecordedSemesterKey === 'string' ? baseLongTerm.lastRecordedSemesterKey : '',
    },
  };
  const evaluation = evaluateLongTermRaw(shaped);
  const risks = longTermRisksRaw(shaped, evaluation);
  return {
    ...shaped,
    longTerm: {
      ...shaped.longTerm,
      evaluation,
      risks,
      achievements: updateLongTermAchievementsRaw(shaped, shaped.longTerm, evaluation),
    },
  };
}
