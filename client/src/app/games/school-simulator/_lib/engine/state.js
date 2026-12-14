import {
  TEACHER_SEEDS, STUDENT_NAMES, FACILITY_SEEDS, SUBJECTS, SUBJECT_POLICY_MODES, CLUB_TEMPLATES,
  CAREER_TRACKS, WEEKLY_EVENT_TEMPLATES,
} from '../schoolSimulatorData.js';
import { clamp, average, gradeFromScore, withLongTermState } from './metrics.js';

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  const mode = options.mode || 'principal';
  const state = {
    runId: options.runId || `school-${Date.now().toString(36)}`,
    startedAt: now,
    updatedAt: now,
    school: {
      name: options.schoolName || '키보토스 아카데미',
      year: 1,
      semester: 1,
      week: 1,
      budget: mode === 'chairman' ? 24000 : 16000,
      income: 0,
      expense: 0,
      policyPreset: 'balanced',
      subjectPolicies: createSubjectPolicies(),
      culture: { autonomy: 56, academic: 52, welfare: 60, community: 50 },
      reputation: { academic: 50, wellbeing: 58, safety: 62, autonomy: 56, community: 50, finance: 52 },
      admissions: { applications: 58, competitionRate: 3.6, brandAwareness: 50, inboundInterest: 52, nextIntakeQuality: 60, recruitmentStrategy: 'balanced', marketingMomentum: 0 },
      festival: { active: null, history: [] },
      vision: 'balanced_growth',
      riskLevel: 16,
    },
    player: { mode, name: options.playerName || '플레이어', energy: 72, mental: 68, insight: 55, network: 42, weeklyActionPoint: 7, burnoutRisk: 14 },
    students: createStudents(),
    teachers: TEACHER_SEEDS.map((teacher, index) => normalizeTeacher(teacher, index)),
    facilities: FACILITY_SEEDS.map((facility) => ({ ...facility })),
    clubs: createDefaultClubs(),
    subjectShowcases: createSubjectShowcases(),
    careerReports: [],
    events: createEmptyWeeklyEvents(),
    weeklyModifiers: {},
    recentExamResults: [],
    semesterHistory: [],
    longTerm: { targetYears: 3, visionHistory: [], evaluationHistory: [], achievements: [], lastRecordedSemesterKey: '' },
    log: ['새 학교 운영을 시작했습니다. AP와 예산을 써서 주간 행동을 고르고 주차를 정산하세요.'],
  };
  return withLongTermState(state);
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  const normalized = {
    ...base,
    ...value,
    school: value.school && typeof value.school === 'object' ? {
      ...base.school,
      ...value.school,
      culture: { ...base.school.culture, ...(value.school.culture || {}) },
      reputation: { ...base.school.reputation, ...(value.school.reputation || {}) },
      admissions: { ...base.school.admissions, ...(value.school.admissions || {}) },
      subjectPolicies: normalizeSubjectPolicies(value.school.subjectPolicies),
      festival: { ...base.school.festival, ...(value.school.festival || {}), history: Array.isArray(value.school.festival?.history) ? value.school.festival.history.slice(0, 8) : [] },
    } : base.school,
    player: value.player && typeof value.player === 'object' ? { ...base.player, ...value.player } : base.player,
    students: Array.isArray(value.students) && value.students.length ? value.students.map((student, index) => normalizeStudent(student, index)) : base.students,
    teachers: Array.isArray(value.teachers) && value.teachers.length ? value.teachers.map((teacher, index) => normalizeTeacher(teacher, index)) : base.teachers,
    facilities: Array.isArray(value.facilities) && value.facilities.length ? value.facilities : base.facilities,
    clubs: Array.isArray(value.clubs) && value.clubs.length ? normalizeClubs(value.clubs, value.students || base.students) : normalizeClubs(base.clubs, value.students || base.students),
    subjectShowcases: normalizeSubjectShowcases(value.subjectShowcases),
    careerReports: Array.isArray(value.careerReports) ? value.careerReports.slice(0, 30) : base.careerReports,
    events: normalizeWeeklyEvents(value.events),
    weeklyModifiers: value.weeklyModifiers && typeof value.weeklyModifiers === 'object' ? value.weeklyModifiers : {},
    recentExamResults: Array.isArray(value.recentExamResults) ? value.recentExamResults : [],
    semesterHistory: Array.isArray(value.semesterHistory) ? value.semesterHistory : [],
    longTerm: value.longTerm && typeof value.longTerm === 'object' ? value.longTerm : base.longTerm,
    log: Array.isArray(value.log) ? value.log.slice(0, 120) : base.log,
  };
  return withLongTermState(normalized);
}

