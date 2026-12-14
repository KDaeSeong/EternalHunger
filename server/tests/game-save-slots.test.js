const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const vm = require('node:vm');

const USER_A = '0000000000000000000000a1';
const USER_B = '0000000000000000000000b2';

function fixture({ rows = [] } = {}) {
  let committed = { rows: structuredClone(rows), userCounters: {}, uploads: {} };
  let transactionQueue = Promise.resolve();
  let nextId = rows.length + 1;
  let countBarrier = null;
  let failNextSlotWrite = false;
  const routes = new Map();

  function same(left, right) {
    if (left === undefined || right === undefined || left === null || right === null) return left === right;
    return String(left) === String(right);
  }

  function matches(row, filter) {
    return Object.entries(filter || {}).every(([key, value]) => {
      if (value && '$exists' in Object(value)) return Object.hasOwn(row, key) === value.$exists;
      if (value && '$gt' in Object(value)) return row[key] > value.$gt;
      if (value && '$gte' in Object(value)) return row[key] >= value.$gte;
      return same(row[key], value);
    });
  }

  function query(read, initialSession = null) {
    let session = initialSession;
    const result = {
      session(value) { session = value; return this; },
      select() { return this; },
      sort() { return this; },
      limit() { return this; },
      lean() { return this; },
      then(resolve, reject) {
        return Promise.resolve().then(() => read(session?.data || committed, session)).then(resolve, reject);
      },
    };
    return result;
  }

  function applyUpdate(target, update) {
    for (const [path, amount] of Object.entries(update?.$inc || {})) {
      target[path] = Number(target[path] || 0) + Number(amount || 0);
    }
  }

  const GameSaveSlot = {
    findOne(filter) {
      return query((data) => data.rows.find((row) => matches(row, filter)) || null);
    },
    countDocuments(filter) {
      return query(async (data, session) => {
        if (!session && countBarrier) await countBarrier.wait();
        return data.rows.filter((row) => matches(row, filter)).length;
      });
    },
    findOneAndUpdate(filter, update, options = {}) {
      return query((data) => {
        if (failNextSlotWrite) {
          failNextSlotWrite = false;
          throw new Error('injected slot write failure');
        }
        let row = data.rows.find((candidate) => matches(candidate, filter));
        if (!row && options.upsert) {
          row = { _id: String(nextId++).padStart(24, '0'), createdAt: new Date(0), updatedAt: new Date(0) };
          data.rows.push(row);
        }
        if (!row) return null;
        const patch = structuredClone(update?.$set || {});
        if (update?.$set?.userId) patch.userId = String(update.$set.userId);
        Object.assign(row, patch, { updatedAt: new Date(0) });
        return structuredClone(row);
      }, options.session || null);
    },
    deleteOne(filter, options = {}) {
      return query((data) => {
        const index = data.rows.findIndex((row) => matches(row, filter));
        if (index < 0) return { deletedCount: 0 };
        data.rows.splice(index, 1);
        return { deletedCount: 1 };
      }, options.session || null);
    },
  };

  const HungerWorkspaceUpload = {
    findOne(filter) {
      return query((data) => {
        const row = data.uploads[String(filter._id)];
        return row && matches(row, filter) ? structuredClone(row) : null;
      });
    },
    async updateOne(filter, update, options = {}) {
      const data = options.session?.data || committed;
      const id = String(filter._id);
      const row = data.uploads[id] || (options.upsert ? { _id: id } : null);
      if (!row || !matches(row, filter)) return { matchedCount: 0 };
      for (const [key, value] of Object.entries(update.$set || {})) {
        const [field, part] = key.split('.');
        if (part === undefined) row[field] = structuredClone(value);
        else row[field][part] = value;
      }
      for (const key of Object.keys(update.$unset || {})) delete row[key];
      data.uploads[id] = row;
      return { matchedCount: 1 };
    },
  };

  GameSaveSlot.db = {
    async transaction(run) {
      const previous = transactionQueue;
      let release;
      transactionQueue = new Promise((resolve) => { release = resolve; });
      await previous;
      const session = { data: structuredClone(committed) };
      try {
        const result = await run(session);
        committed = session.data;
        return result;
      } finally {
        release();
      }
    },
  };

  const User = {
    async updateOne(filter, update, options = {}) {
      assert.ok(options.session, 'game-save mutation marker must use the transaction session');
      assert.ok(Object.keys(update?.$inc || {}).some((key) => key.split('.').at(-1) === 'gameSaveMutationVersion'),
        'user update must increment the private gameSaveMutationVersion marker');
      const data = options.session.data;
      const userId = String(filter?._id || '');
      data.userCounters[userId] ||= {};
      applyUpdate(data.userCounters[userId], update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };

  const router = {
    get(path, handler) { routes.set(`GET ${path}`, handler); },
    post(path, handler) { routes.set(`POST ${path}`, handler); },
    put(path, handler) { routes.set(`PUT ${path}`, handler); },
    delete(path, handler) { routes.set(`DELETE ${path}`, handler); },
  };
  const routePath = require.resolve('../routes/gameSaves');
  const routeRequire = createRequire(routePath);
  const overrides = {
    express: { Router: () => router },
    '../models/GameSaveSlot': GameSaveSlot,
    '../models/HungerWorkspaceUpload': HungerWorkspaceUpload,
    '../models/User': User,
  };
  vm.runInNewContext(readFileSync(routePath, 'utf8'), {
    module: { exports: {} },
    Buffer,
    Date,
    Number,
    String,
    JSON,
    Math,
    process: { env: { GAME_SAVE_MAX_SLOTS_PER_GAME: '20', GAME_SAVE_MAX_BYTES: '1048576' } },
    console: { error() {} },
    require: (name) => overrides[name] || routeRequire(name),
  }, { filename: routePath });

  function response() {
    return {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
  }

  function id() { return String(nextId++).padStart(24, '0'); }

  return {
    id,
    data: () => committed,
    slots: () => structuredClone(committed.rows),
    setRows(value) { committed.rows = structuredClone(value); },
    failNextSave() { failNextSlotWrite = true; },
    enableConcurrentCountBarrier() {
      let arrivals = 0, release;
      const gate = new Promise((resolve) => { release = resolve; });
      countBarrier = { async wait() { arrivals += 1; if (arrivals === 2) release(); await gate; } };
    },
    async put({ userId = USER_A, gameSlug = 'primitive-archive', slotKey = 'slot', baseRevision, payload = { value: 1 } } = {}) {
      const res = response();
      await routes.get('PUT /:gameSlug/:slotKey')({
        user: { id: userId }, params: { gameSlug, slotKey },
        body: { payload, baseRevision, summary: { day: 1 }, saveName: slotKey, version: 'test' },
      }, res);
      return res;
    },
    async remove({ userId = USER_A, id: slotId } = {}) {
      const res = response();
      await routes.get('DELETE /:id')({ user: { id: userId }, params: { id: slotId } }, res);
      return res;
    },
    async request(method, path, { userId = USER_A, params = {}, query = {}, body } = {}) {
      const res = response();
      await routes.get(`${method} ${path}`)({ user: { id: userId }, params, query, body }, res);
      return res;
    },
  };
}

test('client revision state follows the active owner across deferred loads, deletion and recreation', async () => {
  const { createGamePersistence } = await import('../../client/src/utils/gamePersistence.js');
  const server = fixture();
  let userId = USER_A;
  const path = '/game-saves/company-report/quick';
  const gameRequest = createGamePersistence({
    capture: () => ({ scope: userId, revision: 1 }),
    current: session => session.scope === userId,
    confirmReplace: () => false,
    request: async (method, url, body) => {
      const direct = method === 'PUT';
      const params = direct ? { gameSlug: 'company-report', slotKey: 'quick' } : { id: url.split('?')[0].split('/')[2] };
      const res = await server.request(method, direct ? '/:gameSlug/:slotKey' : '/:id', { userId, params, body });
      if (res.statusCode >= 400) {
        throw Object.assign(new Error(res.body.error), { code: res.body.code, status: res.statusCode, response: { data: res.body } });
      }
      return structuredClone(res.body);
    },
  });
  const write = month => gameRequest('PUT', path, { payload: { state: { month } } });
  const first = await write(1);
  const detail = '/game-saves/' + first.save.id;
  assert.equal(Object.hasOwn(first.save, 'payload'), false);
  const pending = await gameRequest('GET', detail, null, { deferSaveRevision: true });
  assert.equal(pending.save.payload.state.month, 1);

  userId = USER_B;
  await assert.rejects(gameRequest('GET', detail), { status: 404 });
  const second = await write(2);
  assert.notEqual(second.save.id, first.save.id);
  userId = USER_A;
  await assert.rejects(write(3), { code: 'SAVE_CONFLICT' });
  pending.acceptRevision();
  await assert.rejects(write(4), { code: 'SAVE_CONFLICT' });
  assert.equal((await gameRequest('GET', detail)).save.payload.state.month, 1);
  await write(5);
  await gameRequest('DELETE', detail + '?origin=quick');
  const recreated = await write(6);
  assert.notEqual(recreated.save.id, first.save.id);

  userId = USER_B;
  assert.equal((await gameRequest('GET', '/game-saves/' + second.save.id)).save.payload.state.month, 2);
});

test('UTF-8 slot size accepts the exact default cap and rejects one more byte without changing the revision', async () => {
  const server = fixture();
  const cap = 1024 * 1024;
  const filler = '기록'.repeat(100000);
  const text = filler + 'x'.repeat(cap - Buffer.byteLength(JSON.stringify({ text: filler })));
  const first = await server.put({ payload: { text } });
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.save.payloadBytes, cap);
  const { revision, id } = first.body.save;
  const rejected = await server.put({ baseRevision: revision, payload: { text: text + 'x' } });
  assert.equal(rejected.statusCode, 413);
  const restored = await server.request('GET', '/:id', { params: { id } });
  assert.equal(restored.body.save.revision, revision);
  assert.equal(restored.body.save.payload.text, text);
});

function seededRows(count, { userId = USER_A, gameSlug = 'primitive-archive' } = {}) {
  return Array.from({ length: count }, (_, index) => ({
    _id: String(index + 1).padStart(24, '0'), userId, gameSlug,
    slotKey: `slot-${index}`, payload: { value: index }, payloadBytes: 11,
    summary: {}, saveName: `Slot ${index}`, version: 'old',
  }));
}

test('a compact save receipt keeps the revision and a later load still returns the full payload', async () => {
  const api = fixture();
  const payload = { state: { day: 17, journal: 'test'.repeat(24576) } };
  const response = await api.request('PUT', '/:gameSlug/:slotKey', {
    params: { gameSlug: 'primitive-archive', slotKey: 'slot' },
    body: { payload, summary: { day: 17 }, receiptOnly: true },
  });
  assert.equal(response.statusCode, 200);
  const { save } = response.body;
  assert.ok(save.id && save.revision);
  assert.equal(Object.hasOwn(save, 'payload'), false);
  assert.equal(save.payloadBytes, Buffer.byteLength(JSON.stringify(payload)));
  assert.equal(save.summary.day, 17);
  const loaded = await api.request('GET', '/:id', { params: { id: save.id } });
  assert.deepEqual(loaded.body.save.payload, payload);
  assert.equal(loaded.body.save.revision, save.revision);
  const update = await api.put({ baseRevision: save.revision, payload: { day: 18 } });
  assert.deepEqual(update.body.save.payload, { day: 18 });
  assert.notEqual(update.body.save.revision, save.revision);
});

test('concurrent creation at the per-game limit admits one slot only', async () => {
  const api = fixture({ rows: seededRows(19) });
  api.enableConcurrentCountBarrier();
  const replies = await Promise.all([
    api.put({ slotKey: 'parallel-a' }),
    api.put({ slotKey: 'parallel-b' }),
  ]);
  assert.deepEqual(replies.map((reply) => reply.statusCode).sort(), [200, 400]);
  assert.equal(api.slots().length, 20);
});

test('updating an existing key succeeds when its game is already full', async () => {
  const rows = seededRows(20);
  const api = fixture({ rows });
  const originalId = rows[0]._id;
  const reply = await api.put({ slotKey: 'slot-0', baseRevision: rows[0]._id + ':0:', payload: { refreshed: true } });
  assert.equal(reply.statusCode, 200);
  assert.equal(api.slots().length, 20);
  assert.equal(api.slots().find((row) => row._id === originalId).payload.refreshed, true);
});

test('deleting a slot frees capacity for a later save', async () => {
  const rows = seededRows(20);
  const api = fixture({ rows });
  assert.equal((await api.remove({ id: rows[0]._id })).statusCode, 200);
  assert.equal((await api.put({ slotKey: 'replacement' })).statusCode, 200);
  assert.equal(api.slots().length, 20);
});

test('capacity is scoped by account and game, and another account cannot delete a slot', async () => {
  const rows = [
    ...seededRows(20),
    ...seededRows(19, { gameSlug: 'kivotos-autochess' }).map((row, index) => ({ ...row, _id: String(100 + index).padStart(24, '0') })),
    ...seededRows(19, { userId: USER_B }).map((row, index) => ({ ...row, _id: String(200 + index).padStart(24, '0') })),
  ];
  const api = fixture({ rows });
  assert.equal((await api.put({ userId: USER_A, gameSlug: 'kivotos-autochess', slotKey: 'new-a' })).statusCode, 200);
  assert.equal((await api.put({ userId: USER_B, gameSlug: 'primitive-archive', slotKey: 'new-b' })).statusCode, 200);
  assert.equal((await api.put({ userId: USER_B, gameSlug: 'primitive-archive', slotKey: 'new-b-2' })).statusCode, 400);
  assert.equal((await api.put({ userId: USER_A, gameSlug: 'primitive-archive', slotKey: 'overflow' })).statusCode, 400);
  assert.equal((await api.remove({ userId: USER_B, id: rows[0]._id })).statusCode, 404);
  assert.ok(api.slots().some((row) => row._id === rows[0]._id));
});

test('a failed slot write rolls back the original row and mutation counter', async () => {
  const rows = seededRows(1);
  const api = fixture({ rows });
  const beforeRows = api.slots();
  const beforeCounter = structuredClone(api.data().userCounters);
  api.failNextSave();
  const reply = await api.put({ slotKey: 'slot-0', baseRevision: rows[0]._id + ':0:', payload: { shouldNotPersist: true } });
  assert.equal(reply.statusCode, 500);
  assert.deepEqual(api.slots(), beforeRows);
  assert.deepEqual(api.data().userCounters, beforeCounter);
});

function workspaceTransport(api) {
  const directPath = '/game-saves/hunger-games/workspace';
  const uploadPath = directPath + '/uploads';
  return {
    get: (requestPath) => {
      const url = new URL(requestPath, 'https://test.invalid');
      const [, , id, feature, part] = url.pathname.split('/');
      return api.request('GET', feature ? '/:id/hunger-workspace-parts/:part' : '/:id', {
        params: { id, part }, query: Object.fromEntries(url.searchParams),
      });
    },
    put: (requestPath, body) => {
      if (requestPath === directPath) return api.put({ gameSlug: 'hunger-games', slotKey: 'workspace', baseRevision: body.baseRevision, payload: body.payload });
      const [, uploadId, part] = requestPath.slice(uploadPath.length).split('/');
      return api.request('PUT', '/hunger-games/workspace/uploads/:uploadId/:part', { params: { uploadId, part }, body });
    },
    post: (requestPath, body) => requestPath === uploadPath
      ? api.request('POST', '/hunger-games/workspace/uploads', { body })
      : api.request('POST', '/hunger-games/workspace/uploads/:uploadId/complete', {
        params: { uploadId: requestPath.slice(uploadPath.length).split('/')[1] }, body,
      }),
  };
}

function apiResponse(call) {
  return async (...args) => {
    const response = await call(...args);
    if (response.statusCode >= 400) throw Object.assign(new Error(response.body.error), { status: response.statusCode });
    return response.body;
  };
}

test('large workspace completes and restores across the real client and server handlers', async () => {
  const { saveHungerWorkspace, loadHungerWorkspace } = await import('../../client/src/app/hungergames/_lib/hungerGameAccountSave.js');
  const api = fixture();
  const transport = workspaceTransport(api);
  const network = { apiPost: apiResponse(transport.post), apiPut: apiResponse(transport.put), apiGet: apiResponse(transport.get) };
  const limit = 6 * 1024 * 1024;
  const available = limit - Buffer.byteLength(JSON.stringify({ note: '' }));
  const payload = { note: '한'.repeat(Math.floor(available / 3)) + '!'.repeat(available % 3) };
  assert.equal(Buffer.byteLength(JSON.stringify(payload)), limit);
  assert.equal((await api.put({ payload })).statusCode, 413, 'other games keep the ordinary size limit');
  const saved = await saveHungerWorkspace({ payload, version: 'hunger-games.v1' }, network);
  assert.equal(saved.save.payloadBytes, limit);
  assert.equal(api.data().uploads[USER_A].parts, undefined, 'completed uploads discard their pending bytes');
  const loaded = await loadHungerWorkspace(saved.save.id, network);
  assert.equal(loaded.save.payload.note, payload.note, 'UTF-8 survives a multibyte split across chunks');
  const foreignRead = await api.request('GET', '/:id/hunger-workspace-parts/:part', {
    userId: USER_B, params: { id: saved.save.id, part: '0' }, query: { revision: loaded.transfer.revision },
  });
  assert.equal(foreignRead.statusCode, 404);
  await assert.rejects(saveHungerWorkspace({ payload: { note: payload.note + 'x' } }, network), /6 MiB/);

  await api.put({ gameSlug: 'hunger-games', slotKey: 'workspace', baseRevision: saved.save.revision, payload: { small: true } });
  const staleRead = await api.request('GET', '/:id/hunger-workspace-parts/:part', {
    params: { id: saved.save.id, part: '1' }, query: { revision: loaded.transfer.revision },
  });
  assert.equal(staleRead.statusCode, 409);
  assert.equal((await loadHungerWorkspace(saved.save.id, network)).save.payload.small, true);
});

test('partial, stale, and failed workspace uploads preserve the previous slot', async () => {
  const api = fixture();
  const original = await api.put({ gameSlug: 'hunger-games', slotKey: 'workspace', payload: { original: true } });
  const workspacePath = '/game-saves/hunger-games/workspace/uploads';
  const transport = workspaceTransport(api);
  const bytes = Buffer.from(JSON.stringify({ note: '소'.repeat(375000) }));
  const begin = () => transport.post(workspacePath, { payloadBytes: bytes.length, baseRevision: original.body.save.revision });
  const { body: first } = await begin();
  const firstPath = workspacePath + '/' + first.uploadId;
  assert.equal((await transport.post(firstPath + '/complete')).statusCode, 400);
  assert.equal(api.slots()[0].payload.original, true);

  const { body: second } = await begin();
  const secondPath = workspacePath + '/' + second.uploadId;
  const firstPart = { data: bytes.subarray(0, second.partBytes).toString('base64') };
  assert.equal((await transport.put(firstPath + '/0', firstPart)).statusCode, 409);
  assert.equal((await transport.put(secondPath + '/0', firstPart)).statusCode, 200);
  assert.equal((await transport.put(secondPath + '/0', firstPart)).statusCode, 200, 'a repeated part is idempotent');
  assert.equal((await transport.put(secondPath + '/1', { data: bytes.subarray(second.partBytes).toString('base64') })).statusCode, 200);
  api.failNextSave();
  assert.equal((await transport.post(secondPath + '/complete')).statusCode, 500);
  assert.equal(api.slots()[0].payload.original, true);
  const result = await transport.post(secondPath + '/complete');
  const receipt = await transport.post(secondPath + '/complete');
  assert.equal(result.statusCode, 200);
  assert.equal(receipt.body.save.id, result.body.save.id);
  assert.equal(receipt.body.save.payloadBytes, result.body.save.payloadBytes);
  assert.equal(api.slots().length, 1);
});

test('a workspace upload cannot overwrite a slot changed in another tab', async () => {
  const api = fixture();
  const directPath = '/game-saves/hunger-games/workspace';
  const transport = workspaceTransport(api);
  const original = await transport.put(directPath, { payload: { original: true } });
  const bytes = Buffer.from(JSON.stringify({ oldDraft: true }));
  const { body } = await transport.post(directPath + '/uploads', { payloadBytes: bytes.length, baseRevision: original.body.save.revision });
  const uploadPath = directPath + '/uploads/' + body.uploadId;
  assert.equal((await transport.put(uploadPath + '/0', { data: bytes.toString('base64') })).statusCode, 200);
  const newer = await transport.put(directPath, { baseRevision: original.body.save.revision, payload: { newEdit: true } });
  assert.equal(newer.body.save.id, original.body.save.id);
  assert.equal(newer.body.save.updatedAt.getTime(), original.body.save.updatedAt.getTime());
  assert.equal((await transport.post(uploadPath + '/complete')).statusCode, 409);
  assert.equal(api.slots()[0].payload.newEdit, true);
});

test('stale writers cannot replace, resurrect or overwrite a recreated slot', async () => {
  const api = fixture();
  const first = (await api.put({ payload: { day: 10 } })).body.save;
  const read = await api.request('GET', '/:id', { params: { id: first.id } });
  assert.equal(read.body.save.revision, first.revision);
  const current = await api.put({ baseRevision: first.revision, payload: { day: 13 } });
  assert.equal(current.statusCode, 200);
  assert.notEqual(current.body.save.revision, first.revision);
  for (const baseRevision of [undefined, '', first.revision]) {
    const stale = await api.put({ baseRevision, payload: { day: 11 } });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.body.code, 'SAVE_CONFLICT');
    assert.equal(stale.body.current.revision, current.body.save.revision);
    assert.equal(api.slots()[0].payload.day, 13);
  }
  await api.remove({ id: first.id });
  assert.equal((await api.put({ baseRevision: first.revision })).statusCode, 409);
  assert.equal((await api.put({ baseRevision: '' })).statusCode, 200);
  assert.equal((await api.put({ baseRevision: first.revision })).statusCode, 409);
});
