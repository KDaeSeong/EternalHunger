import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect } from './lib/run-combat-scenario.mjs';
const { createPhaseCombatFleeRuntime } = await import('../src/app/simulation/_lib/phaseCombatFleeRuntime.js');
const { resolvePvpAvoidanceMove } = await import('../src/app/simulation/_lib/phasePvpAvoidanceRuntime.js');
const { runActorMovementDecisionPhase } = await import('../src/app/simulation/_lib/phaseActorMovementRuntime.js');
const { runPhaseActorActionPipeline } = await import('../src/app/simulation/_lib/phaseActorActionPipelineRuntime.js');
const { buildTeamCoordination, pickTeamRetreatRoute } = await import('../src/app/simulation/_lib/teamTacticsRuntime.js');
const { clearRuntimeCombatFields } = await import('../src/app/simulation/_lib/survivorLifecycleRuntime.js');
const { enterDimensionRiftSpace, leaveDimensionRiftSpace } = await import('../src/app/simulation/_lib/dimensionRiftSpaceRuntime.js');
const { runDetonationTickPhase } = await import('../src/app/simulation/_lib/phaseDetonationTickRuntime.js');
const { findNextCombatAction } = await import('../src/app/simulation/_lib/combatTimingRuntime.js');
const { advanceSpatialMovement, spatialDistance } = await import('../src/app/simulation/_lib/combatSpatialRuntime.js');
const { squadMotionLabel } = await import('../src/app/simulation/_lib/squadDecisionDisplay.js');
const { getRuleset } = await import('../src/utils/rulesets.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');
const { rememberRetreatOrigin } = await import('../src/app/simulation/_lib/retreatDecisionMemoryRuntime.js');

const point = (x, zoneId = 'a', y = 6) => ({ x, y, zoneId });
const fighter = (id, teamId, x, extra = {}) => actor(id, { hp: 100, maxHp: 100, teamId, zoneId: 'a',
  stats: { maxHp: 100, attackPower: 20, attackRange: 2, sightRange: 10, attackSpeed: 1, moveSpeed: 4 },
  _spatial: point(x), ...extra });
const graph = { a: ['b', 'c'], b: ['a'], c: ['a', 'd'], d: ['c'] };
const mapOf = roster => new Map(roster.map(row => [row._id, row]));
const estimatePower = row => row.power ?? 100;
let checks = 0;
function check(name, run) {
  try { run(); checks++; } catch (error) { console.error(name); throw error; }
}
function scene(strategy = 'balanced', zoneGraph = graph) {
  const flee = fighter('flee', 'one', 4, { squadStrategy: strategy });
  const chaser = fighter('chaser', 'two', 5);
  const ruleset = structuredClone(getRuleset('ER_S11'));
  const events = [];
  const state = { survivorMap: mapOf([flee, chaser]), zoneGraph, estimatePower, ruleset,
    currentActionSec: () => 400, totalZonesCount: 4, newDeadIds: [], forbiddenIds: new Set() };
  const actions = { emitRunEvent: (kind, payload) => events.push({ kind, ...payload }), atNow: () => ({ sec: 400 }) };
  const add = member => { state.survivorMap.set(member._id, member); return member; };
  const evade = () => resolvePvpAvoidanceMove({ state: { ...state, actor: flee, opponent: chaser }, actions });
  const chase = (opts = {}) => {
    const engine = createPhaseCombatFleeRuntime({ state, actions });
    const result = withSimulationRandom(() => 0, () => engine.resolveFleeSequence(flee, chaser, { forceAttempt: true, ...opts }));
    return { result, event: events.find(e => e.kind === 'chase') };
  };
  return { flee, chaser, add, state, actions, events, evade, chase };
}
function move(s, who, plan, decision, extra = {}) {
  return withSimulationRandom(() => 0, () => runActorMovementDecisionPhase({
    actions: s.actions,
    state: { ...s.state, actor: who, phaseSurvivors: [...s.state.survivorMap.values()].map(row => structuredClone(row)),
      craftables: [], publicItems: [], itemKeyById: {}, itemMetaById: {}, itemNameById: {}, kiosks: [],
      mapObj: { zones: Object.keys(s.state.zoneGraph).map(zoneId => ({ zoneId })) }, nextDay: 3, nextPhase: 'morning',
      teamMovementPlan: plan, teamRegroupDecision: decision, ...extra },
  }));
}
const strategies = ['balanced', 'avoid', 'attack', 'growth', 'ambush'];
check('the only escort covers a recovering ally until they can follow a farming move', () => {
  const together = () => {
    const s = scene('avoid');
    s.chaser.zoneId = 'd';
    s.add(fighter('other', 'one', 5, { _recentCombatUntil: 408, _recentCombatReason: 'revive' }));
    Object.assign(s.flee, { aiTargetZoneId: 'c', aiTargetTTL: 2, aiTargetReason: '크레딧 파밍(야생동물)' });
    return s;
  };
  for (const reason of ['revive', 'escape']) {
    const s = together(), member = s.state.survivorMap.get('other');
    if (reason === 'escape') {
      member._recentCombatReason = reason;
      rememberRetreatOrigin(member, 'b');
    }
    const held = move(s, s.flee);
    assert.equal(held.actor.zoneId, 'a');
    assert.equal(held.actor._teamDecision?.reason, 'guard_recovery');
    assert.equal(s.events.find(e => e.kind === 'team_decision').moved, false);
    assert.equal(member._recentCombatUntil, 408);
  }
  for (const change of [
    s => { s.actions.atNow = () => ({ sec: 408 }); },
    s => { s.state.survivorMap.get('other')._recentCombatReason = 'hunt'; },
    s => { s.state.survivorMap.get('other').hp = 0; },
    s => { s.add(fighter('helper', 'one', 7)); },
    s => { s.state.forbiddenIds.add('a'); },
    s => { s.state.ruleset.pvp.teamCombatEnabled = false; },
  ]) {
    const s = together();
    change(s);
    assert.notEqual(move(s, s.flee).actor.zoneId, 'a', String(change));
  }
});

