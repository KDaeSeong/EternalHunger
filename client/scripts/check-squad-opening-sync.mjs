import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

const { runPhaseActorActionPipeline } = await import('../src/app/simulation/_lib/phaseActorActionPipelineRuntime.js');
const { buildCraftableItems, buildItemMetaById, buildItemNameById, buildItemKeyById } = await import('../src/app/simulation/_lib/itemOptionsRuntime.js');
const { createFieldResources } = await import('../src/app/simulation/_lib/fieldResourceRuntime.js');
const { refreshActorGrowthPlan } = await import('../src/app/simulation/_lib/growthPlanRuntime.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');
const { getRuleset } = await import('../src/utils/rulesets.js');

const ruleset = getRuleset('ER_S11');
const publicItems = [
  { _id: 'raw', name: '모자 재료', type: '재료', category: 'material', tier: 1, spawnZones: ['b'], recipe: { ingredients: [] } },
  ...['weapon', 'clothes', 'arm', 'shoes', 'head'].map(slot => ({
    _id: slot, name: slot, type: slot === 'weapon' ? '무기' : '방어구', category: 'equipment', equipSlot: slot, tier: 4,
    ...(slot === 'weapon' ? { weaponType: '단검' } : {}),
    ...(slot === 'head' ? { recipe: { ingredients: [{ itemId: 'raw', qty: 1 }] } } : {}),
  })),
];
const actor = (id, zoneId, extra = {}) => {
  const gear = publicItems.slice(1, id === 'farmer' ? -1 : undefined);
  return { _id: id, name: id, zoneId, teamId: 't', hp: 100, maxHp: 100, simCredits: 400,
    weaponType: '단검', stats: { attackPower: 20, defense: 10 },
    routePlanTargetItemIds: publicItems.slice(1).map(item => item._id),
    equipped: Object.fromEntries(gear.map(item => [item.equipSlot, item._id])),
    inventory: gear.map(item => ({ ...structuredClone(item), itemId: item._id, qty: 1 })), ...extra };
};
function setup() {
  const zoneGraph = { a: ['b'], b: ['a', 'c'], c: ['b'] };
  const zones = Object.keys(zoneGraph).map(zoneId => ({ zoneId, name: zoneId }));
  const mapObj = { zones };
  const world = { mapObj, zones, zoneGraph, ruleset, publicItems,
    craftables: buildCraftableItems(publicItems), itemMetaById: buildItemMetaById(publicItems),
    itemNameById: buildItemNameById(publicItems), itemKeyById: buildItemKeyById(publicItems),
    forbiddenIds: new Set(), nextSpawn: { fieldResources: createFieldResources(mapObj, publicItems, ruleset) },
    nextDay: 2, nextPhase: 'night', phaseIdxNow: 3, kiosks: [], droneOffers: [],
    actionIntervalSec: 20, statusElapsedSec: 0, hyperloopDelaySec: 3 };
  const farmer = actor('farmer', 'a'), ready = actor('ready', 'b');
  assert.equal(refreshActorGrowthPlan(farmer, publicItems, world).nextStep, 'b');
  assert.equal(refreshActorGrowthPlan(ready, publicItems, world).openingComplete, true);
  return { world, farmer, ready };
}
function tick(world, roster, sec = 400) {
  const events = [];
  const result = withSimulationRandom(() => 0.25, () => runPhaseActorActionPipeline({
    state: { ...world, phaseSurvivors: roster, currentActionSec: () => sec },
    actions: { atNow: () => ({ day: world.nextDay, phase: world.nextPhase, sec }),
      emitRunEvent: (kind, payload) => events.push({ kind, ...payload }),
      addLog: () => {}, getZoneName: id => id, isHyperloopTransit: () => true },
  }));
  const actors = Object.fromEntries(result.updatedSurvivors.map(row => [row._id, row]));
  return { ...actors, events };
}

let checks = 0;
function check(fn) { fn(setup()); checks++; }

// The last 4/5 member crosses a three-second link for the only head recipe.
// The same forecast and costs must apply to every style and iteration order.
for (const strategy of ['balanced', 'attack', 'growth', 'ambush', 'avoid']) {
  for (const reverse of [false, true]) check(({ world, farmer, ready }) => {
    farmer.squadStrategy = ready.squadStrategy = strategy;
    const run = ({ farmer, ready }, sec) => tick(world, reverse ? [ready, farmer] : [farmer, ready], sec);
    const first = run({ farmer, ready }, 400);
    assert.equal(first.farmer.zoneId, 'b');
    assert.equal(first.farmer._growthReadyAtSec, 403);
    assert.equal(first.farmer._growthPlan.targetId, 'head');
    assert.equal(first.ready.zoneId, 'b', 'do not swap positions with the approaching farmer');
    assert.equal(first.ready._teamRegroup.status, 'waiting');
    assert.equal(first.ready._teamRegroup.targetZoneId, 'b');
    assert.equal(first.ready._teamRegroup.companionsAtTarget, 0, 'arrival must not be assumed');
    const wait = run(first, 401);
    assert.equal(wait.ready._teamRegroup.status, 'growth_wait');
    assert.equal(wait.ready._teamRegroup.waitingFor[0].who, 'farmer');
    const crafted = run(wait, 403);
    assert.equal(crafted.farmer._growthReadyAtSec, 404);
    for (const turn of [first, wait, crafted]) {
      assert.ok(!turn.events.some(event => event.kind === 'action_cycle' && event.who === 'ready'));
    }
    const together = run(crafted, 404);
    assert.equal(together.farmer._growthPlan.openingComplete, true);
    assert.equal(together.ready.zoneId, together.farmer.zoneId);
    assert.equal(together.ready._growthReadyAtSec, 424);
    assert.equal(together.farmer._growthReadyAtSec, 424);
  });
}

