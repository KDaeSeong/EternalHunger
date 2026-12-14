import { WORK_ACTIONS, TEACHER_ACTIONS, SUBJECTS, SUBJECT_POLICY_MODES } from '../schoolSimulatorData.js';
import { clamp, average, gradeFromScore } from './metrics.js';
import { normalizeState, teacherEvaluationScore, normalizeTeacher, addLog } from './state.js';

export function applyCulture(state, effects = {}) {
  const school = { ...state.school, culture: { ...state.school.culture }, reputation: { ...state.school.reputation }, admissions: { ...state.school.admissions } };
  school.culture.academic = clamp(school.culture.academic + Number(effects.academic || 0), 0, 100);
  school.culture.welfare = clamp(school.culture.welfare + Number(effects.welfare || 0), 0, 100);
  school.culture.autonomy = clamp(school.culture.autonomy + Number(effects.autonomy || 0), 0, 100);
  school.culture.community = clamp(school.culture.community + Number(effects.community || 0), 0, 100);
  school.reputation.academic = clamp(school.reputation.academic + Number(effects.academic || 0) * 0.6, 0, 100);
  school.reputation.wellbeing = clamp(school.reputation.wellbeing + Number(effects.welfare || 0) * 0.6, 0, 100);
  school.reputation.autonomy = clamp(school.reputation.autonomy + Number(effects.autonomy || 0) * 0.6, 0, 100);
  school.reputation.community = clamp(school.reputation.community + Number(effects.community || 0) * 0.6, 0, 100);
  school.reputation.safety = clamp(school.reputation.safety + Number(effects.safety || 0), 0, 100);
  school.reputation.finance = clamp(school.reputation.finance + Number(effects.finance || 0), 0, 100);
  school.riskLevel = clamp(school.riskLevel + Number(effects.risk || 0), 0, 100);
  school.admissions.brandAwareness = clamp(school.admissions.brandAwareness + Number(effects.admissions || 0), 0, 100);
  school.admissions.inboundInterest = clamp(school.admissions.inboundInterest + Number(effects.admissions || 0), 0, 100);
  return { ...state, school };
}

export function applyStudentEffects(students, effects = {}) {
  return students.map((student) => ({
    ...student,
    diligence: clamp(student.diligence + Number(effects.diligence || 0), 0, 100),
    understanding: clamp(student.understanding + Number(effects.understanding || 0), 0, 100),
    stress: clamp(student.stress + Number(effects.stress || 0), 0, 100),
    satisfaction: clamp(student.satisfaction + Number(effects.satisfaction || 0), 0, 100),
    health: clamp(student.health + Number(effects.health || 0), 0, 100),
    autonomyParticipation: clamp(student.autonomyParticipation + Number(effects.autonomy || 0), 0, 100),
    relationStability: clamp(student.relationStability + Number(effects.relation || effects.community || 0), 0, 100),
  }));
}

export function applyTeacherEffects(teachers, effects = {}) {
  return teachers.map((teacher) => ({
    ...teacher,
    teachingSkill: clamp(teacher.teachingSkill + Number(effects.teacherSkill || 0), 0, 100),
    morale: clamp(teacher.morale + Number(effects.teacherMorale || 0), 0, 100),
    fatigue: clamp(teacher.fatigue + Number(effects.teacherFatigue || 0), 0, 100),
  }));
}

function subjectPolicyMode(state, subjectId) {
  const modeId = state.school.subjectPolicies?.[subjectId]?.mode || 'balanced';
  return SUBJECT_POLICY_MODES.find((mode) => mode.id === modeId) || SUBJECT_POLICY_MODES[0];
}

export function teacherForSubject(state, subject) {
  return state.teachers.find(teacher => !teacher.isOnLeave && teacher.subject === subject.teacherSubject)
    || state.teachers.find(teacher => !teacher.isOnLeave && teacher.subject === '생활지도')
    || state.teachers.find(teacher => !teacher.isOnLeave);
}

export function subjectTeacherName(teacher, subject) {
  if (!teacher) return '교사 배정 대기';
  return teacher.subject === subject.teacherSubject ? teacher.name : `${teacher.name} · 대체`;
}

export function subjectScoreValue(student, subjectId) {
  return Number(student.subjectScores?.[subjectId] ?? student.understanding ?? 50);
}

export function subjectShowcaseTargets(state, subject, actionId) {
  const students = state.students || [];
  if (actionId === 'publicLesson') {
    return students
      .filter((student) => subjectScoreValue(student, subject.id) >= 55 || Number(student.diligence || 0) >= 62)
      .sort((a, b) => subjectScoreValue(b, subject.id) - subjectScoreValue(a, subject.id))
      .slice(0, 16);
  }
  if (actionId === 'achievementPresentation') {
    return students
      .filter((student) => subjectScoreValue(student, subject.id) >= 68 || student.favoriteSubject === subject.id)
      .sort((a, b) => subjectScoreValue(b, subject.id) - subjectScoreValue(a, subject.id))
      .slice(0, 12);
  }
  return students
    .filter((student) => student.favoriteSubject === subject.id || subjectScoreValue(student, subject.id) >= 58 || Number(student.autonomyParticipation || 0) >= 55)
    .sort((a, b) => subjectScoreValue(b, subject.id) + Number(b.autonomyParticipation || 0) - subjectScoreValue(a, subject.id) - Number(a.autonomyParticipation || 0))
    .slice(0, 20);
}

