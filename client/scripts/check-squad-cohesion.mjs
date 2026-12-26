import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

const { runPhaseActorActionPipeline } = await import('../src/app/simulation/_lib/phaseActorActionPipelineRuntime.js');
const { resolvePvpAvoidanceMove } = await import('../src/app/simulation/_lib/phasePvpAvoidanceRuntime.js');
const { createPhaseCombatFleeRuntime } = await import('../src/app/simulation/_lib/phaseCombatFleeRuntime.js');
const { pickTeamRetreatRoute, buildTeamCoordination } = await import('../src/app/simulation/_lib/teamTacticsRuntime.js');
const { rememberRetreatOrigin } = await import('../src/app/simulation/_lib/retreatDecisionMemoryRuntime.js');
const { describeTeamRegroupDecision } = await import('../src/app/simulation/_lib/teamRegroupRuntime.js');
const { createFieldResources } = await import('../src/app/simulation/_lib/fieldResourceRuntime.js');
const { applyLootCraftResult } = await import('../src/app/simulation/_lib/lootCraftResultRuntime.js');
const { buildCraftableItems, buildItemMetaById, buildItemNameById, buildItemKeyById } =
  await import('../src/app/simulation/_lib/itemOptionsRuntime.js');
const { getRuleset } = await import('../src/utils/rulesets.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');

const actor = (_id, teamSlot, extra = {}) => ({ _id, name: _id, teamSlot, teamId: 't', zoneId: 'a',
  hp: 100, maxHp: 100, inventory: [], simCredits: 100, stats: { attackPower: 20, defense: 10 },
  ...extra });
const graph = { a: ['b', 'c'], b: ['a', 'd'], c: ['a', 'd'], d: ['b', 'c'] };

function world(publicItems = [], zoneGraph = graph) {
  const ruleset = structuredClone(getRuleset('ER_S11'));
  const zones = Object.keys(zoneGraph).map(zoneId => ({ zoneId, name: zoneId }));
  const mapObj = { zones };
  return { mapObj, zones, zoneGraph, ruleset, publicItems, kiosks: [], droneOffers: [],
    craftables: buildCraftableItems(publicItems), itemMetaById: buildItemMetaById(publicItems),
    itemNameById: buildItemNameById(publicItems), itemKeyById: buildItemKeyById(publicItems),
    nextSpawn: { fieldResources: createFieldResources(mapObj, publicItems, ruleset) },
    nextDay: 3, nextPhase: 'morning', phaseIdxNow: 4, forbiddenIds: new Set(),
    actionIntervalSec: 20, statusElapsedSec: 0, hyperloopDelaySec: 3 };
}

function tick(state, phaseSurvivors, sec = 400, draw = 0.1) {
  const events = [];
  const { updatedSurvivors: rows } = withSimulationRandom(() => draw, () => runPhaseActorActionPipeline({
    state: { ...state, phaseSurvivors, currentActionSec: () => sec },
    actions: { atNow: () => ({ day: state.nextDay, phase: state.nextPhase, sec }),
      emitRunEvent: (kind, payload) => events.push({ kind, ...payload }),
      applyLootCraftResult: (who, result, meta, at, zoneId) => applyLootCraftResult(who, result, meta, { at, zoneId }),
      isHyperloopTransit: (from, to) => from !== to },
  }));
  return { events, rows, byId: Object.fromEntries(rows.map(row => [row._id, row])) };
}

let checks = 0;
function check(name, run) {
  try { run(); checks++; } catch (error) { error.message = name + ' · ' + error.message; throw error; }
}

