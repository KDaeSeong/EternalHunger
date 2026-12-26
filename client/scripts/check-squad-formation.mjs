import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

const { runPhaseActorActionPipeline } = await import('../src/app/simulation/_lib/phaseActorActionPipelineRuntime.js');
const { buildCraftableItems, buildItemMetaById, buildItemNameById, buildItemKeyById } =
  await import('../src/app/simulation/_lib/itemOptionsRuntime.js');
const { createFieldResources } = await import('../src/app/simulation/_lib/fieldResourceRuntime.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');
const { getRuleset } = await import('../src/utils/rulesets.js');

const graph = { a: ['b', 'c'], b: ['a', 'd'], c: ['a', 'd'], d: ['b', 'c'] };
const actor = (_id, teamSlot, extra = {}) => ({ _id, name: _id, teamId: 't', teamSlot, zoneId: 'a',
  hp: 100, maxHp: 100, inventory: [], simCredits: 400, stats: { attackPower: 20, defense: 10 }, ...extra });
function world(publicItems = []) {
  const ruleset = structuredClone(getRuleset('ER_S11'));
  const zones = Object.keys(graph).map(zoneId => ({ zoneId, name: zoneId })), mapObj = { zones };
  return { mapObj, zones, zoneGraph: graph, publicItems, ruleset, forbiddenIds: new Set(),
    nextSpawn: { fieldResources: createFieldResources(mapObj, publicItems, ruleset) },
    craftables: buildCraftableItems(publicItems), itemMetaById: buildItemMetaById(publicItems),
    itemNameById: buildItemNameById(publicItems), itemKeyById: buildItemKeyById(publicItems),
    nextDay: 3, nextPhase: 'morning', phaseIdxNow: 4, kiosks: [], droneOffers: [],
    actionIntervalSec: 20, statusElapsedSec: 0, hyperloopDelaySec: 3 };
}
function tick(state, phaseSurvivors, sec = 400, draw = .1) {
  const events = [];
  const { updatedSurvivors: rows } = withSimulationRandom(() => draw, () => runPhaseActorActionPipeline({
    state: { ...state, phaseSurvivors, currentActionSec: () => sec },
    actions: { atNow: () => ({ day: state.nextDay, phase: state.nextPhase, sec }),
      emitRunEvent: (kind, payload) => events.push({ kind, ...payload }),
      isHyperloopTransit: (from, to) => from !== to },
  }));
  return { rows, byId: Object.fromEntries(rows.map(row => [row._id, row])), moves: events.filter(e => e.kind === 'move') };
}
let checks = 0;
function check(name, run) {
  try { run(); checks++; } catch (error) { error.message = name + ' · ' + error.message; throw error; }
}

const party = () => [actor('lead', 2, { aiTargetZoneId: 'c', aiTargetTTL: 3 }),
  actor('other', 3, { aiTargetZoneId: 'b', aiTargetTTL: 3 }), actor('patient', 1, { hp: 15 })];
