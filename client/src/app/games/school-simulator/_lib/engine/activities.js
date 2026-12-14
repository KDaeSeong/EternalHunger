import { SUBJECTS, SUBJECT_SHOWCASE_ACTIONS, FESTIVAL_TYPES } from '../schoolSimulatorData.js';
import { clamp, average } from './metrics.js';
import { normalizeState, normalizeSubjectShowcases, normalizeClubs, addLog } from './state.js';
import { teacherForSubject, subjectScoreValue, subjectShowcaseTargets } from './teaching.js';

export function runClubRecruitmentAction(state, clubId) {
  const current = normalizeState(state);
  const club = current.clubs.find((item) => item.id === clubId) || current.clubs[0];
  if (Number(current.player.weeklyActionPoint || 0) < 2) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < 140) return addLog(current, '예산이 부족합니다.');
  const memberCount = current.students.filter((student) => student.clubId === club.id).length;
  const capacityLeft = Math.max(0, Number(club.capacity || 8) - memberCount);
  const candidates = current.students.filter((student) => student.clubId !== club.id).slice(0, Math.min(3, capacityLeft));
  if (!candidates.length) return addLog(current, `${club.label}에 추가 모집할 여유가 없습니다.`);
  const candidateIds = new Set(candidates.map((student) => student.id));
  const students = current.students.map((student) => (candidateIds.has(student.id) ? { ...student, clubId: club.id, clubRole: student.clubRole || 'member', satisfaction: clamp(student.satisfaction + 1, 0, 100) } : student));
  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 2 },
    school: { ...current.school, budget: Number(current.school.budget || 0) - 140, expense: Number(current.school.expense || 0) + 140 },
    students,
    clubs: normalizeClubs(current.clubs, students),
  }, `${club.label} 신규 모집으로 ${candidates.length}명이 합류했습니다.`);
}

export function startClubShowcaseAction(state, clubId) {
  const current = normalizeState(state);
  const club = current.clubs.find((item) => item.id === clubId) || current.clubs[0];
  if (Number(current.player.weeklyActionPoint || 0) < 2) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < 180) return addLog(current, '예산이 부족합니다.');
  if (Number(club.showcaseWeeksRemaining || 0) > 0) return addLog(current, `${club.label} 발표회는 이미 준비 중입니다.`);
  const clubs = current.clubs.map((item) => (item.id === club.id ? { ...item, showcaseWeeksRemaining: 2, clubMood: clamp(item.clubMood + 3, 0, 100) } : item));
  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 2 },
    school: { ...current.school, budget: Number(current.school.budget || 0) - 180, expense: Number(current.school.expense || 0) + 180 },
    clubs,
  }, `${club.label} 발표회를 준비합니다. 2주 뒤 결과가 정산됩니다.`);
}

export function launchFestivalAction(state, festivalId) {
  const current = normalizeState(state);
  const festival = FESTIVAL_TYPES.find((item) => item.id === festivalId) || FESTIVAL_TYPES[0];
  if (current.school.festival?.active) return addLog(current, '이미 진행 중인 행사가 있습니다.');
  if (Number(current.player.weeklyActionPoint || 0) < 3) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < festival.budgetCost) return addLog(current, '예산이 부족합니다.');
  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 3 },
    school: {
      ...current.school,
      budget: Number(current.school.budget || 0) - festival.budgetCost,
      expense: Number(current.school.expense || 0) + festival.budgetCost,
      festival: { ...current.school.festival, active: { id: festival.id, label: festival.label, metric: festival.metric, weeksRemaining: festival.weeks } },
    },
  }, `${festival.label}를 시작했습니다. ${festival.weeks}주 뒤 결과가 정산됩니다.`);
}

