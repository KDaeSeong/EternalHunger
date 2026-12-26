import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';

const lib = '../src/app/simulation/_lib/';
const { findCharacterSkillChoice, startCharacterCast } = await import(lib + 'characterCastRuntime.js');
const { findNextCombatAction } = await import(lib + 'combatTimingRuntime.js');
const { SQUAD_STRATEGIES } = await import(lib + 'squadStrategyRuntime.js');
const settings = { skills: { characterSkills: true } };
const intent = () => ({ zoneId: 'zone', enemyTeamId: 'red', targetId: 'front' });
const fighter = (id, teamId, x, extra = {}) => actor(id, {
  teamId, hp: 100, maxHp: 100, _spatial: { zoneId: 'zone', x, y: 9 },
  stats: { maxHp: 100, attackPower: 25, defense: 0, attackSpeed: 1, attackRange: 5, sightRange: 12, moveSpeed: 4 },
  _actionReadyAtSec: 200, ...extra,
});
const shot = extra => skill({ name: '공격', flatDamage: [70], castDelaySec: .2, range: 4, ...extra });
const fixture = (squadStrategy = 'ambush') => [
  fighter('lead', 'blue', 4, { squadStrategy, characterSkills: { q: shot() },
    _actionReadyAtSec: 0, _basicAttackReadyAtSec: 101, _combatIntent: intent() }),
  fighter('front', 'red', 5, { hp: 95 }), fighter('other', 'red', 10, { hp: 65 }),
  fighter('ally', 'blue', 8, { squadStrategy, _actionReadyAtSec: 100.1, _combatIntent: intent() }),
];
const paired = style => {
  const rows = fixture(style);
  rows[1].hp = 20;
  rows[2].hp = 30;
  rows[3].characterSkills = { q: shot() };
  return rows;
};
const exposed = style => {
  const rows = fixture(style);
  rows[0].characterSkills = {};
  rows[0]._actionReadyAtSec = 101;
  rows[1].hp = 24;
  rows[2].hp = 10;
  rows[2].activeEffects = [effect('무적', 2)];
  return rows;
};
const play = rows => runCombatScenario(rows, { settings, engage: false, duration: .4, seed: 'focus-resolution' });
const hits = run => run.events.filter(e => e.kind === 'battle').map(e => [e.a, e.b, e.at.sec, e.damage]);
const remaining = run => ['front', 'other'].map(id => run.survivorMap.get(id).hp);
const joined = await play(fixture()), split = await play(paired('avoid')), immune = await play(exposed('avoid'));
console.log(JSON.stringify([joined, split, immune].map(run => ({
  hits: hits(run), remaining: remaining(run), cancels: run.events.filter(e => e.kind === 'skill_cancel').map(e => e.reason),
}))));
for (const style of Object.keys(SQUAD_STRATEGIES)) {
  // 아직 표식이 없는 상황에서 직격 직전의 평타로 마무리를 보탠다. 미리 표식을 발행하지 않는다.
  const run = await play(fixture(style));
  assert.deepEqual(hits(run), [['ally', 'front', 100.1, 25], ['lead', 'front', 100.2, 70]]);
  assert.deepEqual(remaining(run), [0, 65]);
  assert.equal(run.events.find(e => e.kind === 'team_strike').focusReason, undefined);
  assert.equal(run.survivorMap.get('ally')._basicAttackReadyAtSec, 101.1);
  // 동료가 먼저 처치할 적 외에 자신도 처치 가능한 다른 적이 있을 때에만 분담한다.
  const both = await play(paired(style));
  assert.deepEqual(remaining(both), [0, 0]);
  assert.equal(both.events.filter(e => e.kind === 'skill_cancel').length, 0);
  assert.deepEqual(hits(both).map(row => row.slice(0, 3)), [['lead', 'front', 100.2], ['ally', 'other', 100.3]]);
  assert.deepEqual(remaining(await play(exposed(style))), [0, 10]);
}
assert.deepEqual(joined.events, (await play(fixture())).events);
assert.deepEqual(split.randomState, (await play(paired('avoid'))).randomState);

function prepare(rows) {
  const lead = rows[0];
  const plan = findCharacterSkillChoice(lead, rows.slice(1, 3), rows, 100, settings);
  assert.ok(startCharacterCast(lead, plan, 100, settings));
  return rows;
}
const bare = rows => withSimulationRandom(() => { throw Error('조준 중 난수를 소비했다.'); },
  () => findNextCombatAction(new Map(rows.map(a => [a._id, a])), 100.1, [], settings));
