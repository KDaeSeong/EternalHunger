import { battleTimeline, presentBattle } from './observerBattle.js';
import { buildObserverRoster } from '../_lib/teamObserverRuntime.js';
import { formatClock } from '../_lib/simulationFormattingRuntime.js';

const actorId = actor => String(actor?._id || actor?.id || '');
const value = v => Number.isFinite(v) && v > 0 ? v : 0;
const totals = () => ({ kills: 0, assists: 0, damage: 0, absorbed: 0, objectives: 0, crafts: 0 });

export function buildObserverReview({ events, survivors, dead, zoneName = String }) {
  const { actors, teams: roster } = buildObserverRoster(survivors, dead);
  const end = events.findLast(event => event.kind === 'match_end');
  const duration = value(end?.atSec) || value(events.at(-1)?.at?.sec) || 1;
  const people = new Map();
  const teams = roster.map(team => {
    const stats = { ...totals(), id: team.id, name: team.name, alive: team.alive,
      winner: end?.outcome !== 'no_survivors' && team.id === end?.winnerTeamId, curve: Array(8).fill(0) };
    for (const actor of team.members) people.set(actorId(actor), { ...totals(), name: actor.name, team: stats });
    return stats;
  });
  function add(id, key, amount = 1) {
    const person = people.get(String(id));
    if (!person) return;
    person[key] += amount;
    person.team[key] += amount;
  }
  for (const e of events) {
    const who = people.get(String(e.who));
    if (!who) continue;
    if (e.kind === 'damage') {
      const victim = people.get(String(e.targetId));
      if (!victim || victim.team === who.team) continue;
      add(e.who, 'damage', Math.min(value(e.hpDamage), Number.isFinite(e.hpBefore) ? value(e.hpBefore) : Infinity));
      add(e.targetId, 'absorbed', value(e.absorbed));
    } else if (e.kind === 'elimination') {
      add(e.who, 'kills');
      for (const id of new Set(e.assistIds)) add(id, 'assists');
    } else if (e.kind === 'craft' && e.tier >= 4) {
      add(e.who, 'crafts');
      who.team.curve[Math.min(7, Math.floor(8 * value(e.at?.sec) / duration))]++;
    } else if (e.kind === 'objective') add(e.who, 'objectives');
  }
  for (const team of teams) for (let i = 1; i < team.curve.length; i++) team.curve[i] += team.curve[i - 1];
  teams.sort((a, b) => Number(b.winner) - Number(a.winner) || b.kills - a.kills || b.damage - a.damage);
  const leaders = [['damage', '대인 피해'], ['assists', '도움'], ['crafts', '4등급 이상 제작']].flatMap(([key, label]) => {
    const sorted = [...people.values()].sort((a, b) => b[key] - a[key]);
    const max = sorted[0]?.[key];
    return max ? [{ label, name: sorted.filter(p => p[key] === max).map(p => p.name).join(' · '), value: Math.round(max) }] : [];
  });
  const moments = [];
  const rows = battleTimeline(events);
  const fights = new Map();
  let finalist = false;
  const out = new Set();
  for (const row of rows) {
    const cue = presentBattle(row, actors, zoneName);
    if (!cue) continue;
    if (cue.weight >= 8) moments.push(cue);
    if (cue.kind === 'team_status') {
      out.add(cue.teamId);
      if (!finalist && teams.length - out.size === 2) {
        moments.push({ ...cue, key: cue.key + '/two', text: '최종 두 팀', kind: 'finalists' });
        finalist = true;
      }
    }
    if (cue.kind !== 'damage' || !cue.source || !cue.target || !cue.zoneId) continue;
    const key = cue.zoneId + '/' + cue.space;
    const last = fights.get(key) || new Map();
    for (const [id, sec] of last) if (cue.sec - sec > 4) last.delete(id);
    const before = last.size;
    last.set(cue.source.teamId, cue.sec);
    last.set(cue.target.teamId, cue.sec);
    if (before === 2 && last.size === 3) moments.push({ ...cue, text: '세 번째 팀 교전 합류' });
    fights.set(key, last);
  }
  if (end) moments.push({ key: 'end', sec: duration, clock: formatClock(duration),
    text: (teams.find(t => t.winner)?.name || '') + (teams.some(t => t.winner) ? ' 우승' : '전원 탈락') });
  const members = Array.from(people, ([id, { team, ...person }]) => ({ ...person, id, teamId: team.id, teamName: team.name }));
  return { teams, members, leaders, moments, duration, rows, actors, zoneName };
}

export function reviewAround({ rows, actors, zoneName }, moment) {
  if (!moment) return [];
  return rows.filter(row => row.sec <= moment.sec && row.sec >= moment.sec - 4
    && (row.sec !== moment.sec || !Number.isInteger(moment.index) || row.index < moment.index)
    && (!moment.zoneId || row.event.zoneId === moment.zoneId))
    .map(row => presentBattle(row, actors, zoneName))
    .filter(cue => cue && cue.key !== moment.key && (!moment.space || moment.space === cue.space)
      && (cue.source || cue.target || cue.weight >= 8)).slice(-6);
}
