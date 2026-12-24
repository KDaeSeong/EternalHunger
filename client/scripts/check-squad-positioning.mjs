import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, skill, runCombatScenario } from './lib/run-combat-scenario.mjs';

const { findNextCombatAction, reserveBasicAttack } = await import('../src/app/simulation/_lib/combatTimingRuntime.js');
const { advanceSpatialMovement, spatialDistance, isInBasicAttackRange } = await import('../src/app/simulation/_lib/combatSpatialRuntime.js');

const point = (x, y = 8) => ({ zoneId: 'zone', x, y });
const unit = (id, teamId, x, attackRange, extra = {}) => actor(id, {
  teamId, _spatial: point(x), _actionReadyAtSec: 200,
  stats: { maxHp: 1000, attackPower: 1, defense: 0, attackSpeed: 1, attackRange, sightRange: 10, moveSpeed: 4 },
  ...extra,
});
const lead = (x, reach, extra) => unit('blue-1', 'blue', x, reach, {
  _combatIntent: { zoneId: 'zone', enemyTeamId: 'red', targetId: 'red-1' }, _actionReadyAtSec: 0, ...extra,
});
const choose = (rows, now = 100, settings = {}) => findNextCombatAction(new Map(rows.map(a => [a._id, a])), now, [], settings);
const checks = [];
const check = (name, test) => checks.push({ name, test });

check('a ranged fighter backs away in paid time between attacks and retains the scheduled shot', () => {
  const shooter = lead(6, 5), enemy = unit('red-1', 'red', 7, 1.5);
  const rows = [shooter, enemy];
  assert.equal(choose(rows).actionType, 'basic');
  assert.equal(reserveBasicAttack(shooter, 100), 1);
  const motion = choose(rows);
  assert.equal(motion.actionType, 'approach');
  assert.equal(motion.atSec, 100.25);
  assert.deepEqual(shooter._spatial, point(6));
  advanceSpatialMovement(rows, 100, .25);
  assert.equal(shooter._spatial.x, 5);
  assert.ok(isInBasicAttackRange(shooter, enemy, rows));
  choose(rows, 100.25);
  advanceSpatialMovement(rows, 100.25, .25);
  assert.equal(choose(rows, 100.5).atSec, 101);
  assert.equal(choose(rows, 101).actionType, 'basic');
  assert.equal(shooter._basicAttackReadyAtSec, 101);
});

check('melee closes on an exposed threat rather than an untargetable decoy', () => {
  const fighter = lead(4, 1.5);
  const decoy = unit('red-1', 'red', 7, 1.5, { activeEffects: [effect('대상 지정 불가', 3)] });
  const enemy = unit('red-2', 'red', 9, 1.5);
  assert.equal(choose([fighter, decoy, enemy]).targetId, enemy._id);
});

check('a melee fighter moves to protect an endangered back line when the detour costs one step or less', () => {
  const fighter = lead(8, 1.5);
  const near = unit('red-1', 'red', 5, 1.5), diver = unit('red-2', 'red', 12, 1.5);
  const ally = unit('blue-2', 'blue', 13, 5);
  assert.equal(choose([fighter, near, diver, ally]).targetId, diver._id);
  assert.equal(fighter._spatialMotion.squadReason, 'guard_rear');
  assert.equal(fighter._spatialMotion.guardId, ally._id);
  ally._spatial.x = 17;
  assert.equal(choose([fighter, near, diver, ally]).targetId, near._id);
  assert.equal(fighter._spatialMotion.squadReason, undefined);
  fighter._combatIntent.focusTargetId = diver._id;
  assert.equal(choose([fighter, near, diver, ally]).targetId, diver._id);
  assert.equal(fighter._spatialMotion.squadReason, 'close_on_mark');
  diver._spatial.x += .5;
  assert.equal(choose([fighter, near, diver, ally]).targetId, near._id);
});

check('support moves within heal reach of a hurt teammate without granting a free spell or losing attack range', () => {
  const heal = skill({ type: 'heal_skill', heal: [30], flatDamage: [0], supportTargetScope: 'ally', range: 2 });
  const support = lead(8, 4, { erRole: 'support', characterSkills: { w: heal } });
  const ally = unit('blue-2', 'blue', 5.5, 2, { hp: 310 });
  const foe = unit('red-1', 'red', 11, 1.5);
  const rows = [support, ally, foe], settings = { skills: { characterSkills: true } };
  reserveBasicAttack(support, 100);
  const action = choose(rows, 100, settings);
  assert.equal(action.actionType, 'approach');
  assert.equal(support._spatialMotion.reason, 'assist_position');
  advanceSpatialMovement(rows, 100, .25);
  assert.ok(spatialDistance(support, ally) <= 2);
  assert.ok(isInBasicAttackRange(support, foe, rows));
  const cast = choose(rows, 100.25, settings);
  assert.equal(cast.actionType, 'skill_start');
  assert.equal(cast.targetId, ally._id);
  assert.equal(ally.hp, 310);
});

