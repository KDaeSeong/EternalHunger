import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';

const lib = '../src/app/simulation/_lib/';
const { findCharacterSkillChoice, startCharacterCast } = await import(lib + 'characterCastRuntime.js');
const { buildGuestDefaultSkills } = await import(lib + 'guestDefaultSkills.js');
const settings = { skills: { characterSkills: true } };
const intent = (enemyTeamId, targetId) => ({ zoneId: 'zone', enemyTeamId, targetId });
const unit = (id, teamId, x, attackPower, extra = {}) => actor(id, {
  teamId, _spatial: { zoneId: 'zone', x, y: 8 }, hp: 100, maxHp: 100,
  stats: { maxHp: 100, attackPower, defense: 0, attackSpeed: 1, attackRange: 1.5, sightRange: 9, moveSpeed: 4 },
  _actionReadyAtSec: 200, ...extra,
});
const source = (id, damage, sec) => unit(id, 'red', 9, damage, { _actionReadyAtSec: 0,
  _basicAttackReadyAtSec: sec, _combatIntent: intent('blue', 'danger') });
const fixture = (type = 'shield') => {
  const kit = buildGuestDefaultSkills('support');
  const skills = type === 'stun' ? buildGuestDefaultSkills('tank') : type === 'heal' ? { w: kit.w } : { e: kit.e };
  const guard = unit('guard', 'blue', 7.5, 1, { characterSkills: skills, _actionReadyAtSec: 0,
    _basicAttackReadyAtSec: 102, _combatIntent: { ...intent('red', 'decoy'), focusTargetId: 'decoy', focusExpiresAtSec: 101 } });
  const rows = [guard, source('threat', type === 'heal' ? 45 : 70, 100.5),
    unit('danger', 'blue', 9.5, 1, { hp: type === 'heal' ? 82 : 65 }),
    unit('hurt', 'blue', 4, 1, { hp: 30 }), unit('decoy', 'red', 6.5, 1, { hp: 80 })];
  if (type === 'heal') rows.push(source('second', 45, 100.7));
  return rows;
};
const choose = rows => withSimulationRandom(() => { throw Error('구조 판단 중 난수를 소비했다.'); },
  () => findCharacterSkillChoice(rows[0], rows.filter(row => row.teamId === 'red'), rows, 100, settings));
const play = (rows, duration = .8) => runCombatScenario(rows, { engage: false, duration, settings, seed: 'squad-protection' });
const first = run => run.events.find(e => e.kind === 'skill_cast' && e.who === 'guard');
const hp = run => run.survivorMap.get('danger').hp;
const trace = run => ({ skill: first(run)?.slot, target: first(run)?.targetId, reason: first(run)?.aiReason, hp: hp(run) });
const shield = await play(fixture()), stun = await play(fixture('stun')), heal = await play(fixture('heal'));
console.log(JSON.stringify({ shield: trace(shield), stun: trace(stun), heal: trace(heal) }));
assert.deepEqual(trace(shield), { skill: 'e', target: 'danger', reason: 'ally_shield', hp: 4 });
assert.deepEqual(trace(stun), { skill: 'e', target: 'threat', reason: 'ally_intercept', hp: 65 });
assert.deepEqual(trace(heal), { skill: 'w', target: 'danger', reason: 'preemptive_heal', hp: 6 });
assert.equal(first(shield).releaseAtSec, 100.2);
assert.equal(shield.events.find(e => e.kind === 'skill').shield, 9);
assert.equal(shield.events.find(e => e.kind === 'damage' && e.who === 'threat').hpDamage, 61);
assert.equal(first(stun).supportThreat.allyId, 'danger');
assert.equal(stun.survivorMap.get('guard').skillState.e.cooldownUntil, 116);
assert.equal(first(heal).supportThreat.sourceId, 'second');
assert.deepEqual(heal.events.filter(e => e.kind === 'damage' && e.targetId === 'danger').map(e => e.hpDamage), [45, 45]);
assert.deepEqual((await play(fixture('heal'))).events, heal.events);
assert.deepEqual((await play(fixture('stun'))).randomState, stun.randomState);
const delayed = await play(fixture('stun'), .95);
assert.equal(delayed.events.find(e => e.kind === 'damage' && e.who === 'threat').at.sec, 100.85);

for (const type of ['shield', 'stun', 'heal']) {
  const control = fixture(type);
  control[0].characterSkills = {};
  assert.equal(hp(await play(control)), 0);
  const rows = fixture(type), before = structuredClone(rows);
  assert.equal(choose(rows).decision.rescue, true);
  assert.deepEqual(rows, before);
}

