// Rotate each of the eight teams through all five stances on each fixed input.
// node scripts/audit-squad-rotation.mjs [case-index] [rotation-index]
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const { createRandomIsolationInput, runRandomIsolationMatch } = await import('./lib/run-random-isolation-match.mjs');
const { getCombatSpaceId } = await import('../src/utils/combatSpaceLogic.js');
const { assignStrategies, SQUAD_STRATEGIES } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { SIMULATION_ENGINE_VERSION } = await import('../src/app/simulation/_generated/simulationEngineVersion.js');
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const seeds = ['1789192220412', '1101', '2202', '3303', '20261010', '1618', '7203', '20261224'];
const rosters = ['EVALUATION_SETUP:1789192220412', 'FIXTURE:initial-roster', 'roster-1618', 'roster-7203'];
const styles = Object.keys(SQUAD_STRATEGIES);
const teamIds = Array.from({ length: 8 }, (_, i) => 'team:' + (i + 1));
function select(values, arg) {
  if (arg == null) return values.keys();
  assert.ok(/^\d+$/.test(arg) && Number(arg) < values.length, 'Invalid experiment index');
  return [Number(arg)];
}

async function measure(fixture, index, rotation) {
  const seed = seeds[index];
  // Vary the opposing line-up across seeds without drawing the match RNG.
  const order = [...teamIds].sort((a, b) => digest([seed, a]).localeCompare(digest([seed, b])));
  const strategies = Object.fromEntries(order.map((team, i) => [team.slice(5), styles[(rotation + i) % styles.length]]));
  const survivors = assignStrategies(fixture.survivors, strategies);
  const input = JSON.stringify({ ...fixture, survivors });
  const teams = teamIds.map((id, i) => ({
    id, style: strategies[i + 1], kills: 0, deaths: 0, isolatedDeaths: 0, damage: 0, crafts: 0,
    objectives: 0, join: 0, strikes: 0, focus: 0, chases: 0, escaped: 0, approaches: 0,
    encounters: 0, opens: 0, isolated: 0, member: 0, postGrowthAlone: 0, postGrowth: 0,
  }));
  const byTeam = new Map(teams.map(t => [t.id, t]));
  const owner = new Map(survivors.map(a => [a._id, byTeam.get(a.teamId)]));
  assert.equal(owner.size, 24);
  for (const t of teams) assert.equal(survivors.filter(a => a.teamId === t.id).length, 3);
  const alone = new Set(), groups = teams.map(() => []);
  let prevSec = 0, cursor = 0;
  function onFrame(frame, { events }) {
    const dt = frame.matchSec - prevSec;
    assert.ok(dt >= 0);
    prevSec = frame.matchSec;
    for (let i = 0; i < groups.length; i++) {
      const rows = groups[i], t = teams[i];
      if (rows.length > 1) for (const a of rows) {
        const separated = alone.has(a._id);
        t.member += dt;
        if (separated) t.isolated += dt;
        if (a._growthPlan?.openingComplete === true) {
          t.postGrowth += dt;
          if (separated) t.postGrowthAlone += dt;
        }
      }
      rows.length = 0;
    }
    for (; cursor < events.length; cursor++) {
      const e = events[cursor];
      if (e.kind === 'elimination' && alone.has(e.victimId)) owner.get(e.victimId).isolatedDeaths++;
    }
    alone.clear();
    for (const a of frame.survivors) {
      const t = owner.get(a._id);
      assert.equal(a.squadStrategy || 'balanced', t.style);
      if (a.hp > 0 && getCombatSpaceId(a) === 'world') groups[Number(t.id.slice(5)) - 1].push(a);
    }
    for (const rows of groups) if (rows.length > 1) {
      for (const a of rows) if (!rows.some(b => a !== b && b.zoneId === a.zoneId)) alone.add(a._id);
    }
  }
  const { events, finalFrame, evidence } = await runRandomIsolationMatch(input, { onFrame });
  const contacts = new Map();
  for (const e of events) {
    const team = owner.get(e.who);
    if (e.kind === 'battle') {
      const a = owner.get(e.a), b = owner.get(e.b);
      if (!a || !b || a === b) continue;
      const key = [e.zoneId, ...[a.id, b.id].sort()].join('|');
      if (!contacts.has(key) || e.at.sec - contacts.get(key) > 8) {
        a.encounters++; b.encounters++; a.opens++;
      }
      contacts.set(key, e.at.sec);
    }
    if (e.kind === 'elimination' && owner.has(e.victimId)) owner.get(e.victimId).deaths++;
    if (!team) continue;
    if (e.kind === 'elimination') team.kills++;
    if (e.kind === 'damage' && owner.has(e.targetId) && owner.get(e.targetId) !== team) team.damage += Number(e.hpDamage || 0);
    if (e.kind === 'craft' && e.tier >= 4) team.crafts++;
    if (e.kind === 'objective') team.objectives++;
    if (e.kind === 'team_regroup' && e.regroupEvidence?.status === 'arrived') team.join++;
    if (e.kind === 'team_strike') {
      team.strikes++;
      if (e.reason === 'focus_fire') team.focus++;
    }
    if (e.kind === 'move' && e.objectiveType) team.approaches++;
    if (e.kind === 'chase') {
      team.chases++;
      if (e.escaped && !e.caught) team.escaped++;
    }
  }
  const winner = evidence.ending.winnerTeamId;
  assert.ok(byTeam.has(winner));
  for (const t of teams) {
    assert.ok(t.deaths >= t.isolatedDeaths && t.member >= t.isolated && t.strikes >= t.focus);
    for (const k of ['isolated', 'member', 'postGrowthAlone', 'postGrowth', 'damage']) t[k] = +t[k].toFixed(3);
  }
  return { engine: SIMULATION_ENGINE_VERSION, seed, index, rotation, lineup: digest(fixture.survivors), input: digest(input),
    winner, end: evidence.ending.atSec, count: events.length, events: evidence.eventDigest, frames: evidence.frameDigest,
    final: digest(finalFrame), rng: digest(evidence.random), teams };
}

for (const index of select(seeds, process.argv[2])) {
  const initialRosterSeed = rosters[Math.floor(index / 2)];
  const fixture = JSON.parse(await createRandomIsolationInput(seeds[index], { initialRosterSeed }));
  for (const rotation of select(styles, process.argv[3])) {
    console.log(JSON.stringify(await measure(fixture, index, rotation)));
  }
}
