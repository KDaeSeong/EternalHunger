// 한 번에 한 경기만 실행한다. stdout은 줄당 한 건의 JSON이며 실패도 기록한다.
// node scripts/audit-match-milestones.mjs --case=baseline
// node scripts/audit-match-milestones.mjs --summary <결과.jsonl> [...]
import './lib/register-simulation-modules.mjs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createReunionTrace, summarizeCastDecisions } from './lib/squad-decision-trace.mjs';
const lib = '../src/app/simulation/_lib/';
const { createRandomIsolationInput, runRandomIsolationMatch } = await import('./lib/run-random-isolation-match.mjs');
const { SIMULATION_ENGINE_VERSION } = await import('../src/app/simulation/_generated/simulationEngineVersion.js');
const { assignSimulationTeams } = await import(lib + 'teamRuntime.js');
const { getTeamSurvivalContext, getTeamSurvivalStates } = await import(lib + 'teamSurvivalObservationRuntime.js');
const { createFieldResources, summarizeFieldResources } = await import(lib + 'fieldResourceRuntime.js');
const { loadGuestSimulationItemCatalog } = await import(lib + 'guestSimulationBootstrap.js');
const { getRuleset } = await import('../src/utils/rulesets.js');
const { inferEquipSlot, inferItemCategory, getInvItemId } = await import(lib + 'inventoryRules.js');
const { classifySpecialByName } = await import(lib + 'craftRuntime.js');
const { areEquipmentWeaponTypesCompatible } = await import('../src/utils/equipmentCatalog.js');

const seed = '1789192220412';
const initialRosterSeed = 'EVALUATION_SETUP:' + seed;
const scenarios = ['baseline', 'melee', 'ranged', 'support', 'early-loss', 'scarcity'];
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const id = actor => actor._id;
const at = e => Number(e.at?.sec);
const seconds = n => Math.round(n * 1e6) / 1e6;
const counts = keys => {
  const data = new Map();
  for (const key of keys) data.set(key, (data.get(key) || 0) + 1);
  return Object.fromEntries(data);
};
function distribution(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = v.length;
  return { n, median: n ? seconds((v[Math.floor((n - 1) / 2)] + v[Math.floor(n / 2)]) / 2) : null,
    max: v.at(-1) ?? null };
}

// 편중 실험은 1팀 세 자리를 기존 출전자와 맞바꾼다. 개별 전투 수치, 스킬,
// 지도 시작점, 장비 목표, 전체 24명의 처리 순서는 바꾸지 않는다.
function scenarioInput(base, scenario) {
  assert.ok(scenarios.includes(scenario), '지원하지 않는 경기 조건');
  const input = structuredClone(base);
  const rows = input.survivors;
  const team = rows.filter(row => row.teamId === 'team:1');
  assert.equal(rows.length, 24);
  assert.equal(team.length, 3);
  const edits = [];
  const suitable = {
    melee: row => row.stats.attackRange <= 2,
    ranged: row => row.stats.attackRange > 2 && row.erRole !== 'support',
    support: row => row.erRole === 'support',
  }[scenario];
  if (suitable) {
    const replacements = rows.filter(row => row.teamId !== 'team:1' && suitable(row));
    for (const row of team.filter(row => !suitable(row))) {
      const replacement = replacements.shift();
      assert.ok(replacement, '조건을 만족하는 기존 대원 부족');
      edits.push({ out: id(row), in: id(replacement), otherTeam: replacement.teamId });
      for (const key of ['teamId', 'teamName', 'teamSlot', 'matchTeamId', 'matchTeamName', 'matchTeamSlot']) {
        [row[key], replacement[key]] = [replacement[key], row[key]];
      }
    }
    input.survivors = assignSimulationTeams(rows, { teamSize: 3, maxTeams: 8 });
    assert.ok(input.survivors.filter(row => row.teamId === 'team:1').every(suitable));
  } else if (scenario === 'early-loss') {
    // 사망, 부활, 타격을 주입하지 않는다. 실제 초기 손실 발생 여부는 사건으로 따로 센다.
    for (const actor of team) {
      const before = actor.hp;
      actor.hp = Math.max(1, Math.floor(before / 4));
      edits.push({ who: id(actor), hpBefore: before, hpAtStart: actor.hp });
    }
  } else if (scenario === 'scarcity') {
    const resources = createFieldResources(input.map, input.items,
      getRuleset(input.settings.rulesetId, input.settings.simulationRuleset));
    const material = new Set(input.items.filter(item => inferItemCategory(item) === 'material').map(id));
    const stock = {};
    let pairs = 0, before = 0;
    for (const [zone, entries] of Object.entries(resources.byZone)) for (const [key, row] of Object.entries(entries)) {
      if (!material.has(key) || row.initial <= 1) continue;
      stock[zone] ??= {};
      stock[zone][key] = 1;
      pairs++;
      before += row.initial;
    }
    assert.ok(pairs > 0);
    input.map.fieldResourceStock = stock;
    edits.push({ pairs, before, after: pairs, unitsPerExistingMaterialSource: 1 });
  }
  assert.deepEqual(rows.map(id), base.survivors.map(id));
  assert.equal(new Set(rows.map(id)).size, 24);
  assert.deepEqual(Object.values(counts(input.survivors.map(row => row.teamId))), Array(8).fill(3));
  return { input, edits };
}

