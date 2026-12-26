import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const lib = '../src/app/simulation/_lib/';
const { runPvpActionLoop } = await import(lib + 'phasePvpActionLoopRuntime.js');
const { engageCombatParticipants } = await import(lib + 'combatTimingRuntime.js');
const { recordCombatContribution } = await import(lib + 'teamCombatRuntime.js');
const { emitConsumableRunEvent } = await import(lib + 'runEventRuntime.js');
const { getAssaultContact } = await import(lib + 'squadEngagementRuntime.js');
const { shouldRegroupAfterCombat, hasRecentPvpHit } = await import(lib + 'squadRecoveryRuntime.js');
const { advanceUniqueResource } = await import(lib + 'uniqueResourceRuntime.js');
const { advanceActorCooldownClock } = await import(lib + 'cooldownRuntime.js');
const { applyAiRecoveryWindow, normalizeRevivedSurvivor } = await import(lib + 'survivorLifecycleRuntime.js');
const { rememberRetreatOrigin } = await import(lib + 'retreatDecisionMemoryRuntime.js');
const { enterDimensionRiftSpace } = await import(lib + 'dimensionRiftSpaceRuntime.js');

const at = x => ({ zoneId: 'zone', x, y: 4 });
const stats = { maxHp: 100, attackRange: 5, sightRange: 9, moveSpeed: 4, attackPower: 12, attackSpeed: 1, defense: 0 };
const blue = (extra = {}) => actor('a', { teamId: 'blue', hp: 100, maxHp: 100, stats: { ...stats }, ...extra });
const red = (extra = {}) => actor('x', { teamId: 'red', hp: 100, maxHp: 100, _spatial: at(8),
  stats: { ...stats, attackRange: 2 }, _actionReadyAtSec: 120, ...extra });
const ration = () => ({ _id: 'ration', name: '휴대 음식', type: 'food', category: 'consumable', qty: 2, heal: 5 });
const hurt = (extra = {}) => blue({ hp: 40, inventory: [ration()], ...extra });
const recent = extra => blue({ _lastPvpHit: { atSec: 100 }, ...extra });
const cast = (more = {}) => skill({ cooldownSec: 10, range: 6, castDelaySec: .5, recoveryDelaySec: .25, ...more });
const charged = (extra = {}) => recent({
  characterSkills: { q: cast({ resourceCost: 5 }) },
  uniqueResource: { enabled: true, name: '스태미나', maxValue: 10, startValue: 0, regenPerSec: 1 },
  uniqueResourceValue: 0, ...extra,
});
const ruleset = {
  ai: { escapeHpBelow: 0, recoverHpBelow: 0, fightAvoidMinRatio: .1, fightAvoidChance: 0, fightAvoidExtremeDelta: 1e6 },
  pvp: { encounterBase: 1, criticalFleeHpBelow: 0, postBattleRestHpBelow: 45 },
  consumables: { maxUsesPerPhase: 2, afterBattleHpBelow: 50 },
};
function wait(rows, extra = {}) {
  const snapshot = structuredClone(rows);
  const [a, b] = rows;
  const hold = withSimulationRandom(() => assert.fail('판단 중 난수 소비'), () =>
    shouldRegroupAfterCombat(a, b, getAssaultContact(a, rows), {
      nowSec: 101, battleSettings: {}, ruleset, forbiddenIds: new Set(), ...extra,
    }));
  assert.deepEqual(rows, snapshot, '예측 중 원본 변경');
  return hold;
}

// 위치를 고정하고 실제 경과 시간만큼 자원·재사용 시계를 진행한다.
async function run(rows, { duration = 1.5, start = 100, engage = false, ...state } = {}) {
  const events = [];
  let elapsed = 0, updated = 0, frames = 0, draws = 0, result;
  const now = () => start + elapsed;
  const emit = (kind, payload, time) => events.push({ ...structuredClone(payload), kind, sec: time.sec });
  withSimulationRandom(() => { draws++; return .1; }, () => {
    if (engage) engageCombatParticipants(rows[0], rows[1], rows, start);
    result = runPvpActionLoop({
      state: { updatedSurvivors: rows, phaseSurvivors: rows, phaseDurationSec: duration,
        getPhaseRuntimeOffsetSec: () => elapsed, currentActionSec: now, nextDay: 3, nextPhase: 'morning',
        zoneGraph: { zone: ['safe'], safe: ['zone'] }, ruleset, ...state },
      actions: {
        reserveActionSecond: seconds => { elapsed = Math.min(duration, elapsed + seconds); },
        advanceWorld: ({ survivorMap }) => {
          if (elapsed <= updated) return;
          for (const row of survivorMap.values()) {
            advanceUniqueResource(row, elapsed - updated);
            advanceActorCooldownClock(row, start + updated, elapsed - updated);
          }
          updated = elapsed;
        },
        atNow: () => ({ sec: now() }), emitRunEvent: emit,
        emitConsumableRunEvent: (...args) => emitConsumableRunEvent(emit, ...args),
        publishActionFrame: () => { assert.ok(++frames < 200, '전투 시계 정지'); },
      },
    });
  });
  const { survivorMap } = await result;
  return { events, draws, lead: survivorMap.get('a'), uses: events.filter(row => row.kind === 'use'),
    hits: events.filter(row => row.kind === 'damage' && row.hpDamage > 0) };
}
let checks = 0;
async function check(name, fn) { await fn(); checks++; console.log('PASS ' + name); }

