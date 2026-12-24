import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
const lib = '../src/app/simulation/_lib/';
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');
const { engageCombatParticipants, findNextCombatAction } = await import(lib + 'combatTimingRuntime.js');
const { shouldAvoidCombatByPvpPower } = await import(lib + 'pvpMatchupRuntime.js');
const { buildTeamCoordination } = await import(lib + 'teamTacticsRuntime.js');
const { pickPvpTarget } = await import(lib + 'pvpPhaseRuntime.js');
const { runTeamCombatRound } = await import(lib + 'teamCombatRuntime.js');
const { createPhaseCombatFleeRuntime } = await import(lib + 'phaseCombatFleeRuntime.js');
const { observeContact } = await import('../src/app/simulation/_components/observerContact.js');
const { getRuleset } = await import('../src/utils/rulesets.js');
const row = (_id, teamId, extra = {}) => ({
  _id, name: _id, teamId, zoneId: 'a', hp: 100, maxHp: 100, power: 100,
  _spatial: { zoneId: 'a', x: 4, y: 4 }, inventory: [], stats: { attackPower: 20, defense: 10 }, ...extra,
});
const mapOf = rows => new Map(rows.map(a => [a._id, a]));
const intent = (focusTargetId = 'mark') => ({ zoneId: 'a', combatSpaceId: 'world', targetId: 'other', enemyTeamId: 'red', focusTargetId });
const shooter = (extra = {}) => row('lead', 'blue', { _combatIntent: intent(), ...extra });
const power = a => a.power;
const tests = [];
const test = (name, run) => tests.push({ name, run });
test('ready teammates detour around their last retreat edge on a safe path to the rally', () => {
  const member = row('lone', 'blue', { _retreatAvoidZoneId: 'b', _retreatAvoidDecisions: 1 });
  const allies = [row('anchor', 'blue', { zoneId: 'd' }), row('ally', 'blue', { zoneId: 'd' })];
  const plan = forbiddenIds => buildTeamCoordination({ roster: [member, ...allies], estimatePower: power, day: 3,
    zoneGraph: { a: ['b', 'c'], b: ['a', 'd'], c: ['a', 'd'], d: ['b', 'c'] }, forbiddenIds })
    .movementPlans.get('lone');
  assert.equal(plan(new Set()).nextStep, 'c');
  assert.equal(plan(new Set(['c'])).nextStep, 'b', 'without a detour the normal one-step hold still applies at execution');
  assert.equal(member._retreatAvoidDecisions, 1);
});

test('a free teammate backs a local fight when the same enemy is visible to the actor', () => {
  const actor = row('free', 'blue');
  const ally = shooter(), mark = row('mark', 'red'), unrelated = row('nearby', 'green');
  const map = mapOf([actor, ally, mark, unrelated]);
  assert.equal(pickPvpTarget([unrelated, mark], map, 4, () => 0, actor), mark);
  ally.zoneId = 'c';
  assert.equal(pickPvpTarget([unrelated, mark], map, 4, () => 0, actor), unrelated);
});

test('a failed strike cannot mark a new target for the whole team', () => {
  const actor = shooter({ _combatIntent: intent('') }), ally = row('ally', 'blue', { _combatIntent: intent('') });
  const target = row('other', 'red');
  const result = runTeamCombatRound({ actor, target, survivorMap: mapOf([actor, ally, target]),
    onlyActorId: actor._id, random: () => 0, resolveStrike: () => ({ performed: false }) });
  assert.equal(result.strikes.length, 0);
  assert.equal(ally._combatIntent.focusTargetId, '');
  assert.equal(actor._combatIntent.focusTargetId, '');
});

