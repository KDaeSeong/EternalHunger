import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const lib = '../src/app/simulation/_lib/';
const { findNextCombatAction, reserveBasicAttack } = await import(lib + 'combatTimingRuntime.js');
const { advanceSpatialMovement, spatialDistance } = await import(lib + 'combatSpatialRuntime.js');
const { squadMotionLabel } = await import(lib + 'squadDecisionDisplay.js');

const point = (x, y = 12) => ({ zoneId: 'zone', x, y });
const unit = (id, teamId, x, reach, extra = {}) => actor(id, {
  teamId, _spatial: point(x),
  stats: { maxHp: 1000, attackRange: reach, sightRange: 10, moveSpeed: 4, attackSpeed: 1, attackPower: 10, defense: 0 },
  ...extra,
});
const tank = extra => unit('tank', 'blue', 10.5, 1.5, { erRole: 'tank', ...extra });
const rear = extra => unit('rear', 'blue', 9, 5, { erRole: 'marksman', ...extra });
const foe = extra => unit('foe', 'red', 12, 1.5, { ...extra });
const heal = range => skill({ type: 'heal_skill', flatDamage: [0], heal: [150], supportTargetScope: 'ally',
  range, castDelaySec: .25, recoveryDelaySec: .25 });
const flank = () => [tank({ _spatial: point(12, 10.5), hp: 500 }), foe({ _actionReadyAtSec: 120 }),
  rear({ erRole: 'support', characterSkills: { w: heal(2) }, activeEffects: [effect('속박', 3)] })];
const splash = () => [rear(), foe({ characterSkills: { q: skill({ range: 2, radius: 1.75, flatDamage: [100], castDelaySec: .5 }) } }), tank()];
const guard = () => [rear({ erRole: 'support', characterSkills: { w: heal(1.75) } }),
  foe({ characterSkills: { q: skill({ range: 2, flatDamage: [300], castDelaySec: .5 }) } }), tank()];
const play = (run, rows) => run(rows, { duration: 1.1, settings: { skills: { characterSkills: true } }, seed: 'battle-lines' });
const positions = run => run.frames.map(frame => frame.roster.find(row => row._id === 'rear')._spatial.x);
const line = (run, role) => run.frames.flatMap(frame => frame.roster)
  .find(row => row._spatialMotion?.reason === 'battle_line' && row._spatialMotion.squadReason === role)?._spatialMotion;
const metrics = run => ({
  tankHp: run.survivorMap.get('tank').hp, rearHp: run.survivorMap.get('rear').hp,
  rearX: Math.min(...positions(run)), attacks: run.times('tank'), shots: run.times('rear'),
  heal: run.events.filter(row => row.kind === 'skill' && row.who === 'rear' && row.targetId === 'tank')
    .map(row => [row.at.sec, row.heal]),
});
const trials = async run => ({ front: await play(run, flank()), ranged: await play(run, splash()), support: await play(run, guard()) });
const summary = runs => Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, metrics(run)]));
const flag = process.argv.indexOf('--baseline-client');
const old = flag < 0 ? null : await trials((await import(pathToFileURL(resolve(process.argv[flag + 1],
  'scripts/lib/run-combat-scenario.mjs')).href)).runCombatScenario);
const current = await trials(runCombatScenario);
console.log(JSON.stringify({ before: old ? summary(old) : undefined, after: summary(current) }));

