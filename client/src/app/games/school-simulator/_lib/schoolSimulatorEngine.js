import {
  WEEK_SCHEDULE,
  POLICY_PRESETS,
  WORK_ACTIONS,
  TEACHER_ACTIONS,
  TEACHER_SEEDS,
  STUDENT_NAMES,
  FACILITY_SEEDS,
  SUBJECTS,
  SUBJECT_POLICY_MODES,
  SUBJECT_SHOWCASE_ACTIONS,
  CLUB_TEMPLATES,
  CAREER_TRACKS,
  RECRUITMENT_STRATEGIES,
  SCHOOL_VISIONS,
  FESTIVAL_TYPES,
  WEEKLY_EVENT_TEMPLATES,
} from './schoolSimulatorData';

export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  WEEK_SCHEDULE,
  POLICY_PRESETS,
  WORK_ACTIONS,
  TEACHER_ACTIONS,
  TEACHER_SEEDS,
  STUDENT_NAMES,
  FACILITY_SEEDS,
  SUBJECTS,
  SUBJECT_POLICY_MODES,
  SUBJECT_SHOWCASE_ACTIONS,
  CLUB_TEMPLATES,
  CAREER_TRACKS,
  RECRUITMENT_STRATEGIES,
  SCHOOL_VISIONS,
  FESTIVAL_TYPES,
  WEEKLY_EVENT_TEMPLATES,
} from './schoolSimulatorData';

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

