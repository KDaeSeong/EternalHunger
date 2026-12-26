import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';

const { findCharacterSkillChoice, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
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
console.log('PASS heal arrival vs lethal basic/cast, ally-only scope, healer survival and replay');