for (const style of ['balanced', 'attack', 'growth', 'ambush', 'avoid']) {
  for (const reverse of [false, true]) check('shared roaming after reunion', () => {
    const state = world();
    const team = [actor('lead', 1), actor('wing', 2), actor('last', 3, { zoneId: 'b' })];
    for (const member of team) member.squadStrategy = style;
    const join = tick(state, reverse ? team.reverse() : team);
    assert.equal(join.byId.last._teamRegroup.status, 'arrived');
    assert.deepEqual(join.rows.map(row => row.zoneId), ['a', 'a', 'a']);
    assert.equal(join.byId.last._growthReadyAtSec, 420);
    const early = tick(state, join.rows, 419);
    assert.ok(!early.events.some(event => event.kind === 'move'));
    // Different personal goals must not be resurrected when the squad has no world objective.
    for (const row of early.rows) Object.assign(row, { aiTargetZoneId: row.teamSlot === 2 ? 'c' : 'b', aiTargetTTL: 3 });
    const roam = tick(state, early.rows, 420);
    assert.deepEqual(roam.rows.map(row => row.zoneId), ['b', 'b', 'b']);
    assert.ok(roam.rows.every(row => row._growthReadyAtSec === 440 && row._actionReadyAtSec === 423));
    assert.equal(roam.events.filter(event => event.kind === 'move' && event.etaSec === 3).length, 3);
    assert.ok(roam.rows.every(row => !row.aiTargetTTL));
  });
}
check('a voluntary pause does not surrender the next roaming decision', () => {
  const state = world();
  const waiting = tick(state, [actor('lead', 1), actor('wing', 2)], 400, .99);
  assert.deepEqual(waiting.rows.map(row => row.zoneId), ['a', 'a']);
  const travel = tick(state, waiting.rows, 420, .1);
  assert.deepEqual(travel.rows.map(row => row.zoneId), ['b', 'b']);
});
check('blocked return or hostile street cannot split roaming', () => {
  const state = world();
  const team = [actor('lead', 1), actor('wing', 2, { _retreatAvoidZoneId: 'b', _retreatAvoidDecisions: 1 })];
  const blocked = tick(state, [...structuredClone(team), actor('enemy', 1, { teamId: 'e', zoneId: 'c',
    stats: { attackPower: 1000 }, _growthReadyAtSec: 500 })]);
  assert.equal(blocked.byId.lead.zoneId, 'a');
  assert.equal(blocked.byId.wing.zoneId, 'a');
  assert.equal(blocked.byId.wing._retreatAvoidDecisions, 0);
  const alternate = tick(world(), team);
  assert.deepEqual(alternate.rows.map(row => row.zoneId), ['c', 'c']);
});
check('do not leave an uncontested joint landing with a combat lock still active', () => {
  const party = () => {
    const lead = actor('lead', 1);
    const wing = actor('wing', 2, { _recentCombatUntil: 404.25, _recentCombatReason: 'escape' });
    for (const member of [lead, wing]) rememberRetreatOrigin(member, 'past');
    return [lead, wing];
  };
  const held = tick(world(), party());
  for (const row of held.rows) {
    assert.equal(row.zoneId, 'a');
    assert.equal(row._growthReadyAtSec, undefined);
    assert.equal(row._teamRegroup.status, 'rotation_wait');
    assert.equal(row._teamRegroup.waitingFor[0].reason, 'retreat_recovery');
    assert.equal(row._teamRegroup.waitingFor[0].readyAtSec, 404.25);
    assert.match(describeTeamRegroupDecision(row._teamRegroup), /후퇴 후 전투 재개/);
  }
  assert.ok(!held.events.some(e => e.kind === 'action_cycle'));
  const released = tick(world(), held.rows, 404.25);
  assert.deepEqual(released.rows.map(row => row.zoneId), ['b', 'b']);
  for (const change of [
    ([lead]) => { rememberRetreatOrigin(lead, 'different'); },
    ([, wing]) => { wing._recentCombatReason = 'revive'; },
    ([, wing]) => { wing._recentCombatUntil = 401; },
    (team, state) => { state.ruleset.pvp.teamCombatEnabled = false; },
    (team, state) => { state.nextSpawn.endgame = { stage: 'approach', zoneIds: ['b'], finalZoneId: 'b', singleZoneAtSec: 415 }; },
    (team, state) => { state.forbiddenIds.add('a'); },
    team => { team.push(actor('enemy', 1, { teamId: 'red', stats: { attackPower: 2000 } })); },
  ]) {
    const state = world(), team = party();
    change(team, state);
    const step = tick(state, team);
    assert.ok(step.rows.every(row => row._teamRegroup?.status !== 'rotation_wait'), String(change));
    assert.ok(step.events.some(e => e.kind === 'action_cycle'), String(change));
  }
});

check('a declined chase cannot resume as team exploration while a teammate is unable to fight', () => {
  const team = [actor('lead', 1), actor('wing', 2, { _recentCombatUntil: 453.733333, _recentCombatReason: 'lost_track',
    _recentCombatWith: 'old', aiTargetZoneId: 'b', aiTargetTTL: 1, aiTargetReason: 'lost_track' })];
  const held = tick(world(), team, 450);
  assert.ok(!held.events.some(e => e.kind === 'action_cycle'));
  assert.equal(held.byId.lead._teamRegroup.waitingFor[0].reason, 'lost_track');
  assert.match(describeTeamRegroupDecision(held.byId.lead._teamRegroup), /추격 중단 후 재정비/);
  assert.equal(held.byId.wing.aiTargetTTL, 1);
  const next = tick(world(), structuredClone(held.rows), 453);
  assert.deepEqual(next.rows.map(row => row.zoneId), ['b', 'b']);
  const clash = tick(world(), [...held.rows, actor('enemy', 1, { teamId: 'other' })], 451);
  assert.ok(clash.events.some(e => e.kind === 'action_cycle' && e.who === 'lead'));
});

