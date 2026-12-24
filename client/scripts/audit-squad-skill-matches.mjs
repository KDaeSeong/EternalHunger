// Fixed skills on every role, independent of the built-in guest kits.
// Retain the old fixture's key order for exact cross-version input checks.
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const { createRandomIsolationInput, runRandomIsolationMatch } = await import('./lib/run-random-isolation-match.mjs');
const { assignStrategies, SQUAD_STRATEGIES } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { SIMULATION_ENGINE_VERSION } = await import('../src/app/simulation/_generated/simulationEngineVersion.js');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const [style = 'balanced'] = process.argv.slice(2);
assert.ok(Object.hasOwn(SQUAD_STRATEGIES, style));
const fixture = JSON.parse(await createRandomIsolationInput('1101', { initialRosterSeed: 'EVALUATION_SETUP:1789192220412' }));
const teamOf = new Map(fixture.survivors.map(a => [a._id, a.teamId]));
for (const actor of fixture.survivors) {
  const attack = (name, damage, delay, cooldown) => ({ enabled: true, type: 'attack_skill',
    range: 5, name, flatDamage: [damage], cooldownSec: cooldown, castDelaySec: delay, recoveryDelaySec: .25 });
  delete actor.characterSkills;
  actor.characterSkills = {
    q: attack('일반 공격기', 14, .25, 7),
    w: { enabled: true, type: 'heal_skill', name: '지원', heal: [22], range: 4, supportTargetScope: 'ally',
      cooldownSec: 12, castDelaySec: .25, recoveryDelaySec: .25 },
    e: { ...attack('제어', 8, .5, 12), statusEffects: [{
      name: actor.teamSlot === 1 ? '기절' : '속박', durationSec: 1.75, target: 'target',
    }] },
    r: attack('궁극기', 42, .75, 45),
  };
}
const lineup = digest(fixture.survivors);
fixture.survivors = assignStrategies(fixture.survivors, { 4: style });
const { evidence, events, finalFrame } = await runRandomIsolationMatch(JSON.stringify(fixture));
const counts = { q: 0, w: 0, e: 0, r: 0, stuns: 0, roots: 0, heals: 0, cancellations: 0 };
const cancellationsByReason = {}, healingCancellations = {};
for (const e of events) {
  if (e.kind === 'skill_cast' && Object.hasOwn(counts, e.slot)) counts[e.slot]++;
  if (e.kind === 'skill_cancel') {
    counts.cancellations++;
    const reason = e.reason || 'unknown';
    cancellationsByReason[reason] = (cancellationsByReason[reason] || 0) + 1;
    if (e.slot === 'w') healingCancellations[reason] = (healingCancellations[reason] || 0) + 1;
  }
  if (e.kind === 'effect' && e.source === 'character_skill' && e.outcome === 'applied') {
    if (e.effect === '기절') counts.stuns++;
    if (e.effect === '속박') counts.roots++;
  }
  if (e.kind === 'skill' && e.heal > 0 && e.who !== e.targetId && teamOf.has(e.who)
    && teamOf.get(e.who) === teamOf.get(e.targetId)) counts.heals++;
}
assert.ok(counts.q + counts.e + counts.r > 0);
assert.ok(counts.w > 0 && counts.stuns > 0 && counts.roots > 0 && counts.heals > 0);
assert.equal(Object.values(cancellationsByReason).reduce((n, value) => n + value, 0), counts.cancellations);
assert.ok(counts.heals + Object.values(healingCancellations).reduce((n, value) => n + value, 0) <= counts.w);
console.log(JSON.stringify({ engine: SIMULATION_ENGINE_VERSION, seed: fixture.runSeed, team: '4', style, lineup,
  cancellationsByReason, healingCancellations,
  input: digest(fixture), counts, events: evidence.eventDigest, frames: evidence.frameDigest,
  count: events.length, end: evidence.ending.atSec, winner: evidence.ending.winnerTeamId,
  rng: digest(evidence.random), final: digest(finalFrame) }));
