import {
  WEEK_SCHEDULE, POLICY_PRESETS, STUDENT_NAMES, SUBJECTS, SUBJECT_POLICY_MODES,
} from '../schoolSimulatorData.js';
import { clamp, average, withLongTermState } from './metrics.js';
import { normalizeState, createStudents, normalizeTeacher, normalizeClubs, addLog } from './state.js';
import { processWeeklyEvent } from './weeklyEvents.js';
import { teacherForSubject, subjectTeacherName, applySubjectLearning, appendTeacherLog } from './teaching.js';
import { processClubWeekly, processSubjectShowcasesWeekly, processFestivalWeekly } from './activities.js';

function recordLongTermSemesterEvaluation(state, year, semester) {
  const current = withLongTermState(state);
  const key = `${year}-${semester}`;
  if (current.longTerm.lastRecordedSemesterKey === key) return current;
  const evaluation = current.longTerm.evaluation;
  const riskCount = (current.longTerm.risks || []).filter((risk) => risk.level !== 'good').length;
  return withLongTermState({
    ...current,
    longTerm: {
      ...current.longTerm,
      evaluationHistory: [{
        key,
        year,
        semester,
        visionLabel: evaluation.visionLabel,
        score: evaluation.score,
        grade: evaluation.grade,
        academic: evaluation.metrics.academic,
        wellbeing: evaluation.metrics.wellbeing,
        autonomy: evaluation.metrics.autonomy,
        community: evaluation.metrics.community,
        finance: evaluation.metrics.finance,
        admissions: evaluation.metrics.admissions,
        teacher: evaluation.metrics.teacher,
        riskCount,
      }, ...(current.longTerm.evaluationHistory || [])].slice(0, 12),
      lastRecordedSemesterKey: key,
    },
  });
}

function runExam(state, weekInfo) {
  if (!weekInfo.examType) return [];
  const weight = weekInfo.examType === 'final' ? 1.35 : weekInfo.examType === 'midterm' ? 1.15 : 0.75;
  return state.students.map((student) => ({
    studentId: student.id,
    name: student.name,
    score: clamp((student.diligence * 0.26 + student.understanding * 0.42 + average(Object.values(student.subjectScores || {})) * 0.16 + student.health * 0.08 + (100 - student.stress) * 0.08) * weight, 0, 100),
  })).sort((a, b) => b.score - a.score);
}

