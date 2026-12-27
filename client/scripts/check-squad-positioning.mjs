import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, skill, runCombatScenario } from './lib/run-combat-scenario.mjs';

const { findNextCombatAction, reserveBasicAttack } = await import('../src/app/simulation/_lib/combatTimingRuntime.js');
const { advanceSpatialMovement, spatialDistance, isInBasicAttackRange } = await import('../src/app/simulation/_lib/combatSpatialRuntime.js');
const { rememberRetreatOrigin } = await import('../src/app/simulation/_lib/retreatDecisionMemoryRuntime.js');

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

check('a patrol walks in formation at normal speed without changing sight or stacking its members', () => {
  const squad = [unit('front', 'blue', 9, 1.5), unit('left', 'blue', 22, 5), unit('right', 'blue', 2, 4)];
  for (const row of squad) row._actionReadyAtSec = 0;
  const [front, left, right] = squad;
  const shadow = structuredClone(squad).reverse();
  for (let tick = 0; tick < 40; tick++) {
    const at = 100 + tick / 4;
    const before = squad.map(row => ({ ...row._spatial }));
    assert.equal(choose(squad, at).atSec, at + .25);
    choose(shadow, at);
    assert.equal(left._spatialMotion.escortId, 'front');
    assert.equal(right._spatialMotion.escortId, 'front');
    assert.equal(front._spatialMotion.escortId, undefined);
    assert.equal(left._spatialMotion.patrol.escortId, undefined);
    assert.deepEqual(squad.map(row => row._spatial), before);
    for (const rows of [squad, shadow]) advanceSpatialMovement(rows, at, .25);
    for (const [i, row] of squad.entries()) {
      assert.ok(Math.hypot(row._spatial.x - before[i].x, row._spatial.y - before[i].y) <= 1.000001);
      assert.deepEqual(row, shadow[2 - i]);
      assert.equal(row._spatialMotion.targetId, '');
    }
  }
  assert.ok(spatialDistance(left, front) < 4 && spatialDistance(right, front) < 4);
  assert.ok(spatialDistance(left, right) > .5);
  const soloPath = left._spatialMotion.patrol;
  choose([left], 110);
  assert.deepEqual(left._spatialMotion, soloPath);
});

check('a retreating patrol keeps its formation outside an arriving group, without credit for free movement', () => {
  const squad = [unit('lead', 'blue', 8, 2), unit('medic', 'blue', 5, 4)];
  for (const row of squad) {
    row._actionReadyAtSec = 0;
    row.squadStrategy = 'avoid';
    row._spatialMotion = { zoneId: 'zone', x: 20, y: 8, stopRange: 0, reason: 'patrol' };
    rememberRetreatOrigin(row, 'forest');
  }
  const arrivals = [unit('red1', 'red', 11, 2), unit('red2', 'red', 12, 2)];
  const group = [...squad, ...arrivals];
  const settings = { guardRetreatLanding: true };
  const [lead, medic] = squad;
  choose(group, 100, settings);
  assert.ok(squad.every(a => a._spatialMotion.squadReason === 'avoid_contact'));
  assert.equal(lead._spatial.x, 8);
  advanceSpatialMovement(group, 100, .25);
  assert.deepEqual(squad.map(a => a._spatial.x), [7, 4]);
  assert.equal(spatialDistance(lead, medic), 3);
  assert.equal(lead._spatialMotion.patrol.x, 20);
  // Same exit, but the medic is much farther away. Moving forward would
  // leave the front alone. Regroup without crossing the attackers.
  lead._spatial = point(8);
  medic._spatial = point(1);
  choose(group, 100.25, settings);
  advanceSpatialMovement(group, 100.25, .25);
  assert.deepEqual(squad.map(a => a._spatial.x), [7, 2]);
  assert.equal(spatialDistance(lead, medic), 5);
  for (const [rows, options] of [[group, {}], [[...squad, arrivals[0]], settings],
    [[...squad, ...arrivals, unit('left', 'blue', 3, 1)], settings]]) {
    choose(rows, 100.25, options);
    assert.equal(lead._spatialMotion.x, 20);
  }
});

