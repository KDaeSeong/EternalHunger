import { persistenceHarness } from './lib/game-persistence-harness.mjs';
import assert from 'node:assert/strict';
import { createGamePersistence } from '../src/utils/gamePersistence.js';

const slot = '/game-saves/primitive-archive/quick';
const id = 'a'.repeat(24);
const detail = '/game-saves/' + id;
const calls = [];
let owner = 'a';
let saved;
let prompts = 0;
function tab(replace = false) {
  return createGamePersistence({
    capture: () => ({ scope: owner, revision: 1 }), current: s => s.scope === owner,
    confirmReplace: () => { prompts++; return replace; },
    request: async (method, url, body) => {
      calls.push({ method, url, body });
      if (method === 'GET') return url === detail ? { save: saved } : { saves: [saved] };
      if (body.baseRevision !== (saved?.revision ?? '')) {
        throw Object.assign(Error('conflict'), { code: 'SAVE_CONFLICT', response: { data: { current: saved } } });
      }
      saved = { id, gameSlug: 'primitive-archive', slotKey: 'quick', revision: String(calls.length), day: body.day };
      return { save: saved };
    },
  });
}
const first = tab();
const other = tab(true);
await first('PUT', slot, { day: 10 });
assert.equal(calls.at(-1).body.receiptOnly, true);
await other('GET', detail);
assert.equal(calls.at(-1).body, undefined);
await first('PUT', slot, { day: 13 });
await other('GET', '/game-saves?gameSlug=primitive-archive');
await assert.rejects(other('PUT', slot, { day: 11 }), { code: 'SAVE_CONFLICT' });
assert.equal(saved.day, 13);
assert.equal(prompts, 0);
await other('GET', detail);
await other('PUT', slot, { day: 14 });
assert.equal(saved.day, 14);
owner = 'b';
await assert.rejects(first('PUT', slot, { day: 1 }), { code: 'SAVE_CONFLICT' });
assert.equal(calls.at(-1).body.baseRevision, '');
owner = 'a';
await tab(true)('PUT', slot, { day: 1 });
assert.equal(saved.day, 1);
assert.equal(prompts, 2);
console.log('PASS save revision tracking, conflict, reload, account boundary and explicit replacement');

const sent = [];
const post = createGamePersistence({
  request: async (method, url, body) => { sent.push(body); },
});
await post('POST', '/game-records/ba-srpg', { result: 'mission-clear', score: 42 });
await post('POST', '/game-records/company-report', { result: 'ledger-score', score: 50 });
await post('POST', '/game-records/company-report', { result: 'ledger-score', score: 51, receiptOnly: false });
await post('POST', '/game-rooms/room/records', { result: 'room-result' });
assert.deepEqual(sent, [
  { result: 'clear', resultDetail: 'mission-clear', score: 42, receiptOnly: true },
  { result: 'none', resultDetail: 'ledger-score', score: 50, receiptOnly: true },
  { result: 'none', resultDetail: 'ledger-score', score: 51, receiptOnly: false },
  { result: 'room-result' },
]);
console.log('PASS client gameplay results preserve intentional detail and common outcomes');

const reading = tab();
await reading('GET', detail);
await first('GET', detail);
await first('PUT', slot, { day: 15 });
const { acceptRevision } = await reading('GET', detail, null, { deferSaveRevision: true });
await assert.rejects(reading('PUT', slot, { day: 12 }), { code: 'SAVE_CONFLICT' });
assert.equal(saved.day, 15);
acceptRevision();
await reading('PUT', slot, { day: 16 });
assert.equal(saved.day, 16);

const entry = { id, gameSlug: 'fixture', slotKey: 'quick', version: 'v1' };
let profile = 'user-a';
let loadCount = 0;
let adopted = 0;
let finishLoad;
let finishRecord;
let recorded = 0;
const h = persistenceHarness({
  captureAuthSession: () => ({ scope: profile }),
  isCurrentAuthSession: session => session.scope === profile,
  apiGet: async (path, options) => {
    if (path.startsWith('/game-saves?')) return { saves: [entry] };
    loadCount++;
    assert.equal(options.deferSaveRevision, true);
    return new Promise(resolve => { finishLoad = body => resolve({ save: { ...entry, ...body }, acceptRevision: () => { adopted++; } }); });
  },
  apiPost: () => new Promise(resolve => { finishRecord = resolve; }),
});
const notices = [];
const loaded = [];
const config = {
  ...entry, token: 'cookie', state: { runId: 'current' },
  normalizeState: value => value, onLoaded: data => loaded.push(data), publish: msg => notices.push(msg),
  showToast: () => {}, getPlayTimeSec: () => 1, summaryForState: () => ({}),
  onRecorded: () => recorded++,
};
const good = { payload: { state: { runId: 'restored' } } };
let view = h.render(config);
let pending = view.loadRun();
await view.loadRun();
await new Promise(resolve => setImmediate(resolve));
assert.equal(loadCount, 1);
profile = 'user-b';
finishLoad(good);
await pending;
assert.equal(notices.length, 0);
view = h.render(config);
pending = view.loadRun();
await new Promise(resolve => setImmediate(resolve));
const changed = { ...config, state: { runId: 'newer' } };
view = h.render(changed);
finishLoad(good);
await pending;
assert.match(notices.at(-1), /진행이 변경/);
for (const body of [{ ...good, id: 'wrong' }, { ...good, version: 'v2' }, { payload: {} }, { payload: { state: {} } }]) {
  pending = view.loadRun();
  await new Promise(resolve => setImmediate(resolve));
  finishLoad(body);
  await pending;
}
assert.equal(adopted, 0);
assert.equal(loaded.length, 0);
pending = view.loadRun();
await new Promise(resolve => setImmediate(resolve));
finishLoad(good);
await pending;
assert.equal(loaded[0].runId, 'restored');
assert.equal(adopted, 1);
pending = view.recordRun();
view = h.render(config);
finishRecord({});
await pending;
assert.equal(recorded, 0);
pending = view.recordRun();
finishRecord({});
await pending;
assert.equal(recorded, 1);
pending = view.loadRun();
await new Promise(resolve => setImmediate(resolve));
h.unmount();
finishLoad(good);
await pending;
assert.equal(adopted, 1);
assert.equal(loaded.length, 1);
console.log('PASS quick-save accounts, delayed loads, invalid data, rejected revisions, late records and unmount');
