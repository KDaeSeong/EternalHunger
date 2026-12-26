import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';

const { findCharacterSkillChoice, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const { buildGuestDefaultSkills } = await import('../src/app/simulation/_lib/guestDefaultSkills.js');
const settings = { skills: { characterSkills: true } };
const intent = (enemyTeamId, targetId) => ({ zoneId: 'zone', enemyTeamId, targetId });
function unit(id, teamId, x, extra = {}) {
  return actor(id, { teamId, _spatial: { zoneId: 'zone', x, y: 8 }, hp: 100, maxHp: 100,
    stats: { maxHp: 100, attackPower: 30, defense: 0, attackSpeed: 1, attackRange: 1.5, sightRange: 12, moveSpeed: 4 },
    _actionReadyAtSec: 200, ...extra });
}

function fixture(self = false) {
  const w = skill({ type: 'heal_skill', name: '구조', supportTargetScope: self ? 'team' : 'ally',
    heal: [16], flatDamage: [0], range: 6, castDelaySec: .25 });
  const medic = unit('medic', 'blue', self ? 9.5 : 7, { hp: self ? 20 : 100, _actionReadyAtSec: 0,
    _basicAttackReadyAtSec: 102, _combatIntent: intent('red', 'enemy'), characterSkills: { w } });
  const patient = unit('patient', 'blue', self ? 6 : 9.5, { hp: 10 });
  const reserve = unit('reserve', 'blue', 5, { hp: 45 });
  const enemy = unit('enemy', 'red', 9, { _actionReadyAtSec: 0,
    _basicAttackReadyAtSec: self ? 100.5 : 100.1, _combatIntent: intent('blue', self ? 'medic' : 'patient') });
  return [medic, enemy, patient, reserve];
}
function pending() {
  const rows = fixture();
  const [, enemy, patient] = rows;
  enemy.characterSkills = { q: skill({ flatDamage: [30], range: 2, castDelaySec: .1 }) };
  const cast = findCharacterSkillChoice(enemy, [patient], rows, 100, settings);
  assert.ok(startCharacterCast(enemy, cast, 100, settings));
  return rows;
}
const choose = rows => withSimulationRandom(() => { throw Error('Forecast must not draw randomness'); },
  () => findCharacterSkillChoice(rows[0], [rows[1]], rows, 100, settings));
const play = rows => runCombatScenario(rows, { settings, seed: 'aid-timing', engage: false, duration: .65 });
function trace(run) {
  const [cast, result] = run.events.filter(e => e.who === 'medic' && ['skill_cast', 'skill', 'skill_cancel'].includes(e.kind));
  return [cast?.targetId, result?.reason || result?.heal, run.survivorMap.get('medic').hp, run.survivorMap.get('reserve').hp];
}
const trials = [() => fixture(), pending, () => fixture(true)];
const runs = [];
for (const build of trials) runs.push(await play(build()));
console.log(JSON.stringify(runs.map(trace)));
assert.deepEqual(runs.map(trace), [['reserve', 16, 100, 61], ['reserve', 16, 70, 61], ['medic', 16, 6, 45]]);
for (const [i, build] of trials.entries()) {
  const rows = build(), before = structuredClone(rows);
  assert.equal(choose(rows).targetId, i === 2 ? 'medic' : 'reserve');
  assert.deepEqual(rows, before);
  const again = await play(rows);
  assert.deepEqual(again.randomState, runs[i].randomState);
  assert.deepEqual(again.events, runs[i].events);
}
// A forecast may be interrupted. Preserve the only useful patient's chance to be healed.
for (const change of [
  rows => { rows.pop(); },
  ([,,,reserve]) => { reserve.hp = 100; },
  ([,,,reserve]) => { reserve.zoneId = 'other'; },
  ([,,,reserve]) => { reserve._spatial.x = 25; },
  ([,enemy]) => { enemy._basicAttackReadyAtSec = 100.25; },
  ([,enemy]) => { enemy.activeEffects = [effect('기절', 1)]; },
  ([,enemy]) => { enemy._combatIntent = null; },
  ([,,patient]) => { patient.activeEffects = [effect('보호막', 1, { shieldValue: 50 })]; },
  ([medic]) => { medic.characterSkills.w.maxTargetHpPct = .3; },
]) {
  const rows = fixture();
  change(rows);
  assert.equal(choose(rows)?.targetId, 'patient', String(change));
}
const cancelled = pending();
cancelled[1]._pendingCharacterCast.statusInterrupt = true;
assert.equal(choose(cancelled).targetId, 'patient');
const allyOnly = fixture(true);
allyOnly[0].characterSkills.w.supportTargetScope = 'ally';
assert.equal(choose(allyOnly).targetId, 'patient');
const disabled = fixture();
assert.equal(findCharacterSkillChoice(disabled[0], [disabled[1]], disabled, 100,
  { ...settings, teamCombatEnabled: false }).targetId, 'patient');
for (const type of ['heal_skill', 'shield_skill']) {
  const delayed = fixture();
  Object.assign(delayed[0].characterSkills.w, { type, castDelaySec: 1.2,
    heal: [type === 'heal_skill' ? 16 : 0], shield: [type === 'shield_skill' ? 16 : 0] });
  const choice = choose(delayed);
  assert.equal(choice.targetId, 'reserve');
  assert.equal(choice.decision.supportOptions.find(row => row.who === 'patient').late, true);
  delayed.pop();
  assert.equal(choose(delayed).targetId, 'patient', '다른 환자가 없으면 구조 기회를 유지한다.');
}
// 체력 11에 피해 29가 확정된 상황에서 응급 처치 한 번으로는 부족하다.
// 두 지원가가 각각 먼저 도착하면 11 + 14 + 14 - 29 = 10이 남는다.
function jointAid(delay = .45) {
  const medic = (id, initiative) => unit(id, 'blue', 7, {
    characterSkills: buildGuestDefaultSkills('support'), skillState: { q: { cooldownUntil: 104 } },
    _combatInitiative: initiative, _combatIntent: intent('red', 'enemy'), _actionReadyAtSec: 100, _basicAttackReadyAtSec: 102,
  });
  const patient = unit('patient', 'blue', 9.5, { hp: 11 });
  const enemy = unit('enemy', 'red', 9, {
    characterSkills: { r: skill({ flatDamage: [29], range: 2, castDelaySec: delay }) },
    _combatInitiative: .1, _combatIntent: intent('blue', 'patient'), _actionReadyAtSec: 100, _basicAttackReadyAtSec: 102,
  });
  const rows = [medic('first', .3), enemy, patient, medic('second', .5)];
  assert.ok(startCharacterCast(enemy, findCharacterSkillChoice(enemy, [patient], rows, 100, settings), 100, settings));
  return rows;
}
const joint = jointAid();
const snapshot = structuredClone(joint);
assert.equal(choose(joint).def.slot, 'w');
assert.deepEqual(joint, snapshot);
const assisted = await play(joint);
assert.deepEqual(assisted.events.filter(e => e.kind === 'skill' && e.heal > 0)
  .map(e => [e.who, e.targetId, e.slot, e.at.sec, e.heal]), [
  ['first', 'patient', 'w', 100.25, 14], ['second', 'patient', 'w', 100.25, 14],
]);
assert.equal(assisted.survivorMap.get('patient').hp, 10);
assert.ok(assisted.events.some(e => e.kind === 'damage' && e.targetId === 'patient' && e.hpDamage === 29));
const repeat = await play(jointAid());
assert.deepEqual(repeat.events, assisted.events);
assert.deepEqual(repeat.randomState, assisted.randomState);
const earlier = jointAid();
earlier.pop();
earlier[0]._combatInitiative = .05;
assert.equal(choose(earlier).def.slot, 'r', '같은 시각에 치유가 먼저 발동하면 충분한 회복량을 유지한다.');
assert.equal((await play(earlier)).survivorMap.get('patient').hp, 6);
assert.equal(choose(jointAid(.35)).def.slot, 'w');
for (const change of [
  ([first]) => { first.skillState.w = { cooldownUntil: 101 }; },
  ([first]) => { first.characterSkills.w.range = 1; },
  ([first]) => { first.characterSkills.w.minTargetHpPct = .2; },
  ([first]) => { first.characterSkills.w.castDelaySec = .5; },
  ([first]) => { first.characterSkills.w.targetPriority = 'lowest_hp'; },
  ([first]) => { first.characterSkills.r.shield = [20]; },
  ([,enemy]) => { enemy._pendingCharacterCast.statusInterrupt = true; },
]) {
  const rows = jointAid();
  change(rows);
  assert.equal(choose(rows).def.slot, 'r', String(change));
}
// 긴급 수혈의 체력 조건(40%) 밖에 있는 부상자는 응급 처치 후보에만 남는다.
// 기술별 선정이 끝난 뒤 늦는 긴급 수혈이 다시 우선되지 않아야 한다.
const alternate = fixture();
alternate[0].characterSkills = buildGuestDefaultSkills('support');
assert.equal(choose(alternate).targetId, 'reserve');
assert.equal(choose(alternate).def.slot, 'w');
assert.equal((await play(alternate)).survivorMap.get('reserve').hp, 59);
const alone = fixture();
alone[0].characterSkills = buildGuestDefaultSkills('support');
alone.pop();
assert.equal(choose(alone).targetId, 'patient');
assert.equal(choose(alone).def.slot, 'r');
// 체력 123에서 .183333초 후 92 피해를 받을 때 미리 준비하면
// .25초에 16을 회복한다. 이후의 두 번째 공격을 보지 못해도 첫 판단은 같다.
function prepareBeforeHit() {
  const rows = fixture().slice(0, 3);
  const [medic, enemy, patient] = rows;
  medic.characterSkills = { w: buildGuestDefaultSkills('support').w };
  medic.characterSkillLevel = 2;
  enemy.stats.attackPower = 92;
  enemy._basicAttackReadyAtSec = 100.183333;
  patient.hp = patient.maxHp = patient.stats.maxHp = 123;
  return rows;
}
const early = prepareBeforeHit();
const original = structuredClone(early);
assert.equal(choose(early).decision.reason, 'preemptive_heal');
assert.equal(choose(early).decision.rescue, false);
assert.deepEqual(early, original);
const follow = unit('follow', 'red', 10, { _actionReadyAtSec: 0, _basicAttackReadyAtSec: 100.265823,
  _combatIntent: intent('blue', 'patient') });
follow.stats.attackPower = 35;
early.push(follow);
const survived = await play(early);
assert.equal(survived.survivorMap.get('patient').hp, 12);
assert.deepEqual(survived.events.filter(e => e.kind === 'skill' && e.heal > 0).map(e => [e.at.sec, e.heal]), [[100.25, 16]]);
for (const change of [
  ([,enemy]) => { enemy._basicAttackReadyAtSec = 100.25; },
  ([,enemy]) => { enemy.stats.attackPower = 35; },
  ([,enemy]) => { enemy.stats.attackPower = 123; },
  ([,enemy]) => { enemy._combatIntent = null; },
  ([,enemy]) => { enemy._spatial.x = 25; },
  ([,,patient]) => { patient.activeEffects = [effect('보호막', 1, { shieldValue: 80 })]; },
  ([medic]) => { medic.characterSkills.w.maxTargetHpPct = .75; },
  ([medic]) => { medic.characterSkills.w.targetPriority = 'lowest_hp'; },
  ([medic]) => { medic._actionReadyAtSec = 100.15; },
  ([medic]) => { medic.skillState = { w: { cooldownUntil: 101 } }; },
]) {
  const rows = prepareBeforeHit();
  change(rows);
  assert.equal(choose(rows), null, String(change));
}
const full = prepareBeforeHit();
const extra = { ...structuredClone(full[0]), _id: 'extra', characterSkillLevel: 1 };
extra.characterSkills.w.heal = [92];
full.push(extra);
assert.ok(startCharacterCast(extra, findCharacterSkillChoice(extra, [full[1]], full, 100, settings), 100, settings));
assert.equal(choose(full), null, '다른 치유가 상처를 모두 메우면 중복 시전하지 않는다.');

// 첫 적중 전에 같은 보호막이 둘 준비되어도 수치가 합산되지 않는다.
// 상대가 평타 대신 기술을 시전하면 남은 지원가가 발동 시점의 상처를 다시 평가한다.
function shieldAndHeal() {
  const [medic, enemy, patient] = fixture();
  Object.assign(medic, { hp: 126, maxHp: 146, characterSkills: buildGuestDefaultSkills('support'),
    characterSkillLevel: 3, skillState: { q: { cooldownUntil: 105 } }, _combatInitiative: .2 });
  Object.assign(enemy, { _actionReadyAtSec: 100.05, _basicAttackReadyAtSec: 100,
    characterSkills: { q: skill({ flatDamage: [21], range: 2, castDelaySec: .2, recoveryDelaySec: .25 }) } });
  enemy.stats.attackPower = 104;
  patient.hp = 100;
  patient.maxHp = patient.stats.maxHp = 131;
  return [medic, enemy, patient, { ...structuredClone(medic), _id: 'second', hp: 128, _combatInitiative: .4 }];
}
const defenders = shieldAndHeal();
const protection = choose(defenders);
assert.equal(protection.def.slot, 'e');
assert.ok(startCharacterCast(defenders[0], protection, 100, settings));
const second = () => findCharacterSkillChoice(defenders[3], [defenders[1]], defenders, 100, settings);
assert.deepEqual([second().def.slot, second().atSec], ['q', 105], '이미 예약된 방패 대신 다음 공격 시각을 기다린다.');
defenders[0]._pendingCharacterCast.statusInterrupt = true;
assert.equal(second().def.slot, 'e');
const aided = await play(shieldAndHeal());
assert.deepEqual(aided.events.filter(e => e.kind === 'skill' && (e.heal || e.shield))
  .map(e => [e.who, e.slot, e.at.sec, e.heal || e.shield]), [['medic', 'e', 100.2, 13], ['second', 'w', 100.3, 18]]);
assert.equal(aided.survivorMap.get('patient').hp, 6);
assert.deepEqual((await play(shieldAndHeal())).events, aided.events);
// 첫 지원가 혼자서는 .4초의 치명타를 .6초로 늦출 뿐이다. 그 치유가 예약되면
// 두 번째 지원가는 .6초까지의 연속 피해를 모두 넘길 수 있음을 확인할 수 있다.
function pressured() {
  const [medic, enemy, patient] = fixture();
  patient.hp = 80;
  enemy.stats.attackPower = 45;
  const hit = (id, at, power) => ({ ...structuredClone(enemy), _id: id, _basicAttackReadyAtSec: at,
    stats: { ...enemy.stats, attackPower: power } });
  medic._combatInitiative = .2;
  return [medic, enemy, patient, hit('cross', 100.4, 40), hit('last', 100.6, 20),
    { ...structuredClone(medic), _id: 'partner', _combatInitiative: .4 }];
}
const pressure = pressured();
const untouched = structuredClone(pressure);
const firstAid = choose(pressure);
assert.equal(firstAid?.targetId, 'patient');
assert.equal(firstAid.decision.reason, 'preemptive_heal');
assert.equal(firstAid.decision.rescue, false);
assert.equal(firstAid.decision.supportThreat.atSec, 100.4);
assert.deepEqual(pressure, untouched);
assert.ok(startCharacterCast(pressure[0], firstAid, 100, settings));
const partner = findCharacterSkillChoice(pressure[5], [pressure[1]], pressure, 100, settings);
assert.equal(partner.decision.rescue, true);
assert.equal(partner.decision.supportThreat.atSec, 100.6);
const jointRescue = await play(pressured());
assert.deepEqual(jointRescue.events.filter(e => e.kind === 'skill' && e.heal).map(e => [e.who, e.heal]),
  [['medic', 16], ['partner', 16]]);
assert.equal(jointRescue.survivorMap.get('patient').hp, 7);
assert.deepEqual((await play(pressured())).events, jointRescue.events);
for (const [enabled, at] of [[false, 100.4], [true, 100.6]]) {
  const group = pressured().slice(0, 5);
  if (!enabled) group[0].characterSkills = {};
  const result = await play(group);
  assert.equal(result.survivorMap.get('patient').hp, 0);
  assert.equal(result.events.filter(e => e.kind === 'damage' && e.targetId === 'patient').at(-1).at.sec, at);
}
for (const change of [
  ([,,,cross]) => { cross.stats.attackPower = 53; },
  ([,,,,last]) => { last._basicAttackReadyAtSec = 100.4; },
  ([medic]) => { medic.characterSkills.w.maxTargetHpPct = .75; },
  ([medic]) => { medic.characterSkills.w.targetPriority = 'lowest_hp'; },
  ([medic]) => { medic._actionReadyAtSec = 100.3; },
  ([,enemy,patient,cross]) => { patient.hp = 98; enemy.stats.attackPower = 1; cross.stats.attackPower = 98; },
]) {
  const rows = pressured();
  change(rows);
  assert.equal(choose(rows)?.targetId, undefined, String(change));
}
const routine = pressured();
routine.push(unit('routine', 'blue', 5, { hp: 15, maxHp: 20 }));
assert.equal(choose(routine).targetId, 'routine', '이미 치료가 필요한 동료를 우선한다.');
const booked = findCharacterSkillChoice(routine[5], [routine[1]], routine, 100, settings);
assert.ok(startCharacterCast(routine[5], booked, 100, settings));
assert.equal(choose(routine).targetId, 'patient', '통상 치유가 예약되면 다른 동료를 도울 수 있다.');
routine[5]._pendingCharacterCast.statusInterrupt = true;
assert.equal(choose(routine).targetId, 'routine');
routine[6]._spatial.x = 25;
assert.equal(choose(routine).targetId, 'patient');
const currentWound = pressured();
currentWound[1]._basicAttackReadyAtSec = 102;
currentWound[3].stats.attackPower = 90;
assert.equal(choose(currentWound).decision.rescue, false, '현재 상처만으로도 치유 전량이 필요하다.');
const confirmed = pressured();
confirmed.push(unit('saved', 'blue', 5, { hp: 82 }), { ...structuredClone(confirmed[1]), _id: 'other',
  _spatial: { zoneId: 'zone', x: 4, y: 8 }, _combatIntent: intent('blue', 'saved'),
  _basicAttackReadyAtSec: 100.5, stats: { ...confirmed[1].stats, attackPower: 90 } });
assert.equal(choose(confirmed).targetId, 'saved');
assert.equal(choose(confirmed).decision.rescue, true);
// The medic is currently more injured, but the ally is exposed to a large
// visible attack before the cast can land. The existing HP gates still apply.
const triage = () => {
  const [medic, enemy, patient] = fixture();
  medic.hp = 64;
  medic.characterSkills.w.supportTargetScope = 'team';
  patient.hp = 71;
  enemy.stats.attackPower = 56;
  return [medic, enemy, patient];
};
const threatened = triage();
assert.equal(choose(threatened).targetId, 'patient');
const treated = await runCombatScenario(threatened, { duration: .45, engage: false, settings });
assert.equal(treated.survivorMap.get('medic').hp, 64);
assert.equal(treated.events.find(e => e.kind === 'skill' && e.who === 'medic').targetId, 'patient');
assert.equal(treated.survivorMap.get('patient').hp, 31);
for (const change of [
  ([, foe]) => { foe._basicAttackReadyAtSec = 100.25; },
  ([, foe]) => { foe.stats.attackPower = 10; },
  ([, foe]) => { foe._combatIntent = null; },
  ([medic]) => { medic.characterSkills.w.maxTargetHpPct = .65; },
  ([medic]) => { medic.hp = 8; },
]) {
  const rows = triage();
  change(rows);
  assert.equal(choose(rows).targetId, 'medic', String(change));
}

console.log('PASS heal arrival, joint aid, anticipated wounds, shield reservation, consecutive lethal hits, scope and replay');
