import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

const { pickTeamRetreatRoute, pickTeamSafeZone } = await import('../src/app/simulation/_lib/teamTacticsRuntime.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');

const actor = (_id, zoneId, teamId = 'blue', power = 100) => ({ _id, zoneId, teamId, hp: 90, maxHp: 100, power });
const runner = { ...actor('runner', 'a'), squadStrategy: 'attack' };
const foe = (id, zone, power) => actor(id, zone, 'red', power);
const rules = { estimatePower: row => row.power, maxDepth: 3 };
let checks = 0;
function check(label, run) {
  withSimulationRandom(() => assert.fail(label + ' consumed match randomness'), run);
  checks++;
}

check('equal exits use the fastest opposing approach and number able to act, not a future move', () => {
  const graph = { a: ['b', 'c'], b: ['x'], c: ['y'], d: ['b'], e: ['c'], x: [], y: [] };
  const local = [runner, foe('here', 'a'), foe('first', 'd'), foe('other', 'e')];
  const pick = (roster, approachCost) => pickTeamRetreatRoute(runner, roster, graph, new Set(),
    { ...rules, approachCost }).nextStep;
  assert.equal(pick(local), 'b');
  assert.equal(pick(local, (from, to) => from === 'e' && to === 'c' ? 3 : 1), 'c');
  assert.equal(pick(local, (from, to) => from === 'd' && to === 'b' ? 3 : 1), 'b');
  const crowdedSide = [...local, foe('second', 'd')];
  assert.equal(pick(crowdedSide, (from, to) => from === 'd' && to === 'b' ? 3 : 1), 'c');
  assert.equal(pick(crowdedSide), 'c');
  assert.equal(pick(crowdedSide, () => 2), 'c');
  assert.equal(pick([...crowdedSide].reverse(), () => 2), 'c');
  assert.equal(pick([...crowdedSide, actor('cover', 'b')], () => 2), 'b');
});

const crowded = [runner, foe('threat', 'a', 400), foe('b1', 'b'), foe('b2', 'b'), foe('b3', 'b'),
  foe('c1', 'c'), actor('friend-1', 'd'), actor('friend-2', 'd')];
const through = { a: ['c', 'b'], b: ['d'], c: ['d'], d: [] };
check('no clear path compares the actual first enemies, not allies beyond them', () => {
  assert.equal(pickTeamSafeZone(runner, crowded, through, new Set(), rules).nextStep, 'b');
  const pick = pickTeamRetreatRoute(runner, crowded, through, new Set(), rules);
  assert.equal(pick.nextStep, 'c');
  assert.equal(pick.zoneId, 'c');
  assert.equal(pick.assessment.enemyCount, 1);
  assert.equal(pick.assessment.allyCount, 1);
  assert.equal(pickTeamRetreatRoute(runner, crowded, through, new Set(['c']), rules).nextStep, 'b');
  assert.equal(pickTeamRetreatRoute(runner, crowded, through, new Set(), { ...rules, enemyFree: true, allowStay: false }), null);
});
check('pressure, movement restrictions and squad opt outs remain authoritative', () => {
  const strong = [...crowded, foe('threat-c', 'c', 400)];
  assert.equal(pickTeamRetreatRoute(runner, strong, through, new Set(), rules).nextStep, 'b');
  assert.equal(pickTeamRetreatRoute(runner, crowded, through, new Set(), { ...rules, maxDepth: 0 }).nextStep, 'a');
  for (const other of [{ isSoloMatch: true }, { ruleset: { pvp: { teamCombatEnabled: false } } }]) {
    assert.equal(pickTeamRetreatRoute(runner, crowded, through, new Set(), { ...rules, ...other }).nextStep, 'b');
  }
});

const exposed = { a: ['b', 'c'], b: ['d', 'e', 'f'], c: ['d', 'e', 'f'], d: [], e: [], f: [], w: ['b'] };
const cover = [actor('friend', 'd'), foe('enemy', 'a'), foe('other', 'w')];
const paid = (from, to) => from === 'b' && to === 'f' ? 3 : 2;
function choose(map, { actor = runner, roster = cover, forbidden = [], ...opts } = {}) {
  return pickTeamRetreatRoute(actor, [actor, ...roster], map, new Set(forbidden), { ...rules, travelTime: paid, ...opts });
}
for (const style of ['attack', 'balanced', 'ambush', 'avoid', 'growth']) {
  check(style + ' compares available onward exits on equivalent paths to an ally', () => {
    const actor = { ...runner, squadStrategy: style };
    const row = choose({ ...exposed, w: [] }, { actor });
    assert.deepEqual([row.nextStep, row.zoneId, row.distance], ['c', 'd', 2]);
    const reversed = choose({ ...exposed, a: ['c', 'b'], w: [] }, { actor, roster: [...cover].reverse() });
    assert.deepEqual(reversed, row);
    assert.equal(choose(exposed, { actor, travelTime: undefined }).nextStep, 'c');
    assert.equal(choose(exposed, { actor, travelTime: () => 2 }).nextStep, 'c');
  });
}
check('actual ally cover and total transit cost outrank spare exits', () => {
  assert.equal(choose(exposed, { roster: [actor('friend', 'b')] }).nextStep, 'b');
  assert.equal(choose(exposed, { travelTime: from => from === 'c' ? 3 : 2 }).nextStep, 'b');
  assert.equal(choose(exposed, { travelTime: () => 2, roster: [actor('friend', 'd'),
    { ...foe('outside', 'w'), _combatSpaceId: 'dimension_rift:test' }] }).nextStep, 'b');
});
check('a third step may not invent a reverse edge or reuse forbidden or defended ground', () => {
  const map = { ...exposed, b: ['x'], c: ['y'], x: ['d'], y: ['d'], d: ['y'] };
  assert.equal(choose(map).nextStep, 'c');
  assert.equal(choose({ ...map, y: [] }).nextStep, 'b');
  assert.equal(choose(map, { forbidden: ['y'] }).nextStep, 'b');
  assert.equal(choose(map, { excludedZoneIds: ['y'] }).nextStep, 'b');
  assert.equal(choose(map, { roster: [...cover, foe('blocker', 'y')] }).nextStep, 'b');
  assert.equal(choose(map, { blockedFirstSteps: new Set(['c']) }).nextStep, 'b');
});

console.log(JSON.stringify({ checks, pass: true, scope: 'immediate retreat pressure and equal routes to cover' }));
