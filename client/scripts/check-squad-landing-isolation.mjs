import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect } from './lib/run-combat-scenario.mjs';
const { rememberRetreatOrigin } = await import('../src/app/simulation/_lib/retreatDecisionMemoryRuntime.js');
const { commitRetreatCover } = await import('../src/app/simulation/_lib/teamCombatRuntime.js');
const { buildTeamCoordination } = await import('../src/app/simulation/_lib/teamTacticsRuntime.js');
const { runPhaseActorActionPipeline } = await import('../src/app/simulation/_lib/phaseActorActionPipelineRuntime.js');
const { runActorMovementDecisionPhase } = await import('../src/app/simulation/_lib/phaseActorMovementRuntime.js');
const { createFieldResources } = await import('../src/app/simulation/_lib/fieldResourceRuntime.js');
const { applyLootCraftResult } = await import('../src/app/simulation/_lib/lootCraftResultRuntime.js');
const { getRuleset } = await import('../src/utils/rulesets.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');

const survivor = (_id, teamSlot, zoneId = 'a', teamId = 'one') => actor(_id, {
  teamId, teamSlot, zoneId, squadStrategy: 'avoid', hp: 100, maxHp: 100, inventory: [],
  stats: { maxHp: 100, attackPower: 20, defense: 5, attackRange: 2, sightRange: 10, attackSpeed: 1, moveSpeed: 4 },
  _spatial: { x: 4, y: 6, zoneId },
});
function cover(change = () => {}) {
  const flee = survivor('runner', 1), helper = survivor('helper', 2);
  const enemy = survivor('enemy', 1, 'a', 'two');
  enemy.stats.attackPower = 200;
  enemy._combatIntent = { targetId: 'helper', zoneId: 'a', enemyTeamId: 'one' };
  const rows = [flee, helper, enemy];
  change({ helper, enemy, rows });
  const result = withSimulationRandom(() => assert.fail('unexpected random draw'), () =>
    commitRetreatCover(flee, enemy, rows, { nowSec: 100 }));
  return [result.helpers, result.bonus, helper._actionReadyAtSec];
}
assert.deepEqual(cover(), [[], 0, undefined]);
for (const change of [
  ({ enemy }) => { enemy._combatIntent.targetId = 'runner'; },
  ({ enemy }) => { enemy.stats.attackPower = 15; },
  ({ enemy }) => { enemy._actionReadyAtSec = 101; },
  ({ helper }) => { helper.squadStrategy = 'balanced'; },
  ({ rows }) => { const backup = survivor('backup', 3); backup._spatial.x = 15; rows.push(backup); },
]) assert.deepEqual(cover(change), [['helper'], .12, 108], String(change));

const graph = () => ({ a: ['b', 'c', 'd'], b: ['a', 'c', 'd'], c: ['a', 'b'], d: ['a', 'b'] });
function setup() {
  const lead = survivor('lead', 1), wing = survivor('wing', 2), scout = survivor('scout', 3, 'b');
  const ruleset = structuredClone(getRuleset('ER_S11'));
  return { lead, wing, scout, opts: {
    day: 3, phase: 'morning', zoneGraph: graph(), nowSec: 400, actionIntervalSec: 20, ruleset,
    roster: [lead, wing, scout], forbiddenIds: new Set(), travelTime: (_, to) => to === 'c' ? 5 : 3,
    getRotationHold: row => row._growthReadyAtSec > 400
      ? { reason: 'action_wait', readyAtSec: row._growthReadyAtSec } : null,
  } };
}
function hold() {
  const party = setup();
  party.scout._growthReadyAtSec = 411;
  return party;
}
function blocked() {
  const party = setup();
  rememberRetreatOrigin(party.scout, 'past');
  party.opts.roster.push(survivor('enemyA', 1, 'a', 'two'), survivor('enemyB', 2, 'b', 'two'));
  return party;
}
function step({ opts }) {
  const { roster, zoneGraph, ruleset, forbiddenIds, actionIntervalSec, nowSec } = opts;
  const zones = Object.keys(zoneGraph).map(zoneId => ({ zoneId, name: zoneId })), mapObj = { zones };
  const moves = [];
  const { updatedSurvivors } = withSimulationRandom(() => .1, () => runPhaseActorActionPipeline({
    state: { mapObj, zones, zoneGraph, ruleset, publicItems: [], kiosks: [], droneOffers: [],
      craftables: [], itemMetaById: {}, itemNameById: {}, itemKeyById: {},
      nextSpawn: { fieldResources: createFieldResources(mapObj, [], ruleset) },
      nextDay: opts.day, nextPhase: opts.phase, phaseIdxNow: 4, forbiddenIds, actionIntervalSec,
      statusElapsedSec: 0, hyperloopDelaySec: 3, phaseSurvivors: roster, currentActionSec: () => nowSec },
    actions: { atNow: () => ({ day: opts.day, phase: opts.phase, sec: nowSec }),
      emitRunEvent: (kind, payload) => { if (kind === 'move') moves.push(payload); },
      applyLootCraftResult: (who, result, meta, at, zoneId) => applyLootCraftResult(who, result, meta, { at, zoneId }),
      isHyperloopTransit: (from, to) => from !== to },
  }));
  return { moves, rows: updatedSurvivors };
}

