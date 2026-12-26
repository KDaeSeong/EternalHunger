import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, skill } from './lib/run-combat-scenario.mjs';
const { findCharacterSkillChoice, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const { getCombatIntentOpponents } = await import('../src/app/simulation/_lib/combatTimingRuntime.js');
const { rememberRetreatOrigin } = await import('../src/app/simulation/_lib/retreatDecisionMemoryRuntime.js');

function unit(id, teamId, x, y = 8) {
  return actor(id, { teamId, _spatial: { zoneId: 'zone', x, y }, hp: 100, maxHp: 100,
    stats: { maxHp: 100, attackPower: 20, defense: 0, attackSpeed: 1, attackRange: 1.5, sightRange: 10, moveSpeed: 4 },
    _combatIntent: { zoneId: 'zone', enemyTeamId: teamId === 'blue' ? 'red' : 'blue' } });
}

function scene() {
  const runner = unit('runner', 'blue', 5);
  runner.squadStrategy = 'avoid';
  rememberRetreatOrigin(runner, 'origin');
  const dash = skill({ range: 3, flatDamage: [7], includesMovement: true,
    movementMode: 'toward_target', movementDistance: 1.2, castDelaySec: .2 });
  runner.characterSkills = { e: dash };
  const target = unit('target', 'red', 7.5);
  const rival = unit('rival', 'red', 8.25);
  rival.characterSkills = { w: skill({ range: 2.3 }) };
  const ally = unit('ally', 'blue', 3);
  return { runner, dash, target, rival, ally, settings: { guardRetreatLanding: true } };
}

function choose({ runner, target, rival, ally, extra, settings }) {
  // The scheduler supplies visible opponents and the full roster separately.
  const roster = [runner, target, rival, ...(extra ? [extra] : []), ...(ally ? [ally] : [])];
  return findCharacterSkillChoice(runner, getCombatIntentOpponents(runner, roster, 100), roster, 100, settings);
}

// The two opponents would both be inside the runner's one-step reach
// at the landing point, closer than the nearest available teammate.
const exposed = scene();
const before = structuredClone(exposed);
assert.equal(choose(exposed), null);
assert.deepEqual(exposed, before);
const basic = scene();
basic.rival.stats.attackRange = 2.1;
delete basic.rival.characterSkills;
assert.equal(choose(basic), null);
const alternative = scene();
alternative.extra = unit('other', 'red', 5, 10.5);
assert.equal(choose(alternative)?.targetId, 'other');
const stationary = scene();
stationary.runner.characterSkills.q = skill({ range: 3 });
assert.equal(choose(stationary)?.def.slot, 'q');

for (const change of [
  s => { s.settings.guardRetreatLanding = false; },
  s => { s.settings.teamCombatEnabled = false; },
  s => { s.runner.squadStrategy = 'attack'; },
  s => { delete s.runner._retreatExit; },
  s => { s.runner._retreatExit.zoneId = 'old'; },
  s => { s.ally = null; },
  s => { s.dash.movementMode = 'away_from_target'; },
  s => { s.dash.maxTargetHpPct = 1; },
  s => { s.dash.useCondition = 'harass'; },
  s => { s.dash.targetPriority = 'lowest_hp'; },
  s => { s.dash.statusEffects = [{ name: '기절', durationSec: .5 }]; },
  s => { s.target.hp = 1; },
  s => { s.ally._spatial.x = 6.5; },
  s => { s.rival._spatial.x = 9; },
  s => { s.rival.hp = 0; },
  s => { s.rival._combatSpaceId = 'dimension_rift:other'; },
]) {
  const s = scene();
  change(s);
  assert.equal(choose(s)?.targetId, 'target', String(change));
}
const waiting = scene();
waiting.ally._spatial.x = 6.5;
waiting.ally._actionReadyAtSec = 101;
assert.equal(choose(waiting), null);
const shared = scene();
shared.runner.stats.sightRange = 3;
assert.equal(choose(shared), null, 'ally vision reveals the second attacker');
const unseen = scene();
// In dash range but outside both sight radii. Keep the unseen enemy in the
// full roster so the withdrawal review still encounters the guarded object.
unseen.dash.range = 4;
unseen.runner.stats.sightRange = unseen.ally.stats.sightRange = 3;
Object.defineProperty(unseen.rival, 'characterSkills', { get() { throw new Error('unseen loadout'); } });
const roster = [unseen.runner, unseen.target, unseen.rival, unseen.ally];
assert.deepEqual(getCombatIntentOpponents(unseen.runner, roster, 100).map(row => row._id), ['target']);
assert.equal(choose(unseen)?.targetId, 'target');
// The original target is covered in the first encounter, but no ally can
// answer the other attacker. In the second encounter a mark remains after
// the supporter's cast has resolved, with both enemies still beside the runner.
const point = (x, y) => ({ zoneId: 'zone', x, y });
const factory = scene();
factory.runner._spatial = point(19.065774, 17.16435);
factory.target._spatial = point(19.75403, 14.814717);
factory.rival._spatial = point(18.072925, 14.29941);
factory.ally._spatial = point(21.146208, 17.605196);
factory.ally.stats.attackRange = 3.8;
Object.assign(factory.runner.stats, { attackRange: 1.8, moveSpeed: 3.5 });
const forest = scene();
forest.runner._spatial = point(7.689006, 4.892485);
forest.target._spatial = point(7.983798, 6.56428);
forest.rival._spatial = point(8.943331, 6.060957);
forest.ally._spatial = point(6.565438, 5.823838);
forest.ally._actionReadyAtSec = 100.1;
forest.rival._actionReadyAtSec = 100.1;
forest.runner._combatIntent.focusTargetId = 'target';
Object.assign(forest.runner.stats, { attackRange: 1.8, moveSpeed: 2.8 });
for (const sample of [factory, forest]) {
  assert.equal(choose({ ...sample, settings: { guardRetreatLanding: false } })?.targetId, 'target');
  assert.equal(choose(sample), null);
  sample.runner.characterSkills.q = skill({ range: 3 });
  assert.equal(choose(sample)?.targetId, 'target');
  assert.equal(choose(sample)?.def.slot, 'q');
}

// Position alone must suffice even if that enemy's next action is unknown.
const privateRival = scene();
for (const key of ['characterSkills', 'skillState', 'equipped', 'inventory', '_actionReadyAtSec',
  '_basicAttackReadyAtSec', '_recentCombatUntil', '_combatIntent', '_pendingCharacterCast', '_spatialMotion']) {
  Object.defineProperty(privateRival.rival, key, { get() { throw new Error('private field ' + key); } });
}
assert.equal(choose(privateRival), null);

for (const change of [
  s => { s.runner._combatIntent.focusTargetId = 'target'; },
  s => { s.rival._recentCombatUntil = 101; },
  s => { s.rival.skillState = { w: { cooldownUntil: 101 } }; },
  s => { s.rival.stats.attackRange = 4; },
]) {
  const s = scene();
  change(s);
  assert.equal(choose(s), null, String(change));
}
const cover = scene();
cover.ally._spatial.x = 9.5;
assert.equal(choose(cover)?.targetId, 'target');
cover.ally._basicAttackReadyAtSec = 101;
assert.equal(choose(cover), null);

const combo = scene();
combo.ally.characterSkills = { q: skill({ range: 5, castDelaySec: .15 }) };
const incoming = findCharacterSkillChoice(combo.ally, [combo.target],
  [combo.runner, combo.ally, combo.target, combo.rival], 100, combo.settings);
startCharacterCast(combo.ally, incoming, 100, combo.settings);
assert.ok(combo.ally._pendingCharacterCast);
assert.equal(choose(combo)?.targetId, 'target');
combo.ally._pendingCharacterCast.statusInterrupt = true;
assert.equal(choose(combo), null);
console.log('Squad withdrawal dash checks passed');