test('a short-range fallback cannot redirect teammates who can still hit the marked enemy', () => {
  const actor = shooter(), ally = row('ally', 'blue', { _combatIntent: intent(), _spatial: { zoneId: 'a', x: 16, y: 4 } });
  const marked = row('mark', 'red', { _spatial: { zoneId: 'a', x: 16, y: 4 } }), target = row('other', 'red');
  const result = runTeamCombatRound({ actor, target, survivorMap: mapOf([actor, ally, marked, target]),
    onlyActorId: actor._id, random: () => 0, resolveStrike: () => ({ performed: true, damageDealt: 1 }) });
  assert.equal(result.strikes[0].targetId, 'other');
  assert.equal(ally._combatIntent.focusTargetId, 'mark');
});

test('the scheduled basic and the subsequent team strike agree on an in-range mark', () => {
  const actor = shooter(), mark = row('mark', 'red'), other = row('other', 'red');
  const ally = row('ally', 'blue', { _actionReadyAtSec: 200 });
  const survivorMap = mapOf([actor, ally, other, mark]);
  const choice = findNextCombatAction(survivorMap, 100);
  assert.equal(choice.actionType, 'basic');
  assert.equal(choice.targetId, mark._id);
  const round = runTeamCombatRound({ actor, target: mark, survivorMap, onlyActorId: actor._id, nowSec: 100,
    random: () => 0, resolveStrike: () => ({ performed: true }) });
  assert.equal(round.strikes[0].targetId, choice.targetId);
});

test('a visible focus survives a fresh discovery even when another enemy is noisy', () => {
  const actor = shooter(), mark = row('mark', 'red');
  const other = row('other', 'red', { _immediateDanger: 1, _immediateDangerUntilPhaseIdx: 4 });
  const map = mapOf([actor, mark, other]);
  assert.equal(pickPvpTarget([other, mark], map, 4, () => 0, actor), mark);
  assert.equal(pickPvpTarget([other], map, 4, () => 0, actor), other);
});

test('duel retreat uses the selected posture even before a teammate joins', () => {
  const other = row('other', 'red');
  const context = { ruleset: { ai: { fightAvoidMinRatio: .4, fightAvoidAbsDelta: 1000 } } };
  const decide = squadStrategy => shouldAvoidCombatByPvpPower(shooter({ squadStrategy }), other, context);
  assert.equal(decide('balanced'), null);
  assert.equal(decide('attack'), null);
  assert.ok(decide('avoid')?.minRatio > .5);
});

test('the visible contact risk uses the same team threshold as movement', () => {
  const actor = shooter({ squadStrategy: 'avoid' }), ally = row('ally', 'blue', { squadStrategy: 'avoid' });
  const enemies = [row('mark', 'red'), row('other', 'red')];
  const contact = observeContact({ living: [actor, ally], survivors: [actor, ally, ...enemies], day: 3,
    phase: 'morning', ruleset: { ai: { fightAvoidMinRatio: .4 } } });
  assert.equal(contact.risk, '높음');
});

function contestedPlan(style, enemyPower = 150) {
  const members = [1, 2, 3].map(i => row('m' + i, 'blue', { teamSlot: i, squadStrategy: style }));
  const enemies = [row('guard', 'red', { power: enemyPower, zoneId: 'b' })];
  const spawnState = { coreNodes: ['c', 'b'].map(zoneId => ({ id: 'core-' + zoneId, kind: 'meteor', zoneId, picked: false })) };
  const result = buildTeamCoordination({ roster: [...members, ...enemies], estimatePower: power,
    day: 3, phase: 'morning', ruleset: getRuleset('ER_S11'), spawnState, zoneGraph: { a: ['b', 'c'], b: ['a'], c: ['a'] },
    publicItems: [{ _id: 'mat', name: '운석', type: '재료', tier: 4 }],
    chooseLeaderMove: () => ({ targets: ['c', 'b'], objectiveType: 'natural_core', objectiveSubkind: 'meteor' }) });
  return members.map(a => result.movementPlans.get(a._id)?.nextStep);
}
test('an attacking party compares contested destinations with all committed members', () => {
  assert.deepEqual(contestedPlan('avoid'), ['c', 'c', 'c']);
  assert.deepEqual(contestedPlan('attack', 500), ['c', 'c', 'c']);
  assert.deepEqual(contestedPlan('attack'), ['b', 'b', 'b']);
});

