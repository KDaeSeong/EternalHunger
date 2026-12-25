import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';

const lib = '../src/app/simulation/_lib/';
const { findCharacterSkillChoice, startCharacterCast } = await import(lib + 'characterCastRuntime.js');
const { activeFocusId } = await import(lib + 'squadFocusRuntime.js');
const settings = { skills: { characterSkills: true } };
const attack = extra => skill({ name: '연계', range: 5, castDelaySec: .2, flatDamage: [30], ...extra });
const unit = (id, teamId, x, extra = {}) => actor(id, {
  teamId, _spatial: { zoneId: 'zone', x, y: 7 }, _actionReadyAtSec: 200,
  stats: { maxHp: 1000, attackPower: 25, defense: 0, attackSpeed: 1, attackRange: 5, sightRange: 12, moveSpeed: 4 },
  ...extra,
});
const intent = () => ({ zoneId: 'zone', combatSpaceId: 'world', enemyTeamId: 'red', targetId: 'marked' });
const fixture = (ready = 100.3, follow = null) => [
  unit('lead', 'blue', 4, { _actionReadyAtSec: 0, _basicAttackReadyAtSec: 102, _combatIntent: intent(), characterSkills: { q: attack() } }),
  unit('marked', 'red', 5),
  unit('low', 'red', 10, { hp: 650 }),
  unit('ally', 'blue', 8, { _actionReadyAtSec: ready, _combatIntent: intent(), characterSkills: { q: follow } }),
];
const play = (rows, duration = .55, extra = {}) => runCombatScenario(rows, {
  duration, settings, engage: false, seed: 'focus-handoff', ...extra,
});
const hits = result => result.events.filter(e => e.kind === 'battle')
  .map(e => [e.a, e.b, e.at.sec, e.damage]);
const marks = result => result.survivorMap.get('ally')._combatIntent;
const basic = await play(fixture());
const direct = await play(fixture(100.3, attack()));
const overlap = await play(fixture(100.1, attack()));
console.log(JSON.stringify({ basic: hits(basic), direct: hits(direct), overlap: hits(overlap) }));
for (const [result, sec] of [[basic, 100.3], [direct, 100.5], [overlap, 100.3]]) {
  const hit = hits(result);
  assert.deepEqual(hit.slice(0, 2).map(row => row.slice(0, 3)), [['lead', 'marked', 100.2], ['ally', 'marked', sec]]);
  assert.ok(hit[0][3] > 0 && hit[1][3] > 0);
}
assert.equal(basic.events.find(e => e.kind === 'team_strike').focusReason, 'focus_fire');
assert.equal(direct.events.find(e => e.kind === 'skill_cast' && e.who === 'ally').focusReason, 'focus_fire');
assert.equal(overlap.events.find(e => e.kind === 'skill_cast' && e.who === 'ally').focusReason, undefined);
const replay = await play(fixture(100.1, attack()));
assert.deepEqual(replay.events, overlap.events);
assert.deepEqual(replay.randomState, overlap.randomState);

const committed = await play(fixture(200), .3);
assert.equal(marks(committed).focusTargetId, 'marked');
assert.equal(marks(committed).focusExpiresAtSec, 103.2);
assert.equal(activeFocusId(committed.survivorMap.get('ally'), 103.2), '');
assert.equal(activeFocusId((await play(fixture(200), .1)).survivorMap.get('ally'), 100.1), '');
for (const change of [
  ([, target]) => { target.activeEffects = [effect('무적', 1)]; },
  ([, target]) => { target.activeEffects = [effect('보호막', 1, { shieldValue: 100 })]; },
  ([, target]) => { target.hp = 20; },
  ([,,, ally]) => { ally._combatIntent.enemyTeamId = 'other'; },
  ([,,, ally]) => { ally._combatSpaceId = 'rift'; },
]) {
  const trial = fixture(200);
  change(trial);
  const result = await play(trial, .3);
  assert.equal(activeFocusId(result.survivorMap.get('ally'), 100.3), '', String(change));
}
const cancelled = await play(fixture(200), .3, { onElapsed(map) { map.get('marked')._spatial.x = 18; } });
assert.ok(cancelled.events.some(e => e.kind === 'skill_cancel'));
assert.equal(activeFocusId(cancelled.survivorMap.get('ally'), 100.3), '');

// 개인 사거리 밖의 대안 타격 및 명시한 목표 우선순위로 동료의 유효한 표식을 빼앗지 않는다.
const fallback = fixture(200);
for (const member of [fallback[0], fallback[3]]) {
  Object.assign(member._combatIntent, { focusTargetId: 'low', focusExpiresAtSec: 101 });
}
const held = await play(fallback, .3);
assert.equal(hits(held)[0][1], 'marked');
assert.equal(marks(held).focusTargetId, 'low');
assert.equal(marks(held).focusExpiresAtSec, 101);
const explicit = await play(fixture(100.3, attack({ targetPriority: 'lowest_hp' })));
assert.equal(hits(explicit)[1][1], 'low');
assert.equal(marks(explicit).focusTargetId, 'marked');

for (const ready of [100.1, 100.3]) {
  const finish = fixture(ready, attack());
  finish[2].hp = 20;
  assert.equal(hits(await play(finish))[1][1], 'low');
  const priority = fixture(ready, attack({ targetPriority: 'lowest_hp' }));
  assert.equal(hits(await play(priority))[1][1], 'low');
}
const immune = await play(fixture(), .4, { onElapsed(map, offset) {
  if (offset >= .3) map.get('marked').activeEffects = [effect('무적', 1)];
} });
assert.equal(hits(immune)[1][1], 'low');
assert.equal(immune.events.find(e => e.kind === 'team_strike').focusReason, 'protected_switch');
const taunt = fixture();
taunt[3].activeEffects = [effect('도발', 1, { sourceActorId: 'low' })];
const forced = await play(taunt);
assert.equal(hits(forced)[1][1], 'low');
assert.equal(marks(forced).focusTargetId, 'marked');

const plan = rows => withSimulationRandom(() => { throw Error('시전 판단은 난수를 소비하지 않는다.'); },
  () => findCharacterSkillChoice(rows[3], rows.slice(1, 3), rows, 100.1, settings));
for (const change of [
  ([a]) => { a._pendingCharacterCast.statusInterrupt = true; },
  ([a]) => { a._pendingCharacterCast.releaseAtSec = 101; },
  ([a]) => { a._combatIntent.enemyTeamId = 'other'; },
  ([a]) => { a._spatial.x = 22; },
  ([, target]) => { target.activeEffects = [effect('무적', 1)]; },
  ([,,, ally]) => { ally.characterSkills.q.range = 2; },
]) {
  const rows = fixture(100.1, attack());
  const lead = rows[0];
  assert.ok(startCharacterCast(lead, findCharacterSkillChoice(lead, rows.slice(1, 3), rows, 100, settings), 100, settings));
  change(rows);
  const before = structuredClone(rows);
  assert.equal(plan(rows).targetId, 'low', String(change));
  assert.deepEqual(rows, before);
}
console.log('PASS 기술 직격 이후 같은 표적 연속 공격, 동시 시전, 명시 조건, 면역, 처치, 도발, 취소와 재현성');
