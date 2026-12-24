import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const lib = '../src/app/simulation/_lib/';
const { chooseAiMoveTargets } = await import(lib + 'aiMoveTargetRuntime.js');
const { buildTeamCoordination } = await import(lib + 'teamTacticsRuntime.js');
const { openSpawnedLegendaryCrate } = await import(lib + 'spawnConsumersRuntime.js');
const zoneGraph = { a: ['b'], b: ['a', 'c'], c: ['b'] };
const actor = { _id: 'leader', teamId: 'team:1', zoneId: 'a', hp: 100, maxHp: 100, inventory: [] };
const core = { id: 'node', zoneId: 'c', kind: 'meteor' };
const crate = { id: 'box', zoneId: 'a' };
const boss = zoneId => ({ alive: true, zoneId });
const items = ['운석', '미스릴', '포스 코어'].map((name, i) => ({ _id: String(i + 1), name, type: '재료', tier: 4 }));
const context = { zoneGraph, mapObj: { zones: Object.keys(zoneGraph).map(zoneId => ({ zoneId })) },
  day: 4, phase: 'night', forbiddenIds: new Set(), publicItems: items, kiosks: [] };
const plan = (squadStrategy, spawnState, overrides = {}, roll = .999) => withSimulationRandom(() => roll, () =>
  chooseAiMoveTargets({ ...context, actor: { ...actor, squadStrategy }, spawnState, ...overrides }));
const site = { legendaryCrates: [crate], coreNodes: [core], bosses: { omega: boss('c') } };
let failed = 0, count = 0;
const test = (name, fn) => {
  count++;
  try { fn(); console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ' / ' + error.message.slice(0, 125)); }
};
test('ambush guards a live local crate ahead of remote resources, and the real crate can be opened', () => {
  const result = plan('ambush', site);
  assert.equal(result.objectiveType, 'legendary_crate');
  assert.deepEqual(result.targets, ['a']);
  const copy = structuredClone(site);
  const loot = withSimulationRandom(() => 0, () => openSpawnedLegendaryCrate(copy, 'a', items, 4, 'night', actor, {}));
  assert.ok(loot?.itemId);
  assert.notEqual(plan('ambush', copy).objectiveType, 'legendary_crate');
});
test('ambush holds a local unclaimed boss only when it can drop a reward', () => {
  const fight = { bosses: { alpha: boss('a') }, coreNodes: [core] };
  assert.equal(plan('ambush', fight).objectiveSubkind, 'alpha');
  assert.notEqual(plan('ambush', fight, { publicItems: [items[0]] }).objectiveSubkind, 'alpha');
  fight.bosses.alpha.engagedBy = 'rival';
  assert.notEqual(plan('ambush', fight).objectiveSubkind, 'alpha');
});
test('attack chooses the adjacent live core or crate over a remote boss and retains distant backups', () => {
  const resources = { ...site, legendaryCrates: [], coreNodes: [core, { ...core, id: 'closer', zoneId: 'b' }] };
  assert.deepEqual(plan('attack', resources).targets, ['b', 'c']);
  assert.equal(plan('attack', { ...site, legendaryCrates: [{ ...crate, zoneId: 'b' }] }).objectiveType, 'legendary_crate');
  assert.equal(plan('attack', resources, { forbiddenIds: new Set(['b']) }).objectiveSubkind, 'omega');
});
test('closed, forbidden, empty, future and zero-chance sources do not earn a hold', () => {
  const select = (extra, options) => plan('ambush', { legendaryCrates: [{ ...crate, ...extra }] }, options);
  assert.equal(select({ opened: true }).objectiveType, undefined);
  assert.equal(select({ spawnedDay: 6 }).objectiveType, undefined);
  for (const overrides of [{ day: 2, phase: 'morning' }, { publicItems: [] }, { forbiddenIds: new Set(['a']) },
    { ruleset: { worldSpawns: { legendaryCrate: { openChance: { night: { stay: 0 } } } } } }]) {
    assert.equal(select({}, overrides).objectiveType, undefined);
  }
});
test('the random roaming fallback cannot select a rejected local source again', () => {
  const empty = { legendaryCrates: [crate], coreNodes: [{ ...core, zoneId: 'a', spawnedDay: 8 }] };
  assert.equal(plan('ambush', empty, { publicItems: [] }, 0).objectiveType, undefined);
});
test('a late growth route, explicit missing recipe, opening route and expiring rift keep precedence', () => {
  const player = p => ({ actor: { ...actor, squadStrategy: 'ambush', _growthPlan: p } });
  assert.equal(plan('ambush', site, player({ stage: 'late', targetId: 'item', nextStep: 'b' })).reason, 'growth_farm');
  assert.notEqual(plan('ambush', site, player({ openingComplete: false })).objectiveType, 'legendary_crate');
  assert.equal(plan('ambush', site, { craftGoal: { target: { _id: 'item' }, missing: [{ special: 'meteor' }] } }).objectiveType, 'natural_core');
  const state = { ...site, dimensionRifts: [{ id: 'rift', zoneId: 'b', day: 4, phase: 'night', entryClosesAtSec: 11 }] };
  assert.equal(plan('ambush', state, { nowSec: 10, ruleset: { worldSpawns: { dimensionRift: { contestChance: 1 } } } }).objectiveType, 'dimension_rift');
});
test('the leader decision becomes a real team objective without mutating spawn data', () => {
  const roster = ['one', 'two', 'three'].map(_id => ({ ...actor, _id, squadStrategy: 'ambush' }));
  const state = structuredClone(site);
  const result = buildTeamCoordination({ ...context, roster, spawnState: state, estimatePower: () => 100,
    chooseLeaderMove: leader => plan('ambush', state, { actor: leader }) });
  for (const row of roster) {
    const move = result.movementPlans.get(row._id);
    assert.equal(move.objectiveType, 'legendary_crate');
    assert.equal(move.nextStep, 'a');
  }
  assert.deepEqual(state, site);
});
console.log(JSON.stringify({ checks: count, failed }));
if (failed) process.exitCode = 1;