function chase(extra, allies = []) {
  const flee = row('flee', 'red', { hp: 25, power: 25 });
  const chaser = shooter({ ...extra });
  const survivorMap = mapOf([flee, chaser, ...allies]);
  const events = [];
  const runtime = createPhaseCombatFleeRuntime({ state: { survivorMap, currentActionSec: () => 100,
    zoneGraph: { a: ['b'], b: ['a'] }, totalZonesCount: 10, estimatePower: power,
    ruleset: { ai: { chaseBaseChance: 1 } } }, actions: { emitRunEvent: (kind, data) => events.push({ kind, ...data }) } });
  const result = withSimulationRandom(() => 0, () => runtime.resolveFleeSequence(flee, chaser, { forceAttempt: true }));
  assert.ok(result?.escaped);
  return { chaser, events };
}
test('pursuit cannot undo the one-decision retreat guard', () => {
  assert.equal(chase({}).chaser.zoneId, 'b');
  const { chaser, events } = chase({ _retreatAvoidZoneId: 'b', _retreatAvoidDecisions: 1 });
  assert.equal(chaser.zoneId, 'a');
  assert.equal(chaser._retreatAvoidDecisions, 0);
  assert.equal(chaser.aiTargetZoneId, '');
  assert.equal(events.find(e => e.kind === 'chase').pursuitHold, 'retreat_cooldown');
});
test('a teammate committed to a cast cannot chase across a zone boundary', () => {
  const cast = { releaseAtSec: 101 };
  const { chaser } = chase({ _pendingCharacterCast: cast, aiTargetZoneId: 'camp' });
  assert.equal(chaser.zoneId, 'a');
  assert.equal(chaser._pendingCharacterCast, cast);
  assert.equal(chaser.aiTargetZoneId, 'camp');
});
test('a solo pursuit into an outnumbered fight is declined, with real backup assessed locally', () => {
  const guards = [1, 2].map(i => row('guard' + i, 'red', { zoneId: 'b' }));
  const support = [1, 2].map(i => row('backup' + i, 'blue', { zoneId: 'b' }));
  assert.equal(chase({}, guards).chaser.zoneId, 'a');
  assert.equal(chase({}, [...guards, ...support]).chaser.zoneId, 'b');
});

test('pursuit leaves an active hunt intact and ignores support from other spaces', () => {
  const hunt = { id: 'wolf' };
  const { chaser, events } = chase({ _wildlifeHunt: hunt });
  assert.equal(chaser.zoneId, 'a');
  assert.equal(chaser._wildlifeHunt, hunt);
  assert.equal(events.find(e => e.kind === 'chase').pursuitHold, 'committed');
  const rows = [row('friend', 'blue', { zoneId: 'b', power: 900, _combatSpaceId: 'dimension_rift:1' }),
    row('guard', 'red', { zoneId: 'b', power: 200 })];
  assert.equal(chase({}, rows).events.find(e => e.kind === 'chase').pursuitHold, 'team_outnumbered');
});

test('enemy team, map, life and combat space limit assist calls', () => {
  const actor = row('free', 'blue'), other = row('other', 'green'), mark = row('mark', 'red');
  const choose = ally => pickPvpTarget([other, mark], mapOf([actor, ally, other, mark]), 4, () => 0, actor);
  for (const changes of [{ hp: 0 }, { mapId: 'other' }, { teamId: 'green' }, { _combatSpaceId: 'rift' },
    { _combatIntent: { ...intent(), enemyTeamId: 'missing' } }, { _combatIntent: { ...intent(), combatSpaceId: 'rift' } }]) {
    assert.equal(choose(shooter(changes)), other);
  }
  assert.equal(choose(shooter({ _combatIntent: { ...intent(''), targetId: 'mark' } })), mark);
});

