import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor } from './lib/run-combat-scenario.mjs';
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');
const { runPvpActionLoop } = await import('../src/app/simulation/_lib/phasePvpActionLoopRuntime.js');
const { runPhaseCombatEncounter } = await import('../src/app/simulation/_lib/phaseCombatEncounterRuntime.js');
const { createPhaseCombatFleeRuntime } = await import('../src/app/simulation/_lib/phaseCombatFleeRuntime.js');
const { getAssaultContact, shouldStayWithCommittedAlly } = await import('../src/app/simulation/_lib/squadEngagementRuntime.js');
const { assessTeamCombat } = await import('../src/app/simulation/_lib/teamTacticsRuntime.js');

const zoneGraph = { zone: ['safe'], safe: ['zone'] };
const unit = (id, extra = {}) => actor(id, { hp: 100, maxHp: 100,
  stats: { maxHp: 100, attackPower: 4, defense: 0, attackSpeed: 1, sightRange: 12, attackRange: 3 },
  ...extra });
const record = events => (kind, payload, at) => events.push({ ...payload, kind, at });
const pair = (me = {}, foe = {}) => {
  const actor = unit('a', me), target = unit('b', foe);
  const survivorMap = new Map([['a', actor], ['b', target]]);
  const events = [];
  const state = { actor, target, survivorMap, currentActionSec: () => 100, zoneGraph,
    estimatePower: () => 100, totalZonesCount: 10, nextDay: 3, phaseIdxNow: 4, actionType: 'basic',
    ruleset: { ai: { escapeHpBelow: 35, escapeBaseChance: 1, chaseBaseChance: 1 },
      pvp: { criticalFleeHpBelow: 0 } } };
  const actions = { emitRunEvent: record(events), atNow: () => ({ sec: 100 }) };
  return { actor, target, state, actions, events, encounter: () =>
    withSimulationRandom(() => 0, () => runPhaseCombatEncounter({ state, actions })) };
};

// Both actors are in range when the discovery and first basics share a timestamp.
// The fixed RNG gives actor a the first decision, then a valid non-extreme risk.
async function opening({ strategy = 'avoid', low = false, early = false, fleeChance = 0 } = {}) {
  const rows = [unit('a', { squadStrategy: strategy, hp: low ? 30 : 100 }), unit('b')];
  let offset = 0, frames = 0;
  const events = [], logs = [];
  const duration = 1.5;
  let promise;
  withSimulationRandom(() => .2, () => { promise = runPvpActionLoop({
    state: { updatedSurvivors: rows, phaseSurvivors: rows, phaseDurationSec: duration, zoneGraph,
      nextDay: early ? 1 : 3, nextPhase: 'morning', currentActionSec: () => 100 + offset,
      getPhaseRuntimeOffsetSec: () => offset, ruleset: { ai: {
        fightAvoidMinRatio: .4, fightAvoidChance: 0, fightAvoidExtremeDelta: 1000,
        escapeBaseChance: fleeChance, escapeHpBelow: 35, escapePressurePenalty: 0,
      }, pvp: { encounterBase: 1, criticalFleeHpBelow: 0 } } },
    actions: { emitRunEvent: record(events), addLog: text => logs.push(text),
      reserveActionSecond: elapsed => { offset = Math.min(duration, offset + elapsed); },
      atNow: () => ({ sec: 100 + offset }), publishActionFrame: () => { assert.ok(++frames < 30); } },
  }); });
  await promise;
  return { events, logs };
}

const cases = [];
const check = (name, fn) => cases.push({ name, fn });

check('survival margin does not strand a committed ally during a favorable fight', () => {
  const me = unit('a', { squadStrategy: 'avoid', hp: 81 });
  const ally = unit('b', { teamId: 'a', _actionReadyAtSec: 100.25,
    _combatIntent: { zoneId: 'zone', enemyTeamId: 'c', targetId: 'c' } });
  const rows = [me, ally, unit('c'), unit('d', { teamId: 'c' })];
  const choose = ({ nowSec = 100, opposing = 99, forbiddenIds = new Set(), team = rows } = {}) => {
    const info = assessTeamCombat(me, team, { minRatio: .52, estimatePower: r => r.teamId === 'a' ? 100 : opposing });
    return shouldStayWithCommittedAlly(me, info, getAssaultContact(me, team), { nowSec, ruleset: {}, forbiddenIds });
  };
  assert.equal(choose(), true);
  assert.equal(choose({ nowSec: 100.25 }), false);
  assert.equal(choose({ opposing: 101 }), false);
  assert.equal(choose({ team: [...rows, unit('e')], opposing: 66 }), false);
  assert.equal(choose({ forbiddenIds: new Set(['zone']) }), false);
  ally._pendingCharacterCast = { targetId: 'c' };
  assert.equal(choose({ nowSec: 100.25 }), true);
  me.hp = 42;
  assert.equal(choose(), false);
  me.hp = 81;
  me.squadStrategy = 'balanced';
  assert.equal(choose(), false);
  me.squadStrategy = 'avoid';
  delete ally._combatIntent;
  assert.equal(choose(), false);
});
check('an accepted power gap does not reroll retreat before the first attack', async () => {
  const { events, logs } = await opening({ fleeChance: 1 });
  assert.ok(logs.some(log => log.includes('불리하지만')));
  assert.ok(events.some(e => e.kind === 'damage' && e.who === 'a' && e.hpDamage > 0));
  assert.equal(events.filter(e => e.kind === 'chase').length, 0);
});