for (const style of ['balanced', 'attack', 'growth', 'ambush', 'avoid']) {
  for (const reverse of [false, true]) check('부상자가 합류한 다음 행동에서 각자 과거 목표로 흩어지지 않는다', () => {
    const state = world(), roster = party();
    roster[2].zoneId = 'b';
    for (const row of roster) row.squadStrategy = style;
    const joined = tick(state, reverse ? roster.reverse() : roster);
    assert.ok(joined.rows.every(row => row.zoneId === 'a'));
    assert.equal(joined.byId.patient.hp, 15);
    Object.assign(joined.byId.lead, { aiTargetZoneId: 'c', aiTargetTTL: 3 });
    Object.assign(joined.byId.other, { aiTargetZoneId: 'b', aiTargetTTL: 3 });
    const move = tick(state, joined.rows, 420);
    assert.ok(move.rows.every(row => row.zoneId === 'b' && row._actionReadyAtSec === 423 && row._growthReadyAtSec === 440));
    assert.equal(move.moves.length, 3);
    assert.equal(move.byId.patient.hp, 15);
    assert.equal(move.byId.other._teamDecision.leaderId, 'lead');
    assert.ok(move.moves.some(e => e.who === 'patient' && e.reason === 'recovery_regroup' && e.targetZoneId === 'b'));
  });
}
check('회복 물자가 없을 때 적이 지키는 지역 대신 안전한 첫 길을 고른다', () => {
  const enemy = actor('enemy', 1, { teamId: 'e', zoneId: 'b', _growthReadyAtSec: 600 });
  const move = tick(world(), [...party(), enemy]);
  assert.ok(move.rows.filter(row => row.teamId === 't').every(row => row.zoneId === 'c'));
});
check('부상자의 행동 시각과 치유 물자가 동행보다 우선한다', () => {
  const state = world([{ _id: 'ration', name: '식량', type: 'food', category: 'consumable',
    consumeEffect: { version: 1, heal: 25 }, tier: 1, spawnZones: ['c'] }]);
  const roster = party();
  roster[2]._growthReadyAtSec = 401;
  const early = tick(state, roster);
  assert.equal(early.moves.length, 0);
  const resupply = tick(state, early.rows, 401);
  assert.ok(resupply.moves.some(e => e.who === 'patient' && e.reason === 'recovery_supply' && e.to === 'c'));
});
check('막힌 곳에서 기다린 뒤 길이 열리면 같은 경로로 출발한다', () => {
  const state = world();
  state.forbiddenIds = new Set(['b', 'c']);
  const blocked = tick(state, party());
  assert.equal(blocked.moves.length, 0);
  state.forbiddenIds.delete('c');
  const move = tick(state, blocked.rows, 420);
  assert.deepEqual(move.rows.map(row => row.zoneId), ['c', 'c', 'c']);
});
check('최종 지역 예고와 강제 진입도 한 번에 인접한 한 칸만 이동한다', () => {
  const state = world();
  state.nextSpawn.endgame = { stage: 'approach', zoneIds: Object.keys(graph), finalZoneId: 'd', singleZoneAtSec: 440 };
  const roster = party();
  roster[2].hp = 100;
  const first = tick(state, roster);
  assert.ok(first.rows.every(row => row.zoneId === 'b' && row._growthReadyAtSec === 420));
  assert.ok(first.moves.every(e => e.reason === 'team_rotate' && e.targetZoneId === 'd'));
  const last = tick(state, first.rows, 420);
  assert.ok(last.rows.every(row => row.zoneId === 'd'));
  assert.ok(last.moves.every(e => e.reason === 'endgame_rotate'));
});

const items = [
  { _id: 'raw', name: '모자 재료', type: '재료', category: 'material', tier: 1, spawnZones: ['b'], recipe: { ingredients: [] } },
  ...['weapon', 'clothes', 'arm', 'shoes', 'head'].map(slot => ({
    _id: slot, name: slot, type: slot === 'weapon' ? '무기' : '방어구', category: 'equipment', equipSlot: slot, tier: 4,
    ...(slot === 'weapon' ? { weaponType: '단검' } : {}),
    ...(slot === 'head' ? { recipe: { ingredients: [{ itemId: 'raw', qty: 1 }] } } : {}),
  })),
];
function equipped(id, slot, count) {
  const gear = items.slice(1, count + 1);
  return actor(id, slot, { weaponType: '단검', routePlanTargetItemIds: items.slice(1).map(item => item._id),
    equipped: Object.fromEntries(gear.map(item => [item.equipSlot, item._id])),
    inventory: gear.map(item => ({ ...structuredClone(item), itemId: item._id, qty: 1 })) });
}
for (const count of [3, 4]) for (const reverse of [false, true]) {
  check('초반 동행 때 마지막 재료는 실제 수요자가 얻는다', () => {
    const state = world(items), stock = state.nextSpawn.fieldResources.byZone.b.raw;
    stock.remaining = stock.initial = 1;
    const roster = [equipped('ready', 1, 5), equipped('worker', 2, count)];
    const move = tick(state, reverse ? roster.reverse() : roster, 400, .01);
    assert.ok(move.rows.every(row => row.zoneId === 'b'));
    assert.equal(move.byId.ready._teamDecision.leaderId, 'worker');
    assert.equal(move.byId.ready._growthReadyAtSec, 420);
    assert.equal(move.byId.worker._growthReadyAtSec, 403);
    assert.equal(stock.taken, 1);
    assert.ok(move.byId.worker.inventory.some(item => item.itemId === 'raw'));
    assert.ok(!move.byId.ready.inventory.some(item => item.itemId === 'raw'));
  });
}
check('두 대원에게 실제 수요가 있으면 각각 재료를 얻는다', () => {
  const state = world(items), roster = [equipped('ready', 1, 5), equipped('one', 2, 3), equipped('two', 3, 3)];
  const move = tick(state, roster, 400, .01);
  assert.ok(move.rows.every(row => row.zoneId === 'b'));
  assert.equal(state.nextSpawn.fieldResources.byZone.b.raw.taken, 2);
  for (const id of ['one', 'two']) assert.ok(move.byId[id].inventory.some(item => item.itemId === 'raw'));
});
for (const block of ['pending', 'reentry', 'forbidden', 'contact', 'solo']) check('출발 불가 또는 동행 범위 밖이면 앞서가지 않는다', () => {
  const state = world(items), worker = equipped('worker', 2, 3), roster = [equipped('ready', 1, 5), worker];
  if (block === 'pending') worker._actionReadyAtSec = 405;
  if (block === 'reentry') Object.assign(worker, { _retreatAvoidZoneId: 'b', _retreatAvoidDecisions: 1 });
  if (block === 'forbidden') state.forbiddenIds.add('b');
  if (block === 'contact') roster.push(actor('enemy', 1, { teamId: 'other', zoneId: 'b', _growthReadyAtSec: 500 }));
  if (block === 'solo') state.isSoloMatch = true;
  const result = tick(state, roster);
  assert.ok(!result.moves.some(e => e.who === 'ready' && e.reason === 'team_regroup'));
  if (block === 'pending') assert.equal(result.byId.worker._actionReadyAtSec, 405);
});

