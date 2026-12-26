import { getMinimapTeamPresentation } from '../_lib/minimapTeamPresentationRuntime.js';
import { formatClock } from '../_lib/simulationFormattingRuntime.js';
import { CLASH_QUIET_SECONDS } from './observerClash.js';

const idOf = actor => String(actor?._id || actor?.id || '');
const number = value => Math.max(0, Number(value) || 0);
const hp = value => Math.round(number(value));
const kinds = new Set(['damage', 'elimination', 'skill', 'effect', 'heal', 'revive', 'chase',
  'team_status', 'dimension_rift_defeat', 'team_engagement', 'objective']);
const rowTime = event => event?.at?.sec == null ? NaN : Number(event.at.sec);

// Retain journal order on ties, even when a delayed packet arrives out of order.
export function battleTimeline(events = [], live = false) {
  const rows = [];
  const since = live ? rowTime(events.at(-1)) - 60 : -Infinity;
  let kills = 0;
  const chains = new Map();
  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    if (!kinds.has(event?.kind)) continue;
    const sec = rowTime(event);
    if (sec < since && event.kind !== 'team_status' && event.kind !== 'elimination') continue;
    if (Number.isFinite(sec) && sec >= 0) rows.push({ event, sec, index });
  }
  rows.sort((a, b) => a.sec - b.sec || a.index - b.index);
  for (const row of rows) {
    const e = row.event;
    if (e.kind === 'revive') chains.delete(e.who);
    if (e.kind !== 'elimination') continue;
    const prev = chains.get(e.who);
    row.chain = prev && row.sec - prev.sec <= 10 ? prev.chain + 1 : 1;
    row.first = ++kills === 1 && (!live || rowTime(events[0]) === 0);
    chains.set(e.who, row);
    chains.delete(e.victimId);
  }
  return rows;
}

function participants(e) {
  if (e.kind === 'chase') return [e.chaserId, e.who];
  if (e.kind === 'dimension_rift_defeat') return [e.by, e.who];
  if (e.kind === 'effect') return [e.sourceActorId || e.who, e.who];
  if (e.kind === 'team_engagement') return [e.teams?.[0]?.[0], e.teams?.[1]?.[0]];
  return [e.who, e.victimId || e.targetId || e.target];
}

function actorLabel(actor) {
  if (!actor) return null;
  return { id: idOf(actor), name: actor.name || '참가자', ...getMinimapTeamPresentation(actor) };
}

function describe(row) {
  const e = row.event;
  switch (e.kind) {
    case 'damage': {
      const amount = hp(Math.min(number(e.hpDamage), Number.isFinite(e.hpBefore) ? number(e.hpBefore) : Infinity));
      const status = { blind: '실명', evade: '회피', invulnerable: '무적', untargetable: '대상 지정 불가' }[e.blockedReason];
      const detail = [e.critical && '치명타', status || ('HP −' + amount), e.absorbed > 0 && '보호막 흡수 ' + hp(e.absorbed)].filter(Boolean);
      const type = e.type === 'basic' ? '기본 공격' : e.type === 'true' ? '고정 피해' : '스킬 피해';
      return [e.critical ? 6 : 4, [e.skill || type, ...detail].join(' · '), status || '−' + amount];
    }
    case 'elimination': {
      const kill = row.first ? '첫 처치' : row.chain > 1 ? row.chain + '연속 처치' : '처치';
      return [10, kill + (e.assistIds?.length ? ' · 도움 ' + e.assistIds.length : ''), kill];
    }
    case 'team_status': return e.status === 'eliminated' ? [9, (e.teamName || '팀') + ' 최종 탈락 · '
      + (e.reason === 'protection_expired' ? '전멸 보호 종료' : '복귀 가능한 팀원 없음'), '탈락'] : null;
    case 'objective': {
      if (!e.success) return null;
      const label = { boss: '보스 처치', natural_core: e.itemName || '희귀 재료 확보', legendary_crate: '전설 상자 확보' }[e.objective];
      return label ? [8, label, '목표 확보'] : null;
    }
    case 'skill': {
      const skill = e.skill || '스킬';
      const text = [skill, e.heal > 0 && '회복 +' + hp(e.heal), e.shield > 0 && '보호막 +' + hp(e.shield),
        e.splashCount > 0 && '추가 대상 ' + e.splashCount + '명'].filter(Boolean);
      return [5, text.join(' · '), skill];
    }
    case 'effect': return e.outcome === 'applied' && e.effect ? [3, e.effect, e.effect] : null;
    case 'heal': return e.heal > 0 ? [2, '회복 +' + hp(e.heal), '+' + hp(e.heal)] : null;
    case 'revive': return [8, '부활 · HP ' + hp(e.hp), '부활'];
    case 'dimension_rift_defeat': return [8, '차원의 틈 전투 불능', '전투 불능'];
    case 'chase': {
      const escape = e.escaped && !e.caught;
      if (escape && Number.isFinite(e.fleeHpRatio) && e.fleeHpRatio <= 0.2) return [8, '빈사 탈출', '탈출'];
      return [4, escape ? '추격 이탈' : '추격', escape ? '이탈' : '추격'];
    }
    case 'team_engagement': return [3, '팀 교전', '교전'];
    default: return null;
  }
}

