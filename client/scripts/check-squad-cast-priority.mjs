import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

const { actor, effect, skill, runCombatScenario } = await import('./lib/run-combat-scenario.mjs');
const { findCharacterSkillChoice } = await import('../src/app/simulation/_lib/characterCastRuntime.js');
const { castPriority } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');

const settings = { skills: { characterSkills: true } };
const at = x => ({ zoneId: 'zone', x, y: 4 });
const attack = (power, extra) => skill({ flatDamage: [power], castDelaySec: .25, recoveryDelaySec: .25, range: 5, ...extra });
const advance = { includesMovement: true, movementDistance: 1.8, movementMode: 'toward_target' };
const retreat = { ...advance, movementMode: 'away_from_target' };
const splash = { radius: 1.5 };
function scenario(style, modifier, alternative, { hp = 1000, x = 7, gap = 3, extraEnemies = 0, rooted = false } = {}) {
  const hero = actor('hero', { _spatial: at(x), hp, squadStrategy: style,
    activeEffects: rooted ? [effect('속박', 2)] : [],
    characterSkills: { ...(alternative && { q: attack(alternative) }), e: attack(20, modifier) } });
  const foes = Array.from({ length: extraEnemies + 1 }, (_, i) => actor('foe' + i, {
    teamId: 'red', _spatial: at(x + gap + i * .25), _actionReadyAtSec: 140,
  }));
  const roster = [hero, ...foes];
  const choice = findCharacterSkillChoice(hero, foes, roster, 100, settings);
  return { hero, roster, choice };
}

// All attacks have the same .5 s lock. Isolate the style bonus from the
// common target score, including any ordinary movement/area utility.
function bonus({ hero, choice }) {
  const lock = choice.decision.timing.actionLockSec;
  assert.equal(lock, .5);
  const penalty = hero.squadStrategy === 'avoid' ? 14 : 7;
  return castPriority(hero, choice) - choice.decision.targetScore + lock * penalty;
}
let checks = 0;
async function verifyCast(fixture, slot, modifier, count = 0) {
  const { roster, choice } = fixture;
  assert.equal(choice.def.slot, slot);
  const result = await runCombatScenario(roster, { duration: .45, settings });
  const event = result.events.find(row => row.kind === 'skill' && row.who === 'hero');
  assert.equal(event?.slot, slot);
  assert.equal(event.movementMode, modifier?.movementMode || '');
  assert.equal(event.movementDistance > 0, !!modifier?.includesMovement);
  assert.equal(event.splashCount, count);
  if (slot === 'e') assert.equal(event.damage, 20, 'a priority boost must not alter damage');
  checks++;
}

// Select Q just above ordinary E utility but below the matching style bonus.
// Hold every actor and skill constant when switching between strategies.
for (const [favored, modifier, alternative, options] of [
  ['attack', advance, 70, {}],
  ['avoid', retreat, 100, { hp: 500, gap: 1 }],
  ['ambush', splash, 54, { extraEnemies: 1, gap: 1 }],
]) {
  for (const style of ['balanced', 'attack', 'avoid', 'ambush']) {
    const fixture = scenario(style, modifier, alternative, options);
    if (style !== favored) {
      await verifyCast(fixture, 'q');
      continue;
    }
    const { decision } = fixture.choice;
    if (style === 'ambush') {
      const ordinary = scenario('balanced', modifier, 0, options);
      assert.equal(decision.clusterCount, 1);
      assert.equal(decision.targetScore - ordinary.choice.decision.targetScore, 15);
      assert.equal(bonus(fixture), 14);
    } else {
      assert.equal(decision.movementMode, modifier.movementMode);
      assert.ok(decision.movementValue > 0);
      assert.equal(bonus(fixture), style === 'attack' ? 15 : 45);
    }
    await verifyCast(fixture, 'e', modifier, style === 'ambush' ? 1 : 0);
  }
}

// A move flag alone grants nothing at a coincident target or blocked edge.
// Rooted jumps can be planned after expiry but never replace a ready Q now.
for (const [style, modifier, blocked, rooted] of [
  ['attack', advance, { gap: 0 }, { rooted: true }],
  ['avoid', retreat, { hp: 500, x: 0, gap: 1 }, { hp: 500, gap: 1, rooted: true }],
]) {
  const stationary = scenario(style, modifier, 0, blocked);
  assert.ok(!stationary.choice.decision.movementMode);
  assert.equal(bonus(stationary), 0);
  await verifyCast(scenario(style, modifier, 23, blocked), 'q');
  assert.equal(scenario(style, modifier, 0, rooted).choice.atSec, 102);
  await verifyCast(scenario(style, modifier, 23, rooted), 'q');
}
const crowded = scenario('ambush', splash, 0, { gap: 1, extraEnemies: 4 });
assert.equal(crowded.choice.decision.clusterCount, 4);
assert.equal(bonus(crowded), 3 * 14);
assert.equal(bonus(scenario('ambush', splash, 0)), 0);
await verifyCast(scenario('ambush', splash, 54), 'q');
console.log(`PASS squad cast priorities, ${checks} bounded combats, movement legality and area limits`);
