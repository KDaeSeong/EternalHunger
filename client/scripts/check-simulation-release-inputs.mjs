import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { GUEST_ITEM_CATALOG as items, GUEST_ITEM_CATALOG_META as catalog } from '../src/app/simulation/_generated/guestItemCatalog.generated.js';
import { SIMULATION_ENGINE_VERSION } from '../src/app/simulation/_generated/simulationEngineVersion.js';
import { ETERNAL_HUNGER_SOUNDTRACK } from '../src/app/simulation/_lib/eternalHungerSoundtrack.js';
import { LUMIA_MINIMAP_REFERENCE_IMAGE as map } from '../src/app/simulation/_lib/simulationConstants.js';
import { gameBgmRenderedTrack } from '../src/app/games/_lib/gameBgmRenderedTracks.js';
const { itemIcon } = await import('../src/app/simulation/_lib/simulationCommon.js');
const { createSimulationRunInput, prepareSimulationRunInput } = await import('../src/app/simulation/_lib/simulationReplayRuntime.js');

const root = new URL('../', import.meta.url);
const file = path => new URL(path, root);
const read = path => readFileSync(file(path));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
const files = ['src/app/simulation/tacticalSkillTable.js', '../shared/marketItemPolicy.cjs'];
for (const dir of ['src/app/simulation/_lib', 'src/utils']) {
  for (const name of readdirSync(file(dir + '/'))) if (name.endsWith('.js')) files.push(dir + '/' + name);
}
const engine = createHash('sha256');
for (const path of files.sort()) engine.update(path).update('\0').update(read(path).toString().replaceAll('\r\n', '\n')).update('\0');
assert.equal(engine.digest('hex'), SIMULATION_ENGINE_VERSION, '생성된 엔진 지문과 현재 입력이 다릅니다.');
assert.equal(digest(read('../' + catalog.sourcePath)), catalog.sourceSha256);
assert.equal(digest(read('../' + catalog.normalizerPath)), catalog.normalizerSha256);
assert.equal(digest(JSON.stringify(items)), catalog.catalogSha256);
assert.equal(items.length, catalog.itemCount);
assert.equal(items.filter(row => row.recipe?.ingredients?.length).length, catalog.recipeCount);
const image = read('public' + map.src);
assert.equal(image.readUInt32BE(16), map.sourceSize.width);
assert.equal(image.readUInt32BE(20), map.sourceSize.height);
assert.match(read('public/Images/default_image.svg').toString(), /<svg\b/);
assert.equal(itemIcon(null), '📦');
assert.ok(items.every(row => itemIcon(row)));
const manifest = JSON.parse(read('public/audio/eternal-hunger/manifest.json'));
assert.equal(manifest.sampleLibrary.license, 'CC0-1.0');
assert.equal(manifest.tracks.length, 9);
for (const row of ETERNAL_HUNGER_SOUNDTRACK) {
  const source = manifest.tracks.find(track => track.theme === row.theme);
  const selected = gameBgmRenderedTrack(row.theme);
  assert.equal(selected.assetKey, 'audio/eternal-hunger/' + source.file);
  assert.equal(selected.loop, true);
}
const oldFetch = globalThis.fetch;
try {
  globalThis.fetch = () => { throw new Error('외부 파일 없이 시작해야 합니다.'); };
  const withoutAssets = createSimulationRunInput({ settings: { matchMode: 'solo' },
    activeMap: { _id: 'fixture', zones: [{ zoneId: 'missing', name: '시험 구역' }] },
    survivors: [{ _id: 'local-a', hp: 100 }, { _id: 'local-b', hp: 100 }],
    publicItems: items.slice(0, 4), runSeed: 'no-external-art' }, null);
  const prepared = prepareSimulationRunInput(withoutAssets);
  assert.equal(prepared.state.survivors.length, 2);
  assert.equal(prepared.helpers.getZoneName('missing'), '시험 구역');
} finally { globalThis.fetch = oldFetch; }
console.log(JSON.stringify({ localBase: commit, engine: SIMULATION_ENGINE_VERSION, engineFiles: files.length,
  catalog: catalog.catalogSha256, items: items.length, recipes: catalog.recipeCount,
  map: digest(image).slice(0, 12), musicScenes: manifest.tracks.length, externalRequests: 0 }));
