import {
  SUBJECTS, SUBJECT_SHOWCASE_ACTIONS, CAREER_TRACKS, RECRUITMENT_STRATEGIES,
} from '../schoolSimulatorData.js';
import { clamp, average } from './metrics.js';
import { normalizeState, createSubjectShowcases, addLog } from './state.js';
import { teacherForSubject, subjectScoreValue, subjectShowcaseTargets } from './teaching.js';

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