for (const reason of ['retreat', 'revive']) check('a patrol covers an injured ally after ' + reason + ' without pulling them or crossing fire', () => {
  const helper = unit('helper', 'blue', 9, 4, { _actionReadyAtSec: 0 });
  const patient = unit('patient', 'blue', 4, 2, { hp: 28, maxHp: 100, _recentCombatUntil: 101 });
  const path = { zoneId: 'zone', x: 20, y: 8, targetId: '', stopRange: 0, reason: 'patrol' };
  helper._spatialMotion = path;
  if (reason === 'revive') patient._recentCombatReason = 'revive';
  else rememberRetreatOrigin(patient, 'origin');
  const pair = [helper, patient];
  const rules = { guardRetreatLanding: true };
  choose([...pair, unit('foe', 'red', 7, 1.5)], 100, rules);
  assert.deepEqual(helper._spatialMotion, path, 'No detour into attack range');
  choose(pair, 100, { ...rules, teamCombatEnabled: false });
  assert.deepEqual(helper._spatialMotion, path);
  choose(pair, 100, rules);
  assert.equal(helper._spatialMotion.escortId, 'patient');
  assert.deepEqual(helper._spatialMotion.patrol, path);
  advanceSpatialMovement(pair, 100, .25);
  assert.equal(helper._spatial.x, 8);
  assert.equal(patient._spatial.x, 4);
  choose(pair, 101);
  assert.deepEqual(helper._spatialMotion, path, 'Unlock restores the original waypoint');
});

check('a separated scout skirts observable danger until regrouping, without a free escape or sight', () => {
  const scout = unit('scout', 'blue', 9, 3, { _actionReadyAtSec: 0, squadStrategy: 'avoid' });
  const member = unit('member', 'blue', 16, 2, { zoneId: 'elsewhere', _spatial: { ...point(16), zoneId: 'elsewhere' } });
  const danger = unit('danger', 'red', 11, 3);
  const hidden = unit('hidden', 'red', 23, 15);
  const rows = [member, scout, danger];
  choose([...rows, hidden]);
  assert.equal(scout._spatialMotion.squadReason, 'avoid_contact');
  assert.equal(scout._spatialMotion.targetId, '');
  assert.deepEqual(scout._spatial, point(9));
  const first = structuredClone(scout._spatialMotion);
  choose(rows);
  assert.deepEqual(scout._spatialMotion, first);
  advanceSpatialMovement(rows, 100, .25);
  assert.deepEqual(scout._spatial, point(8));
  for (const roster of [[scout, member, hidden], [scout, danger], [scout, { ...member, hp: 0 }, danger]]) {
    choose(roster, 100.25);
    assert.deepEqual(scout._spatialMotion, first.patrol);
  }
  choose(rows, 100.25, { teamCombatEnabled: false });
  assert.deepEqual(scout._spatialMotion, first.patrol);
  scout._combatIntent = { zoneId: 'zone', targetId: 'danger', enemyTeamId: 'red' };
  assert.equal(choose(rows, 100.25).actionType, 'basic');
});

const patrol = (x, y = 8) => ({ ...point(x, y), targetId: '', stopRange: 0, reason: 'patrol' });
function landing() {
  const runner = unit('runner', 'blue', 8, 2, {
    _actionReadyAtSec: 0, squadStrategy: 'avoid', _spatialMotion: patrol(20),
  });
  rememberRetreatOrigin(runner, 'previous', { to: runner.zoneId });
  const ally = unit('ally', 'blue', 8, 2, { _spatial: point(8, 10) });
  const enemy = unit('enemy', 'red', 11.5, 3);
  return { runner, ally, enemy };
}

check('a patrol sidesteps visible fire after withdrawal without leaving a healing cast or spending extra time', () => {
  const { runner, ally, enemy } = landing();
  const original = structuredClone(runner._spatialMotion);
  const cast = { targetId: runner._id, decision: { supportTarget: true },
    def: skill({ type: 'heal_skill', range: 2 }), releaseAtSec: 100.5 };
  ally._pendingCharacterCast = cast;
  const rows = [runner, ally, enemy];
  assert.equal(choose(rows).atSec, 100.25);
  assert.deepEqual(runner._spatial, point(8));
  assert.equal(runner._spatialMotion.squadReason, 'avoid_contact');
  assert.deepEqual(runner._spatialMotion.patrol, original);
  assert.equal(ally._pendingCharacterCast, cast);
  advanceSpatialMovement(rows, 100, .25);
  assert.ok(Math.abs(Math.hypot(runner._spatial.x - 8, runner._spatial.y - 8) - 1) < .000002);
  assert.ok(spatialDistance(runner, ally) <= cast.def.range);
  assert.ok(!isInBasicAttackRange(enemy, runner, rows));
  assert.ok(Math.hypot(runner._spatial.x - 20, runner._spatial.y - 8) < 12);
  assert.equal(runner.zoneId, 'zone');
  assert.equal(runner._retreatAvoidDecisions, 1);
  choose([runner, ally], 100.25);
  assert.deepEqual(runner._spatialMotion, original);
});