export function endWeekAction(state) {
  let current = normalizeState(state);
  const weekInfo = WEEK_SCHEDULE[current.school.week] || { label: '학기 종료', examType: null };
  const policy = POLICY_PRESETS.find((item) => item.id === current.school.policyPreset) || POLICY_PRESETS[0];
  const activeTeachers = current.teachers.filter(teacher => !teacher.isOnLeave);
  const avgTeacherSkill = average(activeTeachers.map(teacher => teacher.teachingSkill));
  const facilityAvg = average(current.facilities.map((facility) => facility.condition));
  const teachingBase = avgTeacherSkill / 26 + Number(current.school.culture.academic || 0) / 32 + facilityAvg / 60;
  const welfareBase = Number(current.school.culture.welfare || 0) / 34 + average(activeTeachers.map(teacher => teacher.counselingSkill)) / 42;

  let students = current.students.map((student) => {
    const learned = applySubjectLearning(student, current, weekInfo, teachingBase);
    return {
      ...learned,
      diligence: clamp(learned.diligence + teachingBase * 0.8 + Number(policy.effects.diligence || 0) * 0.6, 0, 100),
      stress: clamp(learned.stress + 2.1 - welfareBase * 0.65 + Number(policy.effects.stress || 0) * 0.4, 0, 100),
      satisfaction: clamp(learned.satisfaction + Number(current.school.culture.community || 0) / 55 + Number(policy.effects.satisfaction || 0) * 0.35, 0, 100),
      health: clamp(learned.health - 1 + Number(policy.effects.health || 0) * 0.35, 0, 100),
      careerReadiness: clamp(learned.careerReadiness + learned.understanding / 120 + learned.autonomyParticipation / 150, 0, 100),
    };
  });

  const clubResult = processClubWeekly(current, students, current.clubs || []);
  students = clubResult.students;

  let teachers = current.teachers.map((teacher, index) => {
    if (teacher.isOnLeave) {
      const leaveWeeksRemaining = Math.max(0, Number(teacher.leaveWeeksRemaining || 0) - 1);
      let nextTeacher = {
        ...teacher,
        leaveWeeksRemaining,
        fatigue: clamp(Number(teacher.fatigue || 0) - 8, 0, 100),
        morale: clamp(Number(teacher.morale || 0) + 5, 0, 100),
      };
      if (leaveWeeksRemaining <= 0) {
        nextTeacher = {
          ...nextTeacher,
          isOnLeave: false,
          leaveLabel: '',
          contractStatus: '안정',
        };
        nextTeacher = appendTeacherLog(nextTeacher, current, '휴직 복귀');
      }
      return normalizeTeacher(nextTeacher, index);
    }
    return normalizeTeacher({
      ...teacher,
      contractWeeksRemaining: Math.max(0, Number(teacher.contractWeeksRemaining || 0) - 1),
      fatigue: clamp(Number(teacher.fatigue || 0) + 4 + Number(policy.effects.teacherFatigue || 0), 0, 100),
      morale: clamp(Number(teacher.morale || 0) - 1 + Number(policy.effects.teacherMorale || 0), 0, 100),
    }, index);
  });
  let facilities = current.facilities.map((facility) => ({ ...facility, condition: clamp(facility.condition - 2, 0, 100) }));
  const subjectShowcaseResult = processSubjectShowcasesWeekly(current, students, clubResult.school, teachers);
  students = subjectShowcaseResult.students;
  teachers = subjectShowcaseResult.teachers;

  const income = 900 + Math.round(Number(subjectShowcaseResult.school.reputation.finance || 0) * 9 + Number(subjectShowcaseResult.school.admissions.competitionRate || 0) * 120);
  const maintenance = 520 + current.students.length * 18 + current.teachers.length * 42 + Math.round((100 - facilityAvg) * 7);
  const exams = runExam({ ...current, students }, weekInfo);
  const examAvg = exams.length ? Math.round(average(exams.map((row) => row.score))) : 0;
  let school = {
    ...subjectShowcaseResult.school,
    budget: Number(subjectShowcaseResult.school.budget || 0) + income - maintenance,
    income: Number(subjectShowcaseResult.school.income || 0) + income,
    expense: Number(subjectShowcaseResult.school.expense || 0) + maintenance,
    reputation: { ...subjectShowcaseResult.school.reputation },
    admissions: { ...subjectShowcaseResult.school.admissions },
    riskLevel: clamp(Number(current.school.riskLevel || 0) + (average(students.map((student) => student.stress)) > 70 ? 3 : -1) + (facilityAvg < 50 ? 2 : 0), 0, 100),
  };
  if (exams.length) school.reputation.academic = clamp(school.reputation.academic + (examAvg - 60) / 9, 0, 100);
  school.reputation.wellbeing = clamp(school.reputation.wellbeing + (average(students.map((student) => student.satisfaction)) - average(students.map((student) => student.stress))) / 80, 0, 100);
  school.admissions.brandAwareness = clamp(school.admissions.brandAwareness + Number(school.reputation.academic || 0) / 90 + Number(school.reputation.community || 0) / 140, 0, 100);
  school.admissions.inboundInterest = clamp(school.admissions.inboundInterest + Number(school.reputation.wellbeing || 0) / 120, 0, 100);
  school.admissions.competitionRate = Math.max(0.8, Math.round((1.2 + school.admissions.brandAwareness / 24 + school.admissions.inboundInterest / 42) * 10) / 10);

  const festivalResult = processFestivalWeekly(current, students, school);
  students = festivalResult.students;
  school = festivalResult.school;
  let facilitiesAfterEvents = facilities;
  let events = current.events;
  const weeklyEventResult = processWeeklyEvent(current, students, school, teachers, facilitiesAfterEvents, weekInfo);
  students = weeklyEventResult.students;
  school = weeklyEventResult.school;
  teachers = weeklyEventResult.teachers;
  facilitiesAfterEvents = weeklyEventResult.facilities;
  events = weeklyEventResult.events;

  const nextWeek = Number(school.week || 1) + 1;
  const semesterEnded = nextWeek > 12;
  const completedYear = school.year;
  const completedSemester = school.semester;
  let semesterHistory = current.semesterHistory;
  if (semesterEnded) {
    semesterHistory = [createSemesterReport({ ...current, school, students, teachers, facilities: facilitiesAfterEvents, events, recentExamResults: exams })].concat(semesterHistory).slice(0, 10);
    school.week = 1;
    school.semester += 1;
    if (school.semester > 2) {
      school.semester = 1;
      school.year += 1;
      students = graduateAndRecruit(students, school);
    }
  } else {
    school.week = nextWeek;
  }

  current = {
    ...current,
    school,
    students,
    teachers,
    facilities: facilitiesAfterEvents,
    clubs: clubResult.clubs,
    subjectShowcases: subjectShowcaseResult.subjectShowcases,
    recentExamResults: exams,
    semesterHistory,
    events,
    player: {
      ...current.player,
      weeklyActionPoint: 7,
      energy: clamp(Number(current.player.energy || 0) + 7, 0, 100),
      mental: clamp(Number(current.player.mental || 0) + 5, 0, 100),
      burnoutRisk: clamp(Number(current.player.burnoutRisk || 0) + (Number(current.player.energy || 0) < 35 ? 4 : -1), 0, 100),
    },
    weeklyModifiers: {},
  };
  if (semesterEnded) {
    current = recordLongTermSemesterEvaluation(current, completedYear, completedSemester);
  }

  const examText = exams.length ? ` 시험 평균 ${examAvg}점.` : '';
  const eventLogs = [...clubResult.logs, ...subjectShowcaseResult.logs, ...festivalResult.logs, ...weeklyEventResult.logs];
  const eventText = eventLogs.length ? ` ${eventLogs.join(' ')}` : '';
  return addLog(current, `${weekInfo.label} 주간 정산 완료. 수입 +${income} / 유지비 -${maintenance}.${examText}${eventText}${semesterEnded ? ' 학기가 종료되어 보고서가 생성됐습니다.' : ''}`);
}

