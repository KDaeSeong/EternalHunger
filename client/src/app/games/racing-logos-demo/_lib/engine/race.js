import { RACE_ENTRIES, RACE_PHASES, RACE_STRATEGIES } from './catalog.js';
import { normalizeState } from './state.js';
import { buildEvents } from './tracks.js';
import {
  managedEntryName,
  prependRaceEvent,
  prependRaceEvents,
  aiRaceStrategy,
  raceStaminaCost,
  raceStrategyBonus,
  raceBreakModifier,
  selectBlockedEntry,
  seededPercent,
  addLog,
} from './simulation.js';

export function startRaceSessionAction(state, eventId = '', managedEntryId = '', options = {}) {
  const current = normalizeState(state);
  const events = buildEvents(current);
  const event = events.find((row) => row.id === eventId) || events[0];
  if (!event) return addLog(current, '출발할 레이스 이벤트가 없습니다.');
  const managedEntry = RACE_ENTRIES.find((entry) => entry.id === managedEntryId) || RACE_ENTRIES[0];
  const sequence = Math.max(1, Math.round(Number(current.raceSession?.sequence || 0)) + 1);
  const sessionId = String(options.sessionId || `RACE-${current.runId}-${sequence}`);
  const entries = RACE_ENTRIES.map((entry) => ({
    ...entry,
    gridScore: entry.pace + seededPercent(`${sessionId}:${entry.id}:grid`) / 8,
  }))
    .sort((left, right) => right.gridScore - left.gridScore)
    .map((entry, index) => ({
      ...entry,
      position: index + 1,
      previousPosition: index + 1,
      positionDelta: 0,
      raceScore: 0,
      sectionScore: 0,
      staminaPct: 100,
      gapLengths: 0,
      blockedCount: 0,
      breakModifier: 0,
      status: 'grid',
    }));
  const raceSession = {
    id: sessionId,
    sequence,
    eventId: event.id,
    raceName: event.raceName,
    trackName: event.trackName,
    region: event.region,
    surface: event.surface,
    surfaceName: event.surfaceName,
    directionName: event.directionName,
    distanceM: Number(event.distanceM || 0),
    status: 'grid',
    segment: 0,
    totalSegments: RACE_PHASES.length,
    phaseId: 'grid',
    phaseLabel: '스타팅 게이트',
    managedEntryId: managedEntry.id,
    strategy: 'pace',
    entries,
    overtakes: 0,
    blockedCount: 0,
    fastStartCount: 0,
    slowStartCount: 0,
    staminaWarningCount: 0,
    photoFinishCount: 0,
    finalSpurtStarted: false,
    resultRecorded: false,
    events: [{
      id: `${sessionId}-grid`,
      segment: 0,
      type: 'grid',
      message: `${event.raceName} 게이트 인 완료 · ${managedEntry.name}은(는) ${entries.find((entry) => entry.id === managedEntry.id)?.position || '-'}번 위치입니다.`,
    }],
  };
  return addLog({
    ...current,
    raceSession,
  }, `${event.raceName} 출발 준비: ${event.distanceM.toLocaleString('ko-KR')}m · 관리 엔트리 ${managedEntry.name}.`);
}

export function setRaceStrategyAction(state, strategyId = 'pace') {
  const current = normalizeState(state);
  const session = current.raceSession;
  const strategy = RACE_STRATEGIES[strategyId] || RACE_STRATEGIES.pace;
  if (!session || session.status === 'finished') return addLog(current, '진행 중인 레이스에서만 작전을 변경할 수 있습니다.');
  if (session.strategy === strategy.id) return current;
  return addLog({
    ...current,
    raceSession: {
      ...session,
      strategy: strategy.id,
      events: prependRaceEvent(session, {
        segment: session.segment,
        type: 'strategy',
        message: `${managedEntryName(session)} 작전을 ${strategy.label}(으)로 변경했습니다.`,
      }),
    },
  }, `${managedEntryName(session)}: ${strategy.label} 작전 적용.`);
}