check('equally clear exits use the shorter paid edge without discarding a necessary hyperloop', () => {
  const roads = { a: ['b', 'c'], b: ['a', 'd'], c: ['a', 'e'], d: ['b'], e: ['c'] };
  for (const extra of ['clear', 'blocked', 'cover', 'occupied', 'dead_end']) {
    const p = scene('balanced', roads), paid = [];
    p.flee.hp = 12;
    p.actions.isHyperloopTransit = (from, to) => from === 'a' && to === 'b';
    p.actions.reserveActionSecond = sec => paid.push(sec);
    if (extra === 'blocked') p.state.forbiddenIds.add('c');
    if (extra === 'cover') p.add(fighter('ally', 'one', 4, { zoneId: 'b' }));
    if (extra === 'occupied') p.add(fighter('enemy', 'other', 4, { zoneId: 'c' }));
    if (extra === 'dead_end') p.state.forbiddenIds.add('e');
    const result = move(p, p.flee);
    const loop = extra !== 'clear';
    assert.equal(result.nextZoneId, loop ? 'b' : 'c');
    assert.equal(result.usedHyperloopMove, loop);
    assert.equal(result.moveEtaSec, loop ? 3 : 1);
    assert.deepEqual(paid, loop ? [3] : []);
  }
});
check('survival compares the time to a second exit and keeps a necessary hyperloop', () => {
  const roads = { a: ['c', 'b'], b: ['a', 'd', 'e'], c: ['a', 'd', 'f', 'g', 'h'],
    d: ['b', 'c'], e: ['b'], f: [], g: [], h: [] };
  for (const blocked of [[], ['d', 'e'], ['d', 'e', 'f', 'g', 'h']]) {
    const p = scene('avoid', roads);
    p.flee.hp = 12;
    p.actions.isHyperloopTransit = (from, to) => from === 'c' && ['f', 'g', 'h'].includes(to);
    for (const zone of blocked) p.state.forbiddenIds.add(zone);
    const result = move(p, p.flee);
    assert.equal(result.nextZoneId, blocked.length === 2 ? 'c' : 'b');
    assert.equal(result.moveEtaSec, 1);
  }
});

