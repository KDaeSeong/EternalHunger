import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';

const { runPvpActionLoop } = await import('../src/app/simulation/_lib/phasePvpActionLoopRuntime.js');
const { rememberRetreatOrigin } = await import('../src/app/simulation/_lib/retreatDecisionMemoryRuntime.js');
const { runPhaseCombatEncounter } = await import('../src/app/simulation/_lib/phaseCombatEncounterRuntime.js');
const { findCharacterSkillChoice, startCharacterCast } = await import('../src/app/simulation/_lib/characterCastRuntime.js');

const settings = () => ({ skills: { characterSkills: true } });
const point = (x, zoneId = 'a') => ({ zoneId, x, y: 6 });
const fighter = (id, teamId, x, extra) => actor(id, { teamId, zoneId: 'a', hp: 120, maxHp: 120,
  _spatial: point(x), stats: { maxHp: 120, attackPower: 28, attackRange: 2, sightRange: 8, attackSpeed: 1, moveSpeed: 4 },
  _basicAttackReadyAtSec: 105, ...extra });
const graph = { a: ['b'], b: ['a'] };
function scene() {
  const runner = fighter('runner', 'blue', 5, { squadStrategy: 'avoid',
    uniqueResource: { enabled: true, maxValue: 50, startValue: 50 }, uniqueResourceValue: 50,
    characterSkills: { q: skill({ flatDamage: [22], range: 4, resourceCost: 10, castDelaySec: .2, recoveryDelaySec: .25 }) },
    _combatIntent: { zoneId: 'a', enemyTeamId: 'red', targetId: 'one' } });
  const one = fighter('one', 'red', 6);
  const two = fighter('two', 'red', 7);
  const ally = fighter('ally', 'blue', 4, { zoneId: 'b', _spatial: point(4, 'b') });
  const rows = [runner, one, two, ally];
  const state = { updatedSurvivors: rows, phaseSurvivors: rows, phaseDurationSec: .05,
    nextDay: 3, nextPhase: 'night', zoneGraph: graph, forbiddenIds: new Set(), battleSettings: settings(),
    ruleset: { ai: { escapeHpBelow: 0 }, pvp: { criticalFleeHpBelow: 0, teamCombatEnabled: true } } };
  return { runner, one, two, ally, rows, state };
}

// A fraction of a second is enough for one real scheduler decision. Keep
// ordinary attack clocks later so a free attack is immediately observable.
async function run(change = () => {}, roll = .999, afterEvent = () => {}) {
  const s = scene();
  change(s);
  const { state } = s;
  const events = [];
  let offset = 0, frames = 0, promise, live;
  const now = () => 100 + offset;
  withSimulationRandom(() => roll, () => {
    promise = runPvpActionLoop({
      state: { ...state, currentActionSec: now, getPhaseRuntimeOffsetSec: () => offset },
      actions: {
        reserveActionSecond: seconds => { offset = Math.min(state.phaseDurationSec, offset + seconds); },
        advanceWorld: ({ survivorMap }) => { live = survivorMap; },
        publishActionFrame: () => { assert.ok(++frames < 20, 'same-time scheduling loop'); },
        atNow: () => ({ sec: now(), day: state.nextDay, phase: state.nextPhase }),
        emitRunEvent: (kind, event) => {
          events.push({ ...event, kind, sec: now() });
          afterEvent(kind, event, live);
        },
      },
    });
  });
  const { survivorMap, newDeadIds, roundKills } = await promise;
  const byKind = kind => events.filter(e => e.kind === kind);
  return { byKind, runner: survivorMap.get('runner'), one: survivorMap.get('one'), newDeadIds, roundKills };
}

// Once the first member has withdrawn, a survival pair must reassess a
// visible 2v3 before starting a new attack. No free move for the third member.
const withdrawing = (change = () => {}) => run(s => {
  s.rows.push(fighter('partner', 'blue', 5.5), fighter('three', 'red', 7.5));
  s.ally._recentCombatUntil = 108;
  rememberRetreatOrigin(s.ally, 'a');
  change(s);
}, 0);
const pair = await withdrawing();
assert.equal(pair.runner.zoneId, 'b');
assert.equal(pair.byKind('move').length, 1);
assert.equal(pair.byKind('skill_cast').length, 0);
assert.equal(pair.runner.uniqueResourceValue, 50);
for (const change of [
  s => { s.ally._recentCombatUntil = 100; },
  s => { rememberRetreatOrigin(s.ally, 'elsewhere'); },
  s => { s.rows.at(-1)._spatial = point(25); },
  s => { s.runner.squadStrategy = 'balanced'; },
]) {
  const staying = await withdrawing(change);
  assert.equal(staying.runner.zoneId, 'a', String(change));
  assert.equal(staying.byKind('chase').length, 0);
}

// Other formations re-evaluate a lopsided attack only while still at their landing.
const landing = await run(({ runner }) => {
  runner.squadStrategy = 'balanced';
  rememberRetreatOrigin(runner, 'past');
});
assert.deepEqual(landing.byKind('chase').map(e => e.outcome), ['escape_fail']);
assert.equal(landing.byKind('skill_cast').length, 1);
assert.equal(landing.runner.uniqueResourceValue, 40);

