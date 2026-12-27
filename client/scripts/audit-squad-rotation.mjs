// Rotate each of the eight teams through all five stances on each fixed input.
// node scripts/audit-squad-rotation.mjs [case-index] [rotation-index] [trace-team]
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const { createRandomIsolationInput, runRandomIsolationMatch } = await import('./lib/run-random-isolation-match.mjs');
const { getCombatSpaceId } = await import('../src/utils/combatSpaceLogic.js');
const { assignStrategies, SQUAD_STRATEGIES } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { SIMULATION_ENGINE_VERSION } = await import('../src/app/simulation/_generated/simulationEngineVersion.js');
// Both versions must use the same observer, even if the baseline predates these counters.
const { auditDisengagement, countRetreatWindows, isRetreatMove } =
  await import(process.env.EH_SQUAD_METRICS_URL || './lib/squad-disengagement-metrics.mjs');
const formation = process.env.EH_SQUAD_FORMATION === '1';
const measureClashes = process.env.EH_SQUAD_CLASH_URL
  ? (await import(process.env.EH_SQUAD_CLASH_URL)).measureClashes : null;
const { auditLifeOutcomes, HOLDOUT_CASES } = formation
  ? await import(process.env.EH_SQUAD_LIFE_URL || './lib/squad-life-outcomes.mjs') : {};
const { createFormationAudit } = formation ? await import(process.env.EH_SQUAD_FORMATION_URL || './lib/squad-formation-metrics.mjs') : {};
const { isInBasicAttackRange, isInSpatialSkillRange } = await import('../src/app/simulation/_lib/combatSpatialRuntime.js');
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const seeds = ['1789192220412', '1101', '2202', '3303', '20261010', '1618', '7203', '20261224'];
const rosters = ['EVALUATION_SETUP:1789192220412', 'FIXTURE:initial-roster', 'roster-1618', 'roster-7203'];
if (process.env.EH_SQUAD_EXTENDED === '1' || formation) {
  seeds.push('9019', '2083', '2917', '5077', '9533', '6827', '10709', '8893');
  rosters.push('cohesion-9019', 'cohesion-2917', 'cohesion-9533', 'cohesion-10709');
}
if (formation && process.env.EH_SQUAD_HOLDOUT === '1') {
  seeds.splice(0, seeds.length, ...HOLDOUT_CASES.flatMap(([, a, b]) => [a, b]));
  rosters.splice(0, rosters.length, ...HOLDOUT_CASES.map(([roster]) => roster));
} else if (formation) {
  seeds.push('2741', '1579', '8461', '6481');
  rosters.push('formation-2741', 'formation-8461');
}
const styles = Object.keys(SQUAD_STRATEGIES);
const teamIds = Array.from({ length: 8 }, (_, i) => 'team:' + (i + 1));
// Only for a pre-kit checkout. Run this same script against both engines.
// Normalize the position of characterSkills so identical input hashes can be required.
const legacyKit = process.env.EH_SQUAD_GUEST_SKILLS
  ? (await import(pathToFileURL(process.env.EH_SQUAD_GUEST_SKILLS).href)).buildGuestDefaultSkills : null;