check('a second party can reach one of two empty landings via a one-way shortcut', () => {
  const roads = { a: ['b', 'c'], b: ['a', 'd'], c: ['a', 'e'], d: [], e: [], w: ['b'] };
  for (const mode of ['incoming', 'away', 'ally', 'equal', 'moreExits', 'cover', 'dead']) {
    const map = structuredClone(roads);
    if (mode === 'away') map.w = ['d', 'e'];
    if (mode === 'equal') map.w = ['b', 'b', 'c'];
    if (mode === 'moreExits') map.b.push('e');
    const p = scene('balanced', map);
    p.add(fighter('scout', mode === 'ally' ? 'one' : 'other', 4, { zoneId: 'w', hp: mode === 'dead' ? 0 : 100 }));
    if (mode === 'cover') p.add(fighter('ally', 'one', 2, { zoneId: 'b' }));
    assert.equal(p.evade().toZoneId, mode === 'incoming' ? 'c' : 'b', mode);
  }
  const p = scene('avoid', roads);
  p.flee.hp = 12;
  p.add(fighter('scout', 'other', 4, { zoneId: 'w' }));
  assert.equal(move(p, p.flee).nextZoneId, 'c');
});

check('equal fallback exits spread squads without splitting a party or consuming a match draw', () => {
  const choices = new Set();
  for (let team = 0; team < 8; team++) {
    const arrive = (member, reverse) => {
      const exits = ['b', 'c', 'd', 'e'];
      const p = scene('balanced', { a: reverse ? exits.reverse() : exits, b: ['f'], c: ['f'], d: ['f'], e: ['f'], f: [] });
      p.flee.teamId = member.teamId = 'team:' + team;
      p.add(member);
      p.add(fighter('remote', 'other', 4, { zoneId: 'w' }));
      p.flee.hp = member.hp = 12;
      const runner = reverse ? member : p.flee;
      const planned = withSimulationRandom(() => assert.fail('route consumed match randomness'), () =>
        pickTeamRetreatRoute(runner, [...p.state.survivorMap.values()], p.state.zoneGraph, new Set(),
          { allowStay: false, maxDepth: 1, estimatePower }));
      assert.equal(move(p, runner).nextZoneId, planned.nextStep);
      return planned.nextStep;
    };
    const first = arrive(fighter('friend', 'x', 2), false);
    assert.equal(first, arrive(fighter('friend', 'x', 2), true));
    assert.ok(['b', 'c', 'd', 'e'].includes(first));
    choices.add(first);
  }
  assert.ok(choices.size > 1);
});