// The pair can reach the lone teammate in three seconds. Waiting for the
// lone member to move costs eleven seconds before even starting their trip.
const parked = hold();
const joined = step(parked);
assert.deepEqual(joined.rows.map(row => row.zoneId), ['b', 'b', 'b']);
assert.deepEqual(joined.rows.map(row => row._growthReadyAtSec), [420, 420, 411]);
assert.equal(joined.moves.length, 2);
assert.ok(joined.moves.every(e => e.etaSec === 3 && e.reason === 'team_regroup'));
const pair = hold();
pair.opts.roster.splice(1, 1);
assert.equal(buildTeamCoordination(pair.opts).movementPlans.get('lead').nextStep, 'b');
for (const change of [
  p => { p.scout._growthReadyAtSec = 403; },
  p => { p.wing._growthReadyAtSec = 405; },
  p => { p.opts.roster.push(survivor('enemy', 1, 'b', 'two')); },
  p => { p.opts.zoneGraph.a = ['c']; },
  p => { p.opts.forbiddenIds.add('b'); },
  p => { rememberRetreatOrigin(p.wing, 'b'); },
  p => { p.opts.spawnState = { endgame: { stage: 'approach' } }; },
  p => { p.opts.ruleset.pvp.teamCombatEnabled = false; },
  p => { p.lead.squadStrategy = 'attack'; },
  p => { p.scout.hp = 10; },
  p => { p.scout.hp = 0; },
  p => { p.opts.day = 1; },
  p => { p.opts.isSoloMatch = true; },
]) {
  const p = hold();
  change(p);
  assert.notEqual(buildTeamCoordination(p.opts).regroupDecisions.get('lead')?.targetZoneId, 'b', String(change));
}

// Every occupied stop is contested. A direct clear meeting place beats
// waiting at a hostile stop that the other two cannot safely enter.
const split = blocked(), before = structuredClone(split.opts.roster);
const plan = buildTeamCoordination(split.opts);
assert.deepEqual(before, split.opts.roster);
for (const who of ['lead', 'wing', 'scout']) {
  assert.equal(plan.movementPlans.get(who).nextStep, 'd');
  assert.equal(plan.regroupDecisions.get(who).rallySelection.reason, 'reachable_rendezvous');
}
split.opts.roster.reverse();
assert.deepEqual(plan, buildTeamCoordination(split.opts));
// The actual pipeline charges equal trip times, so 'c' wins the tie.
// An enemy moving there in the same turn must not influence the choice.
const reunion = step(blocked());
assert.deepEqual(reunion.rows.slice(0, 3).map(row => row.zoneId), ['c', 'c', 'c']);
assert.ok(reunion.rows.slice(0, 3).every(row => row._growthReadyAtSec === 420));
assert.equal(reunion.moves.filter(e => e.etaSec === 3 && e.reason === 'team_regroup').length, 3);
for (const change of [
  p => { p.opts.forbiddenIds.add('d'); },
  p => { p.opts.zoneGraph.b = ['c']; },
  p => { p.opts.roster.push(survivor('enemyD', 1, 'd', 'three')); },
  p => { rememberRetreatOrigin(p.scout, 'd'); },
]) {
  const p = blocked();
  change(p);
  assert.equal(buildTeamCoordination(p.opts).movementPlans.get('lead').nextStep, 'c', String(change));
}
for (const change of [
  p => { p.opts.forbiddenIds = new Set(['c', 'd']); },
  p => { p.opts.spawnState = { endgame: { stage: 'approach' } }; },
  p => { p.opts.ruleset.pvp.teamCombatEnabled = false; },
  p => { p.opts.roster.pop(); },
  p => { delete p.scout._retreatExit; },
  p => { p.scout._growthPlan = { openingComplete: false }; },
  p => { p.scout.hp = 15; },
  p => { p.scout.squadStrategy = 'growth'; },
]) {
  const p = blocked();
  change(p);
  assert.ok(!['c', 'd'].includes(buildTeamCoordination(p.opts).regroupDecisions.get('lead')?.targetZoneId), String(change));
}

