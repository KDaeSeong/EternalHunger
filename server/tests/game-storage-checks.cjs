const assert = require('node:assert/strict');

// Registered only inside the dedicated loopback save-slot fixture, which
// verifies ownership of the test database and runs two independent servers.
module.exports = function registerChecks(acceptance, fixture) {
  acceptance('trade failure rolls back both players, then concurrent retries settle once', async () => {
    const { User, fixtureUsers, mongoose, requestMain, requestWorker, workerServers } = fixture();
    const Trade = require('../models/TradeOffer');
    const Character = require('../models/Characters');
    const sellerId = fixtureUsers.isolation._id;
    const buyerId = fixtureUsers.primary._id;
    const itemId = new mongoose.Types.ObjectId();
    const [seller, buyer] = await Character.create([
      { userId: sellerId, name: 'Seller', inventory: [{ itemId, qty: 1 }] },
      { userId: buyerId, name: 'Buyer', inventory: [] },
    ]);
    await User.updateOne({ _id: buyerId }, { $set: { credits: 100 } });
    await User.updateOne({ _id: sellerId }, { $set: { credits: 40 } });
    const offer = await Trade.create({
      fromUserId: sellerId, fromCharacterId: seller._id, wantCredits: 25, give: [{ itemId, qty: 1 }],
    });
    const path = '/trades/' + offer.id + '/accept';
    const options = { method: 'POST', body: { toCharacterId: buyer.id } };
    const state = async () => [
      (await Trade.findById(offer.id)).status,
      (await User.findById(sellerId)).credits, (await User.findById(buyerId)).credits,
      (await Character.findById(seller.id)).inventory.length, (await Character.findById(buyer.id)).inventory.length,
    ];
    const save = Character.prototype.save;
    try {
      Character.prototype.save = async function (...args) {
        if (this.id === buyer.id) throw new Error('fixture: late inventory failure');
        return save.apply(this, args);
      };
      assert.equal((await requestMain(path, options)).status, 500);
    } finally {
      Character.prototype.save = save;
    }
    assert.deepEqual(await state(), ['open', 40, 100, 1, 0]);
    const attempts = await Promise.all(workerServers.map(worker => requestWorker(worker, path, options)));
    assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
    assert.deepEqual(await state(), ['accepted', 65, 75, 0, 1]);
  });

  acceptance('personal result identity, exact record cap, sorted pagination and deletion across workers', async () => {
    const { fixtureUsers, requestMain, requestWorker, workerServers } = fixture();
    const Record = require('../models/GamePlayRecord');
    const gameSlug = 'ba-srpg';
    const userId = fixtureUsers.primary._id;
    const path = '/game-records/' + gameSlug;
    const entry = { title: 'mission', result: 'mission-clear', clientRunId: 'run-1', score: 2000 };
    const writes = await Promise.all(workerServers.map(worker => requestWorker(worker, path, { method: 'POST', body: entry })));
    assert.deepEqual(writes.map(r => r.status).sort(), [200, 201]);
    assert.equal(writes[0].body.record.id, writes[1].body.record.id);
    assert.equal(writes[0].body.record.result, 'clear');
    assert.equal(writes[0].body.record.resultDetail, 'mission-clear');
    await Record.collection.insertMany(Array.from({ length: 998 }, (_, i) => ({
      gameSlug, userId, title: 'Entry ' + i, playedAt: new Date(i), createdAt: new Date(i),
      score: i, result: 'none', payload: { hidden: true }, playTimeSec: 1,
    })));
    const last = await Promise.all(workerServers.map((worker, i) => requestWorker(worker, path, {
      method: 'POST', body: { ...entry, clientRunId: 'last-' + i, result: 'mission-failed' },
    })));
    assert.deepEqual(last.map(r => r.status).sort(), [201, 409]);
    assert.equal(last.find(r => r.status === 409).body.code, 'RECORD_LIMIT');
    assert.equal(await Record.countDocuments({ userId, gameSlug }), 1000);
    const replay = await requestMain(path, { method: 'POST', body: entry });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.replayed, true);
    const list = '/game-records?gameSlug=' + gameSlug + '&limit=25&sort=oldest';
    const oldest = (await requestMain(list)).body;
    assert.equal(oldest.pagination.pages, 40);
    assert.deepEqual(oldest.stats, { total: 1000, wins: 1, bestScore: 2000, totalPlayTimeSec: 998 });
    assert.equal(oldest.records[0].score, 0);
    assert.equal(oldest.records.length, 25);
    assert.equal(Object.hasOwn(oldest.records[0], 'payload'), false);
    assert.equal((await requestMain(list + '&page=2')).body.records[0].score, 25);
    assert.equal((await requestMain(list + '&page=41')).body.pagination.page, 40);
    assert.equal((await requestMain('/game-records/' + oldest.records[0].id, { method: 'DELETE' })).status, 200);
    assert.equal((await requestMain(list)).body.records[0].score, 1);
    const next = await requestMain(path, { method: 'POST', body: { ...entry, clientRunId: 'after-delete' } });
    assert.equal(next.status, 201);
  });

  acceptance('public and private rooms share one active-room limit including reopening', async () => {
    const { fixtureUsers, requestMain, requestWorker, workerServers } = fixture();
    const Room = require('../models/GameRoom');
    const hostId = fixtureUsers.primary._id;
    const gameSlug = 'company-report';
    const create = (visibility) => ({ method: 'POST', body: { gameSlug, visibility, title: 'Fixture' } });
    for (const visibility of ['private', 'public', 'private', 'public']) {
      assert.equal((await requestMain('/game-rooms', create(visibility))).status, 201);
    }
    const replies = await Promise.all(workerServers.map((worker, i) =>
      requestWorker(worker, '/game-rooms', create(i ? 'private' : 'public'))));
    assert.deepEqual(replies.map(r => r.status).sort(), [201, 409]);
    assert.equal(replies.find(r => r.status === 409).body.code, 'ROOM_LIMIT');
    const closed = await Room.create({ title: 'Closed', hostId, gameSlug, status: 'closed' });
    const statusPath = '/game-rooms/' + closed.id + '/status';
    const rejected = await requestMain(statusPath, { method: 'POST', body: { status: 'open' } });
    assert.equal(rejected.status, 409);
    assert.equal((await Room.findById(closed.id)).status, 'closed');
    assert.equal(await Room.countDocuments({ hostId, status: 'open' }), 5);
  });

  acceptance('a full participant history rolls back the entire room claim and permits a retry after cleanup', async () => {
    const { fixtureUsers, requestMain } = fixture();
    const Room = require('../models/GameRoom');
    const Record = require('../models/GamePlayRecord');
    const hostId = fixtureUsers.primary._id;
    const guest = fixtureUsers.isolation._id;
    const gameSlug = 'ba-srpg';
    const room = await Room.create({ title: 'Records', hostId, gameSlug, status: 'finished',
      players: [{ userId: hostId, role: 'host' }, { userId: guest, role: 'player' }] });
    const path = '/game-rooms/' + room.id + '/records';
    const request = { method: 'POST', body: { title: 'Room result', result: 'win' } };
    const blocked = await requestMain(path, request);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, 'RECORD_LIMIT');
    assert.equal((await Room.findById(room.id)).recordedAt, null);
    assert.equal(await Record.countDocuments({ userId: guest, gameSlug }), 0);
    await Record.deleteOne({ userId: hostId, gameSlug });
    const attempts = await Promise.all([requestMain(path, request), requestMain(path, request)]);
    assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
    assert.equal(await Record.countDocuments({ userId: hostId, gameSlug }), 1000);
    assert.equal(await Record.countDocuments({ userId: guest, gameSlug }), 1);
    assert.equal((await Room.findById(room.id)).recordCount, 2);
  });
};
