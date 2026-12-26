import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
const { findAfterBattleHeal, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const { buildGuestDefaultSkills } = await import('../src/app/simulation/_lib/guestDefaultSkills.js');
const { recordCombatContribution } = await import('../src/app/simulation/_lib/teamCombatRuntime.js');

function afterContact() {
  const ally = (id, extra = {}) => actor(id, {
    hp: 100, maxHp: 100, teamId: 'blue', _spatial: { zoneId: 'zone', x: 6, y: 6 }, ...extra,
  });
  const medic = ally('medic', { characterSkills: buildGuestDefaultSkills('support') });
  const patient = ally('patient', { hp: 38 });
  const enemy = actor('enemy', { _actionReadyAtSec: 150 });
  recordCombatContribution(patient, enemy, 62, 1, 88);
  enemy.zoneId = 'elsewhere';
  delete patient._lastPvpHit;
  return [medic, enemy, patient];
}

const choose = (rows, settings) => findAfterBattleHeal(rows[0], rows, 100, settings);
const play = () => runCombatScenario(afterContact(), { engage: false, duration: .85, seed: 'field-care' });
const rows = afterContact();
const snapshot = structuredClone(rows);
const choice = choose(rows);
assert.equal(choice?.def.slot, 'w');
assert.equal(choice.targetId, 'patient');
assert.deepEqual(rows, snapshot);
const run = await play();
const observed = run.events.filter(e => ['skill_cast', 'skill', 'skill_cancel', 'damage'].includes(e.kind));
assert.deepEqual(observed.map(e => [e.kind, e.who, e.targetId, e.heal, e.at.sec]), [
  ['skill_cast', 'medic', 'patient', undefined, 100], ['skill', 'medic', 'patient', 14, 100.25],
]);
assert.ok(observed[0].afterBattle && observed[0].castId === observed[1].castId);
assert.equal(run.survivorMap.get('patient').hp, 52);
assert.equal(run.survivorMap.get('medic').skillState.w.cooldownUntil, 114);
assert.equal(run.survivorMap.get('medic')._actionReadyAtSec, 100.5);
assert.deepEqual((await play()).events, run.events);
assert.equal(choose(rows, { teamCombatEnabled: false }), null);
assert.equal(choose(rows, { skills: { aiUseSkills: false } }), null);
assert.equal(findAfterBattleHeal(rows[0], rows, 108, {})?.targetId, 'patient');
assert.equal(findAfterBattleHeal(rows[0], rows, 108.000001, {}), null);
for (const change of [
  ([m]) => { m._actionReadyAtSec = 101; },
  ([m]) => { m._recentCombatUntil = 102; },
  ([m]) => { m._pendingCharacterCast = {}; },
  ([m]) => { m._combatIntent = { targetId: 'enemy' }; },
  ([m]) => { m._wildlifeHunt = {}; },
  ([m]) => { m.activeEffects = [effect('기절', 1)]; },
  ([m]) => { m.characterSkills.w.resourceCost = 9; },
  ([m]) => { m.characterSkills.w.enabled = false; },
  ([m]) => { m.characterSkills.w.maxTargetHpPct = .2; },
  ([m]) => { m.characterSkills.w.supportTargetScope = 'self'; },
  ([m]) => { m.characterSkills.w.shield = [1]; },
  ([m]) => { m.skillState = { w: { cooldownUntil: 103 } }; },
  ([, , p]) => { p._spatial.x = 20; },
  ([, , p]) => { p._combatSpaceId = 'dimension_rift:1'; },
  ([, , p]) => { p.teamId = 'red'; },
  ([, , p]) => { p.zoneId = 'other'; },
  ([, , p]) => { p.hp = 80; },
  ([, , p]) => { p.hp = 0; },
  ([, , p]) => { p._combatContributions = {}; },
  ([, , p]) => { p._combatContributions.enemy.atSec = 100.01; },
  ([, , p]) => { p._combatContributions.enemy.atSec = 79.99; },
  ([, , p]) => {
    p._combatContributions = {};
    recordCombatContribution(p, actor('bear', { _wildlifeKind: 'bear' }), 47, 1, 99);
  },
]) {
  const input = afterContact();
  change(input);
  assert.equal(choose(input), null, String(change));
}

const duo = afterContact();
duo[2].hp = 70;
const helper = structuredClone(duo[0]);
helper._id = 'helper';
helper.characterSkills.w.heal = [32];
duo.push(helper);
assert.ok(startCharacterCast(helper, findAfterBattleHeal(helper, duo, 100), 100, {}));
assert.equal(choose(duo), null, 'Do not reserve a second cast that would restore no HP');
function walkingPatient() {
  const group = afterContact();
  const [, , patient] = group;
  patient._spatial.x = 10.8;
  patient._spatialMotion = { zoneId: 'zone', x: 20, y: 6, targetId: '', stopRange: 0, reason: 'patrol' };
  return group;
}
const walking = await runCombatScenario(walkingPatient(), { engage: false, duration: .85, seed: 'field-care' });
const rescued = walking.survivorMap.get('patient');
assert.equal(rescued.hp, 52, 'An ordinary patrol does not outrun its own first aid');
assert.equal(walking.events.find(e => e.kind === 'skill' && e.heal)?.at.sec, 100.25);
assert.equal((rescued._spatialMotion.patrol || rescued._spatialMotion).x, 20, 'The ordinary waypoint survives the cast');
assert.equal((rescued._spatialMotion.patrol || rescued._spatialMotion).stopRange, 0);

const { keepPendingHealInRange } = await import('../src/app/simulation/_lib/squadPositioningRuntime.js');
const leaving = walkingPatient();
assert.ok(startCharacterCast(leaving[0], choose(leaving), 100, {}));
const route = leaving[2]._spatialMotion;
route.squadReason = 'avoid_contact';
keepPendingHealInRange(leaving[0], leaving, 100, {});
assert.equal(leaving[2]._spatialMotion, route, 'A safe retreat takes priority over the cast');
assert.equal(route.stopRange, 0);
function underFire() {
  const allies = afterContact();
  const [medic, foe, patient] = allies;
  foe.zoneId = 'zone';
  foe.hp = foe.maxHp = 100;
  foe._combatIntent = { zoneId: 'zone', enemyTeamId: 'blue', targetId: 'patient' };
  foe._actionReadyAtSec = 100.35;
  foe._basicAttackReadyAtSec = 102;
  foe.characterSkills = { q: skill({ flatDamage: [90], range: 2, castDelaySec: .1 }) };
  medic._combatIntent = { zoneId: 'zone', enemyTeamId: 'enemy', targetId: 'enemy' };
  medic.characterSkills = { w: medic.characterSkills.w };
  medic._spatial.x = 9;
  medic._basicAttackReadyAtSec = 102;
  patient._spatial.x = 5;
  patient._spatial.y = 4;
  patient._actionReadyAtSec = 103;
  patient.hp = 82;
  patient._combatContributions = {};
  recordCombatContribution(patient, foe, 18, 1, 99.9);
  return allies;
}
const encounter = group => runCombatScenario(group, { engage: false, duration: .65, seed: 'fresh-wound' });
const pressure = await encounter(underFire());
const { squadDecisionLabel } = await import('../src/app/simulation/_lib/squadDecisionDisplay.js');
assert.equal(pressure.survivorMap.get('patient').hp, 6);
assert.equal(pressure.events.find(e => e.kind === 'skill' && e.who === 'medic').heal, 14);
assert.equal(squadDecisionLabel(pressure.events.find(e => e.kind === 'skill_cast')), '피격 직후 치유');
assert.equal(squadDecisionLabel(observed[0]), '교전 후 동료 치료');
const noAid = underFire();
noAid[0].characterSkills.w.enabled = false;
assert.equal((await encounter(noAid)).survivorMap.get('patient').hp, 0);
const { findCharacterSkillChoice } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const { rememberRetreatOrigin } = await import('../src/app/simulation/_lib/retreatDecisionMemoryRuntime.js');
const { findNextCombatAction } = await import('../src/app/simulation/_lib/combatTimingRuntime.js');
const { advanceSpatialMovement, spatialDistance } = await import('../src/app/simulation/_lib/combatSpatialRuntime.js');
for (const retreat of [true, false]) {
  const group = walkingPatient();
  const [medic, foe, patient] = group;
  if (retreat) rememberRetreatOrigin(patient, 'forest');
  medic.characterSkills = { e: medic.characterSkills.e };
  foe.zoneId = 'zone';
  foe._spatial = { zoneId: 'zone', x: 4, y: 5 };
  const shield = findCharacterSkillChoice(medic, [foe], group, 100);
  assert.equal(shield?.def.type, 'shield_skill');
  assert.ok(startCharacterCast(medic, shield, 100, {}));
  const duration = medic._pendingCharacterCast.releaseAtSec - 100;
  findNextCombatAction(new Map(group.map(a => [a._id, a])), 100);
  advanceSpatialMovement(group, 100, duration);
  assert.equal(spatialDistance(medic, patient) <= 5 + 1e-6, retreat, 'Only guard the post-retreat shield');
  assert.equal((patient._spatialMotion.patrol || patient._spatialMotion).x, 20);
}
// 약한 평타가 들어온 뒤에야 응급 처치를 시작하면 100.48초에 도착해 늦는다.
// 첫 판단 때는 직전 공격자가 다음에 쓸 기술을 아직 고르지 않았다.
function crossfire(atSec = 100.23, damage = 2) {
  const group = underFire();
  const weak = actor('weak', { teamId: 'enemy', hp: 100, maxHp: 100,
    _combatIntent: { ...group[1]._combatIntent }, _actionReadyAtSec: atSec, _basicAttackReadyAtSec: atSec });
  weak.stats.attackPower = damage;
  group.push(weak);
  return group;
}
const combatChoice = (group, medic = group[0]) =>
  findCharacterSkillChoice(medic, group.filter(row => row.teamId === 'enemy'), group, 100);
const saved = await encounter(crossfire());
assert.deepEqual(saved.events.filter(e => e.who === 'medic' && ['skill_cast', 'skill'].includes(e.kind))
  .map(e => [e.kind, e.at.sec, e.targetId, e.aiReason, e.heal || 0]), [
  ['skill_cast', 100, 'patient', 'recent_wound', 0], ['skill', 100.25, 'patient', 'recent_wound', 14],
]);
assert.deepEqual(saved.events.filter(e => e.kind === 'damage' && e.targetId === 'patient')
  .map(e => [e.at.sec, e.hpDamage]), [[100.23, 2], [100.45, 90]]);
assert.equal(saved.survivorMap.get('patient').hp, 4);
const unassisted = crossfire();
unassisted[0].characterSkills.w.enabled = false;
assert.equal((await encounter(unassisted)).survivorMap.get('patient').hp, 0);

assert.equal(combatChoice(crossfire(100.3))?.decision.reason, 'recent_wound');
assert.equal(combatChoice(crossfire(100.23, 10))?.decision.reason, 'preemptive_heal');
assert.equal(combatChoice(crossfire(100.23, 90)), null);
assert.equal(combatChoice(crossfire(100.3, 90))?.decision.rescue, true);
const routine = crossfire();
routine.push(actor('reserve', { teamId: 'blue', hp: 65, maxHp: 100, _spatial: { ...routine[0]._spatial } }));
assert.equal(combatChoice(routine)?.targetId, 'reserve');
const pending = crossfire();
const second = { ...structuredClone(pending[0]), _id: 'second' };
pending.push(second);
assert.ok(startCharacterCast(second, combatChoice(pending, second), 100, {}));
assert.equal(combatChoice(pending), null);

for (const change of [
  ([m]) => { m.characterSkills.w.maxTargetHpPct = .75; },
  ([m]) => { m.characterSkills.w.heal = [20]; },
  ([m]) => { m.characterSkills.w.useCondition = 'defensive'; },
  ([, foe]) => { foe._combatIntent = null; },
  ([, foe]) => { foe._combatIntent.targetId = 'medic'; },
  ([, , patient]) => { patient._combatContributions.enemy.atSec = 99; },
  ([, , patient]) => { patient._combatContributions.enemy.pvp = false; },
  ([, , patient]) => { patient._combatContributions = {}; },
]) {
  for (const group of [underFire(), crossfire()]) {
    change(group);
    assert.equal(combatChoice(group), null, String(change));
  }
}

const { normalizeRevivedSurvivor } = await import('../src/app/simulation/_lib/survivorLifecycleRuntime.js');
const { reconcileCharacterCasts } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const safety = { phaseIdxNow: 0, forbiddenIds: new Set() };
function revivedGroup(hp = 65) {
  const [medic, foe, previous] = afterContact();
  previous.stats.maxHp = 100;
  const patient = normalizeRevivedSurvivor(previous, hp, 'zone', 0, {}, 92);
  patient._spatial = { ...previous._spatial };
  medic.uniqueResource = { enabled: true, startValue: 9, maxValue: 10 };
  medic.uniqueResourceValue = 9;
  medic.characterSkills.w.resourceCost = 4;
  return [medic, foe, patient];
}
const fresh = revivedGroup();
const freshCopy = structuredClone(fresh);
assert.deepEqual(fresh[2]._combatContributions, {});
assert.equal(findAfterBattleHeal(fresh[0], fresh, 99.999999, safety), null);
assert.equal(choose(fresh, safety)?.decision.reason, 'revival_aid');
assert.equal(findAfterBattleHeal(fresh[0], fresh, 119.75, safety)?.targetId, 'patient');
assert.equal(findAfterBattleHeal(fresh[0], fresh, 119.750001, safety), null);
assert.deepEqual(fresh, freshCopy);
for (const settings of [{}, { ...safety, phaseIdxNow: 1 }, { ...safety, forbiddenIds: new Set(['zone']) },
  { ...safety, teamCombatEnabled: false }]) assert.equal(choose(fresh, settings), null);
for (const change of [
  ([m]) => { m.uniqueResourceValue = 3; },
  ([m]) => { m.skillState = { w: { cooldownUntil: 100.5 } }; },
  ([m]) => { m.characterSkills.w.heal = [36]; },
  ([m]) => { m.characterSkills.w.maxTargetHpPct = .5; },
  ([m]) => { m.characterSkills.w.statusEffects = [{ name: '기절', durationSec: .1 }]; },
  ([m]) => { m.characterSkills.w.enabled = false; },
  ([m]) => { m._recentCombatUntil = 101; },
  ([, foe]) => { foe.zoneId = 'zone'; },
  ([, , p]) => { delete p._reviveAidReadyAtSec; },
  ([, , p]) => { p._recentCombatUntil = 99; },
  ([, , p]) => { p._actionReadyAtSec = 101; },
  ([, , p]) => { p._wildlifeHunt = {}; },
  ([, , p]) => { p._combatIntent = { targetId: 'enemy' }; },
  ([, , p]) => { p._combatContributions = { bear: { damage: 5, atSec: 99, pvp: false } }; },
]) {
  const group = revivedGroup();
  change(group);
  assert.equal(choose(group, safety), null, String(change));
}
const unseen = revivedGroup();
unseen[1].zoneId = 'zone';
unseen[1]._spatial = { zoneId: 'zone', x: 22, y: 22 };
unseen[1]._combatIntent = { targetId: 'patient' };
assert.equal(choose(unseen, safety)?.decision.reason, 'revival_aid');
const urgent = revivedGroup();
urgent.push(afterContact()[2]);
urgent[3]._id = 'recent';
assert.equal(choose(urgent, safety)?.targetId, 'recent');

// 첫 치료 후에도 75% 아래에 남는 동료에게 두 번째 지원가가 중복 시전하지 않는다.
const shared = revivedGroup(50);
const other = { ...structuredClone(shared[0]), _id: 'other' };
shared.push(other);
assert.ok(startCharacterCast(shared[0], choose(shared, safety), 100, safety));
assert.equal(findAfterBattleHeal(other, shared, 100, safety), null);
reconcileCharacterCasts(shared, 100, safety);
shared[2].hp = 98;
reconcileCharacterCasts(shared, 100.1, safety);
assert.equal(shared[0]._pendingCharacterCast, null);
assert.equal(shared[0].uniqueResourceValue, 5);
assert.equal(shared[0].skillState.w.cooldownUntil, 114);
shared[2].hp = 50;
assert.equal(findAfterBattleHeal(other, shared, 100.2, safety), null);
const recovered = await runCombatScenario(revivedGroup(50), { engage: false, duration: .85, seed: 'revival' });
const firstCare = recovered.events.find(e => e.kind === 'skill_cast' && e.aiReason === 'revival_aid');
assert.equal(squadDecisionLabel(firstCare), '부활 후 동료 치료');
assert.deepEqual(recovered.events.filter(e => e.kind === 'skill' && e.castId === firstCare.castId)
  .map(e => [e.at.sec, e.heal, e.overheal]), [[100.25, 14, undefined]]);
assert.equal(recovered.survivorMap.get('patient').hp, 64);
assert.equal(recovered.survivorMap.get('medic').uniqueResourceValue, 5);
assert.equal(recovered.survivorMap.get('medic').skillState.w.cooldownUntil, 114);
assert.equal(recovered.survivorMap.get('patient')._reviveAidReadyAtSec, undefined);
console.log('PASS follow-up aid, revival, real HP, cooldown, locks, life, space, status and reservations');
