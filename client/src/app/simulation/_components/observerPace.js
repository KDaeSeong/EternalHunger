import { CLASH_QUIET_SECONDS } from './observerClash.js';

// Presentation only. Never change match time, event order or RNG.
const paceCues = new Set([
  'team_status', 'death', 'elimination', 'revive', 'dimension_rift_defeat',
  'battle', 'team_engagement', 'chase', 'retreat', 'team_cover', 'team_regroup',
  'move', 'team_decision', 'growth_plan', 'craft', 'objective', 'hunt_start', 'hunt_end', 'gain',
]);

export function orderProjectedCues(projection) {
  return projection.rows.filter(row => paceCues.has(row.event.kind))
    .sort((a, b) => a.sec - b.sec || a.index - b.index);
}

export function orderObserverCues(projected) {
  const rows = [];
  projected.forEach((event, index) => {
    if (!event || !paceCues.has(event.kind) || event.at?.sec == null) return;
    const sec = Number(event.at.sec);
    if (Number.isFinite(sec) && sec >= 0) rows.push({ event, index, sec });
  });
  return rows.sort((a, b) => a.sec - b.sec || a.index - b.index);
}

export function latestCue(rows, matchSec, seconds, matches) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.sec > matchSec) continue;
    if (matchSec - row.sec > seconds) break;
    if (matches(row.event)) return row;
  }
  return null;
}

const critical = {
  death: '대원 사망', elimination: '처치', revive: '부활', dimension_rift_defeat: '전투 불능',
};
const transitions = { eliminated: '최종 탈락', revival_pending: '부활 대기', active: '전장 복귀' };
const clash = event => event.kind === 'battle' || event.kind === 'team_engagement';
const clashOrChase = event => clash(event) || event.kind === 'chase';
const regroup = event => event.kind === 'team_cover' || event.kind === 'retreat'
  || (event.kind === 'team_regroup' && ['joining', 'arrived', 'waiting', 'recovery'].includes(event.regroupEvidence?.status))
  || (event.kind === 'move' && event.reason === 'team_regroup');

// Even a spectator following an eliminated team should see the last fight.
// Exclude the elimination of the third team and out-of-order future events.
export function finalFightCues(events = [], finalists) {
  if (finalists.length !== 2) return [];
  const sides = new Map();
  finalists.forEach((ids, side) => ids.forEach(id => sides.set(String(id), side)));
  return orderObserverCues(events.filter(event => {
    if (!event || !clashOrChase(event)) return false;
    const a = sides.get(String(event.a ?? event.teams?.[0]?.[0] ?? event.who));
    const b = sides.get(String(event.b ?? event.teams?.[1]?.[0] ?? event.chaserId));
    return a != null && b != null && a !== b;
  }));
}

export function chooseObserverPace({ rows, matchSec, endgame, contact, living, finalFights = [], finalProximity }) {
  const last = (sec, test) => latestCue(rows, matchSec, sec, test)?.event;
  const turning = last(2, event => critical[event.kind] || event.kind === 'team_status');
  if (turning) return { speed: 1, reason: critical[turning.kind] || transitions[turning.status] || '생존 변화' };
  if (latestCue(finalFights, matchSec, 3, clashOrChase)) return { speed: 1, reason: '최종 교전' };
  if (finalProximity === 'visible') return { speed: 1, reason: '최종 조우' };
  if (endgame?.stage === 'final' || endgame?.stage === 'closed') return { speed: 1, reason: '최종 구역' };
  if (endgame?.stage === 'approach') return { speed: 2, reason: '안전구역 축소' };
  if (finalProximity === 'nearby' && !contact?.imminent) return { speed: 2, reason: '최종 대치', standoff: true };

  if (living.length) {
    if (last(3, clash)) return { speed: 2, reason: '팀 교전' };
    if (last(2, e => e.kind === 'chase')) return { speed: 2, reason: '추격전' };
    if (contact?.imminent) return { speed: 2, reason: '교전 임박' };
  }
  // At 4x the recap remains in focus for one more viewing second after
  // appearing, including when the watched team has just been eliminated.
  const recent = latestCue(rows, matchSec, CLASH_QUIET_SECONDS + 4,
    e => clash(e) || e.kind === 'elimination' || e.kind === 'dimension_rift_defeat');
  if (recent) return { speed: 4, reason: matchSec - recent.sec < CLASH_QUIET_SECONDS ? '교전 정리' : '교전 결과' };
  if (!living.length) return { speed: 16, reason: '관전 팀 부재' };
  if (contact?.visible) return { speed: 4, reason: '적 접근' };
  if (last(3, regroup)) return { speed: 4, reason: '재정비·합류' };
  if (last(2, e => e.kind === 'craft')) return { speed: 4, reason: '제작' };
  if (matchSec > 14 && !last(14, () => true) && !living.some(actor => actor._wildlifeHunt)) {
    return { speed: 16, reason: '소강 상태' };
  }
  return { speed: 8, reason: '탐색·이동' };
}

// Measure the hold in playback time. Pausing cannot expire it, and a new
// match, team or manual speed never inherits a pending speed change.
export function stabilizeObserverPace(previous, requested, matchSec, teamId, standoffKey) {
  // Adjacent final teams can spend minutes out of sight. Hold the arrival
  // briefly, then advance the quiet time. A true encounter overrides any hold.
  if (standoffKey && requested === 2) {
    const continued = previous?.standoffKey === standoffKey && previous.teamId === teamId
      && previous.lastSec <= matchSec;
    const start = continued ? previous.start : matchSec;
    const speed = matchSec - start >= 8 ? 8 : 2;
    return { speed, since: continued && previous.speed === speed ? previous.since : matchSec,
      teamId, start, lastSec: matchSec, standoffKey };
  }
  if (previous?.standoffKey) previous = null;
  if (!requested) return null;
  const next = { speed: requested, since: matchSec, teamId };
  if (!previous || previous.teamId !== teamId || matchSec < (previous.pending ?? previous.since) || matchSec === 0) return next;
  const { speed, since } = previous;
  if (speed === requested) return { speed, since, teamId };
  if (requested <= 2 && requested < speed) return next;

  const held = (matchSec - since) / speed;
  // A brief sighting or a single log update at high speed should not
  // force an entire slow interval. Confirm sustained activity first.
  if (speed >= 8 && requested === 4) {
    const pending = previous.pending ?? matchSec;
    if (held < 1.5 || (matchSec - pending) / speed < 0.3) return { speed, since, teamId, pending };
  }
  return held < 1.5 ? { speed, since, teamId } : next;
}