await check('실제 대인전 피해만 양쪽에 기록하고 부활·공간 전환 때 이전 전투 제거', () => {
  const a = blue(), x = red();
  recordCombatContribution(x, a, 0, 2, 100);
  recordCombatContribution(red({ _wildlifeKind: 'chicken' }), a, 3, 2, 100);
  recordCombatContribution(a, red({ _wildlifeKind: 'bear' }), 3, 2, 100);
  recordCombatContribution(a, blue({ _id: 'b' }), 3, 2, 100);
  recordCombatContribution(x, a, 4, 2);
  assert.ok(!a._lastPvpHit && !x._lastPvpHit);
  recordCombatContribution(x, a, 4, 2, 100);
  assert.ok(hasRecentPvpHit(a, 100) && hasRecentPvpHit(x, 107.99));
  assert.ok(!hasRecentPvpHit(a, 99) && !hasRecentPvpHit(x, 108));
  assert.ok(!normalizeRevivedSurvivor(x, 30, 'zone', 2, ruleset, 101)._lastPvpHit);
  assert.ok(enterDimensionRiftSpace(a, { id: 'test', zoneId: 'zone' }, 101));
  assert.ok(!a._lastPvpHit);
});
await check('처치 후 실제 식량 1개와 시간대 한도를 사용하며 기본 공격 간격 유지', async () => {
  const setup = () => [hurt(), red({ hp: 10 })];
  const opts = { engage: true, duration: .75 };
  const result = await run(setup(), opts);
  assert.equal(result.hits[0].sec, 100);
  assert.equal(result.uses.length, 1);
  const [dose] = result.uses;
  assert.equal(dose.reason, 'after_battle');
  assert.ok(dose.sec > 100);
  assert.equal(dose.heal, 5);
  assert.equal(dose.remainingQty, 1);
  assert.equal(result.lead.hp, 45);
  assert.equal(result.lead.consumableUsedCount, 1);
  assert.equal(result.lead._basicAttackReadyAtSec, 101);
  assert.equal(result.lead._recentCombatUntil, 0);
  assert.deepEqual(await run(setup(), opts), result);
  const loaded = JSON.parse(JSON.stringify(result.lead));
  assert.equal((await run([loaded], { start: 101, duration: .5, phaseIdxNow: 1 })).uses.length, 0);
});
await check('마지막 적이 남아 있거나 즉시 공격 가능한 적이 보일 때 전투 후 소비 금지', async () => {
  for (const extra of [{}, { teamId: 'other', _spatial: at(6) }]) {
    const result = await run([hurt(), red({ hp: 10 }), red({ _id: 'z', ...extra })], { engage: true, duration: .75 });
    assert.ok(result.hits.length);
    assert.equal(result.uses.length, 0);
  }
  const hidden = await run([hurt(), red({ hp: 10 }), red({ _id: 'z', _spatial: at(20) })], { engage: true, duration: .75 });
  assert.equal(hidden.uses.length, 1);
});
await check('피해 근거·가용 수량·상태·행동 시간·안전 구역·소비 한도 확인', async () => {
  const fresh = { _lastPvpHit: { atSec: 99 } };
  for (const [extra, options] of [[{}, {}], [{ ...fresh, inventory: [] }, {}],
    [{ ...fresh, _actionReadyAtSec: 101 }, {}], [{ ...fresh, _recentCombatUntil: 101 }, {}],
    [{ ...fresh, activeEffects: [effect('기절', 2)] }, {}], [{ ...fresh, hp: 50 }, {}],
    [{ ...fresh, consumableUsedPhaseIdx: 0, consumableUsedCount: 2 }, {}],
    [fresh, { forbiddenIds: new Set(['zone']) }], [fresh, { isSoloMatch: true }]]) {
    const result = await run([hurt(extra)], { duration: .5, ...options });
    assert.equal(result.uses.length, 0);
    assert.equal(result.lead.hp, extra.hp || 40);
  }
});
await check('행동 잠금 해제와 차례 시작이 겹쳐도 같은 시각에 식량을 두 번 쓰지 않음', async () => {
  const result = await run([hurt({ _lastPvpHit: { atSec: 99 }, _actionReadyAtSec: 101 })], { duration: 1.25 });
  assert.equal(result.uses.length, 1);
  assert.equal(result.uses[0].sec, 101);
  assert.equal(result.lead.hp, 45);
  assert.equal(result.lead.inventory[0].qty, 1);
});
function withdrawn(reason = 'critical_flee') {
  const member = hurt(), opponent = red();
  recordCombatContribution(member, opponent, 60, 2, 92);
  rememberRetreatOrigin(member, 'front');
  applyAiRecoveryWindow(member, 92, { reason, opponentId: opponent._id, recoverSec: 8 });
  return member;
}
await check('도주로 회복 기한을 모두 쓴 대원이 잠금 해제 직후 안전한 도착지에서 한 번 소비', async () => {
  for (const reason of ['critical_flee', 'tac_blink_escape', 'escape']) {
    const member = withdrawn(reason);
    assert.ok(!hasRecentPvpHit(member, 100), '새 선공 판단의 최근 피격 기준은 유지');
    const result = await run([member], { start: 100.25, duration: .5 });
    assert.equal(result.uses.length, 1);
    assert.equal(result.uses[0].reason, 'after_battle');
    assert.equal(result.uses[0].sec, 100.25);
    assert.equal(result.lead._lastPvpHit.afterBattleUseSec, 100.25);
    assert.equal(result.lead.inventory[0].qty, 1);
    assert.equal(result.lead.consumableUsedCount, 1);
    assert.equal(result.lead.hp, 45);
    const loaded = JSON.parse(JSON.stringify(result.lead));
    assert.equal((await run([loaded], { start: 100.75, duration: .2 })).uses.length, 0);
  }
});
await check('실제 피해·후퇴가 없는 경우와 위험한 도착지, 잠금 중, 한도 소진 후는 추가 소비 금지', async () => {
  const invalid = [
    { _combatContributions: {} }, { _lastPvpHit: null }, { _retreatExit: null },
    { _recentCombatReason: 'chase' }, { _lastPvpHit: { atSec: 92, checked: true } },
    { _recentCombatWith: 'unrelated' }, { _actionReadyAtSec: 102 },
    { consumableUsedPhaseIdx: 0, consumableUsedCount: 2 }, { activeEffects: [effect('기절', 2)] },
  ];
  const cases = invalid.map(extra => [[Object.assign(withdrawn(), extra)], {}]);
  cases.push([[withdrawn()], { start: 99 }], [[withdrawn()], { start: 102 }],
    [[withdrawn()], { forbiddenIds: new Set(['zone']) }], [[withdrawn()], { isSoloMatch: true }],
    [[Object.assign(withdrawn(), { _spatial: at(5) }), red({ _spatial: at(6) })], {}]);
  for (const [rows, options] of cases) {
    const result = await run(rows, { duration: .5, ...options });
    assert.equal(result.uses.length, 0);
    assert.equal(result.lead.inventory[0].qty, 2);
  }
});
await check('부상 직후 불필요한 선공만 유보하고 교전 중·위급한 퇴각·확정 마무리는 유지', async () => {
  const injured = () => recent({ hp: 40 });
  assert.ok(wait([injured(), red()]));
  assert.ok(!wait([injured(), red({ hp: 5 })]));
  assert.ok(!wait([injured(), red({ _spatial: at(6) })]));
  assert.ok(!wait([injured(), red()], { ruleset: { ai: { escapeHpBelow: 42 } } }));
  assert.ok(!wait([injured(), red()], { nowSec: 108 }));
  const held = await run([injured(), red()]);
  assert.equal(held.hits.length, 0);
  assert.equal(held.lead._recentCombatUntil, 0);
  assert.equal(held.lead.hp, 40);
  for (const [lead, opts] of [[blue({ hp: 40 }), {}], [injured(), { engage: true }],
    [injured(), { isSoloMatch: true }], [injured(), { nextDay: 6, nextPhase: 'night' }]]) {
    assert.ok((await run([lead, red()], opts)).hits.length);
  }
});
await check('후퇴한 동료가 아직 이동할 수 없을 때 새 교전 선공을 미루고 합세 시 재개', async () => {
  const landing = () => {
    const squad = [blue({ _spatial: at(4) }), red(), red({ _id: 'z' }),
      blue({ _id: 'b', _spatial: at(4), _recentCombatUntil: 102 })];
    rememberRetreatOrigin(squad[0], 'forest');
    return squad;
  };
  assert.ok(wait(landing()));
  assert.ok(!wait(landing(), { nowSec: 102 }));
  assert.ok(!wait(landing().slice(0, 3)));
  for (const change of [
    ([a]) => { delete a._retreatExit; },
    ([a]) => { a._retreatExit.zoneId = 'another'; },
    ([, b]) => { b.hp = 1; },
    ([, b]) => { b._spatial = at(6); },
    ([, , c]) => { c._spatial = at(22); },
  ]) {
    const rows = landing();
    change(rows);
    assert.ok(!wait(rows), String(change));
  }
  assert.equal((await run(landing())).hits.length, 0);
  assert.ok((await run(landing(), { start: 102 })).hits.length);
  assert.ok((await run(landing(), { engage: true })).hits.length);
});