const checks = [];
const check = (name, run) => checks.push([name, run]);
check('전열이 적과 후열 사이로 움직여 제자리인 지원 대원의 치유를 받음', () => {
  const motion = line(current.front, 'front_cover');
  assert.equal(motion.guardId, 'rear');
  assert.equal(motion.targetId, 'foe');
  assert.match(squadMotionLabel(motion), /전열/);
  assert.equal(metrics(current.front).tankHp, 650);
  assert.deepEqual(metrics(current.front).heal, [[100.75, 150]]);
  assert.equal(current.front.survivorMap.get('rear').skillState.w.cooldownUntil, 110.5);
  assert.ok(spatialDistance(current.front.survivorMap.get('tank'), current.front.survivorMap.get('rear')) <= 2);
  if (old) {
    assert.equal(metrics(old.front).tankHp, 500);
    assert.deepEqual(metrics(old.front).heal, []);
  }
});
check('후열은 전열에서 떨어져 실제 광역 피해를 피하고 전열의 피격은 유지', () => {
  const motion = line(current.ranged, 'rear_spacing');
  assert.equal(motion.guardId, 'tank');
  assert.match(squadMotionLabel(motion), /사격 거리/);
  assert.equal(metrics(current.ranged).rearX, 8.5);
  assert.equal(metrics(current.ranged).rearHp, 1000);
  assert.equal(metrics(current.ranged).tankHp, 890);
  if (old) {
    assert.equal(metrics(old.ranged).rearHp, 900);
    assert.equal(metrics(old.ranged).tankHp, 890);
  }
});
check('지원은 실제 치유 사거리의 경계까지만 움직여 후속 치유를 전달', () => {
  assert.match(squadMotionLabel(line(current.support, 'support_spacing')), /지원 사거리/);
  assert.equal(metrics(current.support).rearX, 8.75);
  assert.deepEqual(metrics(current.support).heal, [[100.75, 150]]);
  if (old) assert.deepEqual(metrics(current.support).heal, metrics(old.support).heal);
});
check('세 전투 모두 전열·후열의 공격 간격과 실제 타격 횟수 유지', () => {
  for (const runs of old ? [old, current] : [current]) for (const run of Object.values(runs)) {
    assert.deepEqual(run.times('rear'), [100, 101]);
    assert.deepEqual(run.times('tank'), [100, 101]);
  }
});
check('같은 입력 재실행 시 사건·위치·난수 상태 일치', async () => {
  const again = await trials(runCombatScenario);
  for (const [name, result] of Object.entries(current)) {
    assert.deepEqual(again[name].events, result.events);
    assert.deepEqual(again[name].frames, result.frames);
    assert.deepEqual(again[name].randomState, result.randomState);
  }
});

function setup(front = false) {
  const rows = front ? flank() : splash();
  for (const row of [rows[0], rows[2]]) {
    row._combatIntent = { zoneId: 'zone', enemyTeamId: 'red', targetId: 'foe' };
    row.characterSkills = {};
  }
  rows[1]._actionReadyAtSec = 120;
  rows[2]._basicAttackReadyAtSec = 110;
  reserveBasicAttack(rows[0], 100);
  return rows;
}
const schedule = (rows, now = 100, settings = {}, dead = []) => withSimulationRandom(() => assert.fail('위치 판단 중 난수 소비'),
  () => findNextCombatAction(new Map(rows.map(row => [row._id, row])), now, dead, settings));
