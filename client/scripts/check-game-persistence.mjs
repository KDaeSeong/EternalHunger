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
await other('GET', detail);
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
assert.deepEqual(sent, [
  { result: 'clear', resultDetail: 'mission-clear', score: 42 },
  { result: 'none', resultDetail: 'ledger-score', score: 50 },
]);
console.log('PASS client gameplay results preserve intentional detail and common outcomes');