function createStudents() {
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

function createSubjectScores(index, favoriteSubject, weakSubject) {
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

function createSubjectShowcases() {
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

function normalizeSubjectShowcases(value = {}) {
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

function teacherEvaluationScore(teacher) {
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

function normalizeTeacher(teacher, index = 0) {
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

function normalizeClubs(clubs = [], students = []) {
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

function normalizeWeeklyEvent(event) {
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

function normalizeWeeklyEvents(value = {}) {
  const pending = normalizeWeeklyEvent(value?.pending);
  const history = Array.isArray(value?.history)
    ? value.history.map((event) => normalizeWeeklyEvent(event)).filter(Boolean).slice(0, 20)
    : [];
  return { pending, history };
}

function seededNumber(parts = []) {
  const text = parts.join('|');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

function pickBySeed(list, seed) {
  if (!list.length) return null;
  return list[seed % list.length];
}

function eventWeekLabel(state) {
  return `${state.school.year}년 ${state.school.semester}학기 ${state.school.week}주`;
}

function compactNames(items, fallback = '학교 전체') {
  const names = items.map((item) => item?.name).filter(Boolean);
  if (!names.length) return fallback;
  if (names.length <= 2) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}명`;
}

function weeklyEventConditionMatches(template, state, students, teachers, facilities, weekInfo) {
  const avgStress = average(students.map((student) => student.stress));
  const avgRelation = average(students.map((student) => student.relationStability));
  const avgFacility = average(facilities.map((facility) => facility.condition));
  const maxTeacherFatigue = Math.max(...teachers.map((teacher) => Number(teacher.fatigue || 0)), 0);
  const clubInfluence = average(normalizeClubs(state.clubs, students).map((club) => club.influence));
  switch (template.condition) {
    case 'exam_or_stress':
      return Boolean(weekInfo.examType) || avgStress >= 56;
    case 'teacher_fatigue':
      return maxTeacherFatigue >= 46 || state.school.week >= 7;
    case 'facility_low':
      return avgFacility <= 70 || Number(state.school.riskLevel || 0) >= 34;
    case 'admissions_window':
      return [2, 4, 8, 10].includes(Number(state.school.week || 0))
        || Number(state.school.admissions?.brandAwareness || 0) >= 54;
    case 'club_active':
      return clubInfluence >= 48 && !weekInfo.examType;
    case 'relationship_low':
      return avgRelation <= 62 || Number(state.school.culture?.community || 0) <= 54;
    default:
      return true;
  }
}

function buildWeeklyEventTargets(template, state, students, teachers, facilities, seed) {
  if (template.target === 'stress_students') {
    const targetStudents = students.slice().sort((a, b) => Number(b.stress || 0) - Number(a.stress || 0)).slice(0, 4);
    return {
      targetLabel: compactNames(targetStudents, '불안 학생군'),
      targetStudentIds: targetStudents.map((student) => student.id),
    };
  }
  if (template.target === 'low_relation_students') {
    const targetStudents = students.slice().sort((a, b) => Number(a.relationStability || 0) - Number(b.relationStability || 0)).slice(0, 4);
    return {
      targetLabel: compactNames(targetStudents, '관계 취약 학생군'),
      targetStudentIds: targetStudents.map((student) => student.id),
    };
  }
  if (template.target === 'club_students') {
    const clubs = normalizeClubs(state.clubs, students).slice().sort((a, b) => Number(b.influence || 0) - Number(a.influence || 0));
    const club = clubs[0];
    const targetStudents = students.filter((student) => student.clubId === club?.id).slice(0, 6);
    return {
      targetLabel: club?.label || compactNames(targetStudents, '동아리 학생군'),
      targetStudentIds: targetStudents.map((student) => student.id),
    };
  }
  if (template.target === 'tired_teacher') {
    const teacher = teachers.slice().sort((a, b) => Number(b.fatigue || 0) - Number(a.fatigue || 0))[seed % Math.max(1, Math.min(3, teachers.length))] || teachers[0];
    return {
      targetLabel: teacher?.name || '교사',
      targetTeacherId: teacher?.id || '',
    };
  }
  if (template.target === 'weak_facility') {
    const facility = facilities.slice().sort((a, b) => Number(a.condition || 0) - Number(b.condition || 0))[0];
    return {
      targetLabel: facility?.name || '시설',
      targetFacilityId: facility?.id || '',
    };
  }
  return { targetLabel: '입학 문의', targetStudentIds: [] };
}

function buildWeeklyEvent(template, state, weekInfo, targets, seed) {
  const weekLabel = eventWeekLabel(state);
  return normalizeWeeklyEvent({
    id: `${template.id}-${state.school.year}-${state.school.semester}-${state.school.week}-${seed % 997}`,
    templateId: template.id,
    title: template.title,
    tone: template.tone,
    category: template.category,
    summary: template.summary,
    weekLabel,
    targetLabel: targets.targetLabel,
    targetStudentIds: targets.targetStudentIds || [],
    targetTeacherId: targets.targetTeacherId || '',
    targetFacilityId: targets.targetFacilityId || '',
    createdAt: new Date().toISOString(),
    choices: template.choices,
  });
}

function adjustStudentSubjectScores(student, delta) {
  if (!delta) return student.subjectScores || {};
  const scores = student.subjectScores && typeof student.subjectScores === 'object' ? student.subjectScores : createSubjectScores(0, student.favoriteSubject, student.weakSubject);
  return SUBJECTS.reduce((next, subject) => ({
    ...next,
    [subject.id]: clamp(Number(scores[subject.id] ?? student.understanding ?? 50) + delta, 0, 100),
  }), {});
}

function applyEventStudentEffects(student, effects, targeted) {
  const prefix = targeted ? 'target' : 'all';
  const scoreDelta = Number(effects[`${prefix}Understanding`] || 0);
  const subjectScores = scoreDelta ? adjustStudentSubjectScores(student, scoreDelta) : student.subjectScores;
  const next = {
    ...student,
    subjectScores,
    stress: clamp(Number(student.stress || 0) + Number(effects[`${prefix}Stress`] || 0), 0, 100),
    satisfaction: clamp(Number(student.satisfaction || 0) + Number(effects[`${prefix}Satisfaction`] || 0), 0, 100),
    health: clamp(Number(student.health || 0) + Number(effects[`${prefix}Health`] || 0), 0, 100),
    relationStability: clamp(Number(student.relationStability || 0) + Number(effects[`${prefix}Relation`] || 0), 0, 100),
    autonomyParticipation: clamp(Number(student.autonomyParticipation || 0) + Number(effects[`${prefix}Autonomy`] || 0), 0, 100),
    careerReadiness: clamp(Number(student.careerReadiness || 0) + Number(effects[`${prefix}Career`] || 0), 0, 100),
  };
  return {
    ...next,
    understanding: scoreDelta ? Math.round(average(Object.values(subjectScores))) : next.understanding,
  };
}

function applyWeeklyEventEffects(context, effects = {}, event = {}) {
  const targetStudentIds = new Set(event.targetStudentIds || []);
  const students = context.students.map((student) => {
    let next = student;
    if (targetStudentIds.has(student.id)) next = applyEventStudentEffects(next, effects, true);
    if (Object.keys(effects).some((key) => key.startsWith('all'))) next = applyEventStudentEffects(next, effects, false);
    return next;
  });
  const teachers = context.teachers.map((teacher) => {
    if (event.targetTeacherId && teacher.id !== event.targetTeacherId) {
      return {
        ...teacher,
        morale: clamp(Number(teacher.morale || 0) + Number(effects.allTeacherMorale || 0), 0, 100),
      };
    }
    const next = {
      ...teacher,
      fatigue: clamp(Number(teacher.fatigue || 0) + Number(effects.teacherFatigue || 0), 0, 100),
      morale: clamp(Number(teacher.morale || 0) + Number(effects.teacherMorale || 0) + Number(effects.allTeacherMorale || 0), 0, 100),
      teachingSkill: clamp(Number(teacher.teachingSkill || 0) + Number(effects.teacherSkill || 0), 0, 100),
      counselingSkill: clamp(Number(teacher.counselingSkill || 0) + Number(effects.counselingSkill || 0), 0, 100),
    };
    return normalizeTeacher(next, context.teachers.indexOf(teacher));
  });
  const facilities = context.facilities.map((facility) => (
    event.targetFacilityId && facility.id !== event.targetFacilityId
      ? facility
      : { ...facility, condition: clamp(Number(facility.condition || 0) + Number(effects.facilityCondition || 0), 0, 100) }
  ));
  const school = {
    ...context.school,
    budget: Number(context.school.budget || 0) + Number(effects.budget || 0),
    income: Number(context.school.income || 0) + Math.max(0, Number(effects.budget || 0)),
    expense: Number(context.school.expense || 0) + Math.max(0, -Number(effects.budget || 0)),
    riskLevel: clamp(Number(context.school.riskLevel || 0) + Number(effects.risk || 0), 0, 100),
    culture: {
      ...context.school.culture,
      academic: clamp(Number(context.school.culture.academic || 0) + Number(effects.academic || 0), 0, 100),
      welfare: clamp(Number(context.school.culture.welfare || 0) + Number(effects.welfare || 0), 0, 100),
      autonomy: clamp(Number(context.school.culture.autonomy || 0) + Number(effects.autonomy || 0), 0, 100),
      community: clamp(Number(context.school.culture.community || 0) + Number(effects.community || 0), 0, 100),
    },
    reputation: {
      ...context.school.reputation,
      academic: clamp(Number(context.school.reputation.academic || 0) + Number(effects.academic || 0), 0, 100),
      wellbeing: clamp(Number(context.school.reputation.wellbeing || 0) + Number(effects.welfare || 0), 0, 100),
      autonomy: clamp(Number(context.school.reputation.autonomy || 0) + Number(effects.autonomy || 0), 0, 100),
      community: clamp(Number(context.school.reputation.community || 0) + Number(effects.community || 0), 0, 100),
      safety: clamp(Number(context.school.reputation.safety || 0) + Number(effects.safety || 0), 0, 100),
      finance: clamp(Number(context.school.reputation.finance || 0) + Number(effects.finance || 0), 0, 100),
    },
    admissions: {
      ...context.school.admissions,
      applications: Math.max(0, Math.round(Number(context.school.admissions.applications || 0) + Number(effects.applications || 0))),
      brandAwareness: clamp(Number(context.school.admissions.brandAwareness || 0) + Number(effects.brand || 0), 0, 100),
      inboundInterest: clamp(Number(context.school.admissions.inboundInterest || 0) + Number(effects.inboundInterest || 0), 0, 100),
      nextIntakeQuality: clamp(Number(context.school.admissions.nextIntakeQuality || 0) + Number(effects.intakeQuality || 0), 0, 100),
    },
  };
  return { ...context, students, teachers, facilities, school };
}

function processWeeklyEvent(state, students, school, teachers, facilities, weekInfo) {
  const events = normalizeWeeklyEvents(state.events);
  if (events.pending) {
    return {
      students,
      school: { ...school, riskLevel: clamp(Number(school.riskLevel || 0) + 1, 0, 100) },
      teachers,
      facilities,
      events,
      logs: [`미해결 사건 [${events.pending.title}]이 남아 운영 위험이 소폭 증가했습니다.`],
    };
  }
  const context = { ...state, students, school, teachers, facilities };
  const eligible = WEEKLY_EVENT_TEMPLATES.filter((template) => weeklyEventConditionMatches(template, context, students, teachers, facilities, weekInfo));
  if (!eligible.length) return { students, school, teachers, facilities, events, logs: [] };
  const seed = seededNumber([state.runId, state.school.year, state.school.semester, state.school.week, students.length, Math.round(average(students.map((student) => student.stress)))]);
  const template = pickBySeed(eligible, seed);
  const targets = buildWeeklyEventTargets(template, context, students, teachers, facilities, seed);
  const event = buildWeeklyEvent(template, state, weekInfo, targets, seed);
  const applied = applyWeeklyEventEffects({ students, school, teachers, facilities }, template.initialEffects, event);
  return {
    ...applied,
    events: { pending: event, history: events.history },
    logs: [`주간 사건 발생: ${event.title} · ${event.targetLabel}. ${event.summary}`],
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(Number(value || 0))));
}

function average(values) {
  const list = values.filter((value) => Number.isFinite(Number(value)));
  if (!list.length) return 0;
  return list.reduce((sum, value) => sum + Number(value || 0), 0) / list.length;
}

function buildTutorialStep(id, title, detail, done, progressPct, actionHint) {
  return {
    id,
    title,
    detail,
    done: Boolean(done),
    progressPct: clamp(progressPct, 0, 100),
    actionHint,
  };
}

function buildBalanceRow(id, label, value, pct, tone, detail) {
  return {
    id,
    label,
    value,
    pct: clamp(pct, 0, 100),
    tone,
    detail,
  };
}

function visionById(visionId) {
  return SCHOOL_VISIONS.find((vision) => vision.id === visionId) || SCHOOL_VISIONS[0];
}

function gradeFromScore(score) {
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

function withLongTermState(state) {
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

function addLog(state, message) {
  return withLongTermState({
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 120),
  });
}

function applyCulture(state, effects = {}) {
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

function applyStudentEffects(students, effects = {}) {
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

function applyTeacherEffects(teachers, effects = {}) {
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

function teacherForSubject(state, subject) {
  return state.teachers.find(teacher => !teacher.isOnLeave && teacher.subject === subject.teacherSubject)
    || state.teachers.find(teacher => !teacher.isOnLeave && teacher.subject === '생활지도')
    || state.teachers.find(teacher => !teacher.isOnLeave);
}

function subjectTeacherName(teacher, subject) {
  if (!teacher) return '교사 배정 대기';
  return teacher.subject === subject.teacherSubject ? teacher.name : `${teacher.name} · 대체`;
}

function subjectScoreValue(student, subjectId) {
  return Number(student.subjectScores?.[subjectId] ?? student.understanding ?? 50);
}

function subjectShowcaseTargets(state, subject, actionId) {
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

function applySubjectLearning(student, state, weekInfo, teachingBase) {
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

export function applyPolicyPreset(state, presetId) {
  let current = normalizeState(state);
  const preset = POLICY_PRESETS.find((item) => item.id === presetId) || POLICY_PRESETS[0];
  if (current.school.policyPreset === preset.id) return addLog(current, '이미 적용 중인 정책입니다.');
  if (Number(current.player.weeklyActionPoint || 0) < 1) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < preset.budgetCost) return addLog(current, '예산이 부족합니다.');
  current = {
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 1 },
    school: {
      ...current.school,
      policyPreset: preset.id,
      budget: Number(current.school.budget || 0) - preset.budgetCost,
      expense: Number(current.school.expense || 0) + preset.budgetCost,
    },
    students: applyStudentEffects(current.students, preset.effects),
    teachers: applyTeacherEffects(current.teachers, preset.effects),
  };
  current = applyCulture(current, preset.effects);
  return addLog(current, `정책 프리셋을 ${preset.label}(으)로 변경했습니다.`);
}

export function applySchoolVisionAction(state, visionId) {
  const current = normalizeState(state);
  const vision = visionById(visionId);
  if (current.school.vision === vision.id) return addLog(current, '이미 적용 중인 장기 비전입니다.');
  return addLog({
    ...current,
    school: { ...current.school, vision: vision.id },
    longTerm: {
      ...current.longTerm,
      visionHistory: [{
        year: current.school.year,
        semester: current.school.semester,
        week: current.school.week,
        visionId: vision.id,
        label: vision.label,
      }, ...(current.longTerm.visionHistory || [])].slice(0, 12),
    },
  }, `장기 학교 비전을 [${vision.label}](으)로 설정했습니다.`);
}

export function restAction(state) {
  const current = normalizeState(state);
  return addLog({
    ...current,
    player: {
      ...current.player,
      energy: clamp(Number(current.player.energy || 0) + 15, 0, 100),
      mental: clamp(Number(current.player.mental || 0) + 10, 0, 100),
      burnoutRisk: clamp(Number(current.player.burnoutRisk || 0) - 6, 0, 100),
      weeklyActionPoint: Math.max(0, Number(current.player.weeklyActionPoint || 0) - 2),
    },
  }, '짧은 휴식을 취했습니다. 체력과 정신력이 회복됩니다.');
}

export function applyWeeklyEventChoice(state, choiceId) {
  const current = normalizeState(state);
  const event = current.events.pending;
  if (!event) return addLog(current, '대응할 주간 사건이 없습니다.');
  const choice = event.choices.find((item) => item.id === choiceId) || event.choices[0];
  if (!choice) return addLog(current, '선택 가능한 대응이 없습니다.');
  if (Number(current.player.weeklyActionPoint || 0) < choice.apCost) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < choice.budgetCost) return addLog(current, '예산이 부족합니다.');

  const baseContext = {
    students: current.students,
    teachers: current.teachers,
    facilities: current.facilities,
    school: {
      ...current.school,
      budget: Number(current.school.budget || 0) - choice.budgetCost,
      expense: Number(current.school.expense || 0) + choice.budgetCost,
    },
  };
  const applied = applyWeeklyEventEffects(baseContext, choice.effects, event);
  const resolvedEvent = {
    ...event,
    choiceId: choice.id,
    choiceLabel: choice.label,
    result: choice.result,
    resolvedAt: new Date().toISOString(),
  };

  return addLog({
    ...current,
    students: applied.students,
    teachers: applied.teachers,
    facilities: applied.facilities,
    school: applied.school,
    player: {
      ...current.player,
      weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - choice.apCost,
      energy: clamp(Number(current.player.energy || 0) - Math.max(0, choice.apCost - 1), 0, 100),
      mental: clamp(Number(current.player.mental || 0) - Math.max(0, choice.apCost - 1), 0, 100),
    },
    events: {
      pending: null,
      history: [resolvedEvent, ...(current.events.history || [])].slice(0, 20),
    },
  }, `${event.title} 대응: ${choice.label}. ${choice.result}`);
}

function teacherWeekLabel(state) {
  return `${state.school.year}학년도 ${state.school.semester}학기 ${state.school.week}주`;
}

function appendTeacherLog(teacher, state, message) {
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

export function runAdmissionCampaignAction(state, strategyId) {
  const current = normalizeState(state);
  const strategy = RECRUITMENT_STRATEGIES.find((item) => item.id === strategyId) || RECRUITMENT_STRATEGIES[0];
  if (Number(current.player.weeklyActionPoint || 0) < 2) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < 240) return addLog(current, '예산이 부족합니다.');
  const admissions = current.school.admissions;
  const academicSignal = strategy.academic ? Number(current.school.reputation.academic || 0) / 35 : 0;
  const wellbeingSignal = strategy.wellbeing ? Number(current.school.reputation.wellbeing || 0) / 38 : 0;
  const communitySignal = strategy.community ? Number(current.school.reputation.community || 0) / 40 : 0;
  const applicationsGain = Math.round(3 + strategy.admissions + academicSignal + wellbeingSignal + communitySignal);
  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 2, network: clamp(Number(current.player.network || 0) + 2, 0, 100) },
    school: {
      ...current.school,
      budget: Number(current.school.budget || 0) - 240,
      expense: Number(current.school.expense || 0) + 240,
      admissions: {
        ...admissions,
        recruitmentStrategy: strategy.id,
        marketingMomentum: clamp(Number(admissions.marketingMomentum || 0) + 9, 0, 100),
        brandAwareness: clamp(Number(admissions.brandAwareness || 0) + strategy.brand, 0, 100),
        inboundInterest: clamp(Number(admissions.inboundInterest || 0) + strategy.admissions + 2, 0, 100),
        applications: Math.max(0, Number(admissions.applications || 0) + applicationsGain),
        nextIntakeQuality: clamp(Number(admissions.nextIntakeQuality || 0) + strategy.quality, 0, 100),
      },
    },
  }, `${strategy.label} 캠페인을 진행했습니다. 지원자 +${applicationsGain}, 다음 신입생 질 +${strategy.quality}`);
}

export function runCareerCounselingAction(state, trackId) {
  const current = normalizeState(state);
  const track = CAREER_TRACKS.find((item) => item.id === trackId) || CAREER_TRACKS[0];
  if (Number(current.player.weeklyActionPoint || 0) < 2) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < 180) return addLog(current, '예산이 부족합니다.');
  const targetIds = current.students.slice().sort((a, b) => Number(a.careerReadiness || 0) - Number(b.careerReadiness || 0)).slice(0, 6).map((student) => student.id);
  const students = current.students.map((student) => {
    if (!targetIds.includes(student.id)) return student;
    return {
      ...student,
      careerTrack: track.id,
      careerReadiness: clamp(Number(student.careerReadiness || 0) + 8 + Number(track.understanding || 0), 0, 100),
      diligence: clamp(student.diligence + Number(track.diligence || 0), 0, 100),
      understanding: clamp(student.understanding + Number(track.understanding || 0), 0, 100),
      autonomyParticipation: clamp(student.autonomyParticipation + Number(track.autonomy || 0), 0, 100),
      satisfaction: clamp(student.satisfaction + Number(track.satisfaction || 0), 0, 100),
      stress: clamp(student.stress + Number(track.stress || 0), 0, 100),
      health: clamp(student.health + Number(track.health || 0), 0, 100),
    };
  });
  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 2 },
    school: {
      ...current.school,
      budget: Number(current.school.budget || 0) - 180,
      expense: Number(current.school.expense || 0) + 180,
      reputation: {
        ...current.school.reputation,
        academic: clamp(current.school.reputation.academic + (track.id === 'academic' ? 1 : 0), 0, 100),
        community: clamp(current.school.reputation.community + (track.id === 'community' ? 1 : 0), 0, 100),
      },
    },
    students,
    careerReports: [{ week: current.school.week, trackId: track.id, label: track.label, students: targetIds.length }, ...current.careerReports].slice(0, 30),
  }, `${track.label} 진로 상담을 진행했습니다. 대상 ${targetIds.length}명`);
}

export function runSubjectPresentationAction(state, subjectId) {
  const current = normalizeState(state);
  const subject = SUBJECTS.find((item) => item.id === subjectId) || SUBJECTS[0];
  if (Number(current.player.weeklyActionPoint || 0) < 2) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < 220) return addLog(current, '예산이 부족합니다.');
  const teacher = teacherForSubject(current, subject);
  if (!teacher) return addLog(current, `${subject.label} 발표 수업을 맡을 교사가 필요합니다.`);
  const subjectAverage = Math.round(average(current.students.map((student) => student.subjectScores?.[subject.id] || student.understanding || 50)));
  const presentationScore = clamp(subjectAverage * 0.68 + Number(teacher.teachingSkill) * 0.22 + Number(current.school.culture.autonomy || 50) * 0.1, 0, 100);
  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - 2 },
    school: {
      ...current.school,
      budget: Number(current.school.budget || 0) - 220,
      expense: Number(current.school.expense || 0) + 220,
      reputation: { ...current.school.reputation, academic: clamp(current.school.reputation.academic + presentationScore / 32, 0, 100), community: clamp(current.school.reputation.community + presentationScore / 55, 0, 100) },
      admissions: { ...current.school.admissions, brandAwareness: clamp(current.school.admissions.brandAwareness + presentationScore / 40, 0, 100), inboundInterest: clamp(current.school.admissions.inboundInterest + presentationScore / 60, 0, 100) },
    },
    teachers: current.teachers.map((item) => (item.id === teacher?.id ? { ...item, fatigue: clamp(item.fatigue + 3, 0, 100), morale: clamp(item.morale + 1, 0, 100) } : item)),
  }, `${subject.label} 발표 수업을 열었습니다. 발표 점수 ${presentationScore}점`);
}

export function applySubjectShowcaseAction(state, subjectId, actionId) {
  const current = normalizeState(state);
  const subject = SUBJECTS.find((item) => item.id === subjectId) || SUBJECTS[0];
  const action = SUBJECT_SHOWCASE_ACTIONS.find((item) => item.id === actionId) || SUBJECT_SHOWCASE_ACTIONS[0];
  const showcase = current.subjectShowcases?.[subject.id] || createSubjectShowcases()[subject.id];
  if (Number(current.player.weeklyActionPoint || 0) < action.apCost) return addLog(current, 'AP가 부족합니다.');
  if (Number(current.school.budget || 0) < action.budgetCost) return addLog(current, '예산이 부족합니다.');
  if (Number(showcase[action.field] || 0) > 0) return addLog(current, `${subject.label} ${action.label} 활동은 이미 진행 중입니다.`);
  const teacher = teacherForSubject(current, subject);
  if (!teacher) return addLog(current, `${subject.label} ${action.label} 활동을 맡을 교사가 필요합니다.`);

  const targets = subjectShowcaseTargets(current, subject, action.id);
  const targetIds = new Set(targets.map((student) => student.id));
  const students = current.students.map((student) => {
    if (!targetIds.has(student.id)) return student;
    const subjectScores = { ...student.subjectScores };
    if (action.id === 'publicLesson' || action.id === 'achievementPresentation') {
      subjectScores[subject.id] = clamp(subjectScoreValue(student, subject.id) + 1, 0, 100);
    }
    return {
      ...student,
      subjectScores,
      understanding: Math.round(average(Object.values(subjectScores))),
      diligence: clamp(student.diligence + (action.id === 'publicLesson' ? 1 : 0), 0, 100),
      satisfaction: clamp(student.satisfaction + (action.id === 'achievementPresentation' ? 2 : 1), 0, 100),
      autonomyParticipation: clamp(student.autonomyParticipation + (action.id === 'subjectWeek' ? 2 : 1), 0, 100),
      relationStability: clamp(student.relationStability + (action.id === 'subjectWeek' ? 1 : 0), 0, 100),
    };
  });
  const school = {
    ...current.school,
    budget: Number(current.school.budget || 0) - action.budgetCost,
    expense: Number(current.school.expense || 0) + action.budgetCost,
    culture: {
      ...current.school.culture,
      autonomy: clamp(current.school.culture.autonomy + (action.id === 'subjectWeek' ? 1 : 0), 0, 100),
      community: clamp(current.school.culture.community + (action.id === 'subjectWeek' ? 1 : 0), 0, 100),
    },
    reputation: {
      ...current.school.reputation,
      academic: clamp(current.school.reputation.academic + (action.id === 'subjectWeek' ? 0 : 1), 0, 100),
      community: clamp(current.school.reputation.community + (action.id === 'subjectWeek' ? 1 : 0), 0, 100),
    },
    admissions: {
      ...current.school.admissions,
      brandAwareness: clamp(current.school.admissions.brandAwareness + (action.id === 'publicLesson' ? 1 : 0), 0, 100),
      inboundInterest: clamp(current.school.admissions.inboundInterest + (action.id === 'achievementPresentation' ? 2 : 1), 0, 100),
      marketingMomentum: clamp(Number(current.school.admissions.marketingMomentum || 0) + (action.id === 'subjectWeek' ? 2 : 0), 0, 100),
    },
  };

  return addLog({
    ...current,
    player: { ...current.player, weeklyActionPoint: Number(current.player.weeklyActionPoint || 0) - action.apCost },
    school,
    students,
    teachers: current.teachers.map((item) => (item.id === teacher?.id ? { ...item, fatigue: clamp(item.fatigue + 1, 0, 100), morale: clamp(item.morale + 1, 0, 100) } : item)),
    subjectShowcases: {
      ...current.subjectShowcases,
      [subject.id]: {
        ...showcase,
        [action.field]: action.weeks,
        lastLog: `${subject.label} ${action.label} 준비 시작`,
        lastAudience: targets.length,
      },
    },
  }, `${subject.label} ${action.label} 활동을 시작했습니다. 참여 후보 ${targets.length}명.`);
}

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

function runExam(state, weekInfo) {
  if (!weekInfo.examType) return [];
  const weight = weekInfo.examType === 'final' ? 1.35 : weekInfo.examType === 'midterm' ? 1.15 : 0.75;
  return state.students.map((student) => ({
    studentId: student.id,
    name: student.name,
    score: clamp((student.diligence * 0.26 + student.understanding * 0.42 + average(Object.values(student.subjectScores || {})) * 0.16 + student.health * 0.08 + (100 - student.stress) * 0.08) * weight, 0, 100),
  })).sort((a, b) => b.score - a.score);
}

function processClubWeekly(state, students, clubs) {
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

function processSubjectShowcasesWeekly(state, students, school, teachers) {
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

function processFestivalWeekly(state, students, school) {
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

export function getTopStudents(state, key = 'understanding', limit = 5) {
  return normalizeState(state).students
    .slice()
    .sort((a, b) => Number(b[key] || 0) - Number(a[key] || 0))
    .slice(0, limit);
}

export function getAtRiskStudents(state) {
  return normalizeState(state).students
    .filter((student) => student.stress >= 68 || student.health <= 45 || student.satisfaction <= 44)
    .sort((a, b) => b.stress - a.stress)
    .slice(0, 6);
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

export function subjectShowcaseRows(state) {
  const current = normalizeState(state);
  return SUBJECTS.map((subject) => {
    const showcase = current.subjectShowcases?.[subject.id] || createSubjectShowcases()[subject.id];
    const teacher = teacherForSubject(current, subject);
    const publicTargets = subjectShowcaseTargets(current, subject, 'publicLesson').length;
    const presentationTargets = subjectShowcaseTargets(current, subject, 'achievementPresentation').length;
    const weekTargets = subjectShowcaseTargets(current, subject, 'subjectWeek').length;
    const activeLabels = SUBJECT_SHOWCASE_ACTIONS
      .filter((action) => Number(showcase[action.field] || 0) > 0)
      .map((action) => `${action.label} ${showcase[action.field]}주`);
    const averageScore = Math.round(average(current.students.map((student) => subjectScoreValue(student, subject.id))));
    const brandPotential = Math.round(
      averageScore * 0.25
      + Number(teacher?.teachingSkill || 0) * 0.15
      + presentationTargets * 0.8
      + weekTargets * 0.5
      + Number(showcase.brandSignal || 0)
    );
    return {
      ...subject,
      teacherName: subjectTeacherName(teacher, subject),
      averageScore,
      publicLessonWeeks: Number(showcase.publicLessonWeeks || 0),
      achievementPresentationWeeks: Number(showcase.achievementPresentationWeeks || 0),
      subjectWeekWeeks: Number(showcase.subjectWeekWeeks || 0),
      publicTargets,
      presentationTargets,
      weekTargets,
      activeCount: activeLabels.length,
      activeText: activeLabels.length ? activeLabels.join(' / ') : '대기',
      brandPotential,
      lastAudience: Number(showcase.lastAudience || 0),
      lastLog: showcase.lastLog || '최근 공개 활동 없음',
    };
  }).sort((a, b) => b.brandPotential - a.brandPotential);
}

export function subjectShowcaseSummary(state) {
  const rows = subjectShowcaseRows(state);
  return {
    subjects: rows,
    activeCount: rows.reduce((sum, row) => sum + Number(row.activeCount || 0), 0),
    totalBrandSignal: rows.reduce((sum, row) => sum + Number(row.brandPotential || 0), 0),
    note: rows[0] ? `${rows[0].label} 공개 활동 잠재력이 가장 높습니다.` : '교과 공개 활동을 준비할 수 있습니다.',
  };
}

export function teacherRows(state) {
  const current = normalizeState(state);
  return current.teachers.map((teacher, index) => {
    const normalized = normalizeTeacher(teacher, index);
    const actionHint = normalized.isOnLeave
      ? `휴직 ${normalized.leaveWeeksRemaining}주 남음`
      : normalized.attritionRisk >= 65
        ? '유지 면담 권장'
        : normalized.fatigue >= 65
          ? '회복일 권장'
          : normalized.contractWeeksRemaining <= 3
            ? '계약 갱신 검토'
            : '안정';
    return {
      ...normalized,
      actionHint,
      profileLog: (normalized.profileLog || []).slice(0, 4),
    };
  });
}

export function clubRows(state) {
  const current = normalizeState(state);
  return normalizeClubs(current.clubs, current.students);
}

export function careerTrackRows(state) {
  const current = normalizeState(state);
  return CAREER_TRACKS.map((track) => ({
    ...track,
    count: current.students.filter((student) => student.careerTrack === track.id).length,
    averageReadiness: Math.round(average(current.students.filter((student) => student.careerTrack === track.id).map((student) => student.careerReadiness))),
  }));
}

export function longTermReport(state) {
  const current = normalizeState(state);
  return {
    visions: SCHOOL_VISIONS,
    currentVision: visionById(current.school.vision),
    evaluation: current.longTerm.evaluation,
    risks: current.longTerm.risks || [],
    achievements: current.longTerm.achievements || [],
    evaluationHistory: current.longTerm.evaluationHistory || [],
    visionHistory: current.longTerm.visionHistory || [],
    targetYears: current.longTerm.targetYears || 3,
  };
}

export function semesterReport(state) {
  const current = normalizeState(state);
  const avg = getAverages(current);
  const subjects = subjectPolicyRows(current).map((subject) => {
    const scores = current.students.map((student) => Number(student.subjectScores?.[subject.id] ?? student.understanding ?? 50));
    return {
      ...subject,
      averageScore: Math.round(average(scores)),
      weakCount: current.students.filter((student) => Number(student.subjectScores?.[subject.id] ?? 50) < 55).length,
      highCount: current.students.filter((student) => Number(student.subjectScores?.[subject.id] ?? 0) >= 75).length,
    };
  });
  const careerRows = CAREER_TRACKS.map((track) => {
    const members = current.students.filter((student) => student.careerTrack === track.id);
    return {
      ...track,
      count: members.length,
      averageReadiness: Math.round(average(members.map((student) => student.careerReadiness))),
      averageStress: Math.round(average(members.map((student) => student.stress))),
      averageSatisfaction: Math.round(average(members.map((student) => student.satisfaction))),
    };
  }).sort((a, b) => b.count - a.count || b.averageReadiness - a.averageReadiness);
  const subjectAverage = Math.round(average(subjects.map((subject) => subject.averageScore)));
  const recentExamAverage = Math.round(average(current.recentExamResults.map((row) => row.score)));
  const careerAverage = Math.round(average(current.students.map((student) => student.careerReadiness)));
  const clubInfluence = Math.round(average(clubRows(current).map((club) => club.influence)));
  const maintenanceEstimate = 520 + current.students.length * 18 + current.teachers.length * 42 + Math.round((100 - avg.facilityCondition) * 7);
  const budgetRunwayWeeks = Math.max(0, Math.floor(Number(current.school.budget || 0) / Math.max(1, maintenanceEstimate)));
  const atRiskCount = getAtRiskStudents(current).length;
  const risks = [];

  const addRisk = (level, title, detail, action) => {
    risks.push({ level, title, detail, action });
  };

  if (Number(current.school.budget || 0) < 2500) {
    addRisk('critical', '예산 압박', `현재 예산으로 약 ${budgetRunwayWeeks}주 버틸 수 있습니다.`, '모집 캠페인이나 재정 평판 회복을 우선하세요.');
  } else if (budgetRunwayWeeks <= 4) {
    addRisk('warn', '예산 여유 부족', `유지비 추정치 기준 ${budgetRunwayWeeks}주 여유입니다.`, '고비용 행사는 한 주 미루고 수입 기반을 올리세요.');
  }
  if (avg.stress >= 68 || atRiskCount >= 4) {
    addRisk('critical', '학생 피로 누적', `위험 학생 ${atRiskCount}명, 평균 스트레스 ${avg.stress}입니다.`, '상담 강화와 돌봄 정책으로 회복 주간을 만드세요.');
  } else if (avg.stress >= 58 || avg.health <= 55) {
    addRisk('warn', '컨디션 경고', `평균 스트레스 ${avg.stress}, 평균 건강 ${avg.health}입니다.`, '시험 전에는 강의 집중보다 보충 코칭을 섞으세요.');
  }
  if (avg.teacherFatigue >= 68 || avg.teacherMorale <= 50) {
    addRisk('warn', '교사 운영 부담', `교사 피로 ${avg.teacherFatigue}, 사기 ${avg.teacherMorale}입니다.`, '교사 워크숍이나 휴식 운영을 배치하세요.');
  }
  if (avg.facilityCondition <= 58 || Number(current.school.riskLevel || 0) >= 55) {
    addRisk('warn', '시설/안전 리스크', `시설 ${avg.facilityCondition}, 운영 위험 ${current.school.riskLevel}입니다.`, '시설 보수 액션으로 안전 평판 하락을 막으세요.');
  }
  if (subjectAverage < 60) {
    addRisk('warn', '교과 성취 저하', `교과 평균이 ${subjectAverage}점입니다.`, '평균이 낮은 과목부터 발표 수업이나 보충 코칭을 넣으세요.');
  }
  if (careerAverage < 55) {
    addRisk('warn', '진로 준비 부족', `진로 준비 평균이 ${careerAverage}점입니다.`, '하위권 학생 대상 진로 상담을 먼저 실행하세요.');
  }
  if (Number(current.school.admissions.competitionRate || 0) < 2 || Number(current.school.admissions.applications || 0) < current.students.length * 2) {
    addRisk('warn', '모집 기반 약화', `지원자 ${current.school.admissions.applications}명, 경쟁률 ${current.school.admissions.competitionRate}:1입니다.`, '브랜드나 복지 강점을 앞세운 모집 전략이 필요합니다.');
  }
  if (!risks.length) {
    addRisk('good', '안정 운영', '즉시 처리해야 할 구조적 위험은 없습니다.', '다음 시험/행사 타이밍에 맞춰 성장 분야를 골라 투자하세요.');
  }

  const usedWeeklyAp = Math.max(0, 7 - Number(current.player.weeklyActionPoint || 0));
  const resolvedEvents = current.events?.history?.length || 0;
  const pendingEvent = current.events?.pending;
  const showcaseSummary = subjectShowcaseSummary(current);
  const festivalHistoryCount = current.school.festival?.history?.length || 0;
  const festivalActive = current.school.festival?.active;
  const clubInfluenceReady = clubInfluence >= 55 || clubRows(current).some((club) => Number(club.showcaseWeeksRemaining || 0) > 0);
  const tutorialRows = [
    buildTutorialStep('weekly-action', '첫 주 운영 액션', 'AP를 써서 정책, 상담, 시설, 모집 중 하나를 실행합니다.', usedWeeklyAp > 0 || current.school.week > 1, usedWeeklyAp / 2 * 100, '운영 보드의 추천 행동을 먼저 누르면 흐름이 잡힙니다.'),
    buildTutorialStep('event-response', '주간 사건 대응', '발생한 사건을 방치하지 않고 선택지로 처리합니다.', resolvedEvents > 0 || (current.school.week > 1 && !pendingEvent), resolvedEvents ? 100 : pendingEvent ? 35 : 60, '사건 대응 탭에서 AP와 예산이 맞는 선택지를 고르세요.'),
    buildTutorialStep('class-policy', '수업 정책 조정', '과목별 수업 방식이나 공개 활동을 최소 1회 조정합니다.', showcaseSummary.activeCount > 0 || subjects.some((row) => row.mode !== 'balanced'), showcaseSummary.activeCount * 60, '수업/입학 탭에서 약한 과목의 수업 방식 또는 공개 활동을 조정하세요.'),
    buildTutorialStep('career', '진로 상담', '진로 트랙 상담으로 학생들의 다음 목표를 잡습니다.', current.careerReports.length > 0, current.careerReports.length * 100, '학생/진로 탭에서 준비도가 낮은 트랙 상담을 실행하세요.'),
    buildTutorialStep('club-event', '동아리 또는 행사', '동아리 모집/발표회나 학교 행사를 시작합니다.', clubInfluenceReady || festivalHistoryCount > 0 || Boolean(festivalActive), Math.max(clubInfluence, festivalHistoryCount * 100, festivalActive ? 60 : 0), '동아리/행사 탭에서 발표회나 축제를 예약하세요.'),
    buildTutorialStep('semester-report', '학기 보고서', '12주차를 넘겨 학기 보고서를 생성합니다.', current.semesterHistory.length > 0, current.school.week / 12 * 100, '운영이 안정되면 다음 주 진행으로 학기 리포트를 완성하세요.'),
  ];
  const tutorialPct = Math.round(average(tutorialRows.map((row) => row.progressPct)));
  const budgetScore = Math.min(100, budgetRunwayWeeks * 14);
  const teacherScore = Math.round((avg.teacherMorale + (100 - avg.teacherFatigue)) / 2);
  const admissionsScore = Math.round(Math.min(100, Number(current.school.admissions.competitionRate || 0) * 22 + Number(current.school.admissions.brandAwareness || 0) * 0.35));
  const longTermScore = Number(current.longTerm?.evaluation?.score || 0);
  const balanceRows = [
    buildBalanceRow('academic', '학업 축', `${subjectAverage}점`, subjectAverage, subjectAverage >= 70 ? 'good' : subjectAverage >= 58 ? 'watch' : 'risk', `최근 시험 평균 ${recentExamAverage || '없음'} / 약점 과목 ${subjects.filter((subject) => subject.weakCount > 0).length}개입니다.`),
    buildBalanceRow('wellbeing', '복지 축', `스트레스 ${avg.stress} / 건강 ${avg.health}`, Math.round((avg.satisfaction + avg.health + (100 - avg.stress)) / 3), avg.stress >= 68 || avg.health <= 45 ? 'risk' : avg.stress >= 58 ? 'watch' : 'good', `위험 학생 ${atRiskCount}명입니다.`),
    buildBalanceRow('budget', '예산 축', `${budgetRunwayWeeks}주`, budgetScore, budgetRunwayWeeks <= 3 ? 'risk' : budgetRunwayWeeks <= 6 ? 'watch' : 'good', `유지비 추정 ${maintenanceEstimate.toLocaleString('ko-KR')} 기준입니다.`),
    buildBalanceRow('teacher', '교사 축', `사기 ${avg.teacherMorale} / 피로 ${avg.teacherFatigue}`, teacherScore, avg.teacherFatigue >= 68 || avg.teacherMorale <= 45 ? 'risk' : avg.teacherFatigue >= 58 ? 'watch' : 'good', '교사 피로가 높으면 워크숍 또는 휴식 운영이 필요합니다.'),
    buildBalanceRow('facility', '시설 축', `${avg.facilityCondition}`, avg.facilityCondition, avg.facilityCondition <= 50 ? 'risk' : avg.facilityCondition <= 65 ? 'watch' : 'good', `운영 위험 ${current.school.riskLevel}와 함께 관리됩니다.`),
    buildBalanceRow('admissions', '입학 축', `${current.school.admissions.competitionRate}:1`, admissionsScore, admissionsScore < 45 ? 'risk' : admissionsScore < 65 ? 'watch' : 'good', `지원자 ${current.school.admissions.applications}명 / 브랜드 ${current.school.admissions.brandAwareness}입니다.`),
    buildBalanceRow('vision', '비전 축', `${current.longTerm?.evaluation?.grade || '-'} / ${longTermScore}`, longTermScore, longTermScore >= 76 ? 'good' : longTermScore >= 58 ? 'watch' : 'risk', current.longTerm?.evaluation?.note || '장기 비전 평가를 기반으로 합니다.'),
  ];
  const balanceScore = Math.round(average(balanceRows.map((row) => row.pct)));

  return {
    headline: `${current.school.year}년 ${current.school.semester}학기 ${current.school.week}주차`,
    score: scoreState(current),
    status: risks.some((risk) => risk.level === 'critical') ? '긴급 점검' : risks.some((risk) => risk.level === 'warn') ? '주의 필요' : '안정',
    tutorialPct,
    balanceScore,
    academic: {
      understanding: avg.understanding,
      diligence: avg.diligence,
      subjectAverage,
      recentExamAverage,
    },
    wellbeing: {
      stress: avg.stress,
      satisfaction: avg.satisfaction,
      health: avg.health,
      atRiskCount,
    },
    operations: {
      budget: Number(current.school.budget || 0),
      budgetRunwayWeeks,
      teacherFatigue: avg.teacherFatigue,
      teacherMorale: avg.teacherMorale,
      facilityCondition: avg.facilityCondition,
      competitionRate: Number(current.school.admissions.competitionRate || 0),
      careerAverage,
      clubInfluence,
    },
    subjectRows: subjects.sort((a, b) => a.averageScore - b.averageScore),
    careerRows,
    tutorialRows,
    balanceRows,
    risks,
    recommendations: risks.slice(0, 4).map((risk) => risk.action),
  };
}

function buildScenarioRow(id, title, focus, detail, pct, tone = 'ready') {
  return {
    id,
    title,
    focus,
    detail,
    pct: Math.round(clamp(pct, 0, 100)),
    tone,
  };
}

export function scenarioProductionReportForState(state) {
  const current = normalizeState(state);
  const avg = getAverages(current);
  const report = semesterReport(current);
  const longTerm = longTermReport(current);
  const events = weeklyEventReport(current);
  const festival = festivalStatus(current);
  const clubs = clubRows(current);
  const gradeRows = [1, 2, 3].map((grade) => {
    const students = current.students.filter((student) => Number(student.grade || 1) === grade);
    const stress = Math.round(average(students.map((student) => student.stress)));
    const career = Math.round(average(students.map((student) => student.careerReadiness)));
    const understanding = Math.round(average(students.map((student) => student.understanding)));
    return {
      grade,
      count: students.length,
      stress,
      career,
      understanding,
      focus: grade === 1 ? '적응' : grade === 2 ? '탐색' : '진로',
      tone: stress >= 65 ? 'risk' : career >= 65 || understanding >= 68 ? 'ready' : 'setup',
    };
  });
  const activeShowcases = subjectShowcaseSummary(current).activeCount;
  const activeClubShowcases = clubs.filter((club) => Number(club.showcaseWeeksRemaining || 0) > 0).length;
  const sceneScore = Math.round(clamp(
    24
      + report.tutorialPct * 0.18
      + report.balanceScore * 0.16
      + Math.min(16, (events.history.length + (events.pending ? 1 : 0)) * 4)
      + Math.min(12, activeShowcases * 5)
      + Math.min(10, activeClubShowcases * 5 + (festival.active ? 7 : 0))
      + Math.min(12, current.semesterHistory.length * 6)
      + Math.min(10, Number(longTerm.evaluation?.score || 0) * 0.12),
    0,
    100,
  ));
  const scenarioRows = [
    buildScenarioRow(
      'academic-school',
      '학업 중심 학교',
      longTerm.currentVision?.label || '장기 비전',
      `교과 평균 ${report.academic.subjectAverage}점, 최근 시험 ${report.academic.recentExamAverage || '기록 없음'} 기준으로 공개 수업과 보충 코칭을 엮습니다.`,
      report.academic.subjectAverage + activeShowcases * 8,
      report.academic.subjectAverage >= 70 ? 'ready' : 'setup',
    ),
    buildScenarioRow(
      'wellbeing-school',
      '돌봄 중심 학교',
      `${report.wellbeing.atRiskCount}명 위험`,
      `스트레스 ${avg.stress}, 건강 ${avg.health}입니다. 상담, 회복 주간, 관계 안정 이벤트를 우선 배치합니다.`,
      Math.round((100 - avg.stress) * 0.45 + avg.health * 0.35 + avg.satisfaction * 0.2),
      avg.stress >= 65 ? 'risk' : 'ready',
    ),
    buildScenarioRow(
      'community-school',
      '지역 연계 학교',
      festival.active ? festival.active.label : '행사 대기',
      `동아리 영향력 ${report.operations.clubInfluence}, 행사 기록 ${festival.history.length}건입니다. 축제와 발표회를 학교 홍보 장면으로 묶습니다.`,
      report.operations.clubInfluence + festival.history.length * 12 + (festival.active ? 10 : 0),
      report.operations.clubInfluence >= 60 || festival.active ? 'ready' : 'setup',
    ),
    buildScenarioRow(
      'admissions-school',
      '입학 경쟁 학교',
      `${current.school.admissions.competitionRate}:1`,
      `지원자 ${current.school.admissions.applications}명, 브랜드 ${current.school.admissions.brandAwareness}입니다. 모집 캠페인과 공개 행사를 연결합니다.`,
      Math.round(Number(current.school.admissions.competitionRate || 0) * 22 + Number(current.school.admissions.brandAwareness || 0) * 0.45),
      Number(current.school.admissions.competitionRate || 0) >= 2.5 ? 'ready' : 'setup',
    ),
  ];
  const gradeEventRows = gradeRows.map((row) => buildScenarioRow(
    `grade-${row.grade}`,
    `${row.grade}학년 ${row.focus} 이벤트`,
    `${row.count}명`,
    row.grade === 1
      ? `적응 지원 장면입니다. 스트레스 ${row.stress}, 이해도 ${row.understanding}를 기준으로 상담/동아리 연결을 추천합니다.`
      : row.grade === 2
        ? `탐색 확장 장면입니다. 교과 공개 활동과 진로 체험을 섞으면 만족도와 자율성이 같이 오릅니다.`
        : `진로 마무리 장면입니다. 진로 준비 ${row.career}, 스트레스 ${row.stress} 기준으로 상담과 시험 대비를 조절합니다.`,
    row.grade === 3 ? row.career : Math.round((row.understanding + (100 - row.stress)) / 2),
    row.tone,
  ));
  const productionRows = [
    buildScenarioRow('morning-bell', '등교 벨', report.status, report.risks[0]?.title || '안정 운영', report.balanceScore, report.status === '안정' ? 'ready' : 'risk'),
    buildScenarioRow('class-cut', '수업 컷', `${activeShowcases}개 공개 활동`, activeShowcases ? '공개 수업/성과 발표가 진행 중입니다.' : '약한 과목 공개 활동을 시작하면 수업 장면이 선명해집니다.', activeShowcases * 35 + report.academic.subjectAverage * 0.45, activeShowcases ? 'ready' : 'setup'),
    buildScenarioRow('festival-cut', '행사 컷', festival.active ? festival.active.label : '행사 없음', festival.active ? `${festival.active.weeksRemaining}주 뒤 결과가 정산됩니다.` : '축제나 동아리 발표회를 예약하면 학교 분위기 연출이 살아납니다.', festival.active ? 85 : report.operations.clubInfluence, festival.active ? 'ready' : 'setup'),
    buildScenarioRow('exam-cut', '시험/보고 컷', WEEK_SCHEDULE[current.school.week]?.examType ? '시험 주간' : '일반 주간', `학기 ${current.school.week}/12주 진행 중입니다.`, current.school.week / 12 * 100, WEEK_SCHEDULE[current.school.week]?.examType ? 'ready' : 'setup'),
  ];
  const soundCues = [
    { id: 'bell', cue: '등교 벨', target: `${current.school.week}주차 시작`, detail: '주간 운영 보드 진입 시 학교 하루가 시작되는 신호입니다.' },
    { id: 'classroom', cue: '교실 웅성임', target: `${report.academic.subjectAverage}점 수업`, detail: '수업/입학 탭의 교과 평균과 공개 활동 상태를 알려줍니다.' },
    { id: 'event', cue: events.pending ? '사건 알림음' : '공지 방송', target: events.pending ? events.pending.title : '사건 대기', detail: '미해결 사건이 있으면 가장 먼저 인지하게 합니다.' },
    { id: 'festival', cue: festival.active ? '축제 BGM' : '방과후 종', target: festival.active ? festival.active.label : '동아리/행사', detail: '행사와 동아리 발표회가 시작됐을 때 분위기를 구분합니다.' },
  ];
  const recommendations = [];
  if (events.pending) recommendations.push('미해결 사건이 있으니 사건 대응 탭을 먼저 처리하세요.');
  if (report.wellbeing.atRiskCount) recommendations.push(`${report.wellbeing.atRiskCount}명의 위험 학생이 있어 돌봄 중심 장면을 먼저 잡는 편이 좋습니다.`);
  if (!activeShowcases) recommendations.push('약한 과목 공개 활동을 시작하면 학교별 시나리오가 더 분명해집니다.');
  if (!festival.active && !activeClubShowcases) recommendations.push('동아리 발표회나 축제를 예약하면 행사 연출과 지역 연계 시나리오가 강화됩니다.');
  if (!recommendations.length) recommendations.push('학년별 이벤트와 학교 시나리오가 안정적으로 돌아가고 있습니다. 다음 학기 보고까지 진행하세요.');
  return {
    sceneScore,
    schoolScenario: scenarioRows.sort((a, b) => b.pct - a.pct)[0]?.title || '학교 시나리오',
    gradeRows: gradeEventRows,
    scenarioRows,
    productionRows,
    soundCues,
    recommendations,
  };
}

export function festivalStatus(state) {
  const current = normalizeState(state);
  return {
    active: current.school.festival?.active || null,
    history: current.school.festival?.history || [],
  };
}

export function weeklyEventReport(state) {
  const current = normalizeState(state);
  const events = normalizeWeeklyEvents(current.events);
  return {
    pending: events.pending,
    history: events.history,
    count: events.history.length + (events.pending ? 1 : 0),
    status: events.pending ? '대응 필요' : '대기',
  };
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

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function summaryForState(state) {
  const current = normalizeState(state);
  const avg = getAverages(current);
  const report = semesterReport(current);
  const scenario = scenarioProductionReportForState(current);
  return {
    year: current.school.year,
    semester: current.school.semester,
    week: current.school.week,
    budget: current.school.budget,
    students: current.students.length,
    teachers: current.teachers.length,
    academic: avg.understanding,
    stress: avg.stress,
    satisfaction: avg.satisfaction,
    subjectAverage: Math.round(average(subjectPolicyRows(current).map((row) => row.averageScore))),
    careerReadiness: Math.round(average(current.students.map((student) => student.careerReadiness))),
    clubInfluence: Math.round(average(clubRows(current).map((club) => club.influence))),
    festivalHistory: current.school.festival?.history?.length || 0,
    weeklyEvents: current.events?.history?.length || 0,
    pendingEvent: current.events?.pending?.title || '',
    tutorialPct: report.tutorialPct,
    balanceScore: report.balanceScore,
    scenarioScore: scenario.sceneScore,
    schoolScenario: scenario.schoolScenario,
    longTerm: `${current.longTerm?.evaluation?.grade || '-'} / ${current.longTerm?.evaluation?.score || 0}`,
    vision: current.longTerm?.evaluation?.visionLabel || visionById(current.school.vision).label,
    score: scoreState(current),
  };
}