check('contact does not strand a member with twelve seconds remaining', () => {
  const state = world();
  const enemy = actor('enemy', 1, { teamId: 'enemy', _growthReadyAtSec: 500 });
  const party = [actor('lead', 1), actor('wing', 2), actor('last', 3, { _growthReadyAtSec: 410 })];
  const turn = tick(state, [...party, enemy], 398);
  assert.equal(turn.byId.last._growthReadyAtSec, 410);
  assert.ok(turn.rows.every(row => row.zoneId === 'a'));
  assert.ok(turn.events.some(row => row.kind === 'action_cycle' && row.who === 'wing'));
  const escape = tick(world(), [actor('lead', 1), actor('last', 2, { _growthReadyAtSec: 410 }),
    { ...enemy, stats: { attackPower: 1000 } }], 398);
  assert.equal(escape.byId.lead.zoneId, 'b');
  assert.ok(escape.events.some(row => row.kind === 'move' && row.reason.startsWith('flee:')));
});
check('solo actors retain their individual movement', () => {
  const state = { ...world(), isSoloMatch: true };
  const run = tick(state, [actor('lead', 1, { aiTargetZoneId: 'b', aiTargetTTL: 2 }),
    actor('wing', 2, { aiTargetZoneId: 'c', aiTargetTTL: 2 })]);
  assert.deepEqual(run.rows.map(row => row.zoneId), ['b', 'c']);
});
const ration = { _id: 'ration', name: '회복식', category: 'consumable', type: 'food', tier: 1,
  spawnZones: ['c'], consumeEffect: { version: 1, heal: 45 } };
check('an escort does not start a new twenty-second clock one second before departure', () => {
  const state = world([ration]);
  const waiting = tick(state, [actor('lead', 1), actor('injured', 2, { hp: 15, _growthReadyAtSec: 401 })]);
  assert.ok(!waiting.events.some(e => e.kind === 'action_cycle'));
  const run = tick(state, waiting.rows, 401);
  assert.deepEqual(run.rows.map(row => row.zoneId), ['c', 'c']);
  assert.ok(run.rows.every(row => row._growthReadyAtSec === 421));
});
for (const reverse of [false, true]) check('the escort follows a real healing supply without granting free HP', () => {
  const state = world([ration]);
  const party = [actor('lead', 1, { aiTargetZoneId: 'b', aiTargetTTL: 2 }), actor('injured', 2, { hp: 15 })];
  const run = tick(state, reverse ? party.reverse() : party);
  assert.deepEqual(run.rows.map(row => row.zoneId), ['c', 'c']);
  assert.equal(run.byId.injured.hp, 15);
  assert.ok(run.events.some(e => e.kind === 'move' && e.reason === 'recovery_supply' && e.who === 'injured'));
  assert.ok(run.events.some(e => e.kind === 'move' && e.reason === 'team_rotate' && e.who === 'lead'));
  assert.equal(run.byId.lead._growthReadyAtSec, 420);
  assert.equal(run.byId.lead._actionReadyAtSec, 403);
  const stock = state.nextSpawn.fieldResources.byZone.c.ration;
  assert.equal(stock.taken, 1, 'Only the injured member needs a ration.');
  assert.equal(run.byId.lead.inventory.some(row => row.itemId === 'ration'), false);
  assert.ok(run.byId.injured.inventory.some(row => row.itemId === 'ration' && row.qty === 1));
  assert.equal(stock.initial - stock.remaining, stock.taken);
});