export function presentBattle(row, actors, zoneName) {
  const e = row.event;
  const detail = describe(row);
  if (!detail) return null;
  const [from, to] = participants(e);
  const source = actorLabel(actors.get(String(from)));
  const target = from !== to ? actorLabel(actors.get(String(to))) : null;
  const zoneId = String(e.zoneId || '');
  const [weight, text, short] = detail;
  return { key: [row.sec, row.index, e.kind, from, to].join('/'), kind: e.kind, sec: row.sec, index: row.index,
    clock: formatClock(row.sec), source, target, zoneId, zone: zoneId ? zoneName(zoneId) : '',
    weight, text, short, teamId: e.teamId, critical: !!e.critical, area: !!e.area || e.splashCount > 0,
    ranged: e.type === 'basic' && Number.isFinite(e.reach) ? e.reach > 2 : null,
    space: e.fromPosition?.combatSpaceId || e.targetPosition?.combatSpaceId || e.combatSpaceId || 'world' };
}

const involved = (cue, team) => cue.source?.teamId === team || cue.target?.teamId === team || cue.teamId === team;
const combat = cue => ['damage', 'elimination', 'team_engagement', 'chase', 'dimension_rift_defeat'].includes(cue.kind);

// Select the most significant recent exchange per region. Time windows use
// committed game time only. No reference to wall time or the replay source.
export function liveBattle(rows, roster, matchSec, zoneName = String) {
  const recent = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.sec > matchSec) continue;
    const age = matchSec - row.sec;
    if (age > 6) break;
    const cue = presentBattle(row, roster.actors, zoneName);
    if (!cue || age > (cue.weight >= 8 ? 5 : 2.5)) continue;
    if (cue.kind === 'damage' && !cue.target) continue;
    const watched = involved(cue, roster.team?.id);
    recent.push({ ...cue, watched, priority: (watched ? 12 : 0) + cue.weight - age * 1.5 });
  }
  recent.sort((a, b) => b.priority - a.priority);
  const zones = new Map();
  for (const cue of recent) {
    if (!cue.zoneId || cue.kind === 'objective' || (!combat(cue) && !cue.watched)) continue;
    const key = cue.zoneId + '/' + cue.space;
    if (!zones.has(key)) zones.set(key, { cue, teams: new Map() });
    const group = zones.get(key);
    for (const actor of [cue.source, cue.target]) if (actor) group.teams.set(actor.teamId, actor);
  }
  const groups = [...zones.values()].slice(0, 3).map(({ cue, teams }) => ({ cue, teams: [...teams.values()] }));
  const focus = groups.find(group => group.cue.watched) || groups[0];
  return { groups, focus: focus?.cue, flash: recent.find(cue => cue.weight >= 8 && cue.kind !== 'objective'),
    lines: recent.filter(cue => cue.watched || combat(cue)).slice(0, 4) };
}