const lastLanding = change => run(s => {
  s.ally.hp = 0;
  s.runner.squadStrategy = 'attack';
  rememberRetreatOrigin(s.runner, 'past');
  change?.(s);
}, 0);
const lastExit = await lastLanding();
assert.equal(lastExit.runner.zoneId, 'b');
assert.equal(lastExit.byKind('skill_cast').length, 0);
assert.equal(lastExit.runner.uniqueResourceValue, 50);
for (const change of [
  s => s.state.forbiddenIds.add('b'),
  s => { rememberRetreatOrigin(s.runner, 'b'); },
  s => { s.rows.push(fighter('third', 'red', 6, { zoneId: 'b', _spatial: point(6, 'b') })); },
  s => { s.two._spatial = point(25); },
]) {
  const stand = await lastLanding(change);
  assert.equal(stand.runner.zoneId, 'a');
  assert.equal(stand.byKind('chase').length, 0);
  assert.equal(stand.byKind('skill_cast').length, 1);
}

const failure = await run();
assert.deepEqual(failure.byKind('chase').map(e => e.outcome), ['escape_fail']);
assert.equal(failure.byKind('chase')[0].decisionEvidence.reason, 'team_outnumbered');
assert.deepEqual(failure.byKind('skill_cast').map(e => [e.who, e.sec]), [['runner', 100]]);
assert.equal(failure.byKind('unique_resource').length, 1);
assert.equal(failure.runner.uniqueResourceValue, 40);
assert.equal(failure.runner._actionReadyAtSec, 100.45);
assert.equal(failure.runner.skillState.q.cooldownUntil, 110);
assert.equal(failure.one.hp, 120);
assert.equal(failure.byKind('battle').length, 0);

// The pre-flight choice must not survive an invalidating change during a failed attempt.
const invalid = await run(undefined, .999, (kind, event, map) => {
  if (kind === 'chase' && event.outcome === 'escape_fail') {
    for (const id of ['one', 'two']) map.get(id)._spatial = point(25);
  }
});
assert.equal(invalid.byKind('chase').length, 1);
assert.equal(invalid.byKind('skill_cast').length, 0);
assert.equal(invalid.runner.uniqueResourceValue, 50);

const noExit = await run(({ state }) => state.forbiddenIds.add('b'));
assert.deepEqual(noExit.byKind('retreat').map(e => e.retreatOutcome), ['no_safe_path']);
assert.equal(noExit.byKind('skill_cast').length, 1);
assert.equal(noExit.byKind('move').length, 0);

const blink = await run(({ runner }) => { runner.tacticalSkill = '블링크'; runner._tacNextAbsSec = 0; });
assert.deepEqual(blink.byKind('chase').map(e => e.outcome), ['blink_escape']);
assert.equal(blink.runner.zoneId, 'b');
assert.equal(blink.runner._recentCombatUntil, 108);
assert.ok(blink.runner._tacNextAbsSec > 100);
assert.equal(blink.byKind('skill_cast').length, 0);
assert.equal(blink.runner.uniqueResourceValue, 50);

// Ordinary combat has the same blink cost on the normalized, authoritative actor.
const basicBlink = scene();
basicBlink.runner.tacticalSkill = '블링크';
basicBlink.runner._tacNextAbsSec = 0;
const basicMap = new Map(basicBlink.rows.map(row => [row._id, row]));
const ordinary = runPhaseCombatEncounter({ state: { ...basicBlink.state, actor: basicBlink.runner,
  target: basicBlink.one, survivorMap: basicMap, currentActionSec: () => 100, actionType: 'basic',
  shouldAvoidCombatByPower: member => member === basicBlink.runner ? { reason: 'team_outnumbered' } : null } });
assert.equal(ordinary.skipRemainingTurn, true);
assert.equal(basicMap.get('runner').zoneId, 'b');
assert.equal(basicMap.get('runner')._tacNextAbsSec, blink.runner._tacNextAbsSec);
assert.equal(basicMap.get('runner')._tacLastUsedAt, 100);

const locked = await run(({ one, two }) => { one._actionReadyAtSec = two._actionReadyAtSec = 105; }, 0);
assert.deepEqual(locked.byKind('chase').map(e => e.outcome), ['escape_no_chase']);
assert.equal(locked.one.zoneId, 'a');
assert.equal(locked.one._actionReadyAtSec, 105);
assert.equal(locked.runner.zoneId, 'b');