// A visible basic attacker can close the remaining 0.8 m in one step.
// An ally in the same region must be able to respond within that step.
function escape(change) {
  const { lead, wing, opts } = setup();
  const enemy = survivor('chaser', 1, 'a', 'two');
  lead.hp = 52;
  lead.stats.attackPower = 115;
  rememberRetreatOrigin(lead, 'past');
  wing._spatial.x = 5;
  enemy._spatial.x = 6.8;
  enemy._combatIntent = { zoneId: 'a', targetId: 'lead', enemyTeamId: 'one' };
  enemy.stats.attackPower = 100;
  change(wing, enemy, lead);
  const state = { actor: lead, phaseSurvivors: structuredClone([lead, wing, enemy]),
    zoneGraph: opts.zoneGraph, ruleset: opts.ruleset, forbiddenIds: opts.forbiddenIds,
    craftables: [], publicItems: [], itemKeyById: {}, itemMetaById: {}, itemNameById: {}, kiosks: [],
    mapObj: { zones: Object.keys(opts.zoneGraph).map(zoneId => ({ zoneId })) }, nextDay: 3, nextPhase: 'morning' };
  return withSimulationRandom(() => 0, () => runActorMovementDecisionPhase({
    state, actions: { atNow: () => ({ sec: 400 }) },
  })).fleeInterruptReason;
}
const healing = (releaseAtSec, targetId = 'lead') => ({ targetId, releaseAtSec, zoneId: 'a',
  decision: { supportTarget: true }, def: { type: 'heal_skill', range: 5 } });
for (const change of [
  ally => { ally._spatial.x = 17; },
  ally => { ally._wildlifeHunt = { target: 'chicken' }; },
  ally => { ally._actionReadyAtSec = 401; },
  ally => { ally._basicAttackReadyAtSec = 401; },
  ally => { ally._recentCombatUntil = 400.25; ally._spatial.x = 4; },
  ally => { ally._pendingCharacterCast = healing(400.5); },
  ally => { ally._pendingCharacterCast = { targetId: 'chaser', releaseAtSec: 400.1 }; },
  ally => { ally._pendingCharacterCast = healing(400.1, 'wing'); },
  ally => { ally._pendingCharacterCast = healing(400.1); ally._spatial.x = 17; },
  ally => { ally.activeEffects = [effect('기절', 1)]; },
]) assert.equal(escape(change), 'lethal_contact', String(change));
for (const change of [
  () => {},
  ally => { ally._spatial.x = 4; },
  ally => { ally._recentCombatUntil = 400.25; },
  ally => { ally._pendingCharacterCast = healing(400.1); },
  (ally, enemy, lead) => { ally._spatial.x = 17; lead.stats.sightRange = ally.stats.sightRange = 1; },
  (ally, enemy, lead) => { ally._spatial.x = 17; lead.activeEffects = [effect('보호막', 2, { shieldValue: 90 })]; },
]) assert.notEqual(escape(change), 'lethal_contact', String(change));

console.log('PASS paid survival reunion, contested meeting and available cover after retreat');