// The leader has already finished its own headgear. A companion still needs
// a finite material at c. Keep unrelated pickups and other teams independent.
function fieldEscort({ reverse, twoRecipes, outsiders, lastUnit }) {
  const hat = { _id: 'base-hat', itemKey: 'base-hat', name: '기본 모자', type: '방어구', category: 'equipment',
    equipSlot: 'head', tier: 4, stats: { defense: 10 } };
  const leaf = { _id: 'leaf', name: '들풀', category: 'material', type: '재료', tier: 1, spawnZones: ['c', 'b'] };
  const spare = { ...leaf, _id: 'spare', name: '천', spawnZones: ['c'] };
  const upgraded = { ...hat, _id: 'leaf-hat', itemKey: 'leaf-hat', name: '들풀 투구', tier: 5, stats: { defense: 20 },
    recipe: { ingredients: [{ itemId: hat._id, qty: 1 }, { itemId: leaf._id, qty: 1 }], resultQty: 1, creditsCost: 3 } };
  const state = world([hat, leaf, spare, upgraded], { a: ['c'], b: [], c: [] });
  const member = (id, slot, gear, extra = {}) => actor(id, slot, {
    inventory: [{ ...structuredClone(gear), itemId: gear._id, qty: 1 }], equipped: { head: gear._id },
    routePlanTargetItemIds: [hat._id], goalLoadouts: { legend: { headKey: upgraded.itemKey } }, ...extra,
  });
  const rows = [member('lead', 1, upgraded), member('crafter', 2, hat)];
  if (twoRecipes) rows.push(member('second', 3, hat));
  if (outsiders) rows.push(member('other', 1, upgraded, { zoneId: 'c', teamId: 'other' }),
    member('far', 1, upgraded, { zoneId: 'b', teamId: 'far' }));
  const stock = state.nextSpawn.fieldResources.byZone;
  if (lastUnit) stock.c.leaf.initial = stock.c.leaf.remaining = 1;
  const run = tick(state, reverse ? rows.reverse() : rows, 400, 0);
  const gains = id => run.events.filter(e => e.kind === 'field_resource' && e.itemId === id).map(e => e.who).sort();
  assert.equal(run.byId.lead.zoneId, 'c');
  assert.deepEqual(gains('spare'), ['lead']);
  assert.equal(run.byId.lead.simCredits, 100);
  for (const who of twoRecipes ? ['crafter', 'second'] : ['crafter']) {
    assert.equal(run.byId[who].equipped.head, upgraded._id);
    assert.equal(run.byId[who].simCredits, 97);
    assert.ok(!run.byId[who].inventory.some(row => row.itemId === leaf._id));
  }
  const expected = ['crafter', ...(twoRecipes ? ['second'] : []), ...(outsiders ? ['far', 'other'] : [])];
  assert.deepEqual(gains('leaf'), expected.sort());
  assert.equal(stock.b.leaf.taken, Number(!!outsiders));
  assert.equal(stock.c.leaf.taken, 1 + Number(!!twoRecipes) + Number(!!outsiders));
  assert.equal(stock.c.leaf.remaining, stock.c.leaf.initial - stock.c.leaf.taken);
}
for (const reverse of [false, true]) {
  check('last unit reaches the actual crafter in either actor order', () => fieldEscort({ reverse, lastUnit: true }));
  check('two recipes can both draw from the same item', () => fieldEscort({ reverse, twoRecipes: true }));
  check('other teams and other regions retain ordinary pickups', () => fieldEscort({ reverse, outsiders: true }));
}

function survival(extra = {}) {
  const avoid = { squadStrategy: 'avoid' };
  const first = actor('first', 1, avoid);
  const second = actor('second', 2, { ...avoid, _retreatAvoidZoneId: 'b', _retreatAvoidDecisions: 1 });
  const third = actor('third', 3, avoid);
  const enemy = actor('enemy', 1, { teamId: 'e', stats: { attackPower: 1000 } });
  const roster = [first, second, third, enemy];
  const events = [];
  const state = { ruleset: world().ruleset, zoneGraph: graph, currentActionSec: () => 400,
    estimatePower: row => row.stats.attackPower, survivorMap: new Map(roster.map(row => [row._id, row])),
    forbiddenIds: new Set(), newDeadIds: [], totalZonesCount: 4, ...extra };
  const actions = { atNow: () => ({ sec: 400 }), emitRunEvent: (kind, payload) => events.push({ kind, ...payload }) };
  const evade = member => resolvePvpAvoidanceMove({ state: { ...state, actor: member, opponent: enemy }, actions });
  const combat = createPhaseCombatFleeRuntime({ state, actions });
  return { first, second, third, enemy, roster, state, actions, events, evade, combat };
}