export function processClubWeekly(state, students, clubs) {
  let nextStudents = students.map((student) => ({ ...student }));
  let school = { ...state.school, reputation: { ...state.school.reputation }, culture: { ...state.school.culture }, festival: { ...state.school.festival } };
  const logs = [];
  let nextClubs = normalizeClubs(clubs, nextStudents).map((club) => {
    const members = nextStudents.filter((student) => student.clubId === club.id);
    nextStudents = nextStudents.map((student) => {
      if (student.clubId !== club.id) return student;
      const leaderBonus = student.clubRole === 'leader' ? 1 : 0;
      if (club.theme === 'academic') {
        const subjectScores = { ...student.subjectScores, math: clamp((student.subjectScores?.math || 50) + 1, 0, 100), science: clamp((student.subjectScores?.science || 50) + 1, 0, 100) };
        return { ...student, subjectScores, diligence: clamp(student.diligence + club.level + leaderBonus, 0, 100), understanding: Math.round(average(Object.values(subjectScores))), stress: clamp(student.stress - 1, 0, 100) };
      }
      if (club.theme === 'creative') {
        const subjectScores = { ...student.subjectScores, arts: clamp((student.subjectScores?.arts || 50) + 2, 0, 100) };
        return { ...student, subjectScores, satisfaction: clamp(student.satisfaction + 2 + leaderBonus, 0, 100), autonomyParticipation: clamp(student.autonomyParticipation + 1, 0, 100), understanding: Math.round(average(Object.values(subjectScores))) };
      }
      if (club.theme === 'leadership') {
        return { ...student, autonomyParticipation: clamp(student.autonomyParticipation + 2 + leaderBonus, 0, 100), relationStability: clamp(student.relationStability + 2, 0, 100), satisfaction: clamp(student.satisfaction + 1, 0, 100) };
      }
      return { ...student, stress: clamp(student.stress - 2, 0, 100), health: clamp(student.health + 1, 0, 100), satisfaction: clamp(student.satisfaction + 1 + leaderBonus, 0, 100) };
    });

    let nextClub = { ...club };
    if (nextClub.showcaseWeeksRemaining > 0) {
      nextClub.showcaseWeeksRemaining -= 1;
      if (nextClub.showcaseWeeksRemaining === 0) {
        school.reputation.academic = clamp(school.reputation.academic + (club.theme === 'academic' ? 3 : 1), 0, 100);
        school.reputation.autonomy = clamp(school.reputation.autonomy + (club.theme === 'leadership' ? 3 : 1), 0, 100);
        school.reputation.wellbeing = clamp(school.reputation.wellbeing + (club.theme === 'wellbeing' ? 3 : 1), 0, 100);
        school.reputation.community = clamp(school.reputation.community + 2, 0, 100);
        school.admissions.brandAwareness = clamp(school.admissions.brandAwareness + 2, 0, 100);
        nextClub = {
          ...nextClub,
          eventHistory: [`발표회 성공 · ${members.length}명 참여`, ...(nextClub.eventHistory || [])].slice(0, 5),
          clubMood: clamp(nextClub.clubMood + 4, 0, 100),
        };
        logs.push(`${nextClub.label} 발표회가 마무리되어 학교 평판이 상승했습니다.`);
      }
    }
    return nextClub;
  });
  nextClubs = normalizeClubs(nextClubs, nextStudents);
  return { students: nextStudents, clubs: nextClubs, school, logs };
}

function applySubjectShowcaseStudentTick(student, subject, actionId) {
  const subjectScores = { ...student.subjectScores };
  if (actionId === 'publicLesson' || actionId === 'achievementPresentation') {
    subjectScores[subject.id] = clamp(subjectScoreValue(student, subject.id) + 1, 0, 100);
  }
  return {
    ...student,
    subjectScores,
    understanding: Math.round(average(Object.values(subjectScores))),
    diligence: clamp(student.diligence + (actionId === 'publicLesson' ? 1 : 0), 0, 100),
    satisfaction: clamp(student.satisfaction + (actionId === 'achievementPresentation' ? 2 : 1), 0, 100),
    autonomyParticipation: clamp(student.autonomyParticipation + (actionId === 'subjectWeek' ? 2 : 1), 0, 100),
    relationStability: clamp(student.relationStability + (actionId === 'subjectWeek' ? 1 : 0), 0, 100),
  };
}