check('one failed voluntary retreat per member per timestamp, even across discovery and a pair of basics', async () => {
  const { events } = await opening({ strategy: 'balanced', low: true });
  const attempts = events.filter(e => e.kind === 'chase' && e.who === 'a');
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].outcome, 'escape_fail');
  assert.ok(events.some(e => e.kind === 'damage' && e.who === 'b'));
});

check('a low-HP actor already in AI recovery can be hit without a free escape', () => {
  const p = pair({}, { hp: 30, _recentCombatUntil: 104 });
  p.encounter();
  assert.equal(p.target.zoneId, 'zone');
  assert.equal(p.target._recentCombatUntil, 104);
  assert.ok(p.events.some(e => e.kind === 'damage' && e.targetId === 'b' && e.hpDamage > 0));
});

check('a recovering pursuer cannot follow or extend its own lock', () => {
  const p = pair({ hp: 30 }, { _recentCombatUntil: 101, aiTargetZoneId: 'home' });
  const flee = createPhaseCombatFleeRuntime(p);
  withSimulationRandom(() => 0, () => flee.resolveFleeSequence(p.actor, p.target, { forceAttempt: true }));
  assert.equal(p.actor.zoneId, 'safe');
  assert.equal(p.target.zoneId, 'zone');
  assert.equal(p.target._recentCombatUntil, 101);
  assert.equal(p.target.aiTargetZoneId, 'home');
  assert.equal(p.events.find(e => e.kind === 'chase').pursuitHold, 'recovery');
});

check('a second retreat request cannot switch to pursuit in the same exchange', () => {
  const p = pair({ hp: 25 }, { hp: 30 });
  p.encounter();
  assert.equal(p.actor.zoneId, 'safe');
  assert.equal(p.target.zoneId, 'zone');
  assert.equal(p.events.find(e => e.kind === 'chase').pursuitHold, 'disengaging');
});

check('a voluntary retreat does not interrupt a pending cast', () => {
  const p = pair({}, { hp: 30, _pendingCharacterCast: { releaseAtSec: 102 } });
  p.encounter();
  assert.equal(p.target.zoneId, 'zone');
  assert.ok(p.events.some(e => e.kind === 'damage' && e.targetId === 'b'));
});
check('normal pursuit remains possible exactly when the lock expires', () => {
  const p = pair({ hp: 25 }, { _recentCombatUntil: 100 });
  p.encounter();
  assert.equal(p.target.zoneId, 'safe');
  assert.equal(p.events.find(e => e.kind === 'chase').outcome, 'caught');
});
check('the opening farm lock prevents both discoveries and attacks', async () => {
  const { events } = await opening({ early: true });
  assert.equal(events.some(e => ['chase', 'damage', 'battle'].includes(e.kind)), false);
});

check('a failed retreat can be tried again at the next combat timestamp', () => {
  const p = pair({ hp: 25 });
  p.state.retreatDecisions = new Map([['a', { atSec: 99.99, attempted: true }]]);
  p.encounter();
  assert.equal(p.actor.zoneId, 'safe');
  assert.deepEqual(p.state.retreatDecisions.get('a'), { atSec: 100, attempted: true });
});
check('an earlier commitment never suppresses new HP danger or a different opponent', () => {
  for (const low of [true, false]) {
    const p = pair({ hp: low ? 25 : 100 });
    p.state.shouldAvoidCombatByPower = a => a._id === 'a' ? { ratio: .4 } : null;
    p.state.retreatDecisions = new Map([['a', { atSec: 100, acceptedTargetId: low ? 'b' : 'other' }]]);
    p.encounter();
    assert.equal(p.actor.zoneId, 'safe');
    assert.equal(p.events.find(e => e.kind === 'chase').reason, low ? 'low_hp' : 'power_gap');
  }
});
check('post-hit critical escape remains distinct from a voluntary choice', () => {
  const p = pair({ hp: 12, _recentCombatUntil: 104 });
  const flee = createPhaseCombatFleeRuntime(p);
  const result = withSimulationRandom(() => .99, () => flee.resolveFleeSequence(p.actor, p.target,
    { forceAttempt: true, moveReason: 'critical_flee' }));
  assert.ok(result.escaped && !result.caught);
  assert.equal(p.actor.zoneId, 'safe');
});

function paidPursuit(available = true) {
  const p = pair({}, { tacticalSkill: '스트라이더 A-13' });
  p.state.ruleset.ai.chaseBaseChance = .25;
  let uses = 0;
  const flee = createPhaseCombatFleeRuntime({ ...p, tactical: {
    canUseTac: a => a._id === 'b' && available && !uses,
    applyTacUse: () => { uses++; },
  } });
  withSimulationRandom(() => 0, () => flee.resolveFleeSequence(p.actor, p.target, { forceAttempt: true }));
  return { uses, chase: p.events.find(e => e.kind === 'chase') };
}
check('the pursuit trigger uses its chase bonus, not the larger escape bonus', () => {
  const paid = paidPursuit(), unavailable = paidPursuit(false);
  assert.equal(paid.uses, 1);
  assert.equal(unavailable.uses, 0);
  assert.equal(+(paid.chase.pChase - unavailable.chase.pChase).toFixed(3), .10);
});
check('the committed pursuit keeps its catch modifier after starting cooldown', () => {
  const paid = paidPursuit(), unavailable = paidPursuit(false);
  assert.equal(+(paid.chase.pCatch - unavailable.chase.pCatch).toFixed(3), .09);
});

let failed = 0;
for (const { name, fn } of cases) {
  try { await fn(); console.log('PASS ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ' / ' + error.stack.slice(0, 270)); }
}
console.log('SQUAD_ENGAGEMENT_CHECKS ' + (cases.length - failed) + '/' + cases.length);
if (failed) process.exitCode = 1;