for (const reverse of [false, true]) check('a moving escort keeps its leader, sight, spacing and original route on a safer step', () => {
  const { runner, ally, enemy } = landing();
  runner.stats.attackRange = 4.5;
  ally._actionReadyAtSec = 0;
  ally._spatial = point(10.5, 5.9);
  ally._spatialMotion = patrol(20, 5.9);
  const before = spatialDistance(runner, ally);
  const rows = reverse ? [enemy, runner, ally] : [ally, runner, enemy];
  assert.equal(choose(rows).atSec, 100.25);
  assert.equal(runner._spatialMotion.escortId, 'ally');
  assert.equal(runner._spatialMotion.squadReason, 'avoid_contact');
  assert.deepEqual(runner._spatialMotion.patrol, patrol(20));
  assert.deepEqual(ally._spatialMotion, patrol(20, 5.9));
  advanceSpatialMovement(rows, 100, .25);
  assert.ok(spatialDistance(runner, ally) <= before);
  assert.ok(!isInBasicAttackRange(enemy, runner, rows));
  assert.equal(runner.stats.sightRange, 10);
  choose([runner], 100.25);
  assert.deepEqual(runner._spatialMotion, patrol(20));
});

for (const reason of ['unsupported', 'crossfire', 'unseen', 'other-map', 'rift', 'no-exit', 'balanced', 'disabled', 'safe']) {
  check('keep the original paid step when no safe supported detour is warranted · ' + reason, () => {
    const { runner, ally, enemy } = landing();
    const rows = [runner, ally, enemy];
    if (reason === 'unsupported') ally._spatial = point(11);
    if (reason === 'crossfire') rows.push(unit('flank', 'red', 8, 3, { _spatial: point(8, 11.5) }));
    if (reason === 'unseen') { enemy._spatial = point(23); enemy.stats.attackRange = 14.5; }
    if (reason === 'other-map') enemy.mapId = 'other';
    if (reason === 'rift') enemy._combatSpaceId = enemy._spatial.combatSpaceId = 'dimension_rift:1';
    if (reason === 'no-exit') delete runner._retreatExit;
    if (reason === 'balanced') runner.squadStrategy = 'balanced';
    if (reason === 'safe') enemy._spatial = point(13);
    assert.equal(choose(rows, 100, { teamCombatEnabled: reason !== 'disabled' }).atSec, 100.25);
    assert.deepEqual(runner._spatialMotion, patrol(20));
    advanceSpatialMovement(rows, 100, .25);
    assert.deepEqual(runner._spatial, point(9));
  });
}

check('an active approach after withdrawal still follows its observed opponent', () => {
  const { runner, ally, enemy } = landing();
  runner._combatIntent = { zoneId: 'zone', targetId: enemy._id, enemyTeamId: 'red' };
  assert.equal(choose([runner, ally, enemy]).actionType, 'approach');
  assert.equal(runner._spatialMotion.targetId, enemy._id);
  assert.notEqual(runner._spatialMotion.reason, 'patrol');
});

check('no escort is assigned across spaces, during another task or when team combat is disabled', () => {
  for (const overrides of [{ _actionReadyAtSec: 101 }, { _recentCombatUntil: 104 }, { hp: 0 },
    { _wildlifeHunt: {} }, { teamId: 'red' }, { zoneId: 'elsewhere', _spatial: point(11) },
    { _pendingCharacterCast: { releaseAtSec: 101 } }, { mapId: 'other' },
    { _combatSpaceId: 'dimension_rift:1', _spatial: { ...point(10), combatSpaceId: 'dimension_rift:1' } }, null]) {
    const front = unit('front', 'blue', 10, 1.5, { _actionReadyAtSec: 0, ...overrides });
    const rear = unit('rear', 'blue', 11, 5, { _actionReadyAtSec: 0 });
    choose([front, rear], 100, { teamCombatEnabled: !!overrides });
    assert.equal(rear._spatialMotion.escortId, undefined, JSON.stringify(overrides));
  }
});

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