export function processSubjectShowcasesWeekly(state, students, school, teachers) {
  let nextStudents = students;
  let nextSchool = {
    ...school,
    culture: { ...school.culture },
    reputation: { ...school.reputation },
    admissions: { ...school.admissions },
  };
  let nextTeachers = teachers;
  const subjectShowcases = normalizeSubjectShowcases(state.subjectShowcases);
  const logs = [];

  SUBJECTS.forEach((subject) => {
    const showcase = { ...subjectShowcases[subject.id] };
    // A teacher returning at this settlement starts work the following week.
    const teacher = teacherForSubject(state, subject);
    SUBJECT_SHOWCASE_ACTIONS.forEach((action) => {
      if (Number(showcase[action.field] || 0) <= 0) return;
      if (!teacher) {
        showcase.lastLog = `${subject.label} ${action.label} 활동은 교사 배정 대기 중입니다.`;
        return;
      }
      const tempState = { ...state, students: nextStudents, school: nextSchool, teachers: nextTeachers, subjectShowcases };
      const targets = subjectShowcaseTargets(tempState, subject, action.id);
      const targetIds = new Set(targets.map((student) => student.id));
      nextStudents = nextStudents.map((student) => (targetIds.has(student.id) ? applySubjectShowcaseStudentTick(student, subject, action.id) : student));
      nextTeachers = nextTeachers.map((item) => (
        item.id === teacher.id ? { ...item, fatigue: clamp(item.fatigue + (action.id === 'subjectWeek' ? 2 : 1), 0, 100), morale: clamp(item.morale + 1, 0, 100) } : item
      ));
      showcase[action.field] = Math.max(0, Number(showcase[action.field] || 0) - 1);

      if (showcase[action.field] > 0) return;
      if (action.id === 'publicLesson') {
        nextSchool.reputation.academic = clamp(nextSchool.reputation.academic + 1, 0, 100);
        nextSchool.admissions.brandAwareness = clamp(nextSchool.admissions.brandAwareness + 1, 0, 100);
        showcase.brandSignal = clamp(Number(showcase.brandSignal || 0) + 2, 0, 100);
      } else if (action.id === 'achievementPresentation') {
        nextSchool.reputation.academic = clamp(nextSchool.reputation.academic + 2, 0, 100);
        nextSchool.reputation.autonomy = clamp(nextSchool.reputation.autonomy + 1, 0, 100);
        nextSchool.admissions.inboundInterest = clamp(nextSchool.admissions.inboundInterest + 2, 0, 100);
        showcase.brandSignal = clamp(Number(showcase.brandSignal || 0) + 3, 0, 100);
      } else {
        nextSchool.culture.community = clamp(nextSchool.culture.community + 1, 0, 100);
        nextSchool.culture.autonomy = clamp(nextSchool.culture.autonomy + 1, 0, 100);
        nextSchool.reputation.community = clamp(nextSchool.reputation.community + 1, 0, 100);
        nextSchool.admissions.marketingMomentum = clamp(Number(nextSchool.admissions.marketingMomentum || 0) + 2, 0, 100);
        showcase.brandSignal = clamp(Number(showcase.brandSignal || 0) + 4, 0, 100);
      }
      showcase.lastLog = `${subject.label} ${action.label} 활동이 마무리됐습니다.`;
      showcase.lastAudience = targets.length;
      logs.push(`${subject.label} ${action.label} 활동이 끝나 학교 평판과 모집 반응이 올랐습니다.`);
    });
    subjectShowcases[subject.id] = showcase;
  });

  return { students: nextStudents, school: nextSchool, teachers: nextTeachers, subjectShowcases, logs };
}

export function processFestivalWeekly(state, students, school) {
  if (!school.festival?.active) return { students, school, logs: [] };
  const active = { ...school.festival.active, weeksRemaining: Number(school.festival.active.weeksRemaining || 0) - 1 };
  if (active.weeksRemaining > 0) {
    return { students, school: { ...school, festival: { ...school.festival, active } }, logs: [] };
  }
  const metricMap = {
    academic: (student) => student.understanding + student.diligence,
    autonomy: (student) => student.autonomyParticipation + student.relationStability,
    community: (student) => student.satisfaction + student.relationStability,
    welfare: (student) => 100 - student.stress + student.health,
  };
  const metric = metricMap[active.metric] || metricMap.community;
  const ranked = students.slice().sort((a, b) => metric(b) - metric(a));
  const winner = ranked[0];
  const nextStudents = students.map((student) => ({
    ...student,
    satisfaction: clamp(student.satisfaction + (student.id === winner?.id ? 5 : 2), 0, 100),
    relationStability: clamp(student.relationStability + 2, 0, 100),
    stress: clamp(student.stress - 1, 0, 100),
  }));
  const nextSchool = {
    ...school,
    culture: {
      ...school.culture,
      community: clamp(school.culture.community + 2, 0, 100),
      autonomy: clamp(school.culture.autonomy + (active.metric === 'autonomy' ? 2 : 1), 0, 100),
      academic: clamp(school.culture.academic + (active.metric === 'academic' ? 2 : 0), 0, 100),
      welfare: clamp(school.culture.welfare + (active.metric === 'welfare' ? 2 : 0), 0, 100),
    },
    reputation: {
      ...school.reputation,
      community: clamp(school.reputation.community + 3, 0, 100),
      academic: clamp(school.reputation.academic + (active.metric === 'academic' ? 2 : 0), 0, 100),
      wellbeing: clamp(school.reputation.wellbeing + (active.metric === 'welfare' ? 2 : 0), 0, 100),
    },
    admissions: {
      ...school.admissions,
      brandAwareness: clamp(school.admissions.brandAwareness + 3, 0, 100),
      inboundInterest: clamp(school.admissions.inboundInterest + 2, 0, 100),
    },
    festival: {
      active: null,
      history: [{ label: active.label, winnerName: winner?.name || '없음', metric: active.metric, week: school.week }, ...(school.festival.history || [])].slice(0, 8),
    },
  };
  return { students: nextStudents, school: nextSchool, logs: [`${active.label}가 종료되었습니다. 대표 학생: ${winner?.name || '없음'}.`] };
}
