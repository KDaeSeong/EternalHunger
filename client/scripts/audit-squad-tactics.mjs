// Same 24 actors and initial locations. Vary just one team's orders.
// node scripts/audit-squad-tactics.mjs 1 balanced 1789192220412
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const { createRandomIsolationInput, runRandomIsolationMatch } = await import('./lib/run-random-isolation-match.mjs');
const { createSimulationRunInput } = await import('../src/app/simulation/_lib/simulationReplayRuntime.js');
const { SQUAD_STRATEGIES, assignStrategies } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { getCombatSpaceId } = await import('../src/utils/combatSpaceLogic.js');
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const [team = '1', style = 'balanced', seed = '1789192220412'] = process.argv.slice(2);
assert.ok(Object.hasOwn(SQUAD_STRATEGIES, style) && /^[1-8]$/.test(team) && /^\d+$/.test(seed));
const fixture = JSON.parse(await createRandomIsolationInput(seed, { initialRosterSeed: process.argv[5] || 'EVALUATION_SETUP:1789192220412' }));
const legacyKit = process.env.EH_SQUAD_GUEST_SKILLS
  ? (await import(pathToFileURL(process.env.EH_SQUAD_GUEST_SKILLS).href)).buildGuestDefaultSkills : null;
fixture.survivors = fixture.survivors.map(({ characterSkills, ...actor }) => {
  if (legacyKit) assert.equal(characterSkills, undefined);
  return { ...actor, characterSkills: legacyKit ? legacyKit(actor.erRole) : characterSkills };
});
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
const separation = { growing: 0, recovering: 0, blocked: 0, other: 0 };
const reasons = {}, previousMoves = new Map();
const isolation = { byDay: {}, byStatus: {}, byActor: {}, byStage: {} };
const snapshot = a => a._growthPlan && !a._growthPlan.openingComplete && !a._growthPlan.blocked;
let causes = [];
function onFrame(frame, { events }) {
  frame.survivors.forEach(validateStrategy);
  const dt = frame.matchSec - lastSec;
  stats.isolatedSec += dt * isolated.size;
  stats.memberSec += dt * active;
  for (const { cause, move, byDay, byStatus, byActor, byStage } of causes) {
    separation[cause] += dt;
    reasons[move] = (reasons[move] || 0) + dt;
    for (const [key, value] of Object.entries({ byDay, byStatus, byActor, byStage })) {
      isolation[key][value] = (isolation[key][value] || 0) + dt;
    }
  }
  lastSec = frame.matchSec;
  for (; cursor < events.length; cursor++) {
    const e = events[cursor];
    if (e.kind === 'elimination' && isolated.has(e.victimId)) stats.isolatedDeaths++;
    if (e.kind === 'move' && own(e.who)) previousMoves.set(e.who, e.reason);
    if (e.kind === 'elimination') previousMoves.delete(e.victimId);
  }
  const live = frame.survivors.filter(a => own(a._id) && a.hp > 0 && getCombatSpaceId(a) === 'world');
  active = live.length > 1 ? live.length : 0;
  isolated = new Set(live.filter(a => active && !live.some(b => b !== a && b.zoneId === a.zoneId)).map(a => String(a._id)));
  causes = live.filter(a => isolated.has(String(a._id))).map(a => ({
    cause: snapshot(a) ? 'growing'
      : a._recentCombatUntil > lastSec ? 'recovering'
        : ['enemy_path', 'path_blocked', 'forbidden_path'].includes(a._teamRegroup?.status) ? 'blocked' : 'other',
    move: previousMoves.get(a._id) || 'spawn',
    byDay: String(frame.day),
    byStatus: a._teamRegroup?.status || 'no_report',
    byActor: a._id,
    byStage: snapshot(a) ? 'ownOpening' : live.some(snapshot) ? 'allyOpening'
      : a._wildlifeHunt ? 'hunt' : a._pendingCharacterCast ? 'cast'
        : a._combatIntent ? 'intent' : a._recentCombatUntil > frame.matchSec ? 'recover'
          : a._growthReadyAtSec > frame.matchSec || a._actionReadyAtSec > frame.matchSec ? 'actionClock' : 'free',
  }));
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
assert.ok(Math.abs(Object.values(separation).reduce((a, b) => a + b, 0) - stats.isolatedSec) < 1e-5);
for (const sizes of [separation, reasons, ...Object.values(isolation)]) {
  assert.ok(Math.abs(Object.values(sizes).reduce((a, b) => a + b, 0) - stats.isolatedSec) < 1e-5);
  for (const key of Object.keys(sizes)) sizes[key] = +sizes[key].toFixed(3);
}
for (const key of ['isolatedSec', 'memberSec']) stats[key] = +stats[key].toFixed(3);
assert.ok(stats.isolatedDeaths <= stats.deaths && stats.focus <= stats.strikes);
console.log(JSON.stringify({ seed, team, style, roster: digest(roster), fixture: digest(fixture),
  input: before, conditions: digest({ ...savedInput, engineVersion: '' }), engine: savedInput.engineVersion,
  stats, decisions, movements, separation, reasons, isolation, eventCount: events.length, events: evidence.eventDigest,
  frames: evidence.frameDigest, logs: digest(logs), final: digest(finalFrame), rng: digest(evidence.random),
  winner: evidence.ending.winnerTeamId, ending: digest(evidence.ending), seconds: evidence.ending.atSec }));
