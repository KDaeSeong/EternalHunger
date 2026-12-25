import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const lib = '../src/app/simulation/_lib/';
const { getAssaultContact, shouldHoldAssaultEntry } = await import(lib + 'squadEngagementRuntime.js');
const { runPvpActionLoop } = await import(lib + 'phasePvpActionLoopRuntime.js');
const { advanceSpatialMovement } = await import(lib + 'combatSpatialRuntime.js');
const { EFFECT_ROOT, EFFECT_STUN, EFFECT_TAUNT, EFFECT_BLIND, EFFECT_INVULNERABLE,
  EFFECT_UNTARGETABLE, EFFECT_SHIELD } = await import('../src/utils/statusLogic.js');

const position = x => ({ zoneId: 'zone', x, y: 4 });
const stats = { maxHp: 100, attackPower: 12, defense: 0, attackSpeed: 1, sightRange: 8, attackRange: 3, moveSpeed: 4 };
const blue = (id, extra) => actor(id, { teamId: 'blue', squadStrategy: 'attack', hp: 100, maxHp: 100,
  stats: { ...stats }, _spatial: position(4), ...extra });
const red = (id, extra) => actor(id, { teamId: 'red', hp: 100, maxHp: 100, stats: { ...stats }, _spatial: position(6), ...extra });
const away = () => blue('b', { zoneId: 'away' });
const hold = (rows, options = {}) => withSimulationRandom(() => assert.fail('진입 판단에서 난수 사용'), () => {
  const [lead, target] = rows;
  const context = { nowSec: 101, newDeadIds: [], ruleset: {}, estimatePower: row => row.power ?? 100,
    forbiddenIds: new Set(), ...options };
  const before = structuredClone(rows);
  const result = shouldHoldAssaultEntry(lead, target, rows, getAssaultContact(lead, rows, context.newDeadIds), context);
  assert.deepEqual(rows, before);
  return result;
});