function gapReport(start, end, events, meaningful) {
  if (start == null || !(end > start)) return null;
  const points = [...new Set([start, ...events.filter(meaningful).map(at).filter(sec => sec > start && sec < end), end])]
    .sort((a, b) => a - b);
  const gaps = points.slice(1).map((to, i) => ({ from: points[i], to, length: seconds(to - points[i]) }));
  const largest = gaps.sort((a, b) => b.length - a.length)[0];
  const inside = events.filter(event => at(event) > largest.from && at(event) < largest.to);
  return { ...distribution(gaps.map(row => row.length)), longest: largest,
    actionsInside: counts(inside.filter(row => row.kind === 'action_cycle').map(row => row.chosen || 'unknown')),
    movesInside: counts(inside.filter(row => row.kind === 'move').map(row => row.reason || 'unknown')),
    goalsInside: counts(inside.filter(row => row.kind === 'movement_goal' && row.objective).map(row => row.objective.type)) };
}

function tracker(input) {
  const initial = input.survivors;
  const byItem = new Map(input.items.map(item => [id(item), item]));
  const byActor = new Map(initial.map(actor => [id(actor), { who: id(actor), team: actor.teamId, role: actor.erRole,
    firstCraft: null, firstGearCraft: null, firstLegendAcquired: null, firstLegendEquipped: null, deathGear: [] }]));
  const teams = [...new Set(initial.map(row => row.teamId))];
  const members = new Map(teams.map(team => [team, initial.filter(actor => actor.teamId === team).map(id)]));
  const joined = new Map(), separated = new Set();
  const trace = createReunionTrace(initial, 2);
  const world = row => row && (row._combatSpaceId || 'world') === 'world';
  const equipped = actor => {
    const tiers = [];
    for (const slot of ['weapon', 'head', 'clothes', 'arm', 'shoes']) {
      const key = actor.equipped?.[slot];
      if (!key) continue;
      const item = byItem.get(key);
      if (!item || inferEquipSlot(item) !== slot || inferItemCategory(item) !== 'equipment'
        || (slot === 'weapon' && !areEquipmentWeaponTypesCompatible(actor.weaponType, item.weaponType))
        || !actor.inventory?.some(row => getInvItemId(row) === key && Number(row.qty ?? 1) > 0)) continue;
      tiers.push(item.tier);
    }
    return tiers;
  };
  let firstNight = null, midStart = null, midEnd = null, lastTwo = null, lastFrame = null;
  let wall = null, longestFrame = null, phaseKey, survivalContext;
  const observe = (frame, { events }) => {
    const now = frame.matchSec, stamp = performance.now();
    if (wall != null && stamp - wall > (longestFrame?.elapsedMs || 0)) {
      longestFrame = { from: lastFrame.matchSec, to: now, elapsedMs: Math.round(stamp - wall) };
    }
    wall = stamp;
    lastFrame = frame;
    trace.observe(frame, { events });
    const living = frame.survivors.filter(row => row.hp > 0);
    const live = new Map(living.map(row => [id(row), row]));
    for (const team of teams) {
      const rows = members.get(team).map(key => live.get(key));
      if (!rows.every(world)) continue;
      if (!rows.every(row => row.zoneId === rows[0].zoneId)) separated.add(team);
      else if (separated.has(team) && !joined.has(team)) joined.set(team, now);
    }
    if (frame.day >= 2) midStart ??= now;
    if (frame.spawnState?.endgame) midEnd ??= now;
    if (lastTwo == null && new Set(living.map(row => row.teamId)).size <= 2) {
      const key = frame.day + '/' + frame.phase;
      if (key !== phaseKey) {
        phaseKey = key;
        survivalContext = getTeamSurvivalContext(input.settings, frame.day, frame.phase);
      }
      const states = getTeamSurvivalStates({ survivors: frame.survivors, dead: frame.dead || [], ...survivalContext });
      const contenders = states.filter(team => team.status !== 'eliminated');
      if (states.length === teams.length && contenders.length === 2) {
        lastTwo = { sec: now, teamIds: contenders.map(row => row.teamId),
          pending: contenders.filter(row => row.status === 'revival_pending').length };
      }
    }
    if (frame.day === 1 && frame.phase === 'night' && !firstNight) {
      const parts = living.map(equipped);
      firstNight = { sec: now, entrants: initial.length, alive: living.length,
        full: parts.filter(tiers => tiers.length === 5).length, heroFull: parts.filter(tiers => tiers.filter(tier => tier >= 4).length === 5).length };
    }
    for (const row of living) {
      const data = byActor.get(id(row));
      if (data.firstLegendEquipped == null && equipped(row).some(tier => tier >= 5)) data.firstLegendEquipped = now;
    }
  };
  const finish = ({ events, evidence, finalFrame }) => {
    const { ending } = evidence;
    const first = predicate => {
      const event = events.find(predicate);
      return event ? at(event) : null;
    };
    const hostileHit = row => row.kind === 'battle' && row.damage > 0 && byActor.has(row.a) && byActor.has(row.b)
      && byActor.get(row.a).team !== byActor.get(row.b).team;
    const gearCraft = row => row.kind === 'craft' && !!inferEquipSlot(byItem.get(row.itemId));
    const milestone = e => hostileHit(e) || ['craft', 'objective', 'revive', 'death', 'team_status', 'endgame_zone'].includes(e.kind)
      || (e.kind === 'team_regroup' && e.regroupEvidence?.status === 'arrived')
      || (e.kind === 'movement_goal' && e.objective) || (e.kind === 'field_resource' && e.depleted);
    const firstLoss = events.find(row => row.kind === 'team_status' && row.status === 'eliminated');
    const deaths = events.filter(e => e.kind === 'death');
    const earlyDeaths = deaths.filter(e => e.at?.day === 1);
    for (const row of events) {
      const actor = byActor.get(row.who);
      if (!actor) continue;
      if (row.kind === 'craft') actor.firstCraft ??= at(row);
      if (gearCraft(row)) actor.firstGearCraft ??= at(row);
      if (['gain', 'craft'].includes(row.kind) && byItem.get(row.itemId)?.tier >= 5 && inferEquipSlot(byItem.get(row.itemId))) {
        actor.firstLegendAcquired ??= at(row);
      }
      if (row.kind === 'death') actor.deathGear.push({ sec: at(row), slots: row.equipmentAtDeath?.equippedCount ?? null,
        bestTier: row.equipmentAtDeath?.bestTier ?? null });
    }
    const middleEnd = Math.min(ending.atSec, midEnd ?? Infinity, lastTwo?.sec ?? Infinity);
    const actors = [...byActor.values()];
    const roles = {};
    for (const role of new Set(actors.map(row => row.role))) {
      const rows = actors.filter(row => row.role === role);
      roles[role] = { total: rows.length, firstCraft: distribution(rows.map(row => row.firstCraft)),
        firstLegendEquipped: distribution(rows.map(row => row.firstLegendEquipped)) };
    }
    const rare = new Map();
    for (const row of [...finalFrame.survivors, ...finalFrame.dead]) for (const entry of row.inventory || []) {
      const item = byItem.get(getInvItemId(entry));
      if (!item || inferItemCategory(item) !== 'material' || !classifySpecialByName(item.name)) continue;
      rare.set(item.name, (rare.get(item.name) || 0) + Number(entry.qty ?? 1));
    }
    const timeline = {
      firstChoice: first(e => ['field_resource', 'move', 'craft'].includes(e.kind) || (e.kind === 'movement_goal' && e.objective)),
      firstCraft: first(e => e.kind === 'craft'), firstGearCraft: first(gearCraft),
      firstFullReunion: joined.values().next().value ?? null, fullReunionTeams: joined.size,
      firstFight: first(hostileHit), firstDeath: first(e => e.kind === 'death'), firstFinalElimination: firstLoss ? at(firstLoss) : null,
      lastTwo: lastTwo?.sec ?? null, end: ending.atSec,
    };
    return { timeline, firstNight, lastTwo, firstEliminatedTeam: firstLoss?.teamId ?? null,
      dayOneDeaths: earlyDeaths.length, dayOneTeamOneVictims: [...new Set(earlyDeaths.filter(e => byActor.get(e.who)?.team === 'team:1').map(e => e.who))],
      firstFullReunions: Object.fromEntries(joined), middle: { from: midStart, to: middleEnd,
        combatGaps: gapReport(midStart, middleEnd, events, hostileHit), eventGaps: gapReport(midStart, middleEnd, events, milestone) },
      roles, actors, rareInFinalInventories: Object.fromEntries(rare),
      stock: summarizeFieldResources(finalFrame.spawnState?.fieldResources),
      reunionTrace: trace.finish(), ...summarizeCastDecisions(initial, events, ending.atSec),
      ending: { outcome: ending.outcome, winner: ending.winnerTeamId, lastDeathCause: deaths.at(-1)?.reason || null,
        phaseCause: ending.cause || null, zoneStage: ending.finalZoneStage },
      evidence: { phases: evidence.phases, frames: evidence.frames, events: evidence.eventCount,
        eventDigest: evidence.eventDigest, frameDigest: evidence.frameDigest, random: evidence.random, longestFrame } };
  };
  return { observe, finish, lastSec: () => lastFrame?.matchSec ?? null };
}

