import { SUBJECTS, WEEKLY_EVENT_TEMPLATES } from '../schoolSimulatorData.js';
import { clamp, average } from './metrics.js';
import {
  normalizeState, createSubjectScores, normalizeTeacher, normalizeClubs, normalizeWeeklyEvent,
  normalizeWeeklyEvents, addLog,
} from './state.js';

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

export function processWeeklyEvent(state, students, school, teachers, facilities, weekInfo) {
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