function chaseSetup({ ally, one, two, state }) {
  one.squadStrategy = two.squadStrategy = 'attack';
  ally.zoneId = 'c'; ally._spatial = point(4, 'c');
  state.ruleset.ai.chaseBaseChance = .95;
  state.ruleset.ai.catchBaseChance = .95;
}
const caught = await run(chaseSetup, 0);
assert.deepEqual(caught.byKind('chase').map(e => e.outcome), ['caught']);
assert.equal(caught.runner.hp, 120 - caught.byKind('chase')[0].preDamage);
assert.equal(caught.runner._recentCombatUntil, 108);
assert.equal(caught.one._recentCombatUntil, 104);
assert.equal(caught.byKind('battle').length, 0);
assert.equal(caught.byKind('skill_cast').length, 0);
assert.equal(caught.runner.uniqueResourceValue, 50);

const fatal = await run(s => { chaseSetup(s); s.runner.hp = 1; }, 0);
assert.deepEqual(fatal.byKind('chase').map(e => e.fatal), [true]);
assert.deepEqual(fatal.newDeadIds, ['runner']);
assert.equal(Object.values(fatal.roundKills).reduce((sum, kills) => sum + kills, 0), 1);
assert.equal(fatal.byKind('battle').length + fatal.byKind('skill_cast').length, 0);

const exceptions = {
  solo: ({ state }) => { state.isSoloMatch = true; },
  disabled: ({ state }) => { state.ruleset.pvp.teamCombatEnabled = false; },
  opening: ({ state }) => { state.nextDay = 1; state.nextPhase = 'morning'; },
  suddenDeath: ({ state }) => { state.nextDay = 6; },
  finalZone: ({ state }) => { state.nextSpawn = { endgame: { stage: 'approach' } }; },
  balanced: ({ runner }) => { runner.squadStrategy = 'balanced'; },
  formerLanding: ({ runner }) => {
    runner.squadStrategy = 'balanced';
    rememberRetreatOrigin(runner, 'past', { to: 'elsewhere' });
  },
  together: ({ ally }) => { ally.zoneId = 'a'; ally._spatial = point(4); },
  last: ({ ally }) => { ally.hp = 0; },
  otherMap: ({ ally }) => { ally.mapId = 'elsewhere'; },
  otherSpace: ({ ally }) => { ally._combatSpaceId = 'dimension_rift:test'; },
  unseen: ({ two }) => { two._spatial = point(25); },
  rooted: ({ runner }) => { runner.activeEffects = [effect('속박', 2)]; },
  finish: ({ runner }) => { runner.characterSkills.q.flatDamage = [500]; },
  retreatSkill: ({ runner }) => {
    Object.assign(runner.characterSkills.q, { includesMovement: true, movementMode: 'away_from_target', movementDistance: 2 });
  },
  powerAdvantage: ({ runner }) => { runner.stats.defense = 1000; },
  support: ({ runner }) => {
    runner.hp = 48;
    runner.characterSkills.q = skill({ type: 'heal_skill', supportTargetScope: 'self', heal: [20], flatDamage: [0] });
  },
};
for (const [name, change] of Object.entries(exceptions)) {
  const result = await run(change);
  assert.equal(result.byKind('chase').length, 0, name);
  assert.equal(result.byKind('skill_cast').length, 1, name);
}
for (const change of [
  ({ runner }) => { runner.activeEffects = [effect('침묵', 2)]; },
  ({ runner }) => { runner._actionReadyAtSec = 101; },
  ({ runner }) => { runner._recentCombatUntil = 101; },
]) {
  const result = await run(change);
  assert.equal(result.byKind('chase').length + result.byKind('skill_cast').length, 0);
}

const released = await run(({ runner, one, two, rows, state }) => {
  const choice = findCharacterSkillChoice(runner, [one, two], rows, 99.8, state.battleSettings);
  assert.ok(startCharacterCast(runner, choice, 99.8, state.battleSettings));
});
assert.equal(released.byKind('chase').length, 0);
assert.equal(released.byKind('skill').length, 1);
assert.equal(released.runner.uniqueResourceValue, 40);

// Direct same-instant replay of a rejected roll. Neither combatant gets an
// item, a new attack, or a second attempt before the original action resumes.
const s = scene();
const attempt = { ...s.state, actor: s.runner, target: s.one, actionType: 'cast_retreat',
  preparedSkill: findCharacterSkillChoice(s.runner, [s.one, s.two], s.rows, 100, s.state.battleSettings),
  currentActionSec: () => 100, survivorMap: new Map(s.rows.map(row => [row._id, row])),
  retreatDecisions: new Map(), shouldAvoidCombatByPower: () => ({ reason: 'team_outnumbered' }) };
let rolls = 0;
const actions = { tryUseConsumable: () => assert.fail('pre-consumption'),
  emitRunEvent: kind => { assert.equal(kind, 'chase'); rolls++; } };
withSimulationRandom(() => .999, () => {
  for (let i = 0; i < 2; i++) runPhaseCombatEncounter({ state: attempt, actions });
});
assert.equal(rolls, 1);
assert.equal(s.one._combatIntent, undefined);
assert.equal(attempt.retreatDecisions.size, 1);
assert.equal(attempt.retreatDecisions.get('runner').attempted, true);
assert.equal(s.runner.uniqueResourceValue, 50);
console.log('Squad pre-cast escape checks passed.');