function summarize(rows) {
  const complete = rows.filter(row => row.status === 'complete');
  const metric = select => {
    const values = complete.map(row => ({ scenario: row.scenario, sec: select(row) })).filter(row => Number.isFinite(row.sec));
    return { ...distribution(values.map(row => row.sec)), longest: values.sort((a, b) => b.sec - a.sec)[0]?.scenario ?? null };
  };
  return { started: rows.length, status: counts(rows.map(row => row.status)),
    outcomes: counts(complete.map(row => row.ending.outcome)), lastDeathCauses: counts(complete.map(row => row.ending.lastDeathCause || 'unknown')),
    timeline: Object.fromEntries(['firstChoice', 'firstCraft', 'firstGearCraft', 'firstFullReunion', 'firstFight',
      'firstDeath', 'firstFinalElimination', 'lastTwo', 'end'].map(key => [key, metric(row => row.timeline[key])])),
    middleCombatGap: metric(row => row.middle.combatGaps?.max), middleEventGap: metric(row => row.middle.eventGaps?.max) };
}

const args = process.argv.slice(2);
const scenario = args[0]?.replace(/^--case=/, '') || '';
const run = { scenario, seed, initialRosterSeed, engine: SIMULATION_ENGINE_VERSION };
let audit;
try {
  if (args[0] === '--summary') {
    assert.ok(args.length > 1);
    const rows = [];
    for (const path of args.slice(1)) {
      const data = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
      for (const line of data.split(/\r?\n/).filter(row => row.trim())) rows.push(JSON.parse(line));
    }
    assert.ok(rows.length && rows.every(row => ['complete', 'failed', 'unfinished'].includes(row.status)));
    const valid = rows.filter(row => row.status === 'complete');
    assert.ok(new Set(valid.map(row => row.engine + '/' + row.baseDigest)).size <= 1, '기준 입력 또는 엔진이 다른 경기');
    console.log(JSON.stringify(summarize(rows)));
  } else {
    assert.ok(args.length === 1 && (scenarios.includes(scenario) || scenario === '--fixtures-only'),
      'Use --case=' + scenarios.join('|') + ' or --fixtures-only');
    const base = JSON.parse(await createRandomIsolationInput(seed, { initialRosterSeed }));
    assert.equal(digest(base.items), digest(await loadGuestSimulationItemCatalog()), '고정 비교용 과거 카탈로그 사용 금지');
    run.baseDigest = digest(base);
    run.catalog = digest(base.items);
    if (scenario === '--fixtures-only') {
      const variants = scenarios.map(key => scenarioInput(base, key));
      assert.equal(digest(base), run.baseDigest);
      assert.equal(new Set(variants.map(({ input }) => digest(input))).size, scenarios.length);
      assert.deepEqual(variants[0].input, base);
      assert.deepEqual(distribution([4, 3, 5, null, 1]), { n: 4, median: 3.5, max: 5 });
      const sample = [{ at: { sec: 8 }, kind: 'craft' }, { at: { sec: 14 }, kind: 'move', reason: 'growth_farm' }];
      assert.equal(gapReport(5, 25, sample, e => e.kind === 'craft').max, 17);
      const meter = tracker(base);
      const example = { day: 1, phase: 'night', matchSec: 5, survivors: base.survivors, dead: [] };
      meter.observe(example, { events: [] });
      const results = meter.finish({ events: [], finalFrame: example, evidence: { ending: { atSec: 5, outcome: 'no_survivors' } } });
      assert.equal(results.timeline.firstFight, null);
      assert.equal(results.timeline.firstFullReunion, null);
      assert.equal(results.firstNight.entrants, 24);
      const summary = summarize([{ ...results, status: 'complete' }, { status: 'failed' }, { status: 'unfinished' }]);
      assert.deepEqual(summary.status, { complete: 1, failed: 1, unfinished: 1 });
      assert.equal(summary.outcomes.no_survivors, 1);
      console.log(JSON.stringify({ fixtures: scenarios, edited: variants.map(v => v.edits.length), pass: true, matches: 0 }));
    } else {
      const { input, edits } = scenarioInput(base, scenario);
      Object.assign(run, { edits, input: digest(input), teamOne: input.survivors.filter(row => row.teamId === 'team:1')
        .map(row => ({ id: id(row), role: row.erRole, range: row.stats.attackRange })) });
      audit = tracker(input);
      const start = performance.now();
      const result = await runRandomIsolationMatch(JSON.stringify(input), { phaseOnly: true, onFrame: audit.observe });
      assert.equal(digest(input), run.input);
      console.log(JSON.stringify({ ...run, status: 'complete', elapsedMs: Math.round(performance.now() - start),
        ...audit.finish(result) }));
    }
  }
} catch (error) {
  const status = error.message.includes('must reach a real match ending') ? 'unfinished' : 'failed';
  console.log(JSON.stringify({ ...run, status, lastSec: audit?.lastSec(), error: error.message.slice(0, 320) }));
  process.exitCode = 1;
}
