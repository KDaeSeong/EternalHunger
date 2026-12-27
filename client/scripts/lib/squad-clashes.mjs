import { isRetreatMove } from './squad-disengagement-metrics.mjs';

// A clash here is HP damage between one pair of teams in one zone. A gap
// over eight seconds starts another clash. This is not a targetability test.
export function measureClashes(events, owner, isolatedLosses = new Set()) {
  const active = new Map(), fights = [], victims = new Map();
  const revived = new Map(), retreats = new Map(), departures = new Map();
  const counts = { kills: 0, firstSecond: 0, firstSecondHighHp: 0, firstSecondFocus: 0, beforeReply: 0,
    firstSecondByTeam: 0, deathEvents: 0, eliminations: 0, catches: 0, fatalCatches: 0,
    avoidAlone: 0, avoidAfterRevive: 0, avoidAfterExit: 0, avoidLeftBehind: 0, avoidFirstSecond: 0 };
  const key = (a, b, zone) => JSON.stringify([zone, ...[a.id, b.id].sort()]);
  for (const [index, event] of events.entries()) {
    // Caught targets take immediate HP damage outside the normal damage
    // stream. No pre-hit HP is available so do not infer high starting HP.
    const caught = event.kind === 'chase' && event.caught && event.preDamage > 0;
    const e = caught ? { kind: 'damage', who: event.chaserId, targetId: event.who,
      at: event.at, hpDamage: event.preDamage, zoneId: event.zoneId } : event;
    const time = e.at.sec;
    if (caught) {
      counts.catches++;
      if (event.fatal) counts.fatalCatches++;
    }
    if (e.kind === 'death' && owner.has(e.who)) counts.deathEvents++;
    if (e.kind === 'revive') {
      victims.delete(e.who);
      retreats.delete(e.who);
      departures.delete(e.who);
      revived.set(e.who, time);
    }
    if (e.kind === 'move' && e.from && e.to && e.from !== e.to) {
      departures.set(e.who, { from: e.from, time });
    }
    if (isRetreatMove(e)) retreats.set(e.who, time);
    const team = owner.get(e.who);
    if (e.kind === 'damage' && e.hpDamage > 0) {
      const enemy = owner.get(e.targetId);
      if (!team || !enemy || team === enemy) continue;
      const k = key(team, enemy, e.zoneId);
      let clash = active.get(k);
      if (!clash || time > clash.last + 8) {
        clash = { hurtBy: new Set(), lost: new Set() };
        fights.push(clash);
        active.set(k, clash);
      }
      clash.last = time;
      clash.hurtBy.add(team.id);
      let victim = victims.get(e.targetId);
      if (!victim || time > victim.last + 8) {
        victim = { start: time, sources: new Set(), high: e.maxHpBefore > 0 && e.hpBefore >= 0.75 * e.maxHpBefore };
        victims.set(e.targetId, victim);
      }
      victim.last = time;
      victim.sources.add(e.who);
    }
    if (e.kind !== 'elimination') continue;
    counts.eliminations++;
    const victim = victims.get(e.victimId);
    victims.delete(e.victimId);
    const enemy = owner.get(e.victimId);
    if (isolatedLosses.has(index) && enemy?.style === 'avoid') {
      counts.avoidAlone++;
      if (time <= revived.get(e.victimId) + 20) counts.avoidAfterRevive++;
      if (time <= retreats.get(e.victimId) + 20) counts.avoidAfterExit++;
      if ([...departures].some(([id, move]) => id !== e.victimId && owner.get(id) === enemy
        && move.from === e.zoneId && time <= move.time + 5)) counts.avoidLeftBehind++;
      if (victim && time <= victim.start + 1) counts.avoidFirstSecond++;
    }
    if (!team || !enemy || team === enemy) continue;
    const clash = active.get(key(team, enemy, e.zoneId));
    if (!victim || victim.last !== time || !clash || clash.last !== time) continue;
    counts.kills++;
    clash.lost.add(enemy.id);
    if (!clash.hurtBy.has(enemy.id)) counts.beforeReply++;
    if (time <= victim.start + 1) {
      counts.firstSecond++;
      if (victim.high) counts.firstSecondHighHp++;
      if (victim.sources.size >= 2) counts.firstSecondFocus++;
      if ([...victim.sources].filter(id => owner.get(id) === team).length >= 2) counts.firstSecondByTeam++;
    }
  }
  const lethal = fights.filter(clash => clash.lost.size);
  return { ...counts, clashes: fights.length, lethal: lethal.length,
    unanswered: lethal.filter(clash => clash.hurtBy.size === 1).length,
    traded: lethal.filter(clash => clash.lost.size === 2).length };
}