await check('고립과 실제 합세 가능 인원을 구별하며 다른 전장의 동료는 제외', () => {
  const group = helper => [recent(), red(), red({ _id: 'z' }), blue({ _id: 'b', ...helper })];
  assert.ok(!wait(group({})));
  for (const extra of [{ zoneId: 'other' }, { _combatSpaceId: 'elsewhere' }, { hp: 10 },
    { _actionReadyAtSec: 102 }, { _pendingCharacterCast: {} }, { _spatial: at(18) }]) assert.ok(wait(group(extra)));
  assert.ok(!wait([charged(), red(), blue({ _id: 'b' })]));
});
await check('쓸 수 있는 스킬이 곧 돌아올 때만 기다리고 시전 조건·재사용 증가율 반영', async () => {
  const cooling = (until, extra) => recent({ characterSkills: { q: cast() }, skillState: { q: { cooldownUntil: until } }, ...extra });
  assert.ok(wait([cooling(103), red()]));
  assert.ok(!wait([cooling(101), red()]));
  assert.ok(!wait([cooling(120), red()]));
  assert.ok(wait([cooling(111, { activeEffects: [effect('가속', 8, { cooldownRateBonus: .5 })] }), red()]));
  assert.ok(!wait([cooling(106, { activeEffects: [effect('둔화', 8, { cooldownRatePenalty: .5 })] }), red()]));
  assert.ok(!wait([cooling(103), red()], { battleSettings: { skills: { aiUseSkills: false } } }));
  assert.ok(!wait([cooling(103, { characterSkills: { q: cast({ maxCasterHpPct: .1 }) } }), red()]));
  const result = await run([cooling(103), red()], { duration: 3.25 });
  assert.equal(result.events.find(row => row.kind === 'skill_cast')?.sec, 103);
  assert.equal(result.lead.skillState.q.cooldownUntil, 113);
});
await check('스태미나 자연 회복을 기다린 뒤 실제 시전에서 정확히 한 번 비용 지불', async () => {
  assert.ok(wait([charged(), red()]));
  assert.ok(!wait([charged({ uniqueResourceValue: 5 }), red()]));
  assert.ok(!wait([charged({ uniqueResource: { enabled: true, maxValue: 10, regenPerSec: 0 } }), red()]));
  assert.ok(!wait([charged({ characterSkills: { q: cast({ resourceCost: 25 }) } }), red()]));
  const result = await run([charged(), red()], { duration: 5.25 });
  assert.equal(result.hits.length, 0);
  const payments = result.events.filter(row => row.kind === 'unique_resource');
  assert.equal(payments.length, 1);
  assert.equal(payments[0].sec, 105);
  assert.equal(payments[0].delta, -5);
  assert.equal(result.lead.uniqueResourceValue, .25);
  assert.equal(result.lead._actionReadyAtSec, 105.75);
});
await check('아군이 합류하거나 상대가 먼저 개시하면 스킬 대기 중에도 기본 공격으로 대응', async () => {
  const rejoined = await run([charged(), red(), blue({ _id: 'b' })]);
  assert.ok(rejoined.hits.some(row => row.who === 'a' && row.sec === 101));
  const response = await run([charged(), red({ _id: '0', _actionReadyAtSec: 0 })], { duration: 2.25 });
  assert.ok(response.hits.some(row => row.who === 'a' && row.sec === 102));
  assert.equal(response.events.filter(row => row.kind === 'unique_resource').length, 0);
  assert.equal(response.lead.uniqueResourceValue, 2.25);
});
console.log('SQUAD_RECOVERY_CHECKS ' + checks + '/' + checks);
