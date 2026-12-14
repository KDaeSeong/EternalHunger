import {
  WEEK_SCHEDULE, SUBJECTS, SUBJECT_SHOWCASE_ACTIONS, CAREER_TRACKS, SCHOOL_VISIONS,
} from '../schoolSimulatorData.js';
import { clamp, average, visionById } from './metrics.js';
import { normalizeState, createSubjectShowcases, normalizeTeacher, normalizeWeeklyEvents } from './state.js';
import {
  teacherForSubject, subjectTeacherName, subjectScoreValue, subjectShowcaseTargets,
} from './teaching.js';
import { getAverages, subjectPolicyRows, clubRows, scoreState } from './calendar.js';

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
