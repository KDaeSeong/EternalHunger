// Run the local Eternal Hunger checks without launching a dev server or using
// a profile. The production build, server tests and actual matches are separate.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const names = ['check:eternal-hunger:chain', 'check:squad-ai', 'check:observer-battle',
  'check:observer-strategy-matches', 'check:combat-decision-match', 'check:custom-shared-growth:match',
  'check:simulation-phase-worker:finite-transport', 'check:simulation-replay', 'check:run-comparison',
  'check:team-observer', 'check:observer-memory', 'check:gameplay-perks', 'check:single-map-contract',
  'check:completion-experience'];
const external = new Set(['build', 'check:runtime:sweep', 'check:simulation-archive-quota']);
const steps = new Set();
const visited = new Set();
function visit(name) {
  if (visited.has(name)) return;
  visited.add(name);
  assert.ok(scripts[name], 'Missing script ' + name);
  if (external.has(name)) return;
  for (const command of scripts[name].split(/\s+&&\s+/)) {
    const ref = /^npm run ([\w:-]+)$/.exec(command);
    if (ref) visit(ref[1]);
    else {
      assert.match(command, /^node (?:--expose-gc )?\.\/scripts\/[\w-]+\.mjs(?: --[\w-]+)*$/, 'Unexpected command ' + command);
      steps.add(command);
    }
  }
}
names.forEach(visit);
const args = process.argv.slice(2);
assert(args.every(a => /^--(?:list|jobs=[12]|only=[\w,-]+)$/.test(a)), 'Expected --list, --only=check-a,check-b or --jobs=1|2');
const only = args.find(a => a.startsWith('--only='))?.slice(7).split(',');
const jobs = Number(args.find(a => a.startsWith('--jobs='))?.slice(7) || 1);
const nameOf = command => command.match(/scripts\/([\w-]+)\.mjs/)[1];
if (only) for (const name of only) assert([...steps].some(cmd => nameOf(cmd) === name), 'Unknown check ' + name);
const queue = [...steps].filter(command => !only || only.includes(nameOf(command)));
console.log(JSON.stringify({ rootCommands: names, reached: visited.size, unique: steps.size, selected: queue.length,
  separate: [...external], only: only || null, jobs }));
if (args.includes('--list')) {
  for (const command of queue) console.log(command);
} else {
  const failed = [];
  async function run(command) {
    const start = Date.now();
    const child = spawn(process.execPath, command.split(' ').slice(1), { cwd: root, windowsHide: true,
      env: { ...process.env, NODE_NO_WARNINGS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let firstError = '', tail = '';
    const collect = chunk => { tail = (tail + chunk).slice(-1800); };
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', chunk => {
      if (firstError.length < 1000) firstError = (firstError + chunk).slice(0, 1000);
      collect(chunk);
    });
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    console.log(JSON.stringify({ command, code, elapsed: Date.now() - start, ...(code === 0 ? {} : { firstError, tail }) }));
    if (code !== 0) failed.push(command);
  }
  const count = queue.length;
  const version = 'node ./scripts/generate-simulation-version.mjs';
  if (queue.includes(version)) {
    queue.splice(queue.indexOf(version), 1);
    await run(version);
    assert.equal(failed.length, 0);
  }
  const runNext = async () => { while (queue.length) await run(queue.shift()); };
  await Promise.all(Array.from({ length: jobs }, runNext));
  console.log(JSON.stringify({ count, passed: count - failed.length, failed }));
  process.exitCode = failed.length ? 1 : 0;
}