check('a lone runner prefers two available escape paths, but does not outrank reachable allies', () => {
  const roads = { a: ['b', 'c'], b: ['a', 'd'], c: ['a', 'e', 'f'], d: ['b'], e: ['c'], f: ['c'] };
  assert.equal(scene('avoid', roads).evade().toZoneId, 'c');
  const closed = scene('avoid', roads);
  closed.state.forbiddenIds.add('e');
  closed.add(fighter('third', 'three', 4, { zoneId: 'f' }));
  assert.equal(closed.evade().toZoneId, 'b');
  const friendly = scene('avoid', roads);
  friendly.add(fighter('cover', 'one', 5, { zoneId: 'd' }));
  assert.equal(friendly.evade().toZoneId, 'b');
});
for (const strategy of strategies) {
  check(strategy + ' chooses a clear landing with a second exit', () => {
    const p = scene(strategy);
    assert.equal(p.evade().toZoneId, 'c');
    const q = scene(strategy);
    assert.equal(q.chase({ disengaging: true }).result.dest, 'c');
    const r = scene(strategy);
    r.flee.hp = 15;
    assert.equal(move(r, r.flee).nextZoneId, 'c');
  });
}
function shop(actor, zoneId) {
  return Object.assign(actor, { aiTargetZoneId: zoneId, aiTargetTTL: 2, aiTargetReason: '전설 목표 재료 구매' });
}
check('a lone runner cannot voluntarily re-enter the same duel while unable to respond', () => {
  const p = scene();
  p.evade();
  const held = move(p, shop(p.flee, 'a'));
  assert.equal(held.actor._retreatAvoidDecisions, 0);
  const locked = move(p, shop(held.actor, 'a'));
  assert.equal(locked.nextZoneId, 'c');
  assert.equal(locked.actor._teamDecision.retreatReview.reason, 'recovery');
  p.actions.atNow = () => ({ sec: locked.actor._recentCombatUntil });
  assert.equal(move(p, shop(locked.actor, 'a')).nextZoneId, 'a');
});
for (const strategy of strategies) {
  check(strategy + ' avoids an occupied second exit and accepts real cover', () => {
    const p = scene(strategy);
    p.add(fighter('third', 'other', 4, { zoneId: 'd' }));
    assert.equal(p.evade().toZoneId, 'b');
    const q = scene(strategy);
    q.add(fighter('friend', 'one', 8, { zoneId: 'b' }));
    assert.equal(q.evade().toZoneId, 'b');
    const r = scene(strategy);
    r.state.forbiddenIds.add('d');
    assert.equal(r.evade().toZoneId, 'b');
  });
  check(strategy + ' rechecks a purchase after the one-shot hold and releases after danger leaves', () => {
    const p = scene(strategy);
    p.chaser.stats.attackPower = 300;
    p.evade();
    const held = move(p, shop(p.flee, 'a'));
    assert.equal(held.nextZoneId, 'c');
    assert.equal(held.actor._retreatAvoidDecisions, 0);
    const review = move(p, shop(held.actor, 'a'));
    assert.equal(review.nextZoneId, 'c');
    assert.equal(review.actor._teamDecision.retreatReview.reason, 'power_gap');
    assert.equal(review.actor.aiTargetTTL, 0);
    assert.equal(p.events.filter(e => e.kind === 'move').length, 1);
    p.chaser.zoneId = 'b';
    const released = move(p, shop(review.actor, 'a'));
    assert.equal(released.nextZoneId, 'a');
    assert.equal(released.actor._retreatExit, undefined);
  });
  check(strategy + ' checks a different shop street, then accepts available support immediately', () => {
    const p = scene(strategy);
    p.evade();
    const threat = p.add(fighter('third', 'other', 5, { zoneId: 'd' }));
    threat.stats.attackPower = 180;
    const hold = move(p, shop(p.flee, 'd'));
    assert.equal(hold.nextZoneId, 'c');
    assert.equal(hold.actor._teamDecision.retreatReview.zoneId, 'd');
    const help = p.add(fighter('support', 'one', 7, { zoneId: 'd' }));
    help.stats.attackPower = 260;
    assert.equal(move(p, shop(hold.actor, 'd')).nextZoneId, 'd');
  });
  check(strategy + ' cannot alternate a shop and a hunt through the fight it just left', () => {
    const p = scene(strategy);
    p.add(fighter('second', 'two', 6, { stats: { ...p.chaser.stats, attackPower: 180 } }));
    const landing = p.evade().toZoneId;
    let actor = p.flee;
    for (let i = 0; i < 6; i++) {
      const reason = i % 2 ? 'surplus credits kiosk' : '크레딧 파밍(야생동물)';
      const step = move(p, { ...shop(actor, 'a'), aiTargetReason: reason });
      assert.equal(step.nextZoneId, landing);
      actor = step.actor;
    }
    assert.equal(p.events.filter(e => e.kind === 'move').length, 1);
    p.state.survivorMap.delete('second');
    p.chaser.zoneId = 'd';
    assert.equal(move(p, shop(actor, 'a')).nextZoneId, 'a');
  });
  check(strategy + ' cannot revive stale exit memory after leaving and returning', () => {
    const p = scene(strategy);
    p.evade();
    const first = move(p, shop(p.flee, 'd'));
    assert.equal(first.nextZoneId, 'd');
    assert.equal(first.actor._retreatExit, undefined);
    const back = move(p, shop(first.actor, 'c'));
    assert.equal(back.nextZoneId, 'c');
    assert.equal(back.actor._retreatExit, undefined);
  });
  check(strategy + ' can use the only cleared exit when actively pursued', () => {
    const p = scene(strategy, { a: ['b'], b: ['a'] });
    assert.equal(p.evade().toZoneId, 'b');
    p.chaser.zoneId = 'b';
    p.flee.hp = 10;
    const retreat = move(p, p.flee);
    assert.equal(retreat.nextZoneId, 'a');
    assert.equal(retreat.moveReason, 'flee:low_hp');
    assert.equal(retreat.actor._retreatExit.from, 'b');
    const q = scene(strategy, { a: ['b'], b: ['a'] });
    q.evade();
    q.chaser.zoneId = 'b';
    q.add(fighter('third', 'other', 5));
    q.flee.hp = 10;
    assert.equal(move(q, q.flee).nextZoneId, 'b');
  });
}
check('the full rotation uses the reviewing member’s risk and releases with real reinforcements', () => {
  const p = scene('avoid', { a: ['b'], b: ['a'] });
  p.evade();
  const held = move(p, shop(p.flee, 'a'));
  assert.equal(held.actor._retreatAvoidDecisions, 0);
  p.add(held.actor).teamSlot = 2;
  p.add(fighter('lead', 'one', 5, { zoneId: 'b', teamSlot: 1, squadStrategy: 'avoid' }));
  p.chaser.power = 200;
  const plan = () => buildTeamCoordination({ ...p.state, roster: [...p.state.survivorMap.values()],
    day: 3, chooseLeaderMove: () => ({ targets: ['a'], reason: '목표 재료 구매' }) });
  const wait = plan();
  assert.equal(wait.movementPlans.size, 0);
  assert.equal(wait.regroupDecisions.get('lead').blocked, 'reentry');
  assert.equal(wait.regroupDecisions.get('flee').retreatReview.enemies, 1);
  p.add(fighter('joining', 'one', 7, { zoneId: 'b', teamSlot: 3 }));
  assert.deepEqual([...plan().movementPlans.values()].map(row => row.nextStep), ['a', 'a', 'a']);
});
function pursued() {
  const p = scene('avoid');
  const result = p.chase().result;
  assert.equal(result.dest, 'c');
  assert.equal(p.chaser.zoneId, 'c');
  p.flee._spatial = point(4, 'c');
  p.chaser._spatial = point(9, 'c');
  p.state.currentActionSec = () => 405;
  p.actions.atNow = () => ({ sec: p.state.currentActionSec() });
  Object.assign(p.flee, { aiTargetZoneId: 'c', aiTargetTTL: 2, aiTargetReason: '크레딧 파밍(야생동물)' });
  return p;
}
check('a recovering companion cannot cover a lethal basic attack at the landing', () => {
  const exposed = () => {
    const p = scene('ambush');
    p.flee.hp = 52;
    p.flee.stats.attackPower = 115;
    rememberRetreatOrigin(p.flee, 'past');
    p.chaser._spatial = point(6.8);
    p.chaser._combatIntent = { zoneId: 'a', targetId: 'flee', enemyTeamId: 'one' };
    p.chaser.stats.attackPower = 100;
    p.ally = p.add(fighter('ally', 'one', 5, { _recentCombatUntil: 407 }));
    return p;
  };
  const p = exposed();
  const step = move(p, p.flee);
  assert.equal(step.nextZoneId, 'c');
  assert.equal(step.fleeInterruptReason, 'lethal_contact');
  assert.ok(p.events.some(e => e.reason === 'flee:lethal_contact' && e.retreatOutcome === 'moved'));
  assert.equal(p.ally.zoneId, 'a');
  for (const change of [
    r => { r.ally._recentCombatUntil = 400.25; },
    r => { r.chaser._spatial = point(7.4); },
    r => { r.flee.activeEffects = [effect('보호막', 1, { shieldValue: 100 })]; },
    r => { r.flee.stats.sightRange = r.ally.stats.sightRange = 1; },
    r => { r.state.nextSpawn = { endgame: { stage: 'approach', zoneIds: ['b'], finalZoneId: 'b', singleZoneAtSec: 415 } }; },
    r => { r.chaser._combatIntent.targetId = 'ally'; },
    r => { r.chaser.stats.attackPower = 20; },
    r => { r.chaser._basicAttackReadyAtSec = 401; },
    r => { r.chaser._actionReadyAtSec = 401; },
    r => { r.chaser._combatIntent = null; },
    r => { delete r.flee._retreatExit; },
    r => { r.state.ruleset.pvp.teamCombatEnabled = false; },
    r => { r.state.isSoloMatch = true; },
  ]) {
    const s = exposed();
    change(s);
    assert.notEqual(move(s, s.flee).fleeInterruptReason, 'lethal_contact', String(change));
  }
});