check(({ world, farmer, ready }) => {
  const result = tick(world, [farmer, ready, actor('escort', 'a')]);
  assert.equal(result.escort.zoneId, 'b');
  assert.equal(result.escort._teamRegroup.status, 'arrived');
  assert.equal(result.escort._growthReadyAtSec, 420, 'an escort that travels pays its normal interval');
  assert.equal(result.farmer._growthReadyAtSec, 403);
});
for (const zone of ['a', 'b']) check(({ world, farmer, ready }) => {
  farmer._growthReadyAtSec = 405;
  ready.zoneId = zone;
  const result = tick(world, [farmer, ready]);
  assert.equal(result.farmer.zoneId, 'a');
  assert.equal(result.farmer._growthReadyAtSec, 405);
  assert.equal(result.ready.zoneId, zone);
  assert.ok(!result.events.some(event => event.kind === 'action_cycle'));
});
check(({ world, farmer, ready }) => {
  ready._actionReadyAtSec = 407;
  const result = tick(world, [farmer, ready]);
  assert.equal(result.ready._teamRegroup.status, 'action_wait');
  assert.equal(result.ready._actionReadyAtSec, 407);
});
check(({ world, farmer, ready }) => {
  farmer._actionReadyAtSec = 405;
  const result = tick(world, [farmer, ready, actor('escort', 'a')]);
  assert.equal(result.ready.zoneId, 'b');
  assert.equal(result.escort.zoneId, 'a');
  assert.equal(result.escort._teamRegroup.status, 'growth_wait');
  assert.ok(!result.events.some(event => event.kind === 'action_cycle'));
  const next = tick(world, [result.farmer, result.ready, result.escort], 405);
  assert.equal(next.farmer.zoneId, 'b');
  assert.equal(next.escort.zoneId, 'b');
  assert.equal(next.escort._growthReadyAtSec, 425);
});
check(({ world, farmer, ready }) => {
  const escort = actor('escort', 'a', { _retreatAvoidZoneId: 'b', _retreatAvoidDecisions: 1 });
  const result = tick(world, [farmer, ready, escort]);
  assert.equal(result.ready.zoneId, 'b');
  assert.equal(result.escort.zoneId, 'a');
  assert.equal(result.escort._teamRegroup.status, 'reentry');
});
check(({ world, farmer, ready }) => {
  world.nextSpawn.endgame = { stage: 'active', zoneIds: ['c'], finalZoneId: 'c', singleZoneAtSec: 410 };
  const result = tick(world, [farmer, ready]);
  assert.equal(result.ready._teamRegroup.status, 'endgame');
  assert.equal(result.ready.zoneId, 'c');
});
check(({ world, farmer, ready }) => {
  farmer._pendingCharacterCast = { targetId: 'opponent' };
  const result = tick(world, [farmer, ready]);
  assert.equal(result.farmer._teamRegroup.status, 'cast');
  assert.equal(result.ready._teamRegroup.targetZoneId, 'a');
});
check(({ world, farmer, ready }) => {
  ready.hp = 20;
  assert.equal(tick(world, [farmer, ready]).ready._teamRegroup.status, 'recovery');
});
check(({ world, farmer, ready }) => {
  world.forbiddenIds.add('b');
  const result = tick(world, [farmer, ready]);
  assert.equal(result.ready._teamRegroup.status, 'forbidden');
  assert.equal(result.ready.zoneId, 'a');
});
check(({ world, farmer, ready }) => {
  const enemy = actor('enemy', 'b', { teamId: 'enemy', _growthReadyAtSec: 410 });
  const result = tick(world, [farmer, ready, enemy]);
  assert.equal(result.ready._teamRegroup.targetZoneId, 'a');
  assert.equal(result.ready.zoneId, 'a');
});
check(({ world, farmer, ready }) => {
  Object.assign(farmer, { _retreatAvoidZoneId: 'b', _retreatAvoidDecisions: 1 });
  const result = tick(world, [farmer, ready]);
  assert.equal(result.farmer._teamRegroup.status, 'reentry');
  assert.equal(result.ready._teamRegroup.targetZoneId, 'a');
});
check(({ world, farmer, ready }) => {
  const stock = world.nextSpawn.fieldResources.byZone.b.raw;
  stock.remaining = 0;
  stock.taken = stock.initial;
  assert.equal(tick(world, [farmer, ready]).ready._teamRegroup.targetZoneId, 'a');
});
check(({ world, farmer, ready }) => {
  world.nextSpawn.coreNodes = [{ id: 'core', kind: 'meteor', zoneId: 'b', picked: false }];
  const result = tick(world, [ready, farmer]);
  assert.equal(result.ready.zoneId, 'b');
  assert.equal(result.ready._growthReadyAtSec, 420, 'local rare source still gets a paid action');
  assert.equal(world.nextSpawn.coreNodes[0].picked, true);
});
console.log(JSON.stringify({ checks, pass: true, scope: 'last opening recipe, live action clocks and safe escort routes' }));