function graduateAndRecruit(students, school) {
  const returning = students
    .filter((student) => student.grade < 3)
    .map((student) => ({ ...student, grade: student.grade + 1 }));
  const intake = Math.max(4, Math.min(8, Math.round(Number(school.admissions.competitionRate || 1) + 2)));
  const start = returning.length;
  const recruits = Array.from({ length: intake }, (_, index) => ({
    ...createStudents()[index % STUDENT_NAMES.length],
    id: `new_${school.year}_${index}`,
    name: `${STUDENT_NAMES[(start + index) % STUDENT_NAMES.length]} ${school.year}기`,
    grade: 1,
    diligence: clamp(48 + Number(school.admissions.nextIntakeQuality || 50) / 4 + index, 0, 100),
    understanding: clamp(45 + Number(school.admissions.nextIntakeQuality || 50) / 5 + index, 0, 100),
  }));
  return returning.concat(recruits);
}

function createSemesterReport(state) {
  const averages = getAverages(state);
  return {
    year: state.school.year,
    semester: state.school.semester,
    academic: averages.understanding,
    wellbeing: averages.satisfaction,
    stress: averages.stress,
    teacherMorale: averages.teacherMorale,
    budget: state.school.budget,
    score: scoreState(state),
  };
}

export function getAverages(state) {
  const current = normalizeState(state);
  return {
    diligence: Math.round(average(current.students.map((student) => student.diligence))),
    understanding: Math.round(average(current.students.map((student) => student.understanding))),
    stress: Math.round(average(current.students.map((student) => student.stress))),
    satisfaction: Math.round(average(current.students.map((student) => student.satisfaction))),
    health: Math.round(average(current.students.map((student) => student.health))),
    autonomy: Math.round(average(current.students.map((student) => student.autonomyParticipation))),
    relation: Math.round(average(current.students.map((student) => student.relationStability))),
    teacherFatigue: Math.round(average(current.teachers.map((teacher) => teacher.fatigue))),
    teacherMorale: Math.round(average(current.teachers.map((teacher) => teacher.morale))),
    facilityCondition: Math.round(average(current.facilities.map((facility) => facility.condition))),
  };
}

export function subjectPolicyRows(state) {
  const current = normalizeState(state);
  return SUBJECTS.map((subject) => {
    const policy = current.school.subjectPolicies?.[subject.id] || { mode: 'balanced' };
    const mode = SUBJECT_POLICY_MODES.find((item) => item.id === policy.mode) || SUBJECT_POLICY_MODES[0];
    const teacher = teacherForSubject(current, subject);
    const averageScore = Math.round(average(current.students.map((student) => student.subjectScores?.[subject.id] || student.understanding || 50)));
    return { ...subject, mode: mode.id, modeLabel: mode.label, teacherName: subjectTeacherName(teacher, subject),
      hasTeacher: Boolean(teacher), averageScore };
  });
}

export function clubRows(state) {
  const current = normalizeState(state);
  return normalizeClubs(current.clubs, current.students);
}

export function scoreState(state) {
  const current = normalizeState(state);
  const avg = getAverages(current);
  const subjectAverage = Math.round(average(subjectPolicyRows(current).map((row) => row.averageScore)));
  const careerAverage = Math.round(average(current.students.map((student) => student.careerReadiness)));
  const clubInfluence = Math.round(average(clubRows(current).map((club) => club.influence)));
  const longTermScore = Number(current.longTerm?.evaluation?.score || 0);
  return Math.max(0, Math.round(
    Number(current.school.budget || 0) / 24
    + avg.understanding * 10
    + subjectAverage * 4
    + avg.satisfaction * 10
    + avg.autonomy * 7
    + careerAverage * 4
    + clubInfluence * 3
    + avg.teacherMorale * 6
    + avg.facilityCondition * 5
    + longTermScore * 5
    - avg.stress * 6
    - Number(current.school.riskLevel || 0) * 7
  ));
}