check('a held contact wins a tie, not a wounded enemy or a live mark', () => {
  const shooter = lead(6, 4);
  const saved = unit('red-1', 'red', 8, 1.5), alternate = unit('aaa', 'red', 7, 1.5);
  const rows = [shooter, alternate, saved];
  assert.equal(choose(rows).targetId, saved._id);
  alternate.hp = 440;
  assert.equal(choose(rows).targetId, alternate._id);
  shooter._combatIntent.focusTargetId = saved._id;
  assert.equal(choose(rows).targetId, saved._id);
});

check('no free movement during root, action lock, recovery or cast; no retreat for a melee mirror', () => {
  for (const state of [
    { activeEffects: [effect('속박', 1)] }, { _actionReadyAtSec: 101 }, { _recentCombatUntil: 101 },
    { _pendingCharacterCast: { targetId: 'red-1', releaseAtSec: 101 } }, { melee: true },
  ]) {
    const shooter = lead(6, state.melee ? 1.5 : 5, state), enemy = unit('red-1', 'red', 7, 1.5);
    reserveBasicAttack(shooter, 100);
    choose([shooter, enemy]);
    assert.ok(!shooter._spatialMotion);
    advanceSpatialMovement([shooter, enemy], 100, .25);
    assert.equal(shooter._spatial.x, 6);
  }
});

check('spacing respects other visible threats, edges and combat space without reading unseen positions', () => {
  const shooter = lead(6, 5), foe = unit('red-1', 'red', 7, 1.5);
  reserveBasicAttack(shooter, 100);
  const second = unit('flank', 'yellow', 5, 1.5);
  choose([shooter, foe, second]);
  assert.ok(!shooter._spatialMotion || shooter._spatialMotion.x >= 6);
  second._combatSpaceId = 'dimension_rift:1';
  second._spatial.combatSpaceId = second._combatSpaceId;
  choose([shooter, foe, second]);
  assert.equal(shooter._spatialMotion.x, 5);
  const first = { ...shooter._spatialMotion };
  const hidden = unit('remote', 'green', 22, 16);
  choose([hidden, shooter, foe]);
  assert.deepEqual(shooter._spatialMotion, first);
  shooter._spatial.x = 0;
  foe._spatial.x = 1;
  choose([shooter, foe]);
  assert.ok(shooter._spatialMotion.x >= 0);
  assert.ok(shooter._spatialMotion.y !== 8);
});

check('support does not follow a remote or dead ally or use disabled skills for positioning', () => {
  const heal = skill({ type: 'heal_skill', heal: [30], flatDamage: [0], supportTargetScope: 'ally', range: 2 });
  const support = lead(8, 4, { erRole: 'support', characterSkills: { w: heal } });
  const ally = unit('blue-2', 'blue', 5.5, 2, { hp: 310 });
  const foe = unit('red-1', 'red', 11, 1.5);
  const rows = [support, ally, foe];
  reserveBasicAttack(support, 100);
  choose(rows, 100, { skills: { characterSkills: false } });
  assert.ok(!support._spatialMotion);
  ally.zoneId = 'elsewhere';
  choose(rows);
  assert.ok(!support._spatialMotion);
  ally.zoneId = 'zone';
  ally.hp = 0;
  choose(rows);
  assert.ok(!support._spatialMotion);
});

check('the production action loop preserves shot cadence and a bounded movement window', async () => {
  const run = async () => {
    const shooter = lead(6, 5, { erRole: 'marksman' }), enemy = unit('red-1', 'red', 7, 1.5);
    const result = await runCombatScenario([shooter, enemy], { duration: 2.1 });
    assert.deepEqual(result.times(shooter._id), [100, 101, 102]);
    assert.equal(result.survivorMap.get(shooter._id)._spatial.x, 4);
    return { events: result.events, frames: result.frames, random: result.randomState };
  };
  assert.deepEqual(await run(), await run());
});

check('an actual support cast after reposition heals the intended ally at the scheduled release', async () => {
  const heal = skill({ type: 'heal_skill', heal: [30], flatDamage: [0], supportTargetScope: 'ally', range: 2, castDelaySec: .25 });
  const support = lead(8, 4, { erRole: 'support', characterSkills: { w: heal } });
  const ally = unit('blue-2', 'blue', 5.5, 2, { hp: 310 });
  const enemy = unit('red-1', 'red', 11, 1.5);
  const result = await runCombatScenario([support, enemy, ally], { duration: 2.1, settings: { skills: { characterSkills: true } } });
  const hit = result.events.find(e => e.kind === 'skill' && e.who === support._id && e.targetId === ally._id);
  assert.equal(hit.heal, 30);
  assert.equal(hit.at.sec, 100.5);
  assert.equal(result.survivorMap.get(ally._id).hp, 340);
});

let failed = 0;
for (const { name, test } of checks) {
  try { await test(); console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ' / ' + error.message.slice(0, 125)); }
}
console.log('SQUAD_POSITIONING_CHECKS ' + (checks.length - failed) + '/' + checks.length);
if (failed) process.exitCode = 1;
