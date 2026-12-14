// Exercise the real checkpoint and persistence hook with in-memory transports.
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';

const base = new URL('../src/app/games/primitive-archive/', import.meta.url);
const game = await import(new URL('_lib/primitiveArchiveEngine.js', base));
const checkpoint = await import(new URL('_lib/primitiveArchiveCheckpoint.js', base));
const { archiveAccountRewardPreview } = await import(new URL('_lib/primitiveArchiveAccountRewards.js', base));
const { encodeStoredRun, decodeStoredRun, isValidRunState } = checkpoint;
const tier = process.argv.includes('--server')
  ? createRequire(import.meta.url)('../../server/routes/gameRecords.js').testing.archiveRewardTier : null;
const clone = value => JSON.parse(JSON.stringify(value));
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const now = '2026-01-01T00:00:00.000Z';
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return RealDate.parse(now); }
};
let seed = 1234;
Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

const snapshots = new Map();
let state = game.createNewState({ runId: 'audit', now });
const stats = [];
for (let i = 0; i <= 423; i++) {
  if (i) state = game.runAutoDayAction(state);
  if (![0, 25, 100, 200, 423].includes(i)) continue;
  assert.equal(state.day, i + 1);
  const original = JSON.stringify(state);
  const wire = clone(encodeStoredRun(state));
  const restored = decodeStoredRun(wire);
  assert.equal(JSON.stringify(state), original);
  assert.equal(JSON.stringify(restored), original);
  assert.ok(isValidRunState(restored));
  assert.deepEqual(game.normalizeState(restored), game.normalizeState(state));
  assert.deepEqual(encodeStoredRun(restored), wire);
  const raw = bytes({ state });
  const stored = bytes({ state: wire });
  if (!i) assert.equal(stored, raw);
  else assert.ok(stored < raw);
  if (i === 423) assert.ok(stored < raw / 2);
  snapshots.set(i + 1, clone(state));
  stats.push({ day: state.day, lines: state.log.length, members: state.lineage.members.length, raw, stored });
}
console.table(stats);
const middle = snapshots.get(201);
const late = snapshots.get(424);
const owner = 'guest';
const key = checkpoint.checkpointStorageKey(owner);
const legacyKey = checkpoint.legacyCheckpointStorageKey(owner);
const items = new Map();
const storage = { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
const envelope = { gameSlug: game.GAME_SLUG, saveVersion: game.SAVE_VERSION, owner, revision: 5, savedAt: now,
  current: middle, previous: snapshots.get(101) };
for (const schemaVersion of [1, 2]) {
  items.clear();
  const before = JSON.stringify({ ...envelope, schemaVersion });
  items.set(schemaVersion === 1 ? legacyKey : key, before);
  assert.deepEqual(checkpoint.readCheckpoint(storage, owner).checkpoint.current, middle);
  const write = checkpoint.writeCheckpoint(storage, owner, late, { expectedRevision: 5, forcePrevious: true });
  assert.deepEqual(write.checkpoint, { current: late, previous: middle });
  if (schemaVersion === 1) assert.equal(items.get(legacyKey), before);
  const fromDisk = checkpoint.readCheckpoint(storage, owner);
  assert.deepEqual(fromDisk.checkpoint, write.checkpoint);
  const swapped = checkpoint.restorePreviousCheckpoint(storage, owner, { expectedRevision: 6 });
  assert.deepEqual(swapped.checkpoint, { current: middle, previous: late });
  assert.deepEqual(checkpoint.readCheckpoint(storage, owner).checkpoint, swapped.checkpoint);
  assert.equal(checkpoint.writeCheckpoint(storage, owner, late, { expectedRevision: 6 }).status, 'conflict');
}
const disk = JSON.parse(items.get(key));
const expanded = { ...disk, current: middle, previous: late };
assert.ok(bytes(disk) < bytes(expanded) / 2);
console.log('PASS v1/v2 migration, swap, conflict, combined bytes', bytes(expanded), '->', bytes(disk));

for (const slot of ['current', 'previous']) {
  for (const corrupt of [
    run => { run.log.format = 'unknown'; },
    run => { run.log.refs[0] = run.log.parts.length; },
    run => { run.log.refs.pop(); },
    run => { run.log.parts[0] = 'x' + run.log.parts[0].slice(1); },
    run => { run.log.fingerprint.length = 1e9; },
    run => { run.log.fingerprint.hashA = 'bad'; },
    run => { run.lineage = middle.lineage; },
    run => { run.log = []; },
  ]) {
    const broken = clone(disk);
    corrupt(broken[slot]);
    const before = JSON.stringify(broken);
    items.set(key, before);
    assert.equal(checkpoint.readCheckpoint(storage, owner).status, 'corrupt');
    assert.equal(checkpoint.writeCheckpoint(storage, owner, late, { expectedRevision: 7 }).status, 'corrupt');
    assert.equal(checkpoint.restorePreviousCheckpoint(storage, owner, { expectedRevision: 7 }).status, 'corrupt');
    assert.equal(items.get(key), before);
  }
}
const invalid = encodeStoredRun({ ...late, founderHistory: { ...late.founderHistory, runId: 'wrong-run' } });
assert.equal(isValidRunState(decodeStoredRun(invalid)), false);
const legacy = clone(middle);
delete legacy.founderHistory;
delete legacy.lineage;
assert.equal(encodeStoredRun(legacy), legacy);
const unusual = { ...middle, log: ['한글 3.14 "문자" \\ \n 🪶', '', '001', ...middle.log] };
assert.deepEqual(decodeStoredRun(clone(encodeStoredRun(unusual))), unusual);
console.log('PASS malformed and cross-run history rejected, original bytes protected');

const hook = new URL('_hooks/usePrimitiveArchivePersistence.js', base).href;
const api = globalThis.__archiveStorage = { accepts: 0, posts: [] };
const stubs = {
  react: 'export const useState = v => [v, () => {}], useRef = current => ({ current });',
  '../../../../utils/api': [
    'const api = globalThis.__archiveStorage;',
    'export const captureAuthSession = () => ({}), isCurrentAuthSession = () => true;',
    'export const clearApiGetCache = () => {}, updateStoredUser = () => {};',
    'export const apiPut = async (_, body) => { api.save = JSON.parse(JSON.stringify(body)); };',
    'export const apiPost = async (_, body) => { api.posts.push(JSON.parse(JSON.stringify(body))); };',
    'export const apiGet = async path => path.includes("?") ? { saves: [api.slot] }',
    '  : { save: api.save, acceptRevision: () => api.accepts++ };',
  ].join('\n'),
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === hook && Object.hasOwn(stubs, specifier)) {
      return { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { default: invokePersistence } = await import(hook);
const applied = [];
const controls = state => invokePersistence({ state, token: 'fixture', setState: value => applied.push(value),
  setNewRunDifficulty() {}, setActionResult() {}, showToast() {} });
api.slot = { id: 'fixture', slotKey: game.QUICK_SAVE_SLOT };
api.save = { version: game.SAVE_VERSION, payload: { state: middle } };
await controls(late).loadRun();
assert.deepEqual(applied[0], game.normalizeState(middle));
await controls(applied[0]).saveRun();
const saved = clone(api.save);
assert.deepEqual(decodeStoredRun(saved.payload.state), clone(applied[0]));
assert.ok(bytes(saved.payload) < bytes({ state: middle }));
await controls(late).loadRun();
assert.deepEqual(applied[1], applied[0]);
await controls(applied[1]).saveRun();
assert.deepEqual(api.save, saved);
api.save.payload.state.log.refs[0] = -1;
await controls(late).loadRun();
assert.equal(api.accepts, 2);
assert.equal(applied.length, 2);
console.log('PASS save/load/resave, legacy slot, damaged slot never applied or acknowledged');

for (const mode of ['assisted', 'full', 'basic', 'developer', 'fail']) {
  const run = clone(mode === 'fail' ? late : middle);
  if (mode !== 'assisted') run.counters.autoDays = 0;
  if (mode === 'developer') run.devTools.used = true;
  if (mode === 'basic') {
    const core = rows => Object.fromEntries(rows.filter(row => row.archiveRequired).map(row => [row.id, true]));
    run.research.completed = core(game.TECHNOLOGY_TREE);
    run.civics.completed = core(game.CIVIC_TREE);
  }
  const settle = mode === 'fail' ? game.settleRunAction : game.completeArchiveAction;
  const result = settle(run);
  assert.equal(result.meta.lastSettledRunId, run.runId, mode);
  const wire = clone(encodeStoredRun(result));
  const restored = decodeStoredRun(wire);
  assert.deepEqual(restored, clone(result));
  assert.deepEqual(settle(restored).meta, result.meta);
  assert.deepEqual(game.runRecordStatus(restored), game.runRecordStatus(result));
  assert.deepEqual(archiveAccountRewardPreview(wire), archiveAccountRewardPreview(result));
  if (tier) {
    assert.equal(tier(wire), tier(result));
    assert.equal(tier(wire), ['developer', 'fail'].includes(mode) ? null : mode);
  }
  const before = api.posts.length;
  await controls(restored).recordRun();
  if (mode === 'developer') {
    assert.equal(api.posts.length, before);
    assert.equal(result.meta.lastAward, 0);
  } else {
    assert.equal(api.posts.length, before + 1);
    const record = api.posts.at(-1);
    assert.deepEqual(decodeStoredRun(record.payload.state), clone(game.normalizeState(result)));
    assert.equal(record.score, game.scoreState(result));
    assert.ok(bytes(record.payload) < bytes({ state: result }));
    if (tier) assert.equal(tier(record.payload.state), tier(result));
  }
}
console.log('PASS settlement, duplicate protection, score, reward eligibility and exclusion', tier ? '(server tier checked)' : '');