test('cross-space re-engagement discards an old mark without changing other fights', () => {
  const actor = shooter({ _combatIntent: { ...intent(), combatSpaceId: 'rift' } });
  const ally = row('ally', 'blue', { _combatIntent: { ...intent('third'), enemyTeamId: 'green' } });
  const target = row('other', 'red');
  withSimulationRandom(() => .5, () => engageCombatParticipants(actor, target, [actor], 5));
  assert.equal(actor._combatIntent.focusTargetId, '');
  runTeamCombatRound({ actor, target, survivorMap: mapOf([actor, ally, target]),
    onlyActorId: actor._id, random: () => 0, resolveStrike: () => ({ performed: true }) });
  assert.equal(actor._combatIntent.focusTargetId, 'other');
  assert.equal(ally._combatIntent.focusTargetId, 'third');
});

test('an unmarked wounded opponent is reserved and hit even when discovered second', () => {
  const actor = shooter({ _combatIntent: intent('') }), weak = row('weak', 'red', { hp: 51 });
  const other = row('other', 'red');
  const survivorMap = mapOf([actor, other, weak]);
  const choice = findNextCombatAction(survivorMap, 100);
  assert.equal(choice.targetId, 'weak');
  const result = runTeamCombatRound({ actor, target: weak, survivorMap, onlyActorId: actor._id,
    random: () => 0, resolveStrike: () => ({ performed: true }) });
  assert.equal(result.strikes[0].targetId, choice.targetId);
});

test('taunts can force an individual attack without overriding the squad mark', () => {
  const actor = shooter({ activeEffects: [{ name: '도발', remainingDuration: 2, durationUnit: 'sec', sourceActorId: 'other' }] });
  const ally = row('ally', 'blue', { _combatIntent: intent() }), target = row('other', 'red');
  const survivorMap = mapOf([actor, ally, row('mark', 'red'), target]);
  const result = runTeamCombatRound({ actor, target, survivorMap, onlyActorId: actor._id, random: () => 0,
    resolveStrike: () => { actor.activeEffects = []; return { performed: true }; } });
  assert.equal(result.strikes[0].reason, 'taunted_target');
  assert.equal(ally._combatIntent.focusTargetId, 'mark');
});

test('loss of a marked target allows a new focus and killing it leaves no stale mark', () => {
  const actor = shooter(), ally = row('ally', 'blue', { _combatIntent: intent() });
  const target = row('other', 'red'), dead = row('mark', 'red', { hp: 0 });
  const survivorMap = mapOf([actor, ally, target, dead]);
  const strike = resolveStrike => runTeamCombatRound({ actor, target, survivorMap, onlyActorId: actor._id, random: () => 0, resolveStrike });
  strike(() => ({ performed: true }));
  assert.equal(ally._combatIntent.focusTargetId, 'other');
  strike(() => { target.hp = 0; return { performed: true }; });
  assert.equal(ally._combatIntent.focusTargetId, '');
});

test('with no ally in combat, presets only prioritize legal targets and preserve the solo picker', () => {
  const targets = [row('noisy', 'green', { _immediateDanger: 1, _immediateDangerUntilPhaseIdx: 4 }),
    row('red-a', 'red'), row('red-b', 'red'), row('low', 'yellow', { hp: 18 })];
  const choose = style => {
    const actor = row('lead', 'blue', { squadStrategy: style });
    let draws = 0;
    const choice = pickPvpTarget(targets, mapOf([actor, ...targets]), 4, () => { draws++; return 0; }, style ? actor : null);
    assert.equal(draws, 1);
    return choice._id;
  };
  assert.equal(choose(null), 'noisy');
  assert.equal(choose('balanced'), 'noisy');
  assert.equal(choose('attack'), 'low');
  assert.equal(choose('ambush'), 'red-a');
});
let failed = 0;
for (const { name, run } of tests) {
  try { run(); console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ' / ' + error.message.slice(0, 136)); }
}
console.log(JSON.stringify({ checks: tests.length, failed }));
if (failed) process.exitCode = 1;