check('an isolated runner still locked in a stronger occupied landing continues on the next field action', () => {
  const setup = () => {
    const p = scene('growth', { a: ['c'], c: ['a', 'd'], d: ['c'] });
    p.flee.hp = 92;
    p.add(fighter('second', 'two', 6));
    p.guard = p.add(fighter('guard', 'three', 9, { zoneId: 'c', _spatial: point(9, 'c') }));
    assert.equal(p.evade().toZoneId, 'c');
    assert.equal(p.flee._retreatExit.contested, true);
    p.flee._spatial = point(4, 'c');
    p.state.currentActionSec = () => 401;
    p.actions.atNow = () => ({ sec: p.state.currentActionSec() });
    return p;
  };
  const p = setup();
  const step = move(p, p.flee);
  assert.equal(step.fleeInterruptReason, 'exposed_landing');
  assert.equal(step.actor.zoneId, 'd');
  assert.equal(step.actor._recentCombatUntil, 404);
  assert.ok(p.events.some(e => e.reason === 'flee:exposed_landing' && e.retreatOutcome === 'moved'));
  for (const change of [
    s => { s.state.currentActionSec = () => 408; },
    s => { s.flee.hp = 100; },
    s => { s.guard.hp = 0; },
    s => { delete s.flee._retreatExit; },
    s => { delete s.flee._retreatExit.contested; },
    s => { s.state.isSoloMatch = true; },
    s => { s.state.ruleset.pvp.teamCombatEnabled = false; },
    s => { s.add(fighter('helper', 'one', 7, { zoneId: 'c' })); },
  ]) {
    const test = setup();
    change(test);
    assert.notEqual(move(test, test.flee).fleeInterruptReason, 'exposed_landing', String(change));
  }
});
check('a visible pursuer ready before the runner interrupts a retained hunting goal', () => {
  for (const trapped of [false, true]) {
    const p = pursued();
    if (trapped) {
      p.state.forbiddenIds.add('a');
      p.add(fighter('other', 'three', 5, { zoneId: 'd', _growthReadyAtSec: 420 }));
    }
    p.chaser._growthReadyAtSec = 420;
    const rows = [...p.state.survivorMap.values()];
    const zones = Object.keys(p.state.zoneGraph).map(zoneId => ({ zoneId }));
    const result = withSimulationRandom(() => 0, () => runPhaseActorActionPipeline({
      state: { ...p.state, phaseSurvivors: rows, zones, mapObj: { zones },
        nextDay: 3, nextPhase: 'night', phaseIdxNow: 5, actionIntervalSec: 20, phaseDurationSec: 5,
        craftables: [], itemKeyById: {}, itemMetaById: {}, itemNameById: {}, kiosks: [], publicItems: [] },
      actions: p.actions,
    }));
    const runner = result.updatedSurvivors.find(row => row._id === 'flee');
    assert.equal(runner.zoneId, trapped ? 'c' : 'd');
    assert.equal(runner.aiCurrentAction, 'flee');
    assert.equal(runner.aiTargetTTL, 0);
    assert.ok(!runner._wildlifeHunt);
    assert.equal(runner._recentCombatUntil, 408);
    const decision = p.events.find(e => e.who === 'flee' && e.reason === 'flee:pursuit');
    assert.equal(decision.retreatOutcome, trapped ? 'no_safe_path' : 'moved');
    assert.equal(p.events.filter(e => e.kind === 'hunt_start').length, 0);
  }
});
check('the extra withdrawal requires a live exposed runner and the same visible threat', () => {
  for (const change of [
    p => { p.state.currentActionSec = () => 408; },
    p => { p.chaser._recentCombatUntil = 410; },
    p => { p.chaser._spatial = point(18, 'c'); },
    p => { p.chaser._combatSpaceId = 'elsewhere'; },
    p => { p.chaser.hp = 0; },
    p => { p.flee._recentCombatWith = 'another'; },
    p => { delete p.flee._retreatExit; },
    p => { p.state.isSoloMatch = true; },
    p => { p.state.ruleset.pvp.teamCombatEnabled = false; },
    p => { p.add(fighter('helper', 'one', 7, { zoneId: 'c', _spatial: point(7, 'c') })); },
  ]) {
    const p = pursued();
    change(p);
    assert.notEqual(move(p, p.flee).fleeInterruptReason, 'pursuit');
  }
});
check('forbidden and final-zone escape supersede review, even while the old fight remains', () => {
  for (const final of [true, false]) {
    const p = scene('avoid', { a: ['b'], b: ['a'] });
    p.evade();
    p.chaser.stats.attackPower = 500;
    const extra = final ? { nextSpawn: { endgame: { stage: 'final', zoneIds: ['a'], finalZoneId: 'a', singleZoneAtSec: 0 } } }
      : { forbiddenIds: new Set(['b']) };
    const action = move(p, shop(p.flee, 'a'), null, null, extra);
    assert.equal(action.nextZoneId, 'a');
    assert.equal(action.moveReason, final ? 'endgame_rotate' : 'flee:forbidden');
  }
});
check('rift, emergency gate and life reset clear a prior exit', () => {
  const p = scene();
  p.evade();
  const rift = { id: 'r', zoneId: 'c' };
  const member = structuredClone(p.flee);
  assert.ok(enterDimensionRiftSpace(member, rift, 410));
  assert.ok(leaveDimensionRiftSpace(member, rift, 411, 'test'));
  assert.equal(member._retreatExit, undefined);
  const gate = runDetonationTickPhase({ state: { ...p.state, phaseDurationSec: 1, phaseStartSec: 420,
    useDetonation: true, forbiddenIds: new Set(['c']), zoneGraph: { c: ['d'], d: [] },
    updatedSurvivors: [{ ...p.flee, detonationSec: 2, gadgetEnergy: 100, cooldowns: {} }] } });
  assert.equal(gate.updatedSurvivors[0].zoneId, 'd');
  assert.equal(gate.updatedSurvivors[0]._retreatExit, undefined);
  clearRuntimeCombatFields(p.flee);
  assert.equal(p.flee._retreatExit, undefined);
});
check('solo and disabled team tactics keep the legacy route and guard', () => {
  for (const solo of [true, false]) {
    const p = scene();
    p.state.isSoloMatch = solo;
    if (!solo) p.state.ruleset.pvp.teamCombatEnabled = false;
    assert.equal(p.evade().toZoneId, 'b');
    assert.equal(p.flee._retreatAvoidZoneId, 'a');
    assert.equal(p.flee._retreatExit, undefined);
  }
});
check('a healthy target does not pull a balanced chaser away from a nearby teammate', () => {
  const near = scene();
  near.add(fighter('friend', 'two', 6));
  const { event } = near.chase();
  assert.equal(event.pursuitHold, 'stay_with_team');
  assert.equal(event.chaserId, 'chaser');
  assert.equal(event.pursuitReview.nearestAlly, 1);
  assert.equal(near.chaser._recentCombatUntil, undefined);
  const far = scene();
  far.add(fighter('friend', 'two', 18));
  assert.equal(far.chase().event.outcome, 'caught');
  const finish = scene();
  finish.add(fighter('friend', 'two', 6));
  finish.flee.hp = 3;
  const kill = finish.chase();
  assert.equal(kill.event.pursuitReview.finish, true);
  assert.equal(kill.event.preDamage, 3);
  assert.equal(kill.event.fatal, true);
});
check('injury or lost sight prevents a new chase without free combat protection', () => {
  const p = scene();
  p.chaser.hp = 21;
  assert.equal(p.chase().event.pursuitHold, 'injured');
  assert.equal(p.chaser._recentCombatUntil, undefined);
  const q = scene();
  q.chaser._spatial.x = 21;
  assert.equal(q.chase().event.pursuitHold, 'lost_sight');
  assert.equal(q.chaser.zoneId, 'a');
  assert.equal(q.chaser._recentCombatUntil, undefined);
  const seen = scene();
  seen.chaser._spatial.x = 21;
  seen.add(fighter('spotter', 'two', 5));
  assert.equal(seen.chase().event.outcome, 'caught');
});
check('third parties count at the landing, and unavailable helpers do not', () => {
  for (const support of [null, {}, { _pendingCharacterCast: {} }, { _combatSpaceId: 'dimension_rift:r' },
    { _actionReadyAtSec: 410 }, { _recentCombatUntil: 410 }, { hp: 0 }, { mapId: 'elsewhere' }]) {
    const p = scene('balanced', { a: ['b'], b: ['a'] });
    p.chaser.power = 300;
    p.add(fighter('third', 'other', 8, { zoneId: 'b', power: 10 }));
    if (support) p.add(fighter('support', 'two', 7, { zoneId: 'b', ...support }));
    const { event } = p.chase();
    if (support && !Object.keys(support).length) assert.equal(event.outcome, 'caught');
    else {
      assert.equal(event.pursuitHold, 'third_party');
      assert.equal(event.pursuitReview.support, 0);
      assert.equal(p.chaser.zoneId, 'a');
    }
  }
});
check('leaving a visible flanker on an ally stops pursuit', () => {
  const p = scene();
  p.flee.hp = 10;
  p.add(fighter('friend', 'two', 6));
  p.add(fighter('diver', 'other', 7));
  assert.equal(p.chase().event.pursuitHold, 'ally_exposed');
});
check('an isolated pursuer checks ready guards before accepting an outnumbered fight', () => {
  for (const mode of ['ready', 'locked', 'injured', 'finish']) {
    const p = scene('balanced', { a: ['b'], b: ['a'] });
    p.chaser.power = 170;
    p.flee.hp = mode === 'finish' ? 2 : 80;
    p.add(fighter('guard', 'one', 7, { zoneId: 'b', hp: mode === 'injured' ? 20 : 100,
      _actionReadyAtSec: mode === 'locked' ? 410 : 0 }));
    const { event } = p.chase();
    if (mode === 'ready') {
      assert.equal(event.pursuitHold, 'power_gap');
      assert.equal(p.chaser.zoneId, 'a');
      assert.equal(p.chaser._recentCombatUntil, undefined);
    } else assert.equal(event.outcome, 'caught');
  }
});
check('forbidden streets cannot be chosen to escape or pursue', () => {
  const p = scene();
  p.state.forbiddenIds.add('c');
  assert.equal(p.chase().event.zoneId, 'b');
  assert.equal(p.chaser.zoneId, 'b');
  const blocked = scene();
  blocked.state.forbiddenIds = new Set(['b', 'c']);
  assert.equal(blocked.chase().result, null);
  assert.equal(blocked.events.some(e => e.kind === 'move'), false);
});
check('a visible third party changes only one paid pursuit step inside the zone', () => {
  const run = (extra = {}) => {
    const lead = fighter('lead', 'a', 4, { _combatIntent: { zoneId: 'a', enemyTeamId: 'b', targetId: 'mark' } });
    const mark = fighter('mark', 'b', 10), friend = fighter('friend', 'a', 3);
    const third = fighter('third', 'c', 6.3, { _spatial: point(6.3, 'a', 6.8), ...extra });
    const team = [lead, mark, friend, third];
    const action = findNextCombatAction(mapOf(team), 400);
    assert.equal(action.atSec, 400.25);
    assert.equal(lead._spatialMotion.targetId, 'mark');
    assert.deepEqual(lead._spatial, point(4));
    advanceSpatialMovement([lead], 400, .25);
    assert.ok(spatialDistance(lead, mark) < 6);
    assert.ok(Math.abs(Math.hypot(lead._spatial.x - 4, lead._spatial.y - 6) - 1) < 1e-5);
    return { lead, third };
  };
  const { lead, third } = run();
  assert.equal(lead._spatialMotion.squadReason, 'avoid_crossfire');
  assert.match(squadMotionLabel(lead._spatialMotion), /공격 범위/);
  assert.ok(spatialDistance(lead, third) >= 2);
  assert.equal(run({ mapId: 'elsewhere' }).lead._spatial.y, 6);
  assert.equal(run({ hp: 0 }).lead._spatial.y, 6);
});
console.log(JSON.stringify({ checks, pass: true, scope: 'retreat landing, live re-entry and pursuit' }));