export function createStudents() {
  return STUDENT_NAMES.map((name, index) => {
    const grade = 1 + (index % 3);
    const variance = (index * 7) % 17;
    const favoriteSubject = SUBJECTS[index % SUBJECTS.length].id;
    const weakSubject = SUBJECTS[(index + 3) % SUBJECTS.length].id;
    const subjectScores = createSubjectScores(index, favoriteSubject, weakSubject);
    const club = CLUB_TEMPLATES[index % CLUB_TEMPLATES.length];
    return {
      id: `s_${index + 1}`,
      name,
      grade,
      classNo: 1 + (index % 2),
      diligence: clamp(54 + variance, 0, 100),
      understanding: Math.round(average(Object.values(subjectScores))),
      subjectScores,
      favoriteSubject,
      weakSubject,
      stress: clamp(28 + ((index * 5) % 28), 0, 100),
      satisfaction: clamp(58 + ((index * 3) % 19), 0, 100),
      health: clamp(72 - (index % 5) * 3, 0, 100),
      autonomyParticipation: clamp(42 + ((index * 9) % 33), 0, 100),
      relationStability: clamp(50 + ((index * 13) % 29), 0, 100),
      careerReadiness: clamp(35 + ((index * 6) % 30), 0, 100),
      careerTrack: CAREER_TRACKS[index % CAREER_TRACKS.length].id,
      clubId: club.id,
      clubRole: index % 7 === 0 ? 'leader' : 'member',
    };
  });
}

export function createSubjectScores(index, favoriteSubject, weakSubject) {
  return SUBJECTS.reduce((next, subject, subjectIndex) => {
    const base = 48 + ((index * 9 + subjectIndex * 5) % 24);
    const adjusted = base + (subject.id === favoriteSubject ? 10 : 0) - (subject.id === weakSubject ? 8 : 0);
    return { ...next, [subject.id]: clamp(adjusted, 0, 100) };
  }, {});
}

function createSubjectPolicies() {
  return SUBJECTS.reduce((next, subject) => ({
    ...next,
    [subject.id]: { subject: subject.id, mode: 'balanced' },
  }), {});
}

function normalizeSubjectPolicies(value = {}) {
  const base = createSubjectPolicies();
  return SUBJECTS.reduce((next, subject) => ({
    ...next,
    [subject.id]: {
      ...base[subject.id],
      ...(value?.[subject.id] || {}),
      mode: SUBJECT_POLICY_MODES.some((mode) => mode.id === value?.[subject.id]?.mode) ? value[subject.id].mode : 'balanced',
    },
  }), {});
}

export function createSubjectShowcases() {
  return SUBJECTS.reduce((next, subject) => ({
    ...next,
    [subject.id]: {
      subject: subject.id,
      publicLessonWeeks: 0,
      achievementPresentationWeeks: 0,
      subjectWeekWeeks: 0,
      lastLog: '',
      lastAudience: 0,
      brandSignal: 0,
    },
  }), {});
}

export function normalizeSubjectShowcases(value = {}) {
  const base = createSubjectShowcases();
  return SUBJECTS.reduce((next, subject) => {
    const previous = value?.[subject.id] && typeof value[subject.id] === 'object' ? value[subject.id] : {};
    return {
      ...next,
      [subject.id]: {
        ...base[subject.id],
        ...previous,
        subject: subject.id,
        publicLessonWeeks: clamp(previous.publicLessonWeeks || 0, 0, 12),
        achievementPresentationWeeks: clamp(previous.achievementPresentationWeeks || 0, 0, 12),
        subjectWeekWeeks: clamp(previous.subjectWeekWeeks || 0, 0, 12),
        lastLog: String(previous.lastLog || ''),
        lastAudience: Math.max(0, Math.floor(Number(previous.lastAudience || 0))),
        brandSignal: clamp(previous.brandSignal || 0, 0, 100),
      },
    };
  }, {});
}

function normalizeStudent(student, index = 0) {
  const favoriteSubject = student.favoriteSubject || SUBJECTS[index % SUBJECTS.length].id;
  const weakSubject = student.weakSubject || SUBJECTS[(index + 3) % SUBJECTS.length].id;
  const subjectScores = student.subjectScores && typeof student.subjectScores === 'object'
    ? SUBJECTS.reduce((next, subject) => ({ ...next, [subject.id]: clamp(student.subjectScores[subject.id] ?? student.understanding ?? 50, 0, 100) }), {})
    : createSubjectScores(index, favoriteSubject, weakSubject);
  return {
    ...student,
    subjectScores,
    favoriteSubject,
    weakSubject,
    understanding: Math.round(average(Object.values(subjectScores))),
    careerTrack: student.careerTrack || CAREER_TRACKS[index % CAREER_TRACKS.length].id,
    clubId: student.clubId || CLUB_TEMPLATES[index % CLUB_TEMPLATES.length].id,
    clubRole: student.clubRole || (index % 7 === 0 ? 'leader' : 'member'),
  };
}

export function teacherEvaluationScore(teacher) {
  return clamp(
    Number(teacher.teachingSkill || 50) * 0.36
    + Number(teacher.counselingSkill || 50) * 0.22
    + Number(teacher.morale || 50) * 0.2
    + Number(teacher.warmth || 50) * 0.12
    + (100 - Number(teacher.fatigue || 0)) * 0.1,
    0,
    100,
  );
}

