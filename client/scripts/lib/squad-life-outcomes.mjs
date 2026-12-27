// Observe resolved events only. Matching windows end at the next death of
// this life, even if the same character immediately returns to the match.
import assert from 'node:assert/strict';
import { isRetreatMove } from './squad-disengagement-metrics.mjs';

export const HOLDOUT_CASES = [
  ['validation-13217', '13217', '16433'],
  ['validation-21019', '21019', '29027'],
  ['validation-33641', '33641', '41539'],
  ['validation-57281', '57281', '60251'],
];

const horizons = [5, 20];
const contexts = ['combat', 'afterBattle', 'revival'];
export function auditLifeOutcomes(events, owner, endSec) {
  const init = () => ({ healed: 0, hitAgain5: 0, hitAgain20: 0, died5: 0, died20: 0, short5: 0, short20: 0 });
  const care = Object.fromEntries(contexts.map(k => [k, init()]));
  const life = new Map();
  const casts = new Map();
  const exits = [];
  const teams = new Set(owner.values());
  for (const team of teams) Object.assign(team, {
    revivals: 0, firstDeaths: 0, repeatDeaths: 0, reviveDeaths20: 0,
    pvpDeaths: 0, burstDeaths: 0, focusDeaths: 0, focusBurstDeaths: 0,
    combatAid: 0, combatAidDeaths20: 0, combatAidShort20: 0,
  });
  function fresh(revivedAt = null) {
    return { revivedAt, care: [], attackers: new Map(), lastHit: null, firstHit: null };
  }
  for (const id of owner.keys()) life.set(id, fresh());
  function close(row, now, dead) {
    for (const { at, bucket, hit, team } of row.care) {
      for (const h of horizons) {
        if (hit != null && hit <= at + h) bucket['hitAgain' + h]++;
        if (dead ? now <= at + h : now < at + h) {
          bucket[(dead ? 'died' : 'short') + h]++;
          if (h === 20 && bucket === care.combat) {
            if (dead) team.combatAidDeaths20++;
            else team.combatAidShort20++;
          }
        }
      }
    }
    row.care.length = 0;
  }
  for (const e of events) {
    const now = e.at.sec, team = owner.get(e.who);
    if (e.kind === 'revive' && team) {
      close(life.get(e.who), now, false);
      life.set(e.who, fresh(now));
      team.revivals++;
    }
    if (e.kind === 'skill_cast' && team && e.castId) {
      casts.set(e.castId, e.aiReason === 'revival_aid' ? care.revival : e.afterBattle ? care.afterBattle : care.combat);
    }
    if (e.kind === 'skill' && e.heal > 0 && team && owner.get(e.targetId) === team && e.targetId !== e.who) {
      const bucket = casts.get(e.castId);
      assert.ok(bucket, 'Unmatched ally heal');
      bucket.healed++;
      if (bucket === care.combat) team.combatAid++;
      life.get(e.targetId).care.push({ at: now, bucket, team });
    }
    if (e.kind === 'damage' && e.hpDamage > 0 && team && owner.has(e.targetId) && owner.get(e.targetId) !== team) {
      const row = life.get(e.targetId);
      if (row.lastHit == null || now - row.lastHit > 8) row.firstHit = now;
      row.lastHit = now;
      row.attackers.set(e.who, now);
      for (const heal of row.care) if (heal.hit == null && now >= heal.at) heal.hit = now;
    }
    if (isRetreatMove(e) && team) {
      life.get(e.who).exit = { at: now, from: e.from, to: e.to, reason: e.reason };
    }
    if (e.kind !== 'elimination' || !owner.has(e.victimId)) continue;
    const row = life.get(e.victimId), victim = owner.get(e.victimId);
    if (row.revivedAt == null) victim.firstDeaths++;
    else {
      victim.repeatDeaths++;
      if (now <= row.revivedAt + 20) victim.reviveDeaths20++;
    }
    if (team && team !== victim) {
      victim.pvpDeaths++;
      const burst = row.firstHit != null && now <= row.firstHit + 3;
      const focus = [...row.attackers.values()].filter(t => now - t <= 2).length >= 2;
      if (burst) victim.burstDeaths++;
      if (focus) victim.focusDeaths++;
      if (burst && focus) victim.focusBurstDeaths++;
    }
    if (row.exit && row.exit.at <= now && now <= row.exit.at + 20) {
      exits.push({ who: e.victimId, style: victim.style, ...row.exit, died: now, zone: e.zoneId, killer: e.who });
    }
    close(row, now, true);
    life.set(e.victimId, fresh());
  }
  for (const row of life.values()) close(row, endSec, false);
  for (const team of teams) {
    assert.equal(team.firstDeaths + team.repeatDeaths, team.deaths);
    assert.ok(team.repeatDeaths <= team.revivals && team.reviveDeaths20 <= team.repeatDeaths);
    assert.ok(team.focusBurstDeaths <= Math.min(team.focusDeaths, team.burstDeaths));
  }
  return { care, exits };
}