check('three independent field retreats share one legal edge at full cost', () => {
  const { roster, enemy } = survival();
  enemy._growthReadyAtSec = 500;
  const run = tick(world(), roster);
  assert.deepEqual(run.rows.slice(0, 3).map(row => row.zoneId), ['c', 'c', 'c']);
  assert.ok(run.rows.slice(0, 3).every(row => row._growthReadyAtSec === 420 && row._actionReadyAtSec === 403));
  assert.equal(run.events.filter(row => row.kind === 'move' && row.retreatOutcome === 'moved').length, 3);
});
check('pre-contact withdrawal has no free passenger and the actual followers use the same exit', () => {
  const { first, second, third, events, evade } = survival();
  assert.equal(evade(first).toZoneId, 'c');
  assert.equal(second.zoneId, 'a');
  assert.equal(third.zoneId, 'a');
  assert.equal(events.filter(row => row.kind === 'move').length, 1);
  assert.equal(evade(third).toZoneId, 'c');
  assert.equal(evade(second).toZoneId, 'c');
  assert.ok([first, second, third].every(row => row._retreatAvoidZoneId === 'a'));
});
check('a cleared origin does not call the survivor back across the exit', () => {
  const { first, second, third, enemy, evade, roster, state } = survival();
  assert.equal(evade(first).toZoneId, 'c');
  enemy.hp = 0;
  second._growthReadyAtSec = 410;
  const plans = buildTeamCoordination({ ...state, day: 3, roster });
  assert.equal(plans.regroupDecisions.get('third').rallySelection.reason, 'retreat_rendezvous');
  const join = tick(world(), [first, second, third], 404);
  assert.equal(join.byId.first.zoneId, 'c');
  assert.equal(join.byId.second.zoneId, 'a');
  assert.equal(join.byId.second._growthReadyAtSec, 410);
  assert.equal(join.byId.third.zoneId, 'c');
  assert.equal(join.byId.third._growthReadyAtSec, 424);
  const together = tick(world(), join.rows, 410);
  assert.ok(together.rows.every(row => row.zoneId === 'c'));
  assert.equal(together.byId.second._growthReadyAtSec, 430);
});
check('in-combat escape chooses the same first step only after a successful escape roll', () => {
  const { first, second, enemy, combat, events } = survival();
  const run = withSimulationRandom(() => 0, () => combat.resolveFleeSequence(first, enemy, { disengaging: true }));
  assert.equal(run.dest, 'c');
  assert.equal(second.zoneId, 'a');
  assert.ok(events.some(e => e.kind === 'chase' && e.outcome === 'escape_no_chase'));
  const failed = survival();
  const noEscape = withSimulationRandom(() => .99, () => failed.combat.resolveFleeSequence(failed.first, failed.enemy));
  assert.equal(noEscape.escaped, false);
  assert.ok(failed.roster.every(row => row.zoneId === 'a'));
  assert.equal(failed.first._retreatAvoidZoneId, '');
  assert.equal(failed.first._retreatAvoidDecisions, 0);
});
check('a combat winner may escape danger but does not walk away from allies voluntarily', () => {
  const { first, second, third, enemy, combat } = survival();
  assert.ok(combat.pickSparseSafeNeighbor('a', first, { postCombat: true }) !== 'a');
  enemy.hp = 0;
  assert.equal(combat.pickSparseSafeNeighbor('a', first, { postCombat: true }), 'a');
  second.hp = third.hp = 0;
  assert.equal(combat.pickSparseSafeNeighbor('a', first, { postCombat: true }), 'b');
});
check('survival pursuit must not leave a nearby ally without support', () => {
  const { first, enemy, combat, events } = survival();
  const run = withSimulationRandom(() => 0, () => combat.resolveFleeSequence(enemy, first, { forceAttempt: true }));
  assert.equal(run.dest, 'b');
  assert.equal(first.zoneId, 'a');
  assert.equal(events.find(e => e.kind === 'chase').pursuitHold, 'stay_with_team');
});
for (const change of [
  ({ state }) => { state.isSoloMatch = true; },
  ({ state }) => { state.ruleset.pvp.teamCombatEnabled = false; },
  ({ second }) => { second.hp = 0; },
  ({ second }) => { second.mapId = 'other'; },
  ({ second }) => { second._combatSpaceId = 'dimension_rift:test'; },
  ({ second }) => { second.squadStrategy = 'balanced'; },
  ({ first }) => { first.squadStrategy = 'balanced'; },
  ({ state }) => { state.forbiddenIds.add('c'); },
  ({ state }) => { state.newDeadIds.push('second'); },
]) check('unavailable allies, disabled squads or unsafe exits cannot redirect a withdrawal', () => {
  const p = survival();
  change(p);
  assert.equal(p.evade(p.first).toZoneId, 'b');
});
check('an occupied shortcut to an ally is worse than an adjacent clear street', () => {
  const { first, second, third, enemy, state } = survival();
  second.zoneId = 'd';
  third.hp = 0;
  const opponent = actor('opponent', 1, { teamId: 'e', zoneId: 'b' });
  const routes = { a: ['b', 'c'], b: ['d'], c: [], d: [] };
  const pick = pickTeamRetreatRoute(first, [first, second, third, enemy, opponent], routes,
    new Set(), { estimatePower: state.estimatePower, maxDepth: 3 });
  assert.equal(pick.nextStep, 'c');
});
console.log(JSON.stringify({ checks, pass: true, scope: 'scheduled squad movement and withdrawal' }));
