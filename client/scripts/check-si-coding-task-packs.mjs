// Node-only catalogue, save and scoring checks. The browser harness separately
// verifies the production chunks and the UI that requests them.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { persistenceHarness } from './lib/game-persistence-harness.mjs';

const root = new URL('../src/app/games/si-coding-sim/', import.meta.url);
const data = new URL('_data/', root);
const imports = [];
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(root.href) && !/\.[a-z]+$/i.test(specifier)) {
      return nextResolve(specifier + '.js', context);
    }
    const resolved = nextResolve(specifier, context);
    if (!resolved.url.startsWith(data.href)) return resolved;
    return { ...resolved, format: 'module' };
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(data.href) || !url.endsWith('.json')) return nextLoad(url, context);
    if (url.includes('/task-pack-')) imports.push(url.split('/').at(-1));
    return { format: 'module', source: 'export default ' + readFileSync(new URL(url), 'utf8'), shortCircuit: true };
  },
});
const engine = await import(new URL('_lib/siCodingSimEngine.js', root));
const { prepareTaskPack, prepareSavedTaskPack } = await import(new URL('_lib/siCodingTaskPacks.js', root));
const { buildSiCodingSimStateViewModel } = await import(new URL('_lib/siCodingSimPlayViewModel.js', root));
const current = engine.createNewState({ runId: 'initial' });
const catalogue = engine.taskPackRows(current);
const allFiles = readdirSync(data).filter(name => name.startsWith('task-pack-')).sort();
assert.deepEqual(catalogue.map(pack => 'task-pack-' + pack.id + '.json').sort(), allFiles);
assert.equal(catalogue.filter(pack => pack.selected).length, 1);
assert.equal(catalogue.find(pack => pack.selected).id, engine.DEFAULT_TASK_PACK_ID);
buildSiCodingSimStateViewModel(current);
engine.summaryForState(current);
await prepareSavedTaskPack({ state: { activeTasks: [{ id: 'generated' }], taskSet: { packId: 'stepX' } } });
await assert.rejects(() => prepareTaskPack('stepNotRegistered'), /등록되지 않은/);
assert.deepEqual(imports, ['task-pack-stepAQ_AR.json']);
console.log('PASS picker, report, generated save and summary read only the default pack');

const row = { id: 'save', gameSlug: engine.GAME_SLUG, slotKey: engine.QUICK_SAVE_SLOT, version: engine.SAVE_VERSION };
for (const outcome of ['edit', 'logout', 'unmount', 'reject', 'ok']) {
  const next = { ...current, taskSet: { packId: 'stepU' }, runId: 'old-save', currentTaskId: '' };
  const started = Promise.withResolvers(), deferred = Promise.withResolvers();
  let applied = 0, accepted = 0, signedIn = true;
  const messages = [];
  const hooks = persistenceHarness({
    isCurrentAuthSession: () => signedIn,
    apiGet: async url => url.includes('?') ? { saves: [row] } : {
      save: { ...row, payload: { state: next } },
      acceptRevision() { accepted++; assert.equal(applied, 1); },
    },
  });
  const options = {
    ...row, state: current, token: 'fixture', showToast() {}, publish: message => messages.push(message),
    async prepareLoad(payload) {
      started.resolve();
      await deferred.promise;
      await prepareSavedTaskPack(payload);
    },
    normalizeState: engine.normalizeState,
    onLoaded(state) {
      applied++;
      assert.equal(state.runId, 'old-save');
      assert.equal(engine.getCurrentTask(state).id, engine.taskPackById('stepU').tasks[0].id);
    },
  };
  const loading = hooks.render(options).loadRun();
  await started.promise;
  assert.equal(accepted + applied, 0);
  if (outcome === 'edit') hooks.render({ ...options, state: { ...current } });
  if (outcome === 'unmount') hooks.unmount();
  if (outcome === 'logout') signedIn = false;
  if (outcome === 'reject') deferred.reject(new Error('offline'));
  else deferred.resolve();
  await loading;
  assert.equal(accepted, Number(outcome === 'ok'), outcome);
  assert.equal(applied, accepted, outcome);
  if (outcome === 'reject') assert.deepEqual(messages, ['offline']);
  if (outcome === 'edit') assert.match(messages[0], /현재 상태를 유지/);
}
console.log('PASS restore waits for assets and rejects stale edits, sessions, unmounts and failed loads');

let total = 0;
for (const entry of catalogue) {
  const original = JSON.parse(readFileSync(new URL('task-pack-' + entry.id + '.json', data), 'utf8'));
  const [first, second] = await Promise.all([prepareTaskPack(entry.id), prepareTaskPack(entry.id)]);
  assert.equal(first, second);
  assert.deepEqual(first.pack, original);
  assert.equal(entry.title, original.meta.title);
  assert.equal(entry.version, original.meta.version);
  assert.equal(entry.taskCount, original.tasks.length);
  assert.equal(entry.rewardScore, original.meta.contractRewardScore);
  const selected = engine.selectTaskPackAction(current, entry.id);
  assert.deepEqual(engine.getActiveTasks(selected), original.tasks);
  assert.equal(engine.getCurrentTask(selected).id, original.tasks[0].id);
  const submitted = original.tasks.reduce((state, task) => engine.submitTaskAction(state, task.id), selected);
  const payload = JSON.parse(JSON.stringify({ state: submitted }));
  await prepareSavedTaskPack(payload);
  const restored = engine.normalizeState(payload.state);
  assert.deepEqual(engine.summaryForState(restored), engine.summaryForState(submitted));
  assert.deepEqual(engine.getActiveTasks(restored), original.tasks);
  assert.deepEqual(restored.taskOutcomes, submitted.taskOutcomes);
  total += original.tasks.length;
}
assert.deepEqual(imports.sort(), allFiles);
console.log('PASS packs=' + catalogue.length + ' tasks=' + total + ' metadata, content, submission and save/restore');