function normalizeKits(fixture) {
  fixture.survivors = fixture.survivors.map(({ characterSkills, ...actor }) => {
    assert.ok(actor.guestDefault);
    if (legacyKit) assert.equal(characterSkills, undefined, 'Only inject into the original empty guest roster');
    const skills = legacyKit ? legacyKit(actor.erRole) : characterSkills;
    assert.ok(['q', 'w', 'e', 'r'].every(slot => skills?.[slot]?.enabled), 'Expected an active guest kit');
    return { ...actor, characterSkills: skills };
  });
}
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
    dayOneAlone: 0, dayOneMember: 0, joint: 0, sameTarget: 0, casts: 0, cancelled: 0,
    healStarts: 0, healStops: 0, allyHeals: 0, earlyHealStarts: 0, switches: 0,
    reunions: 0, held20: 0, split20: 0, retreatMoves: 0, retreatJoined: 0, retreatAlone: 0, retreatDeaths: 0,
    healRangeStops: 0, isolatedOpens: 0,
  }));
  const byTeam = new Map(teams.map(t => [t.id, t]));
  const owner = new Map(survivors.map(a => [a._id, byTeam.get(a.teamId)]));
  const kits = new Map(survivors.map(a => [a._id, a.characterSkills]));
  const audit = createFormationAudit?.(owner, kits, { isInBasicAttackRange, isInSpatialSkillRange, settings: fixture.settings });
  assert.equal(owner.size, 24);
  for (const t of teams) assert.equal(survivors.filter(a => a.teamId === t.id).length, 3);
  const alone = new Set(), groups = teams.map(() => []);
  const isolatedLosses = measureClashes ? new Set() : null;
  const contacts = new Map(), formations = new Map(), retreats = [];
  const retreatPositions = new Map();
  let prevSec = 0, cursor = 0, prevDay = 0;
  function onFrame(frame, { events }) {
    audit?.frame(frame, events);
    const dt = frame.matchSec - prevSec;
    assert.ok(dt >= 0);
    prevSec = frame.matchSec;
    for (let i = 0; i < groups.length; i++) {
      const rows = groups[i], t = teams[i];
      if (rows.length > 1) for (const a of rows) {
        const separated = alone.has(a._id);
        t.member += dt;
        if (separated) t.isolated += dt;
        if (prevDay === 1) {
          t.dayOneMember += dt;
          if (separated) t.dayOneAlone += dt;
        }
        if (a._growthPlan?.openingComplete === true) {
          t.postGrowth += dt;
          if (separated) t.postGrowthAlone += dt;
        }
      }
      rows.length = 0;
    }
    for (; cursor < events.length; cursor++) {
      const e = events[cursor];
      if (e.kind === 'elimination' && alone.has(e.victimId)) {
        owner.get(e.victimId).isolatedDeaths++;
        isolatedLosses?.add(cursor);
      }
      if (isRetreatMove(e) && owner.has(e.who)) {
        retreats.push({ id: e.who, index: cursor, until: e.at.sec + 20 });
      }
      if (e.kind === 'battle') {
        const a = owner.get(e.a), b = owner.get(e.b);
        if (!a || !b || a === b) continue;
        const key = [e.zoneId, ...[a.id, b.id].sort()].join('|');
        if (!contacts.has(key) || e.at.sec - contacts.get(key) > 8) {
          a.encounters++; b.encounters++; a.opens++;
          if (alone.has(e.a)) a.isolatedOpens++;
        }
        contacts.set(key, e.at.sec);
      }
    }
    prevDay = frame.day;
    alone.clear();
    for (const a of frame.survivors) {
      const t = owner.get(a._id);
      assert.equal(a.squadStrategy || 'balanced', t.style);
      if (a.hp > 0 && getCombatSpaceId(a) === 'world') groups[Number(t.id.slice(5)) - 1].push(a);
    }
    // Only follow an actual split -> together transition of the same living world roster.
    // A death, a revival, entering the rift or the end of a match censors an open window.
    for (const [i, rows] of groups.entries()) {
      const t = teams[i];
      if (rows.length < 2) { formations.delete(t); continue; }
      for (const a of rows) if (!rows.some(b => a !== b && b.zoneId === a.zoneId)) alone.add(a._id);
      const members = rows.map(a => a._id).sort().join('|');
      const joined = rows.every(a => a.zoneId === rows[0].zoneId);
      const prev = formations.get(t);
      let until;
      if (prev?.members === members) {
        until = prev.until;
        if (!prev.joined && joined) {
          t.reunions++;
          until = frame.matchSec + 20;
        } else if (until != null && (!joined || frame.matchSec >= until)) {
          if (!joined && frame.matchSec <= until) {
            t.split20++;
            audit?.split(t);
          }
          else t.held20++;
          until = null;
        }
      }
      formations.set(t, { members, joined, until });
    }
    for (let i = retreats.length - 1; i >= 0; i--) {
      const r = retreats[i], t = owner.get(r.id);
      if (frame.matchSec < r.until) continue;
      const rows = groups[Number(t.id.slice(5)) - 1];
      if (rows.length > 1 && rows.some(a => a._id === r.id)) {
        retreatPositions.set(r.index, alone.has(r.id) ? 'alone' : 'joined');
      }
      retreats.splice(i, 1);
    }
  }
  const { events, finalFrame, evidence } = await runRandomIsolationMatch(input, { onFrame });
  countRetreatWindows(events, owner, retreatPositions);
  audit?.finish(events);
  const previous = new Map();
  const careCounts = () => ({ casts: 0, heals: 0, cancelled: 0, restored: 0, overheal: 0 });
  const healingByContext = { combat: careCounts(), afterBattle: careCounts(), revival: careCounts() };
  const careByCast = new Map();
  const untreatedRevivals = new Set();
  const woundCasts = new Set();
  let woundHeals = 0;
  for (const e of events) {
    const team = owner.get(e.who);
    if (e.kind === 'revive') untreatedRevivals.add(e.who);
    if (e.kind === 'elimination') untreatedRevivals.delete(e.victimId);
    if (e.kind === 'battle') {
      const a = owner.get(e.a), b = owner.get(e.b);
      if (!a || !b || a === b) continue;
      const key = [e.zoneId, ...[a.id, b.id].sort()].join('|');
      const direction = a.id + '|' + key;
      const last = previous.get(direction);
      if (last && e.at.sec - last.at.sec <= 4 && last.a !== e.a) {
        a.joint++;
        if (last.b === e.b) a.sameTarget++;
      }
      previous.set(direction, e);
    }
    if (e.kind === 'elimination' && owner.has(e.victimId)) owner.get(e.victimId).deaths++;
    if (!team) continue;
    const allyHeal = (e.kind === 'skill_cast' || e.kind === 'skill_cancel')
      && owner.get(e.targetId) === team && e.targetId !== e.who && kits.get(e.who)?.[e.slot]?.type === 'heal_skill';
    if (e.kind === 'skill_cast') {
      team.casts++;
      if (allyHeal) {
        team.healStarts++;
        const context = e.aiReason === 'revival_aid' ? 'revival' : e.afterBattle ? 'afterBattle' : 'combat';
        assert.ok(e.castId && !careByCast.has(e.castId));
        if (context === 'revival') assert.ok(untreatedRevivals.delete(e.targetId), 'Only one cast per revived life');
        const bucket = healingByContext[context];
        careByCast.set(e.castId, bucket);
        bucket.casts++;
        if (e.aiReason === 'recent_wound') woundCasts.add(e.castId);
      }
      if (e.aiReason === 'preemptive_heal') team.earlyHealStarts++;
    }
    if (e.kind === 'skill_cancel') {
      team.cancelled++;
      if (allyHeal) {
        team.healStops++;
        careByCast.get(e.castId).cancelled++;
      }
      if (allyHeal && e.reason === 'out_of_range') team.healRangeStops++;
    }
    if (e.kind === 'skill' && careByCast.has(e.castId) && Number.isFinite(e.overheal)) {
      careByCast.get(e.castId).overheal += e.overheal;
    }
    if (e.kind === 'skill' && e.heal > 0 && owner.get(e.targetId) === team && e.targetId !== e.who) {
      team.allyHeals++;
      const bucket = careByCast.get(e.castId);
      bucket.heals++;
      bucket.restored += e.heal;
      if (woundCasts.has(e.castId)) woundHeals++;
    }
    if (['team_strike', 'skill_cast'].includes(e.kind) && e.previousFocusId && e.previousFocusId !== e.targetId) team.switches++;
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
  const traceTeam = process.argv[4];
  if (traceTeam) assert.ok(byTeam.has(traceTeam), 'Expected team:1 through team:8');
  const losses = auditDisengagement(events, owner, traceTeam);
  audit?.verify();
  const winner = evidence.ending.winnerTeamId;
  assert.ok(byTeam.has(winner));
  for (const t of teams) {
    assert.ok(t.deaths >= t.isolatedDeaths && t.member >= t.isolated && t.strikes >= t.focus);
    assert.ok(t.joint >= t.sameTarget && t.dayOneMember >= t.dayOneAlone);
    assert.ok(t.reunions >= t.split20 + t.held20 && t.opens >= t.isolatedOpens);
    assert.ok(t.retreatMoves >= t.retreatJoined + t.retreatAlone + t.retreatDeaths);
    assert.ok(t.lostAfterExit <= t.retreatDeaths && t.lostAfterExit <= t.deaths);
    assert.ok(t.pursuits >= t.caught && t.pursuits >= t.pursuitDeaths && t.pursuits >= t.pursuitKills);
    for (const k of ['isolated', 'member', 'postGrowthAlone', 'postGrowth', 'dayOneAlone', 'dayOneMember', 'damage']) t[k] = +t[k].toFixed(3);
  }
  const buckets = Object.values(healingByContext);
  for (const bucket of buckets) assert.ok(bucket.heals + bucket.cancelled <= bucket.casts);
  for (const [key, total] of [['casts', 'healStarts'], ['heals', 'allyHeals'], ['cancelled', 'healStops']]) {
    assert.equal(buckets.reduce((n, bucket) => n + bucket[key], 0), teams.reduce((n, team) => n + team[total], 0));
  }
  // 기존 비교기의 비전투 합계는 유지하고, 일반 교전 후와 부활 치료는 별도로 공개한다.
  const field = key => healingByContext.afterBattle[key] + healingByContext.revival[key];
  assert.ok(woundHeals <= woundCasts.size);
  const outcomes = auditLifeOutcomes?.(events, owner, evidence.ending.atSec);
  if (outcomes) {
    for (const [key, bucket] of Object.entries(healingByContext)) assert.equal(outcomes.care[key].healed, bucket.heals);
    assert.equal(outcomes.exits.length, teams.reduce((sum, team) => sum + team.lostAfterExit, 0));
  }
  return { engine: SIMULATION_ENGINE_VERSION, seed, index, rotation, lineup: digest(fixture.survivors), input: digest(input),
    ...(outcomes && { outcomes }),
    ...(measureClashes && { clashes: measureClashes(events, owner, isolatedLosses) }),
    afterBattle: { casts: field('casts'), heals: field('heals'), restored: field('restored') },
    healingByContext,
    recentWounds: { casts: woundCasts.size, heals: woundHeals },
    winner, end: evidence.ending.atSec, count: events.length, events: evidence.eventDigest, frames: evidence.frameDigest,
    final: digest(finalFrame), rng: digest(evidence.random), teams, ...(traceTeam ? { losses } : {}) };
}

for (const index of select(seeds, process.argv[2])) {
  const initialRosterSeed = rosters[Math.floor(index / 2)];
  const fixture = JSON.parse(await createRandomIsolationInput(seeds[index], { initialRosterSeed }));
  normalizeKits(fixture);
  for (const rotation of select(styles, process.argv[3])) {
    console.log(JSON.stringify(await measure(fixture, index, rotation)));
  }
}
