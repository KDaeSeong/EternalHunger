// node scripts/compare-squad-rotation.mjs before.jsonl after.jsonl [--extended|--formation]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SQUAD_STRATEGIES } from '../src/app/simulation/_lib/squadStrategyRuntime.js';

const styles = Object.keys(SQUAD_STRATEGIES);
const seedCount = process.argv.includes('--formation') ? 20 : process.argv.includes('--extended') ? 16 : 8;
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
      if (seedCount === 20) {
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
  return { results, summary: { engine: rows[0].engine, eventCount, counts } };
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
console.log(JSON.stringify({ pairs: before.results.size, before: before.summary, after: after.summary }));
