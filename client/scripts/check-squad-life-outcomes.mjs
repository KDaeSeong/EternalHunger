import assert from 'node:assert/strict';
import { auditLifeOutcomes, HOLDOUT_CASES } from './lib/squad-life-outcomes.mjs';
import { measureClashes } from './lib/squad-clashes.mjs';

const blue = { id: 'blue', style: 'avoid', deaths: 2 };
const red = { id: 'red', style: 'attack', deaths: 0 };
const owner = new Map([['h', blue], ['p', blue], ['t', red], ['u', red]]);
const events = [];
const add = (sec, kind, meta) => events.push({ at: { sec }, kind, ...meta });
function treat(sec, castId, context = {}) {
  add(sec, 'skill_cast', { who: 'h', castId, ...context });
  add(sec, 'skill', { who: 'h', targetId: 'p', castId, heal: 16 });
}
const damage = (sec, who, hpDamage = 1) => add(sec, 'damage', { who, targetId: 'p', hpDamage });
const exit = sec => add(sec, 'move', { who: 'p', from: 'a', to: 'b', retreatOutcome: 'moved' });
const death = sec => add(sec, 'elimination', { who: 't', victimId: 'p', zoneId: 'b' });

treat(0, 'start');
exit(0);
treat(14, 'field', { afterBattle: true });
treat(15, 'again');
damage(17, 't');
damage(18, 'u');
damage(20, 't');
death(20);
add(20, 'revive', { who: 'p' });
treat(20, 'revival', { afterBattle: true, aiReason: 'revival_aid' });
damage(20, 'u', 0);
damage(20, 'h');
damage(29, 't');
damage(31, 't');
death(40);
add(45, 'revive', { who: 'p' });
treat(45, 'late');
treat(50, 'last');
const { care, exits } = auditLifeOutcomes(events, owner, 50);
assert.equal(exits.length, 1);
assert.equal(exits[0].died, 20);
assert.equal(blue.firstDeaths, 1);
assert.equal(blue.repeatDeaths, 1);
assert.equal(blue.revivals, 2);
assert.equal(blue.reviveDeaths20, 1);
assert.equal(blue.burstDeaths, 1);
assert.equal(blue.focusDeaths, 1);
assert.equal(blue.focusBurstDeaths, 1);
assert.deepEqual(care.combat, {
  healed: 4, hitAgain5: 1, hitAgain20: 2, died5: 1, died20: 2, short5: 1, short20: 2,
});
assert.equal(care.afterBattle.died5, 0);
assert.equal(care.afterBattle.died20, 1);
assert.equal(care.revival.hitAgain5, 0);
assert.equal(care.revival.hitAgain20, 1);
assert.equal(care.revival.died20, 1);
assert.equal(care.revival.short20, 0);
assert.equal(new Set(HOLDOUT_CASES.flat()).size, 3 * HOLDOUT_CASES.length);
console.log('PASS life boundaries, direct damage, focus and censored survival windows');

const strike = (sec, who, targetId, hp = 100) => ({
  kind: 'damage', at: { sec }, zoneId: 'a', who, targetId, hpDamage: 10, hpBefore: hp, maxHpBefore: 100,
});
const kill = (sec, who, victimId) => ({ kind: 'elimination', at: { sec }, zoneId: 'a', who, victimId });
assert.deepEqual(measureClashes([
  strike(1, 't', 'p', 75), strike(2, 'u', 'p'), kill(2, 'u', 'p'),
  strike(10, 'h', 'u', 40), kill(10, 'h', 'u'),
  strike(18.1, 't', 'h'), strike(20, 't', 'h'), kill(20, 't', 'h'),
], owner), { clashes: 2, kills: 3, firstSecond: 2, firstSecondHighHp: 1,
  firstSecondFocus: 1, firstSecondByTeam: 1, beforeReply: 2, lethal: 2, unanswered: 1, traded: 1,
  deathEvents: 0, eliminations: 3, catches: 0, fatalCatches: 0, avoidAlone: 0, avoidAfterRevive: 0,
  avoidAfterExit: 0, avoidLeftBehind: 0, avoidFirstSecond: 0 });
const sample = measureClashes([
  { kind: 'revive', who: 'p', at: { sec: 10 } },
  { kind: 'move', who: 'h', from: 'a', to: 'b', at: { sec: 26 } },
  strike(29, 'x', 'p'),
  { kind: 'chase', at: { sec: 30 }, zoneId: 'a', chaserId: 't', who: 'p', caught: true, preDamage: 1, fatal: true },
  { kind: 'death', at: { sec: 30 }, who: 'p' }, kill(30, 't', 'p'),
], new Map([...owner, ['x', { id: 'green' }]]), new Set([5]));
assert.equal(sample.catches, 1);
assert.equal(sample.fatalCatches, 1);
assert.equal(sample.kills, 1);
assert.equal(sample.deathEvents, 1);
assert.equal(sample.firstSecondFocus, 1);
assert.equal(sample.firstSecondByTeam, 0);
assert.equal(sample.avoidAlone, 1);
assert.equal(sample.avoidAfterRevive, 1);
assert.equal(sample.avoidLeftBehind, 1);
console.log('PASS 1s, 8s, high-health, two attackers and delayed team retaliation');