export function advanceRaceSegmentAction(state) {
  const current = normalizeState(state);
  const session = current.raceSession;
  if (!session) return addLog(current, '먼저 레이스 세션을 시작해 주세요.');
  if (session.status === 'finished') return addLog(current, '이미 결승선을 통과한 레이스입니다.');

  const nextSegment = Math.min(session.totalSegments, session.segment + 1);
  const phase = RACE_PHASES[nextSegment - 1] || RACE_PHASES[RACE_PHASES.length - 1];
  const managedStrategy = RACE_STRATEGIES[session.strategy] || RACE_STRATEGIES.pace;
  const distanceFactor = Math.max(0.8, Math.min(1.2, (session.distanceM || 2000) / 2000));
  const enduranceWeight = (distanceFactor - 1) * 0.4;
  const blockedEntry = selectBlockedEntry(session, nextSegment, managedStrategy);
  let segmentOvertakes = 0;
  const segmentEvents = [];
  const scoredEntries = session.entries.map((entry) => {
    const isManaged = entry.id === session.managedEntryId;
    const activeStrategy = isManaged ? managedStrategy : aiRaceStrategy(entry, nextSegment);
    const blocked = blockedEntry?.id === entry.id;
    const staminaCost = raceStaminaCost(entry, activeStrategy, nextSegment, session.surface, distanceFactor);
    const staminaPct = Math.max(4, entry.staminaPct - staminaCost);
    const fatiguePenalty = Math.max(0, 44 - staminaPct) * 0.42;
    const strategyBonus = raceStrategyBonus(activeStrategy.id, nextSegment);
    const courseBonus = entry.surface === session.surface ? 7 : -4;
    const regionBonus = entry.region === session.region ? 3 : 0;
    const variation = (seededPercent(`${session.id}:${nextSegment}:${entry.id}:section`) - 50) / 3.8;
    const blockedPenalty = blocked ? 17 : 0;
    const sectionBreakModifier = raceBreakModifier(session, entry, nextSegment);
    const breakModifier = nextSegment === 1 ? sectionBreakModifier : Number(entry.breakModifier || 0);
    const sectionScore = Math.max(12, Math.round((
      42
      + entry.pace * (0.34 - enduranceWeight)
      + entry.stamina * (0.16 + enduranceWeight)
      + strategyBonus
      + courseBonus
      + regionBonus
      + variation
      - fatiguePenalty
      - blockedPenalty
      + sectionBreakModifier
    ) * 10) / 10);
    if (blocked) {
      segmentEvents.push({
        segment: nextSegment,
        type: 'blocked',
        message: `${entry.name}이(가) ${phase.label}에서 진로가 막혀 추진력을 잃었습니다.`,
      });
    }
    return {
      ...entry,
      previousPosition: entry.position,
      raceScore: entry.raceScore + sectionScore,
      sectionScore,
      staminaPct,
      blockedCount: entry.blockedCount + (blocked ? 1 : 0),
      breakModifier,
      status: blocked
        ? 'blocked'
        : nextSegment === 1 && breakModifier > 0
          ? 'fast-start'
          : nextSegment === 1 && breakModifier < 0
            ? 'slow-start'
            : staminaPct <= 45
              ? 'stamina-warning'
              : nextSegment >= 5 ? 'spurt' : 'racing',
      activeStrategy: activeStrategy.id,
    };
  });

  const orderedEntries = [...scoredEntries]
    .sort((left, right) => right.raceScore - left.raceScore || right.staminaPct - left.staminaPct)
    .map((entry, index, rows) => {
      const position = index + 1;
      const positionDelta = entry.previousPosition - position;
      if (positionDelta > 0) segmentOvertakes += positionDelta;
      return {
        ...entry,
        position,
        positionDelta,
        gapLengths: index === 0 ? 0 : Math.round(Math.max(0, rows[0].raceScore - entry.raceScore) / 7 * 10) / 10,
      };
    });

  const managed = orderedEntries.find((entry) => entry.id === session.managedEntryId);
  const previousManaged = session.entries.find((entry) => entry.id === session.managedEntryId);
  const fastStartTriggered = nextSegment === 1 && Number(managed?.breakModifier || 0) > 0;
  const slowStartTriggered = nextSegment === 1 && Number(managed?.breakModifier || 0) < 0;
  const staminaWarningTriggered = nextSegment >= 4
    && Number(previousManaged?.staminaPct || 0) > 52
    && Number(managed?.staminaPct || 0) <= 52;
  if (fastStartTriggered) {
    segmentEvents.unshift({
      segment: nextSegment,
      type: 'fast-start',
      message: `${managed.name}이(가) 게이트 반응을 빠르게 가져가며 ${managed.position}위로 출발했습니다.`,
    });
  } else if (slowStartTriggered) {
    segmentEvents.unshift({
      segment: nextSegment,
      type: 'slow-start',
      message: `${managed.name}이(가) 출발 타이밍을 놓쳐 초반 추진력이 떨어졌습니다.`,
    });
  }
  if (managed?.positionDelta > 0) {
    segmentEvents.unshift({
      segment: nextSegment,
      type: 'overtake',
      message: `${managed.name}이(가) ${managed.positionDelta}두를 추월해 ${managed.position}위로 올라섰습니다.`,
    });
  }
  if (nextSegment === session.totalSegments - 1) {
    segmentEvents.unshift({
      segment: nextSegment,
      type: 'final-spurt',
      message: `최종 코너 진입 · ${managed?.name || '-'}이(가) ${managedStrategy.label} 작전으로 마지막 승부를 시작합니다.`,
    });
  }
  if (staminaWarningTriggered) {
    segmentEvents.unshift({
      segment: nextSegment,
      type: 'stamina-warning',
      message: `${managed?.name || '-'}의 체력이 ${Math.round(managed?.staminaPct || 0)}%까지 떨어졌습니다. 작전 완급 조절이 필요합니다.`,
    });
  }
  if (!segmentEvents.length) {
    segmentEvents.push({
      segment: nextSegment,
      type: 'segment',
      message: `${phase.label} 통과 · ${orderedEntries[0]?.name || '-'} 선두, ${managed?.name || '-'} ${managed?.position || '-'}위.`,
    });
  }

  const finished = nextSegment >= session.totalSegments;
  const nextSession = {
    ...session,
    status: finished ? 'finished' : 'racing',
    segment: nextSegment,
    phaseId: phase.id,
    phaseLabel: phase.label,
    entries: orderedEntries,
    overtakes: session.overtakes + segmentOvertakes,
    blockedCount: session.blockedCount + (blockedEntry ? 1 : 0),
    fastStartCount: Number(session.fastStartCount || 0) + (fastStartTriggered ? 1 : 0),
    slowStartCount: Number(session.slowStartCount || 0) + (slowStartTriggered ? 1 : 0),
    staminaWarningCount: Number(session.staminaWarningCount || 0) + (staminaWarningTriggered ? 1 : 0),
    photoFinishCount: Number(session.photoFinishCount || 0),
    finalSpurtStarted: session.finalSpurtStarted || nextSegment >= session.totalSegments - 1,
    events: prependRaceEvents(session, segmentEvents),
  };

  if (!finished) {
    return addLog({
      ...current,
      raceSession: nextSession,
    }, `${phase.label} · 선두 ${orderedEntries[0]?.name || '-'} · ${managed?.name || '-'} ${managed?.position || '-'}위 · 체력 ${managed?.staminaPct || 0}%.`);
  }

  const winner = orderedEntries[0];
  const runnerUp = orderedEntries[1];
  const finishGap = Math.abs(Number(winner?.raceScore || 0) - Number(runnerUp?.raceScore || 0));
  const photoFinish = finishGap <= 6;
  const finishedSession = {
    ...nextSession,
    resultRecorded: true,
    photoFinishCount: Number(nextSession.photoFinishCount || 0) + (photoFinish ? 1 : 0),
    events: prependRaceEvent(nextSession, {
      segment: nextSegment,
      type: photoFinish ? 'photo-finish' : 'finish',
      message: photoFinish
        ? `사진 판정 · ${winner?.name || '-'}이(가) ${runnerUp?.name || '-'}을(를) 간발의 차로 제치고 우승했습니다.`
        : `결승선 통과 · ${winner?.name || '-'} 우승, ${managed?.name || '-'} ${managed?.position || '-'}위.`,
    }),
  };
  const resultCard = {
    id: `SESSION-${session.id}`,
    createdAt: new Date().toISOString(),
    source: 'race-session',
    results: [{
      eventId: session.eventId,
      raceName: session.raceName,
      trackName: session.trackName,
      region: session.region,
      surface: session.surface,
      distanceM: session.distanceM,
      winner: winner?.name || '-',
      runnerUp: runnerUp?.name || '-',
      rating: Math.max(0, Math.round(Number(winner?.raceScore || 0) / session.totalSegments)),
      managedEntry: managed?.name || '-',
      managedPosition: managed?.position || orderedEntries.length,
      strategy: managedStrategy.label,
      overtakes: finishedSession.overtakes,
      blockedCount: finishedSession.blockedCount,
      fastStartCount: finishedSession.fastStartCount,
      slowStartCount: finishedSession.slowStartCount,
      staminaWarningCount: finishedSession.staminaWarningCount,
      photoFinish,
    }],
  };
  return addLog({
    ...current,
    raceSession: finishedSession,
    raceCards: [resultCard, ...current.raceCards.filter((card) => card.id !== resultCard.id)].slice(0, 12),
  }, `${session.raceName} 종료: ${winner?.name || '-'} 우승 · ${managed?.name || '-'} ${managed?.position || '-'}위.`);
}

export function advanceRaceToFinishAction(state) {
  let next = state;
  for (let index = 0; index < RACE_PHASES.length; index += 1) {
    next = advanceRaceSegmentAction(next);
    if (normalizeState(next).raceSession?.status === 'finished') break;
  }
  return next;
}