function computeTeacherAttritionRisk(teacher) {
  return clamp(
    Number(teacher.fatigue || 0) * 0.52
    + (100 - Number(teacher.morale || 50)) * 0.34
    + (Number(teacher.contractWeeksRemaining || 12) <= 3 ? 14 : 0)
    - Number(teacher.warmth || 50) * 0.08,
    0,
    100,
  );
}

export function normalizeTeacher(teacher, index = 0) {
  const next = {
    ...TEACHER_SEEDS[index % TEACHER_SEEDS.length],
    ...teacher,
  };
  const evaluationScore = Math.round(teacherEvaluationScore(next));
  return {
    ...next,
    teachingSkill: clamp(next.teachingSkill, 0, 100),
    counselingSkill: clamp(next.counselingSkill, 0, 100),
    warmth: clamp(next.warmth, 0, 100),
    fatigue: clamp(next.fatigue, 0, 100),
    morale: clamp(next.morale, 0, 100),
    rank: next.rank || '교사',
    contractWeeksRemaining: Math.max(0, Math.round(Number(next.contractWeeksRemaining ?? 18))),
    contractStatus: next.contractStatus || (next.isOnLeave ? '휴직 중' : '안정'),
    isOnLeave: Boolean(next.isOnLeave),
    leaveWeeksRemaining: Math.max(0, Math.round(Number(next.leaveWeeksRemaining || 0))),
    leaveLabel: next.leaveLabel || '',
    promotionTrack: Math.max(0, Math.round(Number(next.promotionTrack || 0))),
    evaluationScore,
    evaluationGrade: gradeFromScore(evaluationScore),
    attritionRisk: Math.round(Number.isFinite(Number(next.attritionRisk)) ? Number(next.attritionRisk) : computeTeacherAttritionRisk(next)),
    profileLog: Array.isArray(next.profileLog) ? next.profileLog.slice(-12) : [],
  };
}

function createDefaultClubs() {
  return CLUB_TEMPLATES.map((club) => ({
    ...club,
    influence: 50,
    clubMood: 56,
    showcaseWeeksRemaining: 0,
    eventHistory: [],
    memberCount: 0,
    memberNames: [],
    leaderStudentId: null,
    leaderStudentName: '미지정',
  }));
}

export function normalizeClubs(clubs = [], students = []) {
  const previous = Object.fromEntries(clubs.map((club) => [club.id, club]));
  return createDefaultClubs().map((base) => {
    const club = { ...base, ...(previous[base.id] || {}) };
    const members = students.filter((student) => student.clubId === club.id);
    const leader = members.find((student) => student.clubRole === 'leader') || members.slice().sort((a, b) => Number(b.autonomyParticipation || 0) - Number(a.autonomyParticipation || 0))[0];
    return {
      ...club,
      memberCount: members.length,
      memberNames: members.slice(0, 5).map((student) => student.name),
      leaderStudentId: leader?.id || null,
      leaderStudentName: leader?.name || '미지정',
      influence: clamp((club.level || 1) * 10 + 34 + members.length * 2.4 + (leader ? 5 : 0) + (club.clubMood - 50) * 0.15, 0, 100),
    };
  });
}

function createEmptyWeeklyEvents() {
  return { pending: null, history: [] };
}

export function normalizeWeeklyEvent(event) {
  if (!event || typeof event !== 'object') return null;
  const template = WEEKLY_EVENT_TEMPLATES.find((item) => item.id === event.templateId);
  const choices = Array.isArray(event.choices) && event.choices.length
    ? event.choices
    : template?.choices || [];
  return {
    id: String(event.id || `${event.templateId || 'event'}-${event.weekLabel || 'unknown'}`),
    templateId: String(event.templateId || template?.id || 'custom'),
    title: String(event.title || template?.title || '주간 사건'),
    tone: String(event.tone || template?.tone || 'warn'),
    category: String(event.category || template?.category || '운영'),
    summary: String(event.summary || template?.summary || ''),
    weekLabel: String(event.weekLabel || ''),
    targetLabel: String(event.targetLabel || '학교 전체'),
    targetStudentIds: Array.isArray(event.targetStudentIds) ? event.targetStudentIds : [],
    targetTeacherId: event.targetTeacherId || '',
    targetFacilityId: event.targetFacilityId || '',
    createdAt: event.createdAt || '',
    choiceId: event.choiceId || '',
    choiceLabel: event.choiceLabel || '',
    result: event.result || '',
    resolvedAt: event.resolvedAt || '',
    choices: choices.map((choice) => ({
      id: String(choice.id),
      label: String(choice.label),
      apCost: Math.max(0, Math.round(Number(choice.apCost || 0))),
      budgetCost: Math.max(0, Math.round(Number(choice.budgetCost || 0))),
      result: String(choice.result || ''),
      effects: choice.effects && typeof choice.effects === 'object' ? choice.effects : {},
    })),
  };
}

export function normalizeWeeklyEvents(value = {}) {
  const pending = normalizeWeeklyEvent(value?.pending);
  const history = Array.isArray(value?.history)
    ? value.history.map((event) => normalizeWeeklyEvent(event)).filter(Boolean).slice(0, 20)
    : [];
  return { pending, history };
}

export function addLog(state, message) {
  return withLongTermState({
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 120),
  });
}