// 첫 번째 대원은 101초, 마지막 대원은 102초에 발견 차례를 받는다.
// 퇴각 확률과 전력차 회피를 낮춰 선공 보류만 분리한 뒤 별도로 안전 규칙도 확인한다.
async function discover(rows, { duration = 1.5, ai = {}, pvp = {}, moving = false, ...state } = {}) {
  let elapsed = 0, movedTo = 1, frames = 0, draws = 0, promise;
  const events = [];
  const now = () => 100 + elapsed;
  withSimulationRandom(() => { draws++; return .1; }, () => {
    promise = runPvpActionLoop({
      state: { updatedSurvivors: rows, phaseSurvivors: rows, phaseDurationSec: duration,
        currentActionSec: now, getPhaseRuntimeOffsetSec: () => elapsed, nextDay: 3, nextPhase: 'morning',
        zoneGraph: { zone: ['safe'], safe: ['zone'] }, ruleset: { ai: {
          escapeHpBelow: 0, recoverHpBelow: 0, fightAvoidMinRatio: .1, fightAvoidChance: 0,
          fightAvoidExtremeDelta: 1000, ...ai,
        }, pvp: { criticalFleeHpBelow: 0, encounterBase: 1, ...pvp } }, ...state },
      actions: {
        reserveActionSecond: seconds => { elapsed = Math.min(duration, elapsed + seconds); },
        advanceWorld: ({ survivorMap }) => {
          if (!moving || elapsed <= movedTo) return;
          advanceSpatialMovement([...survivorMap.values()], 100 + movedTo, elapsed - movedTo);
          movedTo = elapsed;
        },
        atNow: () => ({ sec: now() }),
        emitRunEvent: (kind, payload) => events.push({ ...structuredClone(payload), kind, sec: now() }),
        publishActionFrame: () => { assert.ok(++frames < 100, '전투 시계 정지'); },
      },
    });
  });
  const { survivorMap } = await promise;
  const hits = events.filter(row => row.kind === 'damage' && row.hpDamage > 0);
  return { events, hits, draws, survivorMap };
}
let checks = 0;
const check = async (name, fn) => { await fn(); checks++; console.log('PASS ' + name); };
await check('고립 중 불리한 선공만 보류하고 사거리 내 대등한 결투와 마지막 생존자의 진입 유지', () => {
  assert.ok(hold([blue('a', { hp: 75 }), red('x'), away()]));
  assert.ok(!hold([blue('a'), red('x'), away()]));
  assert.ok(!hold([blue('a'), red('x'), blue('b', { hp: 0 })]));
  assert.ok(!hold([blue('a', { power: 112 }), red('x'), away()]));
  assert.ok(hold([blue('a', { power: 112 }), red('x', { _spatial: position(9) }), away()]));
});
await check('사거리 안의 확정 기본 피해만 고려하고 무적·실명·보호막·재사용 대기 확인', () => {
  const finish = (lead, foe) => hold([blue('a', { stats: { ...stats, critChance: 1 }, ...lead }),
    red('x', { hp: 12, power: 101, ...foe }), away()]);
  assert.ok(!finish());
  assert.ok(finish({}, { hp: 13 }));
  assert.ok(finish({}, { _spatial: position(7.1) }));
  assert.ok(finish({}, { activeEffects: [effect(EFFECT_SHIELD, 2, { shieldValue: 1 })] }));
  assert.ok(finish({}, { activeEffects: [effect(EFFECT_INVULNERABLE, 2)] }));
  assert.ok(finish({ activeEffects: [effect(EFFECT_BLIND, 2)] }));
  assert.ok(finish({ _basicAttackReadyAtSec: 101.1 }));
});
await check('동료의 실제 행동 상태·체력·사거리·공간을 반영한 2대2 진입', () => {
  const blocked = extra => hold([blue('a'), red('x'), blue('b', extra), red('y')]);
  assert.ok(!blocked({ _actionReadyAtSec: 101, _recentCombatUntil: 101, _basicAttackReadyAtSec: 101 }));
  assert.ok(!blocked({ activeEffects: [effect(EFFECT_ROOT, 1)] }));
  for (const extra of [{ hp: 0 }, { hp: 30 }, { _actionReadyAtSec: 102 }, { _recentCombatUntil: 102 },
    { _basicAttackReadyAtSec: 102 }, { _pendingCharacterCast: { releaseAtSec: 102 } }, { _wildlifeHunt: {} },
    { activeEffects: [effect(EFFECT_STUN, 2)] }, { activeEffects: [effect(EFFECT_TAUNT, 2, { sourceActorId: 'x' })] },
    { zoneId: 'other' }, { _combatSpaceId: 'rift' }, { mapId: 'another' }, { _spatial: position(11) },
    { _spatial: position(10), activeEffects: [effect(EFFECT_ROOT, 1)] }]) assert.ok(blocked(extra), JSON.stringify(extra));
  assert.ok(!blocked({ _spatial: position(10) }));
  assert.ok(hold([blue('a'), red('x'), blue('b'), red('y')], { newDeadIds: ['b'] }));
});
await check('이미 사거리 안인 동료의 합세와 해당 동료가 장시간 홀로 노출되는 경우 구별', () => {
  const attack = x => hold([blue('a', { _spatial: position(x) }), red('x'), blue('b'), red('y')]);
  assert.ok(!attack(11));
  assert.ok(attack(14));
  assert.ok(!hold([blue('a', { _spatial: position(14) }), red('x'), blue('b')]));
});
await check('준비된 2명은 보이는 적 3명에게 돌진하지 않고 증원 후 재판단', () => {
  const rows = [blue('a'), red('x'), blue('b'), red('y'), red('z')];
  assert.ok(hold(rows));
  assert.ok(!hold([...rows, blue('c')]));
  assert.ok(hold([blue('a'), red('x', { hp: 1 }), red('y')]));
  assert.ok(hold([blue('a'), red('x', { power: 500 }), blue('b'), blue('c', { power: 900, _actionReadyAtSec: 106 })]));
});
await check('시야 밖·다른 공간·지정 불가인 적은 제외하고 아군 공유 시야 반영', () => {
  const decide = (extra, x = 4) => hold([blue('a'), red('x'), red('y'), blue('b', { _spatial: position(x) }), red('z', extra)]);
  assert.ok(!decide({ _spatial: position(15) }));
  assert.ok(decide({ _spatial: position(15) }, 7));
  assert.ok(!decide({ _combatSpaceId: 'rift' }));
  assert.ok(!decide({ activeEffects: [effect(EFFECT_UNTARGETABLE, 1)] }));
});
await check('기존 교전 유지와 새 상대에게 전환 보류', () => {
  const intent = { zoneId: 'zone', enemyTeamId: 'red', targetId: 'x' };
  assert.ok(!hold([blue('a', { _combatIntent: intent }), red('x'), red('y'), away()]));
  assert.ok(hold([blue('a'), red('z', { teamId: 'third' }), red('x'), blue('b', { _combatIntent: intent })]));
});
await check('선공 보류는 이동·회복·공격 비용이나 면역을 부여하지 않고 상대 차례 유지', async () => {
  const setup = () => [blue('a', { hp: 75 }), away(), red('0')];
  const held = await discover(setup());
  assert.equal(held.hits.length, 0);
  const lead = held.survivorMap.get('a');
  assert.equal(lead.zoneId, 'zone');
  for (const key of ['_combatIntent', '_actionReadyAtSec', '_recentCombatUntil', '_basicAttackReadyAtSec']) assert.ok(!lead[key]);
  const response = await discover(setup(), { duration: 2.25 });
  assert.equal(response.hits[0].who, '0');
  assert.equal(response.hits[0].targetId, 'a');
  assert.equal(response.hits[0].sec, 102);
});
await check('동료의 이동 잠금 해제 직후 양쪽 모두 실제 공격하고 각자 비용 지불', async () => {
  const setup = () => [blue('a', { hp: 75 }), red('x'), blue('b', { _actionReadyAtSec: 102 })];
  const result = await discover(setup(), { duration: 2.25 });
  assert.ok(result.hits.every(hit => hit.sec === 102));
  for (const who of ['a', 'b']) {
    assert.equal(result.hits.filter(hit => hit.who === who && hit.targetId === 'x').length, 1);
    assert.equal(result.survivorMap.get(who)._basicAttackReadyAtSec, 103);
  }
  assert.deepEqual(await discover(setup(), { duration: 2.25 }), result);
});
await check('함께 접근할 때 실제 이동 시간이 지난 뒤 첫 공격', async () => {
  const result = await discover([blue('a'), red('x', { _spatial: position(9), _actionReadyAtSec: 120 }), blue('b')],
    { duration: 1.75, moving: true });
  for (const who of ['a', 'b']) {
    assert.equal(result.survivorMap.get(who)._spatial.x, 6);
    assert.equal(result.hits.find(hit => hit.who === who)?.sec, 101.5);
  }
});
await check('시야 밖 강적이 선공이나 첫 타격을 취소시키지 않음', async () => {
  const strong = red('z', { stats: { ...stats, attackPower: 1000 }, _spatial: position(21) });
  const result = await discover([blue('a'), red('x'), blue('b'), strong], { ai: { fightAvoidMinRatio: .4, fightAvoidChance: 1 } });
  assert.ok(result.hits.some(row => row.who === 'a' && row.targetId === 'x'));
});
await check('초반 파밍·금지구역·극단적 전력차의 안전 우선', async () => {
  const setup = () => [blue('a'), red('x'), blue('b')];
  for (const options of [{ nextDay: 1 }, { forbiddenIds: new Set(['zone']) }]) {
    assert.equal((await discover(setup(), options)).hits.length, 0);
  }
  const result = await discover([blue('a'), red('x', { stats: { ...stats, attackPower: 1000 } }), away()],
    { ai: { fightAvoidMinRatio: .4, fightAvoidExtremeDelta: 42 } });
  assert.ok(result.events.some(row => row.kind === 'move' && row.reason === 'avoid_power' && row.to === 'safe'));
});
await check('균형·개인전·팀 전투 비활성·최종 결전에는 진입 제한 미적용', async () => {
  for (const options of [{ isSoloMatch: true }, { pvp: { teamCombatEnabled: false } },
    { nextDay: 6, nextPhase: 'night' }, { squadStrategy: 'balanced' }]) {
    const result = await discover([blue('a', { hp: 75, squadStrategy: options.squadStrategy || 'attack' }), red('x'), away()], options);
    assert.ok(result.hits.some(row => row.who === 'a'));
  }
});
console.log('SQUAD_ASSAULT_CHECKS ' + checks + '/' + checks);