const motionOf = (rows, ...args) => {
  const before = structuredClone(rows[0]._spatial);
  schedule(rows, ...args);
  assert.deepEqual(rows[0]._spatial, before);
  return rows[0]._spatialMotion;
};
check('남은 공격 간격이 한 걸음보다 짧으면 이동 거리를 줄이고 정시에 사격', () => {
  const rows = setup(), [shooter, enemy] = rows;
  shooter._basicAttackReadyAtSec = 100.1;
  assert.equal(schedule(rows).atSec, 100.1);
  assert.equal(shooter._spatial.x, 9);
  advanceSpatialMovement(rows, 100, .1);
  assert.equal(shooter._spatial.x, 8.6);
  assert.ok(spatialDistance(shooter, enemy) <= shooter.stats.attackRange);
  assert.equal(schedule(rows, 100.1).actionType, 'basic');
});
check('첫 공격이 늦게 열리는 후열은 대기 시간 안에만 전열 뒤로 이동한다', () => {
  const rows = setup(), [shooter, enemy] = rows;
  delete shooter._lastBasicAttackAtSec;
  shooter._basicAttackReadyAtSec = 100.25;
  assert.equal(schedule(rows).atSec, 100.25);
  assert.equal(shooter._spatialMotion?.squadReason, 'rear_spacing');
  assert.equal(shooter._spatial.x, 9);
  advanceSpatialMovement(rows, 100, .25);
  assert.ok(shooter._spatial.x < 9 && shooter._spatial.x >= 8);
  assert.ok(spatialDistance(shooter, enemy) <= shooter.stats.attackRange);
  const shot = schedule(rows, 100.25);
  assert.equal(shot.actionType, 'basic');
  assert.equal(shot.atSec, 100.25);
});
check('전열 이동의 각 구간은 속도·시야·사거리를 지키고 처리 순서에 무관', () => {
  const rows = setup(true), [lead, target] = rows;
  const motion = motionOf(rows);
  const reverse = setup(true);
  schedule([...reverse].reverse());
  assert.deepEqual(reverse[0]._spatialMotion, motion);
  for (const now of [100, 100.25]) {
    const before = { ...lead, _spatial: { ...lead._spatial } };
    schedule(rows, now);
    advanceSpatialMovement(rows, now, .25);
    assert.ok(spatialDistance(lead, before) <= 1 + 1e-6);
    assert.ok(spatialDistance(lead, target) <= 1.5 + 1e-6);
  }
  assert.equal(schedule(rows, 100.5).atSec, 101);
  assert.equal(lead._basicAttackReadyAtSec, 101);
});
check('행동 잠금과 이동 제한 및 즉시 쓸 수 있는 스킬이 위치 조정보다 우선', () => {
  for (const change of [{ _actionReadyAtSec: 101 }, { _recentCombatUntil: 101 }, { activeEffects: [effect('속박', 1)] },
    { activeEffects: [effect('기절', 1)] }, { _pendingCharacterCast: { targetId: 'foe', releaseAtSec: 101 } },
    { _lastBasicAttackAtSec: 99 }, { _lastBasicAttackAtSec: undefined }]) {
    const rows = setup();
    Object.assign(rows[0], change);
    assert.ok(!motionOf(rows), JSON.stringify(change));
  }
  const rows = setup();
  rows[0].characterSkills = { q: skill({ range: 5 }) };
  assert.equal(schedule(rows).actionType, 'skill_start');
  assert.ok(!rows[0]._spatialMotion);
});
check('교전이 다르거나 합세 불가능한 동료에게 전열을 맞추지 않음', () => {
  for (const change of [{ zoneId: 'away' }, { mapId: 'other' }, { _combatSpaceId: 'other' }, { hp: 0 },
    { _combatIntent: null }, { _actionReadyAtSec: 120 }, { _wildlifeHunt: {} }, { _spatial: point(5) },
    { activeEffects: [effect('도발', 2, { sourceActorId: 'foe' })] }]) {
    const rows = setup();
    Object.assign(rows[2], change);
    assert.ok(!motionOf(rows), JSON.stringify(change));
  }
  assert.ok(!motionOf(setup(), 100, { teamCombatEnabled: false }));
  assert.ok(!motionOf(setup(), 100, {}, ['tank']));
  assert.ok(!motionOf(setup().slice(0, 2)));
});
check('다른 팀의 공격 범위를 가로지르지 않고 시야 밖 적은 무시', () => {
  const known = setup(true), hidden = setup(true);
  known.push(unit('cross', 'other', 11.5, .5, { _spatial: point(11.5, 10.8) }));
  hidden.push(unit('hidden', 'other', 0, 20, { _spatial: point(0, 24) }));
  assert.ok(!motionOf(known));
  assert.deepEqual(motionOf(hidden), motionOf(setup(true)));
});
check('시전 중인 광역기의 표적이 본인이나 동료일 때 새로 함께 맞게 되는 접근 금지', () => {
  for (const targetId of ['tank', 'rear']) {
    const rows = setup(true);
    rows[1]._pendingCharacterCast = { targetId, releaseAtSec: 100.25,
      def: { type: 'attack_skill', range: 4, radius: 2.5 } };
    assert.ok(!motionOf(rows));
  }
});
check('지도 밖 이동과 시전 중인 아군 보호막의 사거리 이탈 방지', () => {
  const edge = setup();
  for (const row of edge) row._spatial.x -= 9;
  assert.ok(!motionOf(edge));
  const rows = setup(true);
  rows.push(rear({ _id: 'medic', _spatial: point(13.5, 10.5), _actionReadyAtSec: 101,
    _pendingCharacterCast: { targetId: 'tank', releaseAtSec: 100.25, def: { type: 'shield_skill', range: 1.5 },
      decision: { supportTarget: true } } }));
  assert.ok(!motionOf(rows));
});
check('근접 적이 이미 후열을 공격할 수 있으면 기존의 긴급 거리 확보 우선', () => {
  const rows = setup();
  rows[0]._spatial = point(10.7);
  assert.equal(motionOf(rows).reason, 'keep_distance');
});

let failed = 0;
for (const [name, run] of checks) {
  try { await run(); console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ' / ' + error.stack.slice(0, 350)); }
}
console.log('SQUAD_BATTLE_LINE_CHECKS ' + (checks.length - failed) + '/' + checks.length);
if (failed) process.exitCode = 1;