function early(kind) {
  const catalog = structuredClone(items);
  catalog[0].spawnZones = kind === 'distant' ? ['d'] : kind === 'distinct' ? ['b'] : ['b', 'c'];
  const ingredients = [{ itemId: 'otherRaw', qty: 1 }];
  if (kind === 'scarce' || kind === 'shared') ingredients.push({ itemId: 'raw', qty: 1 });
  catalog.push({ ...catalog[0], _id: 'otherRaw', name: '다른 재료', spawnZones: ['c'] },
    { ...catalog[5], _id: 'otherHat', name: '다른 모자', recipe: { ingredients } });
  const state = { ...world(catalog), nextDay: 1, nextPhase: 'morning', phaseIdxNow: 0 };
  const one = equipped('one', 1, 1), two = equipped('two', 2, 2);
  two.routePlanTargetItemIds[4] = 'otherHat';
  if (kind === 'scarce') {
    const stock = state.nextSpawn.fieldResources.byZone.c.raw;
    stock.initial = stock.remaining = 1;
  }
  return { state, one, two };
}
for (const kind of ['direct', 'distant', 'shared']) for (const reverse of [false, true]) {
  check('전원 미완성일 때 동일 재료 또는 같은 거리의 다른 길로 첫 칸을 맞춘다', () => {
    const { state, one, two } = early(kind);
    const run = tick(state, reverse ? [two, one] : [one, two], 10, .01);
    assert.equal(run.moves.length, 2);
    assert.ok(run.moves.every(e => e.reason === 'growth_farm' && e.from === 'a' && e.to === 'c' && e.etaSec === 3));
    assert.equal(run.moves.find(e => e.who === 'one').targetZoneId, kind === 'distant' ? 'd' : 'c');
    assert.ok(run.rows.every(row => row._growthReadyAtSec === 13 && row._actionReadyAtSec === 13));
    const { c, d } = state.nextSpawn.fieldResources.byZone;
    if (kind === 'shared') {
      assert.equal(c.otherRaw.taken + c.raw.taken, 2);
      assert.ok(run.byId.one.inventory.some(item => item.itemId === 'raw'));
    } else {
      assert.equal(c.otherRaw.taken, 1);
      if (kind === 'direct') assert.equal(c.raw.taken, 1);
      else assert.equal(d.raw.taken, 0);
    }
  });
}
for (const kind of ['distinct', 'scarce', 'pending', 'reentry', 'contact', 'longer', 'other_team', 'solo']) {
  check('재료 부족·위험·우회·행동 제약이 있으면 원래 개인 채집처를 유지한다', () => {
    const { state, one, two } = early(kind === 'longer' ? 'distant' : kind);
    const roster = [one, two];
    if (kind === 'pending') two._actionReadyAtSec = 13;
    if (kind === 'reentry') Object.assign(one, { _retreatAvoidZoneId: 'c', _retreatAvoidDecisions: 1 });
    if (kind === 'contact') roster.push(actor('enemy', 1, { teamId: 'e', zoneId: 'c', _growthReadyAtSec: 500 }));
    if (kind === 'longer') state.zoneGraph = { ...graph, c: ['a'] };
    if (kind === 'other_team') two.teamId = 'other';
    if (kind === 'solo') state.isSoloMatch = true;
    const run = tick(state, roster, 10, .01);
    assert.equal(run.byId.one.zoneId, 'b');
    if (kind === 'scarce') {
      assert.equal(run.byId.two.zoneId, 'c');
      const { b, c } = state.nextSpawn.fieldResources.byZone;
      assert.equal(b.raw.taken, 1);
      assert.equal(c.otherRaw.taken + c.raw.taken, 1);
    }
  });
}
for (const reverse of [false, true]) check('같은 목표의 마지막 재료 한 개씩을 두 지역에서 나누어 수집한다', () => {
  const { state, one, two } = early('direct');
  two.routePlanTargetItemIds[4] = 'head';
  const { b, c } = state.nextSpawn.fieldResources.byZone;
  for (const stock of [b.raw, c.raw]) stock.initial = stock.remaining = 1;
  const run = tick(state, reverse ? [two, one] : [one, two], 10, .01);
  assert.equal(run.byId.one.zoneId, 'b');
  assert.equal(run.byId.two.zoneId, 'c');
  assert.deepEqual([b.raw.taken, c.raw.taken], [1, 1]);
  assert.equal(run.moves.length, 2);
  for (const move of run.moves) {
    assert.equal(move.openingSupply.split, true);
    assert.equal(move.openingSupply.zoneId, move.to);
    assert.equal(move.openingSupply.materials[0].demand, 2);
    assert.equal(move.openingSupply.materials[0].available, 1);
    assert.equal(run.byId[move.who]._growthReadyAtSec, 13);
  }
});
check('합류 예상은 실제 도착과 분리하고 빈 행동을 시작하지 않는다', () => {
  const state = world();
  const party = [actor('lead', 1), actor('wing', 2, { zoneId: 'b', _growthReadyAtSec: 405 })];
  const run = tick(state, party, 400);
  const window = run.byId.lead._teamRegroup.rallyWindow;
  assert.equal(window.ownerId, 'lead');
  assert.equal(window.expectedAtSec, 408);
  assert.equal(window.deadlineSec, 420);
  assert.equal(window.arrivals[1].availableAtSec, 425);
  assert.equal(run.byId.lead._growthReadyAtSec, undefined);
  assert.equal(run.byId.wing.zoneId, 'b');
  const joined = tick(state, run.rows, 405);
  assert.equal(joined.byId.wing.zoneId, 'a');
  assert.equal(joined.byId.wing._growthReadyAtSec, 425);
  assert.equal(joined.byId.wing._teamRegroup.status, 'arrived');
  assert.equal(joined.byId.lead._teamRegroup.rallyWindow.deadlineSec, 420);
});
check('대기 한도를 넘기면 먼저 온 대원에게 지역 행동을 돌려준다', () => {
  const run = tick(world(), [actor('lead', 1), actor('wing', 2, { zoneId: 'b', _growthReadyAtSec: 418 })], 400);
  assert.equal(run.byId.lead._teamRegroup.rallyWindow.reason, 'too_late');
  assert.equal(run.byId.lead._growthReadyAtSec, 420);
});
check('같은 경로를 택해도 개인 이동 판정을 생략하지 않는다', () => {
  const { state, one, two } = early('direct');
  const run = tick(state, [one, two], 10, .99);
  assert.equal(run.moves.length, 0);
  assert.equal(state.nextSpawn.fieldResources.byZone.c.raw.taken, 0);
});
console.log(JSON.stringify({ checks, pass: true, scope: '합류 후 장비 수집·회복·최종 구역 이동' }));
