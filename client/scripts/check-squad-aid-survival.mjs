import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const { findCharacterSkillChoice, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const { buildGuestDefaultSkills } = await import('../src/app/simulation/_lib/guestDefaultSkills.js');

const settings = { skills: { characterSkills: true }, teamCombatEnabled: true };
const intent = (enemyTeamId, targetId) => ({ zoneId: 'zone', enemyTeamId, targetId });
const unit = (id, teamId, x, extra = {}) => actor(id, {
  hp: 100, maxHp: 100, teamId, _spatial: { zoneId: 'zone', x, y: 8 },
  stats: { maxHp: 100, attackPower: 1, defense: 0, attackSpeed: 1, attackRange: 2, sightRange: 9, moveSpeed: 4 },
  _actionReadyAtSec: 110, _basicAttackReadyAtSec: 110, ...extra,
});
function wave() {
  const medic = unit('medic', 'blue', 4, { _actionReadyAtSec: 100, _combatIntent: intent('red', 'enemy'),
    characterSkills: { w: buildGuestDefaultSkills('support').w } });
  const enemy = unit('enemy', 'red', 8, { _actionReadyAtSec: 100, _combatIntent: intent('blue', 'center'),
    characterSkills: { q: skill({ range: 3, radius: 2, flatDamage: [50], castDelaySec: .5 }) } });
  const center = unit('center', 'blue', 7);
  const patient = unit('patient', 'blue', 5, { hp: 41 });
  const isolated = unit('reserve', 'blue', 3, { hp: 30 });
  const rows = [medic, enemy, center, patient, isolated];
  const cast = findCharacterSkillChoice(enemy, [center], rows, 100, settings);
  assert.ok(startCharacterCast(enemy, cast, 100, settings));
  return rows;
}
const choose = rows => withSimulationRandom(() => { throw Error('Forecast must not consume simulation randomness'); },
  () => findCharacterSkillChoice(rows[0], [rows[1]], rows, 100, settings));
const play = rows => runCombatScenario(rows, { engage: false, settings, duration: .6, seed: 'squad-survival' });

const base = wave();
const untouched = structuredClone(base);
const choice = choose(base);
assert.equal(choice.targetId, 'patient');
assert.equal(choice.decision.rescue, true);
assert.deepEqual(choice.decision.supportThreat, {
  kind: 'skill', atSec: 100.5, sourceId: 'enemy', estimatedDamage: 50, centerId: 'center', radius: 2,
  healAtSec: 100.25, hpBefore: 41, shieldBefore: 0,
});
assert.deepEqual(base, untouched);
const run = await play(base);
const control = wave();
control[0].characterSkills = {};
assert.equal((await play(control)).survivorMap.get('patient').hp, 0);
assert.equal(run.survivorMap.get('patient').hp, 5);
assert.equal(run.survivorMap.get('reserve').hp, 30);
assert.deepEqual(run.events.filter(e => e.kind === 'damage').map(e => [e.targetId, e.hpDamage]), [['center', 50], ['patient', 50]]);
assert.deepEqual(run.events.filter(e => e.kind === 'skill' && e.heal > 0)
  .map(e => [e.targetId, e.heal, e.at.sec]), [['patient', 14, 100.25]]);
const repeat = await play(wave());
assert.deepEqual(repeat.events, run.events);
assert.deepEqual(repeat.randomState, run.randomState);

const exclusions = [
  ([, e]) => { e._pendingCharacterCast.statusInterrupt = true; },
  ([, e]) => { e._pendingCharacterCast.def.radius = 0; },
  ([, e]) => { e._pendingCharacterCast.targetId = 'missing'; },
  ([, e]) => { e._pendingCharacterCast.releaseAtSec = 100.15; },
  ([,, center]) => { center.zoneId = 'other'; },
  ([,, center]) => { center._combatSpaceId = 'rift'; },
  ([,, center]) => { center.hp = 0; },
  ([,, center]) => { center._spatial.x = 7.01; },
  ([,,, patient]) => { patient.stats.defense = 150; },
  ([,,, patient]) => { patient.activeEffects = [effect('보호막', 2, { shieldValue: 20 })]; },
  ([,,, patient]) => { patient.activeEffects = [effect('무적', 2)]; },
  ([medic]) => { medic.characterSkills.w.maxTargetHpPct = .35; },
  (rows) => {
    rows[1]._spatial.x = 8.5;
    for (const row of rows) if (row.teamId === 'blue') row.stats.sightRange = 1;
  },
  ([medic, enemy, center, patient, reserve]) => {
    center.teamId = 'third';
    center._spatial.x = 6;
    enemy._spatial.x = 8.5;
    patient._spatial.x = 7.5;
    medic.stats.sightRange = patient.stats.sightRange = reserve.stats.sightRange = 1;
  },
];
for (const change of exclusions) {
  const rows = wave();
  change(rows);
  assert.equal(choose(rows).targetId, 'reserve', String(change));
}
const guard = wave();
guard[3].hp = 42;
guard[0].characterSkills = { e: buildGuestDefaultSkills('support').e };
assert.equal(choose(guard).decision.reason, 'ally_shield');
assert.equal((await play(guard)).survivorMap.get('patient').hp, 1);

const disabled = wave();
assert.equal(findCharacterSkillChoice(disabled[0], [disabled[1]], disabled, 100,
  { ...settings, teamCombatEnabled: false }).targetId, 'reserve');
const reserved = wave();
const partner = { ...structuredClone(reserved[0]), _id: 'partner' };
reserved.push(partner);
const plan = findCharacterSkillChoice(partner, [reserved[1]], reserved, 100, settings);
assert.equal(plan.targetId, 'patient');
assert.ok(startCharacterCast(partner, plan, 100, settings));
assert.equal(choose(reserved).targetId, 'reserve');
partner._pendingCharacterCast.statusInterrupt = true;
assert.equal(choose(reserved).targetId, 'patient');
console.log(JSON.stringify({ pass: true, scope: 'visible area damage and ally healing', exclusions: exclusions.length }));
