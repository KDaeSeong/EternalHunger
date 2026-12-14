import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const games = fileURLToPath(new URL('../src/app/games/', import.meta.url));
const entries = {
  'primitive-archive': 'primitiveArchiveEngine.js',
  'ba-srpg': 'baSrpgEngine.js',
  'schale-idle-rpg': 'schaleIdleEngine.js',
  'company-report': 'companyReportEngine.js',
  'dual-academy-tcg': 'tcgDuelEngine.js',
  'school-simulator': 'schoolSimulatorEngine.js',
  'si-coding-sim': 'siCodingSimEngine.js',
  'tonkatsu-teacher': 'tonkatsuTeacherEngine.js',
  'ba-vanguard': 'baVanguardCatalog.js',
  'racing-logos-demo': 'racingLogosEngine.js',
  'rail3d-sim': 'rail3dEngine.js',
};

// Include named re-exports and extensionless imports in the dependency graph.
function localImports(file) {
  const source = readFileSync(file, 'utf8');
  const imports = ts.preProcessFile(source, true, true).importedFiles;
  return imports.filter(({ fileName }) => fileName.startsWith('.')).map(({ fileName }) => {
    const resolved = resolve(dirname(file), fileName);
    return resolved.endsWith('.js') ? resolved : resolved + '.js';
  });
}

const boundaries = [
  ...Object.entries(entries),
  ['primitive-archive', 'primitiveArchiveData.js', 'data'],
];
for (const [slug, name, folder = 'engine'] of boundaries) {
  const game = join(games, slug);
  const entry = join(game, '_lib', name);
  const internal = join(game, '_lib', folder) + sep;
  const modules = new Set();
  const edges = new Map();
  for (const item of readdirSync(game, { recursive: true })) {
    if (!/\.jsx?$/.test(item)) continue;
    const file = join(game, item);
    if (file.startsWith(internal)) modules.add(file);
    const imports = localImports(file);
    if (file !== entry && !file.startsWith(internal)) {
      for (const target of imports) {
        assert.ok(!target.startsWith(internal), `${slug}/${item} must import through ${name}`);
      }
    }
    edges.set(file, imports);
  }
  assert.ok(modules.size, `${slug} has no engine modules`);
  const visited = new Set();
  const stack = new Set();
  function visit(file) {
    if (visited.has(file)) return;
    if (stack.has(file)) {
      assert.fail([...stack, file].map(f => relative(game, f)).join(' -> '));
    }
    stack.add(file);
    for (const dependency of edges.get(file)) {
      if (dependency.startsWith(internal)) assert.ok(modules.has(dependency), dependency);
      if (edges.has(dependency)) visit(dependency);
    }
    stack.delete(file);
    visited.add(file);
  }
  visit(entry);
  for (const file of modules) assert.ok(visited.has(file), `Unreachable module: ${file}`);
  console.log(`PASS ${slug} · ${modules.size} ${folder} modules`);
}