// 적이 이미 시전 중이면 기절이 그 발동 전에 적용되어야 한다. 발동과 동시는 구조로 간주하지 않는다.
function casting(delay = .5) {
  const rows = fixture('stun');
  const [, enemy, ally] = rows;
  enemy.characterSkills = { q: skill({ castDelaySec: delay, flatDamage: [70], range: 2 }) };
  const attack = findCharacterSkillChoice(enemy, [ally], rows, 100, settings);
  assert.ok(startCharacterCast(enemy, attack, 100, settings));
  return rows;
}
const interrupted = await play(casting());
assert.equal(first(interrupted).supportThreat.kind, 'skill');
assert.ok(interrupted.events.some(e => e.kind === 'skill_cancel' && e.who === 'threat' && e.reason === 'status'));
assert.equal(hp(interrupted), 65);
assert.notEqual(choose(casting(.2))?.decision.rescue, true);
const cancelled = casting();
cancelled[1]._pendingCharacterCast.statusInterrupt = '기절';
assert.notEqual(choose(cancelled)?.decision.rescue, true);

for (const change of [
  ([,enemy]) => { enemy.statusImmunities = ['기절']; },
  ([,enemy]) => { enemy.stats.ccDurationReduction = .8; },
  ([,enemy]) => { enemy._recentCombatUntil = 101; },
  ([,enemy]) => { enemy._basicAttackReadyAtSec = 101.1; },
  ([,enemy]) => { enemy._combatSpaceId = 'rift'; },
  ([,enemy]) => { enemy._combatIntent = null; },
  ([,enemy]) => { enemy.hp = 0; },
  ([,enemy]) => { enemy.activeEffects = [effect('저지 불가', 1)]; },
  ([,,ally]) => { ally.activeEffects = [effect('무적', 2)]; },
  ([,,ally]) => { ally.activeEffects = [effect('보호막', 2, { shieldValue: 20 })]; },
  ([guard]) => { guard.characterSkills.e.range = 1; },
  ([guard]) => { guard.characterSkills.e.targetPriority = 'lowest_hp'; },
  ([guard]) => { guard.characterSkills.e.useCondition = 'finish'; },
  ([guard]) => { guard.characterSkills.e.minSplashTargets = 1; },
  ([guard]) => { guard.characterSkills.e.resourceCost = 10; },
  ([guard]) => { guard.skillState = { e: { cooldownUntil: 102 } }; },
  ([guard]) => { guard.activeEffects = [effect('침묵', 1)]; },
]) {
  const rows = fixture('stun');
  change(rows);
  assert.notEqual(choose(rows)?.decision.rescue, true, String(change));
}
for (const change of [
  ([guard]) => { guard.characterSkills.e.maxTargetHpPct = .5; },
  ([guard]) => { guard.characterSkills.e.durationSec = .25; },
  ([,enemy]) => { enemy.stats.attackPower = 74; },
  ([,enemy]) => { enemy._basicAttackReadyAtSec = 100.2; },
  ([,enemy]) => { enemy._basicAttackReadyAtSec = 100.1; },
  ([,,ally]) => { ally.statusImmunities = ['보호막']; },
]) {
  const rows = fixture();
  change(rows);
  assert.equal(choose(rows).targetId, 'hurt', String(change));
}
const expires = fixture();
expires[2].activeEffects = [effect('보호막', .1, { shieldValue: 20 })];
assert.equal(choose(expires).targetId, 'danger');
const covered = fixture();
const other = { ...structuredClone(covered[0]), _id: 'other' };
covered.push(other);
assert.ok(startCharacterCast(other, findCharacterSkillChoice(other, [covered[1]], covered, 100, settings), 100, settings));
assert.equal(choose(covered).targetId, 'hurt');
const stronger = fixture().slice(0, 3);
stronger[1].stats.attackPower = 88;
stronger[2].activeEffects = [effect('보호막', 2, { shieldValue: 40 })];
const preserved = await play(stronger);
assert.equal(first(preserved).startedAtSec, 100.5, '기존 보호막이 피격으로 소진된 뒤에만 다시 시전한다.');
assert.equal(hp(preserved), 17);
assert.equal(preserved.events.find(e => e.kind === 'damage').hpDamage, 48);
console.log('PASS 위험 동료 구조, 연속 피해, 보호막, 기절, 적 시전 중단, 비용·면역·명시 조건과 재현성');