export function otherTeamMoments(rows, roster, matchSec, zoneName = String) {
  const seen = new Set(), updates = [];
  for (let i = rows.length - 1; i >= 0 && updates.length < 3; i--) {
    const row = rows[i];
    if (row.sec > matchSec) continue;
    if (matchSec - row.sec > 35) break;
    if (!['team_status', 'objective'].includes(row.event.kind)) continue;
    const cue = presentBattle(row, roster.actors, zoneName);
    if (!cue || involved(cue, roster.team?.id)) continue;
    const id = [cue.teamId || cue.source?.teamId, cue.zoneId, cue.text].join('/');
    if (seen.has(id)) continue;
    seen.add(id);
    updates.push(cue);
  }
  return updates;
}

export function followObserverTeam(roster, rows, matchSec) {
  if (!roster.team || roster.team.alive || !roster.teams.some(team => team.alive)) return roster;
  for (let i = rows.length - 1; i >= 0; i--) {
    const { event, sec } = rows[i];
    if (sec > matchSec) continue;
    if (event.kind === 'team_status' && event.teamId === roster.team.id && event.status === 'revival_pending') return roster;
    if (event.kind === 'team_status' && event.teamId === roster.team.id && event.status === 'eliminated') break;
  }
  const candidates = roster.teams.filter(team => team.alive);
  for (let i = rows.length - 1; i >= 0; i--) {
    const { event, sec } = rows[i];
    if (sec > matchSec || event.kind !== 'elimination') continue;
    if (!roster.team.members.some(actor => idOf(actor) === String(event.victimId))) continue;
    const next = candidates.find(team => team.members.some(actor => idOf(actor) === String(event.who)));
    if (next) return { ...roster, team: next };
  }
  return { ...roster, team: candidates[0] };
}

export function summarizeExchange(rows, recap, actors, watched) {
  if (!recap) return null;
  const sides = [new Set(), new Set()];
  const skills = new Set();
  let last = recap.lastSec, absorbed = 0, critical = 0, dealt = 0, received = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const { event: e, sec } = rows[i];
    if (sec > last) continue;
    if (last - sec > CLASH_QUIET_SECONDS) break;
    if (e.zoneId !== recap.zoneId || !['damage', 'elimination', 'skill', 'team_engagement'].includes(e.kind)) continue;
    const [from, to] = participants(e).map(String);
    if (!actors.has(from) || !actors.has(to) || watched.has(from) === watched.has(to)) continue;
    last = sec;
    // A team assigned to an encounter can include members still on the way.
    if (e.kind === 'team_engagement') continue;
    for (const id of [from, to]) sides[watched.has(id) ? 0 : 1].add(id);
    if (e.kind === 'skill' && e.skill) skills.add(e.skill);
    if (e.kind === 'damage') {
      const amount = Math.min(number(e.hpDamage), Number.isFinite(e.hpBefore) ? number(e.hpBefore) : Infinity);
      if (watched.has(from)) dealt += amount;
      else received += amount;
      absorbed += hp(e.absorbed);
      if (e.critical) critical++;
    }
  }
  if (!sides[0].size) return null;
  return ['교전 관여 ' + sides[0].size + ' 대 ' + sides[1].size,
    (dealt || received) && '준 피해 ' + hp(dealt) + ' · 받은 피해 ' + hp(received), critical && '치명타 ' + critical + '회',
    absorbed && '보호막 흡수 ' + absorbed, ...[...skills].slice(0, 2)].filter(Boolean).join(' · ');
}