export function applySubjectLearning(student, state, weekInfo, teachingBase) {
  const nextScores = { ...student.subjectScores };
  let stressDelta = 0;
  let satisfactionDelta = 0;
  let autonomyDelta = 0;
  SUBJECTS.forEach((subject) => {
    const teacher = teacherForSubject(state, subject);
    if (!teacher) return;
    const mode = subjectPolicyMode(state, subject.id);
    const favorite = student.favoriteSubject === subject.id ? 1.2 : 1;
    const weak = student.weakSubject === subject.id ? 0.85 : 1;
    const examBoost = weekInfo.examType ? 0.4 : 0;
    const gain = (teachingBase * 0.55 + Number(teacher.teachingSkill) / 55 + examBoost) * mode.learning * favorite * weak;
    nextScores[subject.id] = clamp(Number(nextScores[subject.id] || 50) + gain, 0, 100);
    stressDelta += mode.stress / SUBJECTS.length;
    satisfactionDelta += mode.satisfaction / SUBJECTS.length;
    autonomyDelta += mode.autonomy / SUBJECTS.length;
  });
  return {
    ...student,
    subjectScores: nextScores,
    understanding: Math.round(average(Object.values(nextScores))),
    stress: clamp(student.stress + stressDelta, 0, 100),
    satisfaction: clamp(student.satisfaction + satisfactionDelta, 0, 100),
    autonomyParticipation: clamp(student.autonomyParticipation + autonomyDelta, 0, 100),
  };
}

export function applyWorkAction(state, actionId) {
  let current = normalizeState(state);
  const action = WORK_ACTIONS.find((item) => item.id === actionId) || WORK_ACTIONS[0];
  if (Number(current.player.weeklyActionPoint || 0) < action.apCost) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < action.budgetCost) return addLog(current, '예산이 부족합니다.');
  current = {
    ...current,
    player: {
      ...current.player,
      weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - action.apCost,
      energy: clamp(Number(current.player.energy || 0) - Math.max(1, action.apCost - 1), 0, 100),
      mental: clamp(Number(current.player.mental || 0) - Math.max(0, action.apCost - 2), 0, 100),
    },
    school: {
      ...current.school,
      budget: Number(current.school.budget || 0) - action.budgetCost,
      expense: Number(current.school.expense || 0) + action.budgetCost,
    },
    students: applyStudentEffects(current.students, action.effects),
    teachers: applyTeacherEffects(current.teachers, action.effects),
    facilities: current.facilities.map((facility) => ({ ...facility, condition: clamp(facility.condition + Number(action.effects.facilityCondition || 0), 0, 100) })),
  };
  current = applyCulture(current, action.effects);
  return addLog(current, `${action.label} 행동을 실행했습니다.`);
}

function teacherWeekLabel(state) {
  return `${state.school.year}학년도 ${state.school.semester}학기 ${state.school.week}주`;
}

export function appendTeacherLog(teacher, state, message) {
  return {
    ...teacher,
    profileLog: [`[${teacherWeekLabel(state)}] ${message}`].concat(teacher.profileLog || []).slice(0, 12),
  };
}

