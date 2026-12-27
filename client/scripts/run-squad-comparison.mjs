// From client: node scripts/run-squad-comparison.mjs <old-client> <output-dir> [parallelism] [--extended|--formation|--holdout|--clash-sample] [--baseline-only] [--base-catalog|--catalog-file=path] [--previous=folder]
// The baseline may be measured during development. Resume without --baseline-only after rebuilding the engine ID.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { HOLDOUT_CASES } from './lib/squad-life-outcomes.mjs';

const [old, folder, workers = '2', ...flags] = process.argv.slice(2);
// A prior candidate can supply the read-only baseline once the same engine
// and every original input, seed and lineup have been checked.
const saved = flags.filter(flag => flag.startsWith('--previous='));
const pinned = flags.filter(flag => flag.startsWith('--catalog-file='));
const options = flags.filter(flag => !saved.includes(flag) && !pinned.includes(flag));
assert.ok(pinned.length <= 1 && (!pinned.length || (pinned[0].length > '--catalog-file='.length
  && !options.includes('--base-catalog'))), 'Use one shared catalog source');
const sharedCatalog = pinned.length ? resolve(pinned[0].slice('--catalog-file='.length)) : '';
assert.ok(saved.length <= 1 && (!saved.length || saved[0].length > '--previous='.length));
const previous = saved.length ? resolve(saved[0].slice('--previous='.length)) : null;
assert.ok(options.every(option => ['--extended', '--formation', '--holdout', '--clash-sample', '--baseline-only', '--base-catalog'].includes(option)));
// --holdout runs only fresh 24-person rosters with two seeds and five rotations each.
const holdout = options.includes('--holdout');
const sample = options.includes('--clash-sample');
assert.ok(!sample || !holdout, 'The clash sample is drawn from the original ten lineups');
const formation = holdout || sample || options.includes('--formation');
const extended = formation || options.includes('--extended');
const baselineOnly = options.includes('--baseline-only');
assert.ok(old && folder && /^[1-8]$/.test(workers), 'Expected old-client, output-dir, and optional worker count (1-8)');
const current = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(folder);
const kit = resolve(current, 'src/app/simulation/_lib/guestDefaultSkills.js');
const scripts = ['rotation', 'tactics', 'skill-matches'];
const sources = scripts.map(name => readFileSync(resolve(current, 'scripts/audit-squad-' + name + '.mjs'), 'utf8'));
const tasks = [];
for (let i = 0; i < (holdout ? HOLDOUT_CASES.length * 10 : formation ? 100 : extended ? 80 : 40); i++) {
  const args = [Math.floor(i / 5), i % 5].map(String);
  // First seed of each original lineup. Rotate the selected assignment so
  // every rotation occurs twice. Never choose a replay by match outcome.
  if (sample && i % 10 !== Math.floor(i / 10) % 5) continue;
  tasks.push([0, args, 'base'], [0, args, 'next']);
}
if (!holdout && !sample) for (const [id, seed, roster] of [
  ['4', '1101', 'EVALUATION_SETUP:1789192220412'], ['3', '2202', 'FIXTURE:initial-roster'],
  ['5', '20261010', 'roster-1618'], ['7', '7203', 'roster-7203'],
]) {
  for (const style of ['ambush', 'avoid']) for (const version of ['base', 'next']) {
    tasks.push([1, [id, style, seed, roster], version]);
  }
}
if (!holdout && !sample) for (const style of ['balanced', 'attack', 'growth', 'ambush', 'avoid']) {
  for (const version of ['base', 'next']) tasks.push([2, [style], version]);
}
const roots = { base: resolve(old), next: resolve(current) };
const baseCatalog = resolve(roots.base, 'src/app/simulation/_generated/guestItemCatalog.generated.js');
// Historical samples may already have pinned the item definitions from a third
// revision. Apply those inputs to both runs, including a fresh baseline run.
if (sharedCatalog) {
  assert.ok(existsSync(sharedCatalog), 'Missing shared item catalog');
  console.log('Using the supplied item catalog for both engines. All input checks still apply.');
}
if (options.includes('--base-catalog')) {
  assert.ok(existsSync(baseCatalog), 'Expected baseline item catalog');
  console.log('Pinning original item inputs for both engines. Catalog changes require a separate production test.');
}
const engine = dir => readFileSync(resolve(dir, 'src/app/simulation/_generated/simulationEngineVersion.js'), 'utf8')
  .match(/'([a-f0-9]{64})'/)[1];
