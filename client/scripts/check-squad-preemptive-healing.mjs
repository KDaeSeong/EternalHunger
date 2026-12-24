import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const { findCharacterSkillChoice, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const { buildGuestDefaultSkills } = await import('../src/app/simulation/_lib/guestDefaultSkills.js');

const settings = { skills: { characterSkills: true } };
const stats = attackPower => ({ maxHp: 100, attackPower, defense: 0, attackSpeed: 1, attackRange: 2, sightRange: 12 });
const unit = (id, teamId, extra = {}) => actor(id, { teamId, hp: 100, maxHp: 100, stats: stats(0), ...extra });
const heal = (extra = {}) => skill({ slot: 'w', name: '응급 치료', type: 'heal_skill', flatDamage: [0], heal: [20],
  supportTargetScope: 'ally', castDelaySec: .25, recoveryDelaySec: .25, ...extra });
const fixture = () => {
  const medic = unit('a', 'blue', { erRole: 'support', characterSkills: { w: heal() } });
  const ally = unit('b', 'blue', { hp: 82 });
  const hostile = unit('z', 'red', { hp: 1000, maxHp: 1000, stats: stats(90), _basicAttackReadyAtSec: 100.5,
    _combatIntent: { zoneId: 'zone', enemyTeamId: 'blue', targetId: 'b' } });
  return [medic, hostile, ally];
};
const choose = ([medic, enemy, ...allies]) => withSimulationRandom(() => { throw Error('Unexpected random draw'); },
  () => findCharacterSkillChoice(medic, [enemy], [medic, enemy, ...allies], 100, settings));
const play = async enabled => {
  const rows = fixture();
  if (!enabled) rows[0].characterSkills = {};
  return runCombatScenario(rows, { duration: .75, settings, seed: 'squad-preemptive-heal' });
};
const defended = await play(true), control = await play(false);
const events = defended.events;
const release = events.find(e => e.kind === 'skill' && e.who === 'a');
const hit = events.find(e => e.kind === 'damage' && e.who === 'z' && e.targetId === 'b');
console.log(JSON.stringify({ replay: 'incoming basic', heal: release?.heal || 0, damage: hit?.hpDamage,
  allyHp: defended.survivorMap.get('b').hp, unhealed: control.survivorMap.get('b').hp }));
assert.ok(defended.survivorMap.get('b').hp > 0 && control.survivorMap.get('b').hp <= 0);
assert.equal(release.heal, 18);
assert.equal(release.at.sec, 100.25);
assert.equal(hit.at.sec, 100.5);
assert.equal(hit.hpBefore, 100);
assert.equal(hit.hpDamage, 90);
for (const event of [events.find(e => e.kind === 'skill_cast' && e.who === 'a'), release]) {
  assert.equal(event.targetId, 'b');
  assert.equal(event.aiReason, 'preemptive_heal');
  assert.deepEqual(event.supportThreat, { kind: 'basic', sourceId: 'z', estimatedDamage: 90,
    atSec: 100.5, healAtSec: 100.25, hpBefore: 82, shieldBefore: 0 });
}
assert.equal(defended.survivorMap.get('a').skillState.w.cooldownUntil, 110);
assert.deepEqual((await play(true)).events, events);
const basic = fixture();
const oldRows = structuredClone(basic);
assert.equal(choose(basic).decision.reason, 'preemptive_heal');
assert.deepEqual(basic, oldRows);

for (const change of [
  ([,, ally]) => { ally.hp = 100; },
  ([,, ally]) => { ally._spatial.x = 95; },
  ([,, ally]) => { ally._combatSpaceId = 'rift'; },
  ([,, ally]) => { ally.activeEffects = [effect('무적', 2)]; },
  ([medic]) => { medic.skillState = { w: { cooldownUntil: 101 } }; },
  ([medic]) => { medic.characterSkills.w = heal({ maxTargetHpPct: .7 }); },
  ([medic]) => { medic.characterSkills.w = heal({ castDelaySec: .6 }); },
  ([, foe]) => { foe.zoneId = 'other'; },
  ([, foe]) => { foe.hp = 0; },
  ([, foe]) => { foe._combatIntent = null; },
  ([, foe]) => { foe._combatSpaceId = 'rift'; },
  ([, foe]) => { foe._spatial.x = 95; foe.stats.attackRange = 100; },
  ([, foe]) => { foe.activeEffects = [effect('기절', 2)]; },
  ([, foe]) => { foe._basicAttackReadyAtSec = 105; },
  ([, foe]) => { foe.stats.attackPower = 1; },
]) {
  const rows = fixture();
  change(rows);
  assert.equal(choose(rows), null, String(change));
}
function pendingHit() {
  const rows = fixture();
  const [, foe, ally] = rows;
  foe.characterSkills = { q: skill({ flatDamage: [90], castDelaySec: .75 }) };
  const hostile = findCharacterSkillChoice(foe, [ally], rows, 100, settings);
  assert.ok(startCharacterCast(foe, hostile, 100, settings));
  return rows;
}
const danger = pendingHit();
danger[0].characterSkills.q = skill({ flatDamage: [110], castDelaySec: .5 });
danger.push(unit('hurt', 'blue', { hp: 40 }));
assert.equal(choose(danger).targetId, 'b');
assert.equal(choose(danger).decision.supportThreat.kind, 'skill');
for (const change of [
  foe => { foe._pendingCharacterCast.statusInterrupt = true; },
  foe => { foe._pendingCharacterCast.releaseAtSec = 100.1; },
  foe => { foe._pendingCharacterCast.targetId = 'a'; },
  foe => { foe._spatial.x = 95; },
]) {
  const rows = pendingHit();
  change(rows[1]);
  assert.equal(choose(rows), null, String(change));
}
const duplicate = fixture();
const helper = unit('other', 'blue', { characterSkills: { w: heal({ castDelaySec: .1 }) } });
duplicate.push(helper);
const otherChoice = choose([helper, duplicate[1], duplicate[2], duplicate[0]]);
assert.ok(startCharacterCast(helper, otherChoice, 100, settings));
assert.equal(choose(duplicate), null, 'do not stack a second full heal before the same blow');

const guests = fixture();
guests[0].characterSkills = buildGuestDefaultSkills('support');
assert.equal(choose(guests).def.slot, 'w');
assert.equal(choose(guests).targetId, 'b');
const guestRun = await runCombatScenario(guests, { duration: .75, settings, seed: 'squad-preemptive-heal' });
const guestHeal = guestRun.events.find(e => e.kind === 'skill' && e.who === 'a');
assert.equal(guestHeal.aiReason, 'preemptive_heal');
assert.equal(guestHeal.slot, 'w');
assert.equal(guestHeal.heal, 14);
assert.equal(guestRun.survivorMap.get('b').hp, 6);
console.log(JSON.stringify({ replay: 'guest kit', slot: guestHeal.slot, heal: guestHeal.heal, allyHp: guestRun.survivorMap.get('b').hp }));
const restricted = fixture();
restricted[0].characterSkills = { w: { ...buildGuestDefaultSkills('support').w, maxTargetHpPct: .75 } };
assert.equal(choose(restricted), null, 'do not bypass an explicit HP limit');
console.log('PASS preemptive healing, observed basic and skill threats, legality, timing, priority, duplicate and deterministic replay');
