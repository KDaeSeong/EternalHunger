// server/routes/trades.js
// 🔁 아이템 교환(거래 오퍼)

const express = require('express');
const router = express.Router();

const TradeOffer = require('../models/TradeOffer');
const User = require('../models/User');
const Character = require('../models/Characters');
const Item = require('../models/Item');
const { applyCreditDelta, marketError, runMarketTransaction, sendMarketError } = require('../utils/marketTransaction');
const { scopedFilter } = require('../utils/requestScope');

const {
  buildItemNameMap,
  normalizeInventory,
  removeFromInventory,
  addToInventory,
  countInInventory,
} = require('../utils/inventory');

function normalizeIO(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && x.itemId)
    .map((x) => ({ itemId: x.itemId, qty: Math.max(1, Number(x.qty || 1)) }));
}

// GET /api/trades?mine=true
router.get('/', async (req, res) => {
  try {
    const mine = String(req.query?.mine || '') === 'true';
    const q = mine ? { fromUserId: req.user.id } : { status: 'open', fromUserId: { $ne: req.user.id } };
    const offers = await TradeOffer.find(q)
      .sort({ createdAt: -1 })
      .populate('fromCharacterId', 'name')
      .populate('give.itemId', 'name tier rarity')
      .populate('want.itemId', 'name tier rarity');

    res.json(offers);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '오퍼 로드 실패' });
  }
});

// POST /api/trades
// body: { fromCharacterId, give, want, wantCredits, note }
router.post('/', async (req, res) => {
  try {
    const userId = req.user.id;
    const { fromCharacterId, give, want, wantCredits, note } = req.body || {};
    if (!fromCharacterId) return res.status(400).json({ error: 'fromCharacterId가 필요합니다.' });

    const ch = await Character.findOne({ _id: fromCharacterId, userId });
    if (!ch) return res.status(404).json({ error: '캐릭터를 찾을 수 없습니다.' });

    const giveN = normalizeIO(give);
    const wantN = normalizeIO(want);
    const wc = Math.max(0, Number(wantCredits || 0));

    if (giveN.length === 0) return res.status(400).json({ error: 'give 항목이 비었습니다.' });

    // 인벤토리 정규화
    const items = await Item.find(scopedFilter(req), '_id name');
    const itemNameMap = buildItemNameMap(items);
    ch.inventory = normalizeInventory(ch.inventory, itemNameMap, { merge: true });

    // give 보유 체크
    for (const g of giveN) {
      const have = countInInventory(ch.inventory, g.itemId);
      if (have < g.qty) return res.status(400).json({ error: `보유 아이템 부족: ${String(g.itemId)} (${have}/${g.qty})` });
    }

    const offer = await new TradeOffer({
      fromUserId: userId,
      fromCharacterId,
      give: giveN,
      want: wantN,
      wantCredits: wc,
      note: String(note || ''),
      status: 'open'
    }).save();

    res.json({ message: '오퍼 생성 완료', offer });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '오퍼 생성 실패' });
  }
});

// POST /api/trades/:id/cancel
router.post('/:id/cancel', async (req, res) => {
  try {
    const offer = await TradeOffer.findOneAndUpdate(
      { _id: req.params.id, fromUserId: req.user.id, status: 'open' },
      { status: 'cancelled' },
      { new: true }
    );
    if (!offer) return res.status(404).json({ error: '취소할 오퍼를 찾을 수 없습니다.' });
    res.json({ message: '오퍼 취소 완료', offer });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '오퍼 취소 실패' });
  }
});

// POST /api/trades/:id/accept
// body: { toCharacterId }
router.post('/:id/accept', async (req, res) => {
  try {
    const userId = req.user.id;
    const toCharacterId = req.body?.toCharacterId;
    if (!toCharacterId) return res.status(400).json({ error: 'toCharacterId가 필요합니다.' });

    const result = await runMarketTransaction(User, async (session) => {
      // Claim the open offer in the same transaction as both transfers. Cancellation
      // and competing buyers can only win before this conditional write commits.
      const offer = await TradeOffer.findOneAndUpdate(
        { _id: req.params.id, status: 'open' },
        { $set: { status: 'accepted', acceptedByUserId: userId, acceptedAt: new Date() } },
        { new: true, session }
      );
      if (!offer) throw marketError(409, '이미 처리되었거나 취소된 거래입니다.');
      if (String(offer.fromUserId) === String(userId)) throw marketError(400, '본인 오퍼는 수락할 수 없습니다.');

      const fromChar = await Character.findOne({ _id: offer.fromCharacterId, userId: offer.fromUserId }).session(session);
      const toChar = await Character.findOne({ _id: toCharacterId, userId }).session(session);
      if (!fromChar || !toChar) throw marketError(404, '캐릭터를 찾을 수 없습니다.');
      const items = await Item.find(scopedFilter(req), '_id name').session(session);
      const itemNameMap = buildItemNameMap(items);
      fromChar.inventory = normalizeInventory(fromChar.inventory, itemNameMap, { merge: true });
      toChar.inventory = normalizeInventory(toChar.inventory, itemNameMap, { merge: true });

      // Debit both original inventories before granting anything, even for matching item IDs.
      for (const [owner, entries] of [[fromChar, offer.give], [toChar, offer.want]]) {
        for (const entry of entries) {
          if (!Number.isFinite(entry.qty) || entry.qty <= 0 || !removeFromInventory(owner.inventory, entry.itemId, entry.qty)) {
            throw marketError(400, '거래에 필요한 아이템이 부족합니다.');
          }
        }
      }
      for (const entry of offer.give) addToInventory(toChar.inventory, entry);
      for (const entry of offer.want) addToInventory(fromChar.inventory, entry);

      const cost = offer.wantCredits;
      if (!Number.isFinite(cost) || cost < 0) throw marketError(400, '거래 금액이 올바르지 않습니다.');
      let buyer;
      if (cost > 0) {
        buyer = await applyCreditDelta(User, userId, -cost, session, '수락자의 크레딧이 부족합니다.');
        await applyCreditDelta(User, offer.fromUserId, cost, session, '판매자 계정을 찾을 수 없습니다.');
      } else {
        buyer = await User.findById(userId).session(session);
        if (!buyer || !(await User.exists({ _id: offer.fromUserId }).session(session))) {
          throw marketError(404, '유저 정보를 찾을 수 없습니다.');
        }
      }

      fromChar.markModified('inventory');
      toChar.markModified('inventory');
      await fromChar.save({ session });
      await toChar.save({ session });
      return { credits: buyer.credits, character: toChar, offerId: String(offer._id) };
    });
    res.json({ message: '거래 완료', ...result });
  } catch (err) {
    sendMarketError(res, err, '거래 실패');
  }
});

module.exports = router;
