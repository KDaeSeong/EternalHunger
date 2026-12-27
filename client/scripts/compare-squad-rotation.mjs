// node scripts/compare-squad-rotation.mjs before.jsonl after.jsonl [--extended|--formation|--holdout] [--targets]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SQUAD_STRATEGIES } from '../src/app/simulation/_lib/squadStrategyRuntime.js';
import { HOLDOUT_CASES } from './lib/squad-life-outcomes.mjs';

const styles = Object.keys(SQUAD_STRATEGIES);
const holdout = process.argv.includes('--holdout');
const formation = holdout || process.argv.includes('--formation');
const seedCount = holdout ? 2 * HOLDOUT_CASES.length : formation ? 20 : process.argv.includes('--extended') ? 16 : 8;
function summarize(filename) {
  const rows = readFileSync(filename, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.equal(rows.length, seedCount * styles.length);
  const fields = Object.keys(rows[0].teams[0]).sort();
  const results = new Map();
  const counts = Object.fromEntries([...styles, 'all'].map(key => [key, { wins: 0, games: 0 }]));
  const schedules = new Set(), seeds = new Map(), lineups = new Map();
  let eventCount = 0;
  for (const row of rows) {
    const { engine, index, seed, rotation, lineup, input, count, winner, teams } = row;
    assert.equal(engine, rows[0].engine);
    assert.ok(Number.isInteger(index) && index >= 0 && index < seedCount);
    if (holdout) assert.equal(seed, HOLDOUT_CASES[Math.floor(index / 2)][1 + index % 2], 'Unexpected holdout seed');
    assert.ok(Number.isInteger(rotation) && rotation >= 0 && rotation < 5);
    assert.ok([engine, input, lineup, row.events, row.frames, row.final, row.rng].every(h => /^[a-f0-9]{64}$/.test(h)));
    assert.equal(seeds.get(index) ?? seed, seed);
    assert.equal(lineups.get(index) ?? lineup, lineup);
    seeds.set(index, seed);
    lineups.set(index, lineup);
    assert.equal(teams.length, 8);
    assert.ok(teams.some(team => team.id === winner));
    assert.ok(row.end > 0 && count > 0);
    eventCount += count;
    const key = index + '/' + rotation;
    assert.ok(!results.has(key), 'Duplicate fixture ' + key);
    results.set(key, row);
    assert.deepEqual(teams.map(t => t.id).sort(), Array.from({ length: 8 }, (_, i) => 'team:' + (i + 1)));
    assert.deepEqual(styles.map(s => teams.filter(t => t.style === s).length).sort(), [1, 1, 2, 2, 2]);
    for (const team of teams) {
      assert.deepEqual(Object.keys(team).sort(), fields, 'Inconsistent metric definitions');
      const { id, style, ...stats } = team;
      const schedule = seed + '/' + id + '/' + style;
      assert.ok(!schedules.has(schedule), 'A team repeated its stance in this fixture');
      schedules.add(schedule);
      assert.ok(team.member >= team.isolated && team.member >= team.postGrowth && team.postGrowth >= team.postGrowthAlone);
      assert.ok(team.escaped <= team.chases && team.opens <= team.encounters && team.focus <= team.strikes);
      assert.ok(team.isolatedDeaths <= team.deaths);
      if (formation) {
        assert.equal(team.joint, team.sameTarget + team.lostFocus);
        assert.equal(team.split20, team.splitGrowth + team.splitSafety + team.splitTeam + team.splitOther + team.splitGoal);
        assert.equal(team.healStops, team.healDeath + team.healVictim + team.healControl + team.healRangeStops + team.healExit + team.healOther);
      }
      if (Object.hasOwn(team, 'lostAfterExit')) {
        assert.ok(team.lostAfterExit <= team.deaths && team.lostAfterExit <= team.retreatDeaths);
        assert.ok(team.lostAtExit + team.lostAtOrigin <= team.lostAfterExit);
        assert.ok(team.returnMoves <= team.retreatMoves && team.hitAfterExit <= team.retreatMoves);
        assert.ok(team.pursuits >= Math.max(team.pursuitDeaths, team.caught, team.pursuitKills));
        assert.ok(team.afterBattleHeals <= team.afterBattleUses);
      }
      if (seedCount === 16 || Object.hasOwn(team, 'reunions')) {
        assert.ok(team.reunions >= team.held20 + team.split20);
        assert.ok(team.retreatMoves >= team.retreatJoined + team.retreatAlone + team.retreatDeaths);
        assert.ok(team.healStops >= team.healRangeStops && team.opens >= team.isolatedOpens);
      }
      if (Object.hasOwn(team, 'dayOneMember')) {
        assert.ok(team.dayOneMember >= team.dayOneAlone && team.member >= team.dayOneMember);
        assert.ok(team.joint >= team.sameTarget);
        assert.ok(team.casts >= team.cancelled && team.healStarts >= team.healStops);
      }
      for (const total of [counts[style], counts.all]) {
        total.games++;
        total.wins += Number(id === winner);
        for (const [metric, value] of Object.entries(stats)) {
          assert.ok(Number.isFinite(value) && value >= 0);
          total[metric] = (total[metric] || 0) + value;
        }
      }
    }
  }
  assert.equal(new Set(seeds.values()).size, seedCount);
  assert.equal(new Set(lineups.values()).size, seedCount / 2);
  for (let i = 0; i < seedCount; i += 2) assert.equal(lineups.get(i), lineups.get(i + 1));
  assert.equal(counts.all.games, rows.length * 8);
  assert.equal(counts.all.wins, rows.length);
  assert.equal(counts.all.opens * 2, counts.all.encounters);
  for (const style of styles) assert.equal(counts[style].games, seedCount * 8);
  for (const total of Object.values(counts)) {
    for (const k of Object.keys(total)) total[k] = +total[k].toFixed(3);
  }
  const summary = { engine: rows[0].engine, eventCount, counts };
  // Separate support during combat from treatment when the enemy has left.
  // Legacy fixtures do not record the latter. Do not infer missing counters.
  if (rows.every(row => row.afterBattle)) {
    const care = { casts: 0, heals: 0, restored: 0 };
    for (const { afterBattle, teams } of rows) {
      for (const key of Object.keys(care)) {
        assert.ok(Number.isFinite(afterBattle[key]) && afterBattle[key] >= 0);
        care[key] += afterBattle[key];
      }
      assert.ok(Number.isInteger(afterBattle.casts) && Number.isInteger(afterBattle.heals)
        && afterBattle.heals <= afterBattle.casts && Boolean(afterBattle.heals) === Boolean(afterBattle.restored));
      const sum = key => teams.reduce((n, team) => n + team[key], 0);
      assert.ok(afterBattle.casts <= sum('healStarts') && afterBattle.heals <= sum('allyHeals'));
    }
    summary.healing = {
      inCombat: { casts: counts.all.healStarts - care.casts, heals: counts.all.allyHeals - care.heals },
      afterBattle: care,
    };
  }
  if (rows.some(row => row.healingByContext)) {
    const byContext = {};
    for (const kind of ['combat', 'afterBattle', 'revival']) {
      const totals = { casts: 0, heals: 0, cancelled: 0, restored: 0, overheal: 0 };
      for (const row of rows) {
        const entry = row.healingByContext?.[kind];
        assert.ok(entry && entry.heals + entry.cancelled <= entry.casts);
        for (const key of Object.keys(totals)) {
          assert.ok(Number.isFinite(entry[key]) && entry[key] >= 0);
          totals[key] += entry[key];
        }
      }
      byContext[kind] = totals;
    }
    for (const [key, field] of [['casts', 'healStarts'], ['heals', 'allyHeals'], ['cancelled', 'healStops']]) {
      assert.equal(Object.values(byContext).reduce((sum, row) => sum + row[key], 0), counts.all[field]);
    }
    for (const key of ['casts', 'heals']) assert.equal(byContext.combat[key], summary.healing.inCombat[key]);
    summary.healing.byContext = byContext;
  }
  if (rows.some(row => row.outcomes)) {
    summary.survival = {};
    for (const context of ['combat', 'afterBattle', 'revival']) {
      const total = {};
      for (const row of rows) {
        const cell = row.outcomes?.care[context];
        assert.equal(cell?.healed, row.healingByContext[context].heals);
        for (const h of [5, 20]) {
          assert.ok(cell['short' + h] + cell['died' + h] <= cell.healed);
          assert.ok(cell['hitAgain' + h] <= cell.healed);
        }
        for (const [metric, value] of Object.entries(cell)) {
          assert.ok(Number.isInteger(value) && value >= 0);
          total[metric] = (total[metric] || 0) + value;
        }
      }
      summary.survival[context] = total;
    }
    assert.equal(counts.all.firstDeaths + counts.all.repeatDeaths, counts.all.deaths);
    assert.equal(counts.all.combatAidDeaths20, summary.survival.combat.died20);
    assert.equal(rows.reduce((n, row) => n + row.outcomes.exits.length, 0), counts.all.lostAfterExit);
  }
  return { results, summary };
}
const [first, second] = process.argv.slice(2);
assert.ok(first && second, 'Provide two JSONL files generated by audit-squad-rotation.mjs');
const before = summarize(first);
const after = summarize(second);
assert.notEqual(before.summary.engine, after.summary.engine);
for (const [key, row] of before.results) {
  const other = after.results.get(key);
  for (const field of ['seed', 'rotation', 'lineup', 'input']) assert.equal(row[field], other[field], key + ' ' + field);
  assert.deepEqual(Object.keys(row.teams[0]).sort(), Object.keys(other.teams[0]).sort(), key + ' metric definitions');
  for (const team of row.teams) assert.equal(team.style, other.teams.find(t => t.id === team.id).style);
}
// Pool counts, never the percentages of teams with very different exposure.
// A death can be in several 20 s windows. Keep that rate separate from the
// one attributing the death only to the victim's most recent retreat.
function targetsForFormation() {
  assert.ok(formation, 'Targets require all formation counters');
  const rules = [
    ['sameTarget', 'all', 'sameTarget', ['joint'], '>=', 57],
    ['ambushTarget', 'ambush', 'sameTarget', ['joint'], '>=', 55],
    ['split20', 'all', 'split20', ['split20', 'held20'], '<=', 20],
    ['isolatedTime', 'all', 'isolated', ['member'], '<=', 12],
    ['isolatedDeaths', 'all', 'isolatedDeaths', ['deaths'], '<=', 11],
    ['healing', 'all', 'allyHeals', ['healStarts'], '>=', 85],
    ['balancedRetreatWindows', 'balanced', 'retreatDeaths', ['retreatMoves'], '<', 3.5],
    ['avoidRetreatWindows', 'avoid', 'retreatDeaths', ['retreatMoves'], '<', 2.5],
    ['lastRetreatDeaths', 'all', 'lostAfterExit', ['retreatMoves'], '<', null],
  ];
  return Object.fromEntries(rules.map(([name, style, metric, exposure, relation, threshold]) => {
    const rates = [before, after].map(({ summary }) => {
      const row = summary.counts[style];
      const total = exposure.reduce((sum, key) => sum + row[key], 0);
      assert.ok(Number.isFinite(row[metric]) && total > 0, 'Missing observation for ' + name);
      return { count: row[metric], total, percent: 100 * row[metric] / total };
    });
    const limit = threshold ?? rates[0].percent;
    const value = rates[1].percent;
    const met = relation === '>=' ? value >= limit : relation === '<=' ? value <= limit : value < limit;
    return [name, { before: rates[0], after: rates[1], relation, limit, met }];
  }));
}
const targets = process.argv.includes('--targets') ? targetsForFormation() : undefined;
console.log(JSON.stringify({ pairs: before.results.size, before: before.summary, after: after.summary, targets }));