export function applyTeacherAction(state, teacherId, actionId) {
  let current = normalizeState(state);
  const action = TEACHER_ACTIONS.find((item) => item.id === actionId) || TEACHER_ACTIONS[0];
  const teacherIndex = current.teachers.findIndex((teacher) => teacher.id === teacherId);
  if (teacherIndex < 0) return addLog(current, '교사를 찾을 수 없습니다.');
  if (Number(current.player.weeklyActionPoint || 0) < action.apCost) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < action.budgetCost) return addLog(current, '예산이 부족합니다.');

  let teacher = { ...current.teachers[teacherIndex] };
  if (action.id === 'teacher_short_leave' && teacher.isOnLeave) return addLog(current, '이미 휴직 중인 교사입니다.');

  let school = {
    ...current.school,
    budget: Number(current.school.budget || 0) - action.budgetCost,
    expense: Number(current.school.expense || 0) + action.budgetCost,
    reputation: { ...current.school.reputation },
    admissions: { ...current.school.admissions },
  };
  let students = current.students;
  const rankLadder = ['교사', '선임교사', '멘토교사'];
  const subject = SUBJECTS.find((item) => item.teacherSubject === teacher.subject) || SUBJECTS[SUBJECTS.length - 1];

  if (action.id === 'teacher_recovery') {
    teacher = {
      ...teacher,
      fatigue: clamp(Number(teacher.fatigue || 0) - 14, 0, 100),
      morale: clamp(Number(teacher.morale || 0) + 10, 0, 100),
      attritionRisk: clamp(Number(teacher.attritionRisk || 0) - 12, 0, 100),
    };
    teacher = appendTeacherLog(teacher, current, '교사 회복일 배정');
  } else if (action.id === 'mentor_case_conference') {
    students = students.map((student) => (
      student.favoriteSubject === subject.id || student.weakSubject === subject.id
        ? {
          ...student,
          stress: clamp(Number(student.stress || 0) - 2, 0, 100),
          satisfaction: clamp(Number(student.satisfaction || 0) + 2, 0, 100),
          health: clamp(Number(student.health || 0) + 1, 0, 100),
        }
        : student
    ));
    teacher = {
      ...teacher,
      counselingSkill: clamp(Number(teacher.counselingSkill || 0) + 1, 0, 100),
      morale: clamp(Number(teacher.morale || 0) + 4, 0, 100),
      fatigue: clamp(Number(teacher.fatigue || 0) + 1, 0, 100),
    };
    teacher = appendTeacherLog(teacher, current, `${subject.label} 멘토 사례 회의 진행`);
  } else if (action.id === 'teacher_promotion_review') {
    const score = teacherEvaluationScore(teacher);
    const currentRankIndex = Math.max(0, rankLadder.indexOf(teacher.rank || '교사'));
    teacher = { ...teacher, promotionTrack: Number(teacher.promotionTrack || 0) + 1 };
    if (score >= 70 && currentRankIndex < rankLadder.length - 1) {
      teacher = {
        ...teacher,
        rank: rankLadder[currentRankIndex + 1],
        teachingSkill: clamp(Number(teacher.teachingSkill || 0) + 2, 0, 100),
        counselingSkill: clamp(Number(teacher.counselingSkill || 0) + 1, 0, 100),
        morale: clamp(Number(teacher.morale || 0) + 8, 0, 100),
      };
      school.reputation.academic = clamp(Number(school.reputation.academic || 0) + 1, 0, 100);
      school.reputation.community = clamp(Number(school.reputation.community || 0) + 1, 0, 100);
      teacher = appendTeacherLog(teacher, current, `승진 심사 통과: ${teacher.rank}`);
    } else {
      teacher = { ...teacher, morale: clamp(Number(teacher.morale || 0) + 3, 0, 100) };
      teacher = appendTeacherLog(teacher, current, '승진 심사 피드백 반영');
    }
  } else if (action.id === 'teacher_contract_renewal') {
    teacher = {
      ...teacher,
      contractWeeksRemaining: 24,
      contractStatus: '안정',
      morale: clamp(Number(teacher.morale || 0) + 6, 0, 100),
      attritionRisk: clamp(Number(teacher.attritionRisk || 0) - 10, 0, 100),
    };
    teacher = appendTeacherLog(teacher, current, '계약 갱신 완료');
  } else if (action.id === 'teacher_short_leave') {
    teacher = {
      ...teacher,
      isOnLeave: true,
      leaveWeeksRemaining: 2,
      leaveLabel: '단기 휴직',
      contractStatus: '휴직 중',
      fatigue: clamp(Number(teacher.fatigue || 0) - 4, 0, 100),
      morale: clamp(Number(teacher.morale || 0) + 2, 0, 100),
    };
    school.riskLevel = clamp(Number(school.riskLevel || 0) + 1, 0, 100);
    teacher = appendTeacherLog(teacher, current, '단기 휴직 시작');
  } else if (action.id === 'teacher_evaluation_review') {
    const score = Math.round(teacherEvaluationScore(teacher));
    const grade = gradeFromScore(score);
    teacher = {
      ...teacher,
      evaluationScore: score,
      evaluationGrade: grade,
      morale: clamp(Number(teacher.morale || 0) + (score >= 76 ? 4 : 2), 0, 100),
    };
    teacher = appendTeacherLog(teacher, current, `교사 평가 ${grade}등급 / ${score}점`);
  }

  const teachers = current.teachers.map((item, index) => (
    index === teacherIndex ? normalizeTeacher(teacher, index) : item
  ));

  current = {
    ...current,
    player: {
      ...current.player,
      weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - action.apCost,
    },
    school,
    students,
    teachers,
  };
  return addLog(current, `${teacher.name} 교사에게 ${action.label}을(를) 적용했습니다.`);
}

export function applySubjectPolicyAction(state, subjectId, modeId) {
  const current = normalizeState(state);
  const subject = SUBJECTS.find((item) => item.id === subjectId) || SUBJECTS[0];
  const mode = SUBJECT_POLICY_MODES.find((item) => item.id === modeId) || SUBJECT_POLICY_MODES[0];
  if (Number(current.player.weeklyActionPoint || 0) < 1) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < 80) return addLog(current, '예산이 부족합니다.');
  const teacher = teacherForSubject(current, subject);
  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 1 },
    school: {
      ...current.school,
      budget: Number(current.school.budget || 0) - 80,
      expense: Number(current.school.expense || 0) + 80,
      subjectPolicies: { ...current.school.subjectPolicies, [subject.id]: { subject: subject.id, mode: mode.id } },
    },
    teachers: current.teachers.map((item) => (
      item.id === teacher?.id ? { ...item, fatigue: clamp(item.fatigue + 1, 0, 100) } : item
    )),
  }, `${subject.label} 수업 방식을 ${mode.label}로 조정했습니다.`);
}
