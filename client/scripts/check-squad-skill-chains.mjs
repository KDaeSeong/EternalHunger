import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const { findCharacterSkillChoice, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');

const caster = (characterSkills, extra = {}) => actor('caster', { teamId: 'squad', characterSkills, ...extra });
const ally = (extra = {}) => actor('ally', { teamId: 'squad', ...extra });
const attack = (damage, delay, extra = {}) => skill({ flatDamage: [damage], castDelaySec: delay, ...extra });
const control = (name, delay = .25) => attack(0, delay, { statusEffects: [{ name, target: 'target', durationSec: 2 }] });
const held = (name = '기절', remaining = 1, sourceActorId = 'ally') =>
  actor('held', { activeEffects: [effect(name, remaining, { sourceActorId })] });
const choose = (a, enemies, friends = [ally()]) => withSimulationRandom(() => { throw Error('Unexpected AI random draw'); },
  () => findCharacterSkillChoice(a, enemies, [a, ...enemies, ...friends], 100, {}));
const tests = [];
const check = (name, fn) => tests.push([name, fn]);

check('damage follows a local allied stun or root that lasts through the cast', () => {
  for (const cc of ['기절', '속박']) {
    const a = caster({ q: attack(40, .4) });
    const rows = [actor('first'), held(cc)];
    const before = JSON.stringify([a, ...rows]);
    assert.equal(choose(a, rows).targetId, 'held');
    assert.equal(JSON.stringify([a, ...rows]), before);
  }
});
check('respect cast timing, cooldown, visibility and the original source of the effect', () => {
  const a = caster({ q: attack(40, .5) });
  const enemies = [actor('first'), held()];
  const target = (friend, victim = held()) => choose(a, [enemies[0], victim], [friend]).targetId;
  for (const changes of [{ hp: 0 }, { zoneId: 'b' }, { _combatSpaceId: 'rift' }, { teamId: 'other' }]) {
    assert.equal(target(ally(changes)), 'first');
  }
  assert.equal(target(ally(), held('기절', .5)), 'first');
  assert.equal(target(ally(), held('기절', 2, 'caster')), 'first');
  assert.equal(target(ally(), held('기절', 2, 'other')), 'first');
  const far = held(); far._spatial.x = 95;
  assert.equal(target(ally(), far), 'first');
  a._actionReadyAtSec = 100.51;
  assert.equal(target(ally()), 'first');
  a._actionReadyAtSec = 0;
  a.skillState = { q: { cooldownUntil: 101 } };
  assert.equal(target(ally()), 'first');
});
check('explicit priorities and a kill remain ahead of control follow-up', () => {
  const first = actor('first', { hp: 990 });
  const explicit = caster({ q: attack(40, .1, { targetPriority: 'lowest_hp' }) });
  assert.equal(choose(explicit, [first, held()]).targetId, first._id);
  first.hp = 10;
  assert.equal(choose(caster({ q: attack(40, .1) }), [first, held()]).targetId, first._id);
});
check('a stun covers root until a useful extension, while a root cannot replace a stun', () => {
  const root = caster({ q: control('속박') });
  assert.equal(choose(root, [held('기절', 2)]), null);
  assert.equal(choose(root, [held('기절', 2), actor('other')]).targetId, 'other');
  assert.ok(choose(root, [held('기절', .5)]));
  assert.ok(choose(caster({ q: control('기절') }), [held('속박', 2)]));
  assert.ok(choose(caster({ q: control('기절', 1.5) }), [held('기절', 2)]));
});
check('a committed earlier allied cast reserves control, not damage or a cancelled cast', () => {
  const source = ally({ characterSkills: { q: control('기절', .2) } });
  const target = actor('target');
  const plan = choose(source, [target], []);
  assert.equal(startCharacterCast(source, plan, 100, {}), true);
  const a = caster({ q: control('기절', .3), w: attack(10, .3) });
  assert.equal(choose(a, [target], [source]).def.slot, 'w');
  assert.equal(choose(caster({ q: control('속박', .3) }), [target], [source]), null);
  assert.ok(choose(caster({ q: control('속박', .1) }), [target], [source]));
  source._pendingCharacterCast.statusInterrupt = true;
  assert.equal(choose(a, [target], [source]).def.slot, 'q');
});
check('prefer a cheaper, no-later lethal ordinary hit to spending a single-target ultimate', () => {
  const enemies = [actor('enemy', { hp: 30 })];
  const decide = (q, r) => choose(caster({ q, r }), enemies).def.slot;
  assert.equal(decide(attack(60, .2), attack(300, 1)), 'q');
  assert.equal(decide(attack(60, 2), attack(300, 1)), 'r');
  assert.equal(decide(attack(10, .2), attack(300, 1)), 'r');
  assert.equal(decide(attack(60, .2), attack(300, 1, { useCondition: 'finish' })), 'r');
  assert.equal(decide(attack(60, .2, { type: 'basic_attack_enhance' }), attack(300, 1)), 'r');
  const grouped = [enemies[0], actor('second')];
  assert.equal(choose(caster({ q: attack(60, .2), r: attack(300, 1, { radius: 1 }) }), grouped).def.slot, 'r');
  const shielded = actor('shielded', { hp: 30, activeEffects: [effect('보호막', 4, { shieldValue: 120 })] });
  assert.equal(choose(caster({ q: attack(60, .2), r: attack(300, 1) }), [shielded]).def.slot, 'r');
});
check('use an attack that lands during allied control if a nonlethal ultimate misses the window', () => {
  const a = caster({ q: attack(75, .2), r: attack(150, 1.5) });
  assert.equal(choose(a, [held()]).def.slot, 'q');
  assert.equal(choose(a, [held('속박', 2)]).def.slot, 'r');
  assert.equal(choose(a, [actor('enemy')]).def.slot, 'r');
  const weak = caster({ q: attack(1, .2), r: attack(150, 1.5) });
  assert.equal(choose(weak, [held()]).def.slot, 'r');
});
check('a real ally stun is followed by damage instead of a redundant root', async () => {
  const source = ally({ characterSkills: { q: control('기절', .1) } });
  const striker = caster({ q: control('속박', .2), w: attack(20, .2) }, { _actionReadyAtSec: 100.25 });
  const result = await runCombatScenario([source, actor('enemy', { _actionReadyAtSec: 102 }), striker], { duration: .6 });
  assert.ok(result.events.some(e => e.kind === 'effect' && e.effect === '기절'));
  const cast = result.events.find(e => e.kind === 'skill_cast' && e.who === 'caster');
  assert.equal(cast.slot, 'w');
  assert.ok(result.events.some(e => e.kind === 'damage' && e.who === 'caster' && e.at.sec === 100.45));
  assert.equal(result.survivorMap.get('caster').skillState.q.cooldownUntil ?? 0, 0);
});
check('the production loop pays for only the selected skill and replays the same combat', async () => {
  const run = () => runCombatScenario([caster({ q: attack(60, .2), r: attack(300, 1) }),
    actor('enemy', { hp: 30, maxHp: 30, _basicAttackReadyAtSec: 102 }), ally({ _actionReadyAtSec: 102 })], { duration: .6 });
  const first = await run(), second = await run();
  const cast = first.events.find(e => e.kind === 'skill_cast' && e.who === 'caster');
  assert.equal(cast.slot, 'q');
  assert.ok(first.events.some(e => e.kind === 'damage' && e.who === 'caster' && e.at.sec === 100.2));
  assert.equal(first.survivorMap.get('caster').skillState.r.cooldownUntil ?? 0, 0);
  assert.equal(first.survivorMap.get('caster').skillState.q.cooldownUntil, 110);
  assert.deepEqual(first.events, second.events);
  assert.deepEqual(first.randomState, second.randomState);
});
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ' / ' + error.message.slice(0, 135)); }
}
console.log(JSON.stringify({ checks: tests.length, failed }));
if (failed) process.exitCode = 1;
