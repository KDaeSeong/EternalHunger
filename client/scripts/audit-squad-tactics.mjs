// Same 24 actors and initial locations. Vary just one team's orders.
// node scripts/audit-squad-tactics.mjs 1 balanced 1789192220412
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const { createRandomIsolationInput, runRandomIsolationMatch } = await import('./lib/run-random-isolation-match.mjs');
const { createSimulationRunInput } = await import('../src/app/simulation/_lib/simulationReplayRuntime.js');
const { SQUAD_STRATEGIES, assignStrategies } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { getCombatSpaceId } = await import('../src/utils/combatSpaceLogic.js');
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const [team = '1', style = 'balanced', seed = '1789192220412'] = process.argv.slice(2);
assert.ok(Object.hasOwn(SQUAD_STRATEGIES, style) && /^[1-8]$/.test(team) && /^\d+$/.test(seed));
const fixture = JSON.parse(await createRandomIsolationInput(seed, { initialRosterSeed: 'EVALUATION_SETUP:1789192220412' }));
const roster = fixture.survivors;
const assigned = assignStrategies(roster, { [team]: style });
const group = new Map(roster.map(a => [String(a._id), a.teamId]));
const observed = 'team:' + team;
const own = id => group.get(String(id)) === observed;
assert.equal(group.size, 24);
assert.equal(assigned.filter(a => own(a._id)).length, 3);
for (const a of assigned) assert.equal(a.squadStrategy || 'balanced', own(a._id) ? style : 'balanced');
const savedInput = createSimulationRunInput({ activeMap: fixture.map, runSeed: fixture.runSeed,
  settings: fixture.settings, publicItems: fixture.items, survivors: assigned,
  dead: [], kiosks: [], droneOffers: [], spawnState: null });
const before = digest(savedInput);
const validateStrategy = a => assert.equal(a.squadStrategy || 'balanced', own(a._id) ? style : 'balanced');
savedInput.initialFrame.survivors.forEach(validateStrategy);
const stats = { encounters: 0, opens: 0, hits: 0, kills: 0, deaths: 0, isolatedDeaths: 0,
  retreats: 0, moved: 0, chases: 0, escaped: 0, covers: 0, joinSteps: 0, arrived: 0,
  strikes: 0, focus: 0, jointTargets: 0, jointHits: 0, isolatedSec: 0, memberSec: 0 };
let lastSec = 0, isolated = new Set(), active = 0, cursor = 0;
function onFrame(frame, { events }) {
  frame.survivors.forEach(validateStrategy);
  const dt = frame.matchSec - lastSec;
  stats.isolatedSec += dt * isolated.size;
  stats.memberSec += dt * active;
  lastSec = frame.matchSec;
  for (; cursor < events.length; cursor++) {
    const e = events[cursor];
    if (e.kind === 'elimination' && isolated.has(e.victimId)) stats.isolatedDeaths++;
  }
  const live = frame.survivors.filter(a => own(a._id) && a.hp > 0 && getCombatSpaceId(a) === 'world');
  active = live.length > 1 ? live.length : 0;
  isolated = new Set(live.filter(a => active && !live.some(b => b !== a && b.zoneId === a.zoneId)).map(a => String(a._id)));
}
const { evidence, finalFrame, events, logs } = await runRandomIsolationMatch(null, { savedInput, onFrame });
assert.equal(digest(savedInput), before);
const contacts = new Map(), targets = new Map();
const decisions = {}, movements = {};
for (const e of events) {
  const sec = e.at?.sec;
  if (e.kind === 'battle' && (own(e.a) || own(e.b)) && group.has(e.a) && group.has(e.b) && group.get(e.a) !== group.get(e.b)) {
    const key = [e.zoneId, group.get(own(e.a) ? e.b : e.a)].join('|');
    if (!contacts.has(key) || sec - contacts.get(key) > 8) {
      stats.encounters++;
      if (own(e.a)) stats.opens++;
    }
    contacts.set(key, sec);
    if (own(e.a)) {
      stats.hits++;
      const previous = targets.get(key);
      if (previous && sec - previous.sec <= 4 && previous.who !== e.a) {
        stats.jointHits++;
        if (previous.id === e.b) stats.jointTargets++;
      }
      targets.set(key, { who: e.a, id: e.b, sec });
    }
  }
  if (e.kind === 'elimination' && own(e.victimId)) stats.deaths++;
  if (!own(e.who)) continue;
  if (e.kind === 'elimination') stats.kills++;
  if (e.kind === 'team_strike') {
    stats.strikes++;
    if (e.reason === 'focus_fire') stats.focus++;
  }
  if (e.kind === 'team_cover') stats.covers++;
  if (e.kind === 'chase') {
    stats.chases++;
    if (e.escaped && !e.caught) stats.escaped++;
  }
  if (e.kind === 'team_regroup' && e.regroupEvidence) {
    const status = e.regroupEvidence.status;
    decisions[status] = (decisions[status] || 0) + 1;
    if (status === 'arrived') stats.arrived++;
  }
  if (e.kind === 'move') {
    movements[e.reason] = (movements[e.reason] || 0) + 1;
    if (e.reason === 'team_regroup') stats.joinSteps++;
  }
  if (['move', 'retreat'].includes(e.kind) && e.retreatOutcome) {
    stats.retreats++;
    if (e.retreatOutcome === 'moved') stats.moved++;
  }
}
for (const key of ['isolatedSec', 'memberSec']) stats[key] = +stats[key].toFixed(3);
assert.ok(stats.isolatedDeaths <= stats.deaths && stats.focus <= stats.strikes);
console.log(JSON.stringify({ seed, team, style, roster: digest(roster), fixture: digest(fixture),
  input: before, stats, decisions, movements, eventCount: events.length, events: evidence.eventDigest,
  frames: evidence.frameDigest, logs: digest(logs), final: digest(finalFrame), rng: digest(evidence.random),
  winner: evidence.ending.winnerTeamId, ending: digest(evidence.ending), seconds: evidence.ending.atSec }));
