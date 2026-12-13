const assert = require('node:assert/strict');
const test = require('node:test');
const User = require('../models/User');
const Character = require('../models/Characters');
const TradeOffer = require('../models/TradeOffer');
const Item = require('../models/Item');
const router = require('../routes/trades');
const accept = router.stack.find((layer) => layer.route?.path === '/:id/accept').route.stack.at(-1).handle;
const id = (n) => n.toString(16).padStart(24, '0');

function fixture(t, { fail = '', price = 25 } = {}) {
  let data = {
    offer: { _id: id(3), status: 'open', fromUserId: id(1), fromCharacterId: id(11),
      give: [{ itemId: id(4), qty: 1 }], want: [], wantCredits: price },
    credits: { [id(1)]: 40, [id(2)]: 100 },
    inventory: { [id(11)]: [{ itemId: id(4), qty: 1 }], [id(12)]: [] },
  };
  const before = structuredClone(data);
  let writes = Promise.resolve();
  // A session owns a private snapshot until the callback returns successfully.
  t.mock.method(User.db, 'transaction', (fn) => {
    const action = writes.then(async () => {
      const session = structuredClone(data);
      const value = await fn(session);
      data = session;
      return value;
    });
    writes = action.catch(() => {});
    return action;
  });
  t.mock.method(TradeOffer, 'findOneAndUpdate', async (filter, change, { session }) => {
    if (session.offer.status !== filter.status || session.offer._id !== filter._id) return null;
    return Object.assign(session.offer, change.$set);
  });
  t.mock.method(Character, 'findOne', ({ _id, userId }) => ({
    session(state) {
      assert.equal(userId, _id === id(11) ? id(1) : id(2));
      const char = Character.hydrate({ _id, inventory: state.inventory[_id] });
      char.save = async ({ session }) => {
        assert.equal(session, state);
        if (fail === _id) throw Error('injected inventory failure');
        session.inventory[_id] = char.toObject().inventory.map(({ itemId, qty }) => ({ itemId, qty }));
      };
      return char;
    },
  }));
  t.mock.method(Item, 'find', () => ({ session: () => [{ _id: id(4), name: 'Test' }] }));
  t.mock.method(User, 'findOneAndUpdate', async ({ _id, credits }, update, { session }) => {
    if (fail === _id) throw Error('injected account failure');
    if (credits && session.credits[_id] < credits.$gte) return null;
    session.credits[_id] += update.$inc.credits;
    return { credits: session.credits[_id] };
  });
  t.mock.method(User, 'findById', (uid) => ({ session: (s) => ({ credits: s.credits[uid] }) }));
  t.mock.method(User, 'exists', ({ _id }) => ({ session: (s) => Object.hasOwn(s.credits, _id) }));
  if (fail) t.mock.method(console, 'error', () => {});
  async function buy() {
    const res = { code: 200, status(n) { this.code = n; return this; }, json(body) { this.body = body; } };
    await accept({ user: { id: id(2) }, params: { id: id(3) }, body: { toCharacterId: id(12) } }, res);
    return res.code;
  }
  return { read: () => data, before, buy };
}

for (const where of [1, 2, 11, 12]) {
  test('trade acceptance rolls back the offer, accounts and inventories on write failure ' + where, async (t) => {
    const f = fixture(t, { fail: id(where) });
    assert.equal(await f.buy(), 500);
    assert.deepEqual(f.read(), f.before);
  });
}
for (const price of [0, 25]) {
  test('only one acceptance can move items and credits at price ' + price, async (t) => {
    const f = fixture(t, { price });
    assert.deepEqual(await Promise.all([f.buy(), f.buy()]), [200, 409]);
    assert.deepEqual(f.read().credits, { [id(1)]: 40 + price, [id(2)]: 100 - price });
    assert.deepEqual(f.read().inventory, { [id(11)]: [], [id(12)]: [{ itemId: id(4), qty: 1 }] });
  });
}
test('an insufficient balance keeps the trade available', async (t) => {
  const f = fixture(t, { price: 101 });
  assert.equal(await f.buy(), 400);
  assert.deepEqual(f.read(), f.before);
});
