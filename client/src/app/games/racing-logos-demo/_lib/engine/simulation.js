import { SURFACE_NAMES, RACE_ENTRIES, RACE_PHASES, RACE_STRATEGIES } from './catalog.js';

export function formatRaceGap(value) {
  const gap = Math.max(0, Number(value || 0));
  return gap <= 0 ? '선두' : `+${gap.toFixed(1)}마신`;
}

export function normalizeRaceSession(value) {
  if (!value || typeof value !== 'object') return null;
  const status = ['grid', 'racing', 'finished'].includes(value.status) ? value.status : 'grid';
  const segment = Math.max(0, Math.min(RACE_PHASES.length, Math.round(Number(value.segment || 0))));
  const sourceEntries = new Map((Array.isArray(value.entries) ? value.entries : []).map((entry) => [entry?.id, entry]));
  const entries = RACE_ENTRIES.map((baseEntry, index) => {
    const entry = sourceEntries.get(baseEntry.id) || {};
    return {
      ...baseEntry,
      position: Math.max(1, Math.round(Number(entry.position || index + 1))),
      previousPosition: Math.max(1, Math.round(Number(entry.previousPosition || entry.position || index + 1))),
      positionDelta: Math.round(Number(entry.positionDelta || 0)),
      gridScore: Number(entry.gridScore || baseEntry.pace),
      raceScore: Math.max(0, Number(entry.raceScore || 0)),
      sectionScore: Math.max(0, Number(entry.sectionScore || 0)),
      staminaPct: Math.max(0, Math.min(100, Number(entry.staminaPct ?? 100))),
      gapLengths: Math.max(0, Number(entry.gapLengths || 0)),
      blockedCount: Math.max(0, Math.round(Number(entry.blockedCount || 0))),
      breakModifier: Number(entry.breakModifier || 0),
      status: String(entry.status || status),
      activeStrategy: RACE_STRATEGIES[entry.activeStrategy] ? entry.activeStrategy : 'pace',
    };
  }).sort((left, right) => left.position - right.position);
  const managedEntryId = entries.some((entry) => entry.id === value.managedEntryId)
    ? value.managedEntryId
    : entries[0]?.id || RACE_ENTRIES[0].id;
  const phase = segment > 0 ? RACE_PHASES[segment - 1] : null;
  return {
    id: String(value.id || 'RACE-RESTORED'),
    eventId: String(value.eventId || ''),
    sequence: Math.max(1, Math.round(Number(value.sequence || 1))),
    raceName: String(value.raceName || value.eventId || '레이스'),
    trackName: String(value.trackName || '-'),
    region: String(value.region || ''),
    surface: String(value.surface || 'turf'),
    surfaceName: String(value.surfaceName || SURFACE_NAMES[value.surface] || value.surface || '잔디'),
    directionName: String(value.directionName || ''),
    distanceM: Math.max(0, Number(value.distanceM || 0)),
    status,
    segment,
    totalSegments: RACE_PHASES.length,
    phaseId: String(value.phaseId || phase?.id || 'grid'),
    phaseLabel: String(value.phaseLabel || phase?.label || '스타팅 게이트'),
    managedEntryId,
    strategy: RACE_STRATEGIES[value.strategy] ? value.strategy : 'pace',
    entries,
    overtakes: Math.max(0, Math.round(Number(value.overtakes || 0))),
    blockedCount: Math.max(0, Math.round(Number(value.blockedCount || 0))),
    fastStartCount: Math.max(0, Math.round(Number(value.fastStartCount || 0))),
    slowStartCount: Math.max(0, Math.round(Number(value.slowStartCount || 0))),
    staminaWarningCount: Math.max(0, Math.round(Number(value.staminaWarningCount || 0))),
    photoFinishCount: Math.max(0, Math.round(Number(value.photoFinishCount || 0))),
    finalSpurtStarted: Boolean(value.finalSpurtStarted),
    resultRecorded: Boolean(value.resultRecorded),
    events: (Array.isArray(value.events) ? value.events : []).slice(0, 40).map((event, index) => ({
      id: String(event?.id || `${value.id || 'RACE'}-${index}`),
      segment: Math.max(0, Math.round(Number(event?.segment || 0))),
      type: String(event?.type || 'segment'),
      message: String(event?.message || ''),
    })).filter((event) => event.message),
  };
}

