import { POLICY_PRESETS } from './schoolSimulatorData.js';
import { clamp, average, visionById } from './engine/metrics.js';
import { normalizeState, addLog } from './engine/state.js';
import { applyCulture, applyStudentEffects, applyTeacherEffects } from './engine/teaching.js';
import { getAverages, subjectPolicyRows, clubRows, scoreState } from './engine/calendar.js';
import { semesterReport, scenarioProductionReportForState } from './engine/reports.js';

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
} from './schoolSimulatorData.js';
export { createNewState, normalizeState } from './engine/state.js';
export { applyWeeklyEventChoice } from './engine/weeklyEvents.js';
export { applyWorkAction, applyTeacherAction, applySubjectPolicyAction } from './engine/teaching.js';
export {
  runAdmissionCampaignAction, runCareerCounselingAction, runSubjectPresentationAction,
  applySubjectShowcaseAction,
} from './engine/enrollment.js';
export {
  runClubRecruitmentAction, startClubShowcaseAction, launchFestivalAction,
} from './engine/activities.js';
export { endWeekAction, getAverages, subjectPolicyRows, clubRows, scoreState } from './engine/calendar.js';
export {
  getTopStudents, getAtRiskStudents, subjectShowcaseRows, subjectShowcaseSummary, teacherRows,
  careerTrackRows, longTermReport, semesterReport, scenarioProductionReportForState, festivalStatus,
  weeklyEventReport,
} from './engine/reports.js';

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