const versions = { base: engine(roots.base) };
const injectKit = !existsSync(resolve(roots.base, 'src/app/simulation/_lib/guestDefaultSkills.js'));
if (!baselineOnly) {
  versions.next = engine(roots.next);
  assert.notEqual(versions.base, versions.next);
}
const scheduled = baselineOnly ? tasks.filter(task => task[2] === 'base') : tasks;
mkdirSync(out, { recursive: true });
const filename = (index, version) => {
  const prefix = sample ? 'squad-clash-' : holdout ? 'squad-holdout-' : formation ? 'squad-formation-' : extended ? 'squad-cohesion-' : 'squad-play-';
  const prior = previous && version === 'base';
  return resolve(prior ? previous : out, prefix + scripts[index] + '-' + (prior ? 'next' : version) + '.jsonl');
};
assert.ok(!previous || previous !== out, 'The old directory must remain read-only.');
const key = (index, args, version) => [index, version, ...args.slice(0, index === 1 ? 3 : 2)].join('/');
const done = new Map();
function remember(index, version, row) {
  const args = [[row.index, row.rotation], [row.team, row.style, row.seed], [row.style]][index];
  const id = key(index, args, version);
  if (index === 0) assert.ok(row.teams.every(t => Number.isInteger(t.lostAfterExit) && Number.isInteger(t.afterBattleUses)), 'Outdated measurements ' + id);
  if (index === 0 && formation) assert.ok(row.teams.every(t => Number.isInteger(t.splitGrowth) && Number.isInteger(t.lostFocus)), 'Missing formation measurements ' + id);
  assert.equal(row.engine, versions[version], id);
  assert.ok(!done.has(id), 'Duplicate result ' + id);
  assert.ok(/^team:[1-8]$/.test(row.winner) && (row.end ?? row.seconds) > 0 && (row.count ?? row.eventCount) > 0, id);
  const fields = index === 1 ? ['roster', 'fixture', 'conditions'] : ['lineup', 'input'];
  for (const field of [...fields, 'input', 'events', 'frames', 'final', 'rng']) {
    assert.match(row[field], /^[a-f0-9]{64}$/, id + ' ' + field);
  }
  const other = done.get(key(index, args, version === 'base' ? 'next' : 'base'));
  if (other) {
    // Saved tactical inputs include the engine ID. Only 'conditions' strips that ID.
    for (const field of ['seed', ...fields]) assert.equal(row[field], other[field], id + ' ' + field);
  }
  if (index === 1) {
    const opposite = done.get(key(index, [row.team, row.style === 'avoid' ? 'ambush' : 'avoid', row.seed], version));
    if (opposite) {
      assert.equal(row.fixture, opposite.fixture, id + ' starting fixture');
      assert.notEqual(row.conditions, opposite.conditions, id + ' changed team order');
    }
  }
  done.set(id, row);
  return id;
}
for (const index of sources.keys()) for (const version of Object.keys(versions)) {
  const file = filename(index, version);
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').trim().split(/\r?\n/).filter(Boolean)) {
    remember(index, version, JSON.parse(line));
  }
}
const remaining = scheduled.filter(task => !done.has(key(...task)));
if (previous) assert.ok(!remaining.some(task => task[2] === 'base'), 'Incomplete read-only baseline');
assert.equal(done.size + remaining.length, scheduled.length);
function run(index, args, version) {
  return new Promise((accept, reject) => {
    const env = { ...process.env, NODE_NO_WARNINGS: '1' };
    delete env.EH_SQUAD_GUEST_SKILLS;
    env.EH_SQUAD_CATALOG_URL = sharedCatalog ? pathToFileURL(sharedCatalog).href
      : options.includes('--base-catalog') && version === 'next' ? pathToFileURL(baseCatalog).href : '';
    env.EH_SQUAD_EXTENDED = extended ? '1' : '0';
    env.EH_SQUAD_FORMATION = formation ? '1' : '0';
    env.EH_SQUAD_HOLDOUT = holdout ? '1' : '0';
    env.EH_SQUAD_LIFE_URL = new URL('./lib/squad-life-outcomes.mjs', import.meta.url).href;
    env.EH_SQUAD_CLASH_URL = sample ? new URL('./lib/squad-clashes.mjs', import.meta.url).href : '';
    env.EH_SQUAD_FORMATION_URL = new URL('./lib/squad-formation-metrics.mjs', import.meta.url).href;
    env.EH_SQUAD_METRICS_URL = new URL('./lib/squad-disengagement-metrics.mjs', import.meta.url).href;
    if (version === 'base' && injectKit) env.EH_SQUAD_GUEST_SKILLS = kit;
    const child = spawn(process.execPath, ['--input-type=module', '-', ...args], {
      cwd: resolve(roots[version], 'scripts'), env, windowsHide: true,
    });
    let output = '', errors = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk; });
    child.on('error', reject);
    child.stdin.on('error', reject);
    child.on('close', code => {
      if (code !== 0) return reject(new Error(key(index, args, version) + ' ' + errors.slice(-900)));
      try {
        const row = JSON.parse(output.trim());
        assert.equal(remember(index, version, row), key(index, args, version));
        appendFileSync(filename(index, version), JSON.stringify(row) + '\n');
        if (done.size === 1 || done.size % 5 === 0) console.log('Completed', done.size, 'of', scheduled.length);
        accept();
      } catch (error) { reject(error); }
    });
    child.stdin.end(sources[index]);
  });
}
async function worker() {
  while (remaining.length) await run(...remaining.shift());
}
console.log('Resuming with', done.size, 'of', scheduled.length);
await Promise.all(Array.from({ length: Number(workers) }, worker));
assert.equal(done.size, scheduled.length);
if (sample) {
  for (const version of baselineOnly ? ['base'] : ['base', 'next']) {
    const path = filename(0, version).replace(/squad-clash-rotation-(base|next)\.jsonl$/, 'squad-formation-rotation-$1.jsonl');
    const original = new Map(readFileSync(path, 'utf8').trim().split(/\r?\n/).map(line => {
      const row = JSON.parse(line);
      return [key(0, [row.index, row.rotation], version), row];
    }));
    assert.equal(original.size, 100, 'Run the original 100 rotations before sampling clashes');
    const counts = {};
    for (const [index, args, side] of scheduled) {
      if (side !== version) continue;
      const id = key(index, args, version);
      const { clashes, ...row } = done.get(id);
      assert.deepEqual(row, original.get(id), 'Original replay changed: ' + id);
      assert.ok(clashes && clashes.lethal <= clashes.clashes);
      assert.ok(clashes.kills >= clashes.firstSecond && clashes.kills >= clashes.beforeReply);
      assert.ok(clashes.unanswered + clashes.traded <= clashes.lethal);
      for (const [metric, value] of Object.entries(clashes)) counts[metric] = (counts[metric] || 0) + value;
    }
    console.log(JSON.stringify({ version, counts }));
  }
}
console.log('Complete', done.size, 'matched pairs', baselineOnly ? 0 : done.size / 2);