for (const change of [
  ([lead]) => { lead._pendingCharacterCast.statusInterrupt = '기절'; },
  ([lead]) => { lead._pendingCharacterCast.releaseAtSec = 101; },
  ([lead]) => { lead._spatial.x = 22; },
  ([lead]) => { lead._combatIntent.enemyTeamId = 'third'; },
  ([lead]) => { lead.teamId = 'third'; },
  ([lead]) => { lead.hp = 0; },
  ([,front]) => { front._combatSpaceId = 'rift'; },
  ([,front]) => { front._spatial.x = 1; },
  ([,front]) => { front.activeEffects = [effect('무적', 2)]; },
  ([,,other]) => { other.hp = 10; },
  ([,,,ally]) => { ally.activeEffects = [effect('도발', 1, { sourceActorId: 'other' })]; },
  ([,,,ally]) => { Object.assign(ally._combatIntent, { focusTargetId: 'other', focusExpiresAtSec: 101 }); },
]) {
  const rows = prepare(fixture());
  change(rows);
  assert.equal(bare(rows).targetId, 'other', String(change));
}
const castTarget = rows => withSimulationRandom(() => { throw Error('마무리 판단 중 난수를 소비했다.'); },
  () => findCharacterSkillChoice(rows[3], rows.slice(1, 3), rows, 100.1, settings).targetId);
for (const change of [
  ([lead]) => { lead._pendingCharacterCast.statusInterrupt = '기절'; },
  ([lead]) => { lead._pendingCharacterCast.releaseAtSec = 100.3; },
  ([lead]) => { lead._spatial.x = 20; },
  ([lead]) => { lead._combatIntent.enemyTeamId = 'other'; },
  ([lead]) => { lead.teamId = 'third'; },
  ([,,other]) => { other.activeEffects = [effect('보호막', 2, { shieldValue: 50 })]; },
  ([,,other]) => { other.hp = 90; },
  ([,,other]) => { other.activeEffects = [effect('무적', 1)]; },
  ([,,,ally]) => { ally.characterSkills.q.targetPriority = 'lowest_hp'; },
  ([,,,ally]) => { ally.characterSkills.q.maxTargetHpPct = .25; },
]) {
  const rows = prepare(paired('avoid'));
  change(rows);
  const old = structuredClone(rows);
  assert.equal(castTarget(rows), 'front', String(change));
  assert.deepEqual(rows, old);
}
const protectedMark = exposed('ambush');
protectedMark.push(fighter('blocked', 'red', 9, { hp: 15, activeEffects: [effect('보호막', 2, { shieldValue: 40 })] }));
Object.assign(protectedMark[3]._combatIntent, { focusTargetId: 'other', focusExpiresAtSec: 101 });
const switched = await play(protectedMark);
assert.equal(hits(switched)[0][1], 'front');
assert.equal(switched.events.find(e => e.kind === 'team_strike').focusReason, 'protected_switch');
for (const mode of ['sum', 'cancel', 'same_time', 'shield', 'reduced']) {
  const rows = paired('balanced');
  const [lead, front, other, ally] = rows;
  lead.characterSkills.q = shot({ flatDamage: [12] });
  const second = { ...structuredClone(lead), _id: 'second' };
  second.characterSkills.q.castDelaySec = mode === 'same_time' ? .3 : .25;
  if (mode === 'shield') front.activeEffects = [effect('보호막', 2, { shieldValue: 10 })];
  if (mode === 'reduced') second.characterSkills.q = shot({ flatDamage: [0],
    currentHpPct: [50], hpDamagePercentUnit: 'percent', castDelaySec: .25 });
  rows.push(second);
  for (const shooter of [lead, second]) {
    const choice = findCharacterSkillChoice(shooter, [front], rows, 100, settings);
    assert.ok(startCharacterCast(shooter, choice, 100, settings), mode);
  }
  if (mode === 'cancel') second._pendingCharacterCast.statusInterrupt = '기절';
  Object.assign(ally._combatIntent, { focusTargetId: 'front', focusExpiresAtSec: 101 });
  const choice = withSimulationRandom(() => { throw Error('시전 후보 판단이 난수를 소비했다.'); },
    () => findCharacterSkillChoice(ally, [front, other], rows, 100.1, settings));
  assert.equal(choice.targetId, mode === 'sum' ? 'other' : 'front', mode);
  let decision;
  assert.ok(startCharacterCast(ally, choice, 100.1, settings, { emitRunEvent: (kind, row) => {
    if (kind === 'skill_cast') decision = row;
  } }));
  assert.equal(decision.targetOptions.length, 2);
  const prior = decision.targetOptions.find(row => row.who === 'front');
  assert.equal(prior.killable, true);
  assert.equal(prior.priorDamage, ['sum', 'shield'].includes(mode) ? 24 : mode === 'reduced' ? 16 : 12);
  assert.equal(decision.targetOptions.find(row => row.who === 'other').priorDamage, 0);
  assert.equal(ally._pendingCharacterCast.decision.targetOptions, undefined);
  front.hp = 0;
  assert.equal(prior.hp, 20);
}
console.log('PASS 전술 5종의 협공 마무리, 중복 처치 방지, 면역 전환, 시각·시야·사거리·도발과 재현성');
