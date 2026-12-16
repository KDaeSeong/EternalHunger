// Operate only on a projected team window, never on the simulation clock or RNG.
const paceCues = new Set([
  'team_status', 'death', 'elimination', 'revive', 'dimension_rift_defeat',
  'battle', 'team_engagement', 'chase', 'retreat', 'team_cover', 'team_regroup',
  'move', 'team_decision', 'growth_plan', 'craft', 'objective', 'hunt_start', 'hunt_end', 'gain',
]);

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
const regroup = event => event.kind === 'team_cover' || event.kind === 'retreat'
  || (event.kind === 'team_regroup' && ['joining', 'arrived', 'waiting', 'recovery'].includes(event.regroupEvidence?.status))
  || (event.kind === 'move' && event.reason === 'team_regroup');

export function chooseObserverPace({ rows, matchSec, endgame, contact, living }) {
  const last = (sec, test) => latestCue(rows, matchSec, sec, test)?.event;
  const turning = last(2, event => critical[event.kind] || event.kind === 'team_status');
  if (turning) return { speed: 1, reason: critical[turning.kind] || transitions[turning.status] || '생존 변화' };
  if (endgame?.stage === 'final' || endgame?.stage === 'closed') return { speed: 1, reason: '최종 구역' };
  if (endgame?.stage === 'approach') return { speed: 2, reason: '안전구역 축소' };
  if (!living.length) return { speed: 16, reason: '관전 팀 부재' };

  // Hold through brief pauses between hits. All intervals are in game seconds.
  if (last(3, clash)) return { speed: 2, reason: '팀 교전' };
  if (last(2, e => e.kind === 'chase')) return { speed: 2, reason: '추격전' };
  if (contact?.visible) return { speed: 2, reason: '적 접근' };
  if (last(7, clash) || last(3, regroup)) return { speed: 4, reason: '재정비·합류' };
  if (last(2, e => e.kind === 'craft')) return { speed: 4, reason: '제작' };
  if (matchSec > 14 && !last(14, () => true) && !living.some(actor => actor._wildlifeHunt)) {
    return { speed: 16, reason: '소강 상태' };
  }
  return { speed: 8, reason: '탐색·이동' };
}