export function managedEntryName(session) {
  return session?.entries?.find((entry) => entry.id === session.managedEntryId)?.name || '관리 엔트리';
}

export function prependRaceEvent(session, event) {
  return prependRaceEvents(session, [event]);
}

export function prependRaceEvents(session, events) {
  const previousEvents = Array.isArray(session?.events) ? session.events : [];
  const nextEvents = events.map((event, index) => ({
    ...event,
    id: event.id || `${session?.id || 'RACE'}-${event.segment || 0}-${event.type || 'segment'}-${previousEvents.length + index}`,
  }));
  return [...nextEvents, ...previousEvents].slice(0, 40);
}

export function aiRaceStrategy(entry, segment) {
  const preferred = {
    aurora: 'pace',
    bluegate: 'front',
    crown: 'closer',
    meteor: 'front',
    silver: 'pace',
  }[entry.id] || 'pace';
  if (segment >= 5 && entry.stamina >= 82) return RACE_STRATEGIES.closer;
  return RACE_STRATEGIES[preferred];
}

export function raceStaminaCost(entry, strategy, segment, surface, distanceFactor) {
  const courseCost = entry.surface === surface ? 0 : 2;
  const paceCost = entry.pace >= 84 ? 1 : 0;
  const closingCost = segment >= 5 ? 2 : 0;
  const baseCost = 8 + strategy.staminaCost + courseCost + paceCost + closingCost;
  return Math.max(4, Math.round(baseCost * distanceFactor));
}

export function raceStrategyBonus(strategyId, segment) {
  if (strategyId === 'front') {
    if (segment <= 2) return 11;
    if (segment <= 4) return 3;
    return -7;
  }
  if (strategyId === 'closer') {
    if (segment <= 2) return -7;
    if (segment <= 4) return 2;
    return 13;
  }
  return segment >= 2 && segment <= 5 ? 5 : 1;
}

export function raceBreakModifier(session, entry, segment) {
  if (segment !== 1) return 0;
  const roll = seededPercent(`${session.id}:${segment}:${entry.id}:break`);
  if (roll >= 84) return 8;
  if (roll <= 16) return -10;
  return 0;
}

export function selectBlockedEntry(session, segment, managedStrategy) {
  const threshold = segment === 1 || segment >= 5 ? 9 : 15;
  const candidates = session.entries.map((entry) => {
    const strategy = entry.id === session.managedEntryId ? managedStrategy : aiRaceStrategy(entry, segment);
    const crowdingRisk = strategy.id === 'closer' && segment <= 3 ? 4 : strategy.id === 'front' && segment === 1 ? 2 : 0;
    return {
      entry,
      roll: seededPercent(`${session.id}:${segment}:${entry.id}:blocked`),
      threshold: threshold + crowdingRisk,
    };
  }).sort((left, right) => left.roll - right.roll);
  return candidates[0] && candidates[0].roll < candidates[0].threshold ? candidates[0].entry : null;
}

export function seededPercent(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0) % 101;
}
export function simulateEvent(event, salt) {
  const rows = RACE_ENTRIES.map((entry) => {
    const surfaceBonus = entry.surface === event.surface ? 12 : -5;
    const regionBonus = entry.region === event.region ? 8 : 0;
    const distanceBias = Math.max(-12, Math.min(12, Math.round((2400 - event.distanceM) / 100)));
    const rating = entry.stamina + entry.pace + surfaceBonus + regionBonus + distanceBias + seededRoll(`${event.id}:${entry.id}:${salt}`);
    return {
      ...entry,
      rating,
    };
  }).sort((a, b) => b.rating - a.rating);
  return {
    eventId: event.id,
    raceName: event.raceName,
    trackName: event.trackName,
    region: event.region,
    surface: event.surface,
    distanceM: event.distanceM,
    winner: rows[0].name,
    runnerUp: rows[1].name,
    rating: rows[0].rating,
  };
}

function seededRoll(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  return Math.abs(hash % 21);
}

export function addLog(state, message) {
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 120),
  };
}
