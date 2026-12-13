const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedGameSlug, guardRoomCreate, LIMITS } = require('../utils/gameStoragePolicy');

function response() {
  return {
    statusCode: 200, body: null, headers: {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    set(key, value) { this.headers[key] = value; return this; },
  };
}

test('built-in slugs pass without a lookup; others need a visible admin candidate', async () => {
  let lookups = 0;
  const Model = { exists: async (filter) => { lookups += 1; return filter.slug === 'approved-candidate' ? { _id: 1 } : null; } };
  assert.equal(await isAllowedGameSlug('primitive-archive', { GameCatalogEntry: Model }), true);
  assert.equal(lookups, 0);
  assert.equal(await isAllowedGameSlug('approved-candidate', { GameCatalogEntry: Model }), true);
  assert.equal(await isAllowedGameSlug('random-slug-1', { GameCatalogEntry: Model }), false);
  assert.equal(await isAllowedGameSlug('', { GameCatalogEntry: Model }), false);
});

test('room creation stops at the open-room cap for one host', async () => {
  const GameRoom = { countDocuments: async () => LIMITS.openRoomsPerHost };
  const res = response();
  assert.equal(await guardRoomCreate(res, { userId: 'u1', gameSlug: 'twenty-questions', GameRoom }), false);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'ROOM_LIMIT');
});
