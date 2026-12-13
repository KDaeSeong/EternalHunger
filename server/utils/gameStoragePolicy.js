// Limits for player-written game data (records, save slots, rooms).
// Before 2026-12 any slug was accepted, so changing the slug in the URL gave a
// fresh 20-slot save quota, and records/rooms had no count or rate limits.
const { isKnownGameSlug } = require('../../shared/gameSlugs.cjs');
const { consumeRateLimit, positiveInt } = require('./rateLimit');

const CANDIDATE_CACHE_MS = 60 * 1000;
const candidateCache = new Map();

const LIMITS = Object.freeze({
  recordsPerHour: positiveInt(process.env.GAME_RECORD_RATE_LIMIT_MAX, 60),
  recordsPerGame: positiveInt(process.env.GAME_RECORD_MAX_PER_GAME, 1000),
  roomsPerHour: positiveInt(process.env.GAME_ROOM_RATE_LIMIT_MAX, 20),
  openRoomsPerHost: positiveInt(process.env.GAME_ROOM_MAX_OPEN_PER_HOST, 5),
});

const HOUR_MS = 60 * 60 * 1000;

// Built-in games are in shared/gameSlugs.cjs; admin-registered candidates
// (GameCatalogEntry, visible) are accepted too.
async function isAllowedGameSlug(slug, { GameCatalogEntry } = {}) {
  const key = String(slug || '');
  if (!key) return false;
  if (isKnownGameSlug(key)) return true;
  const Model = GameCatalogEntry || require('../models/GameCatalogEntry');
  const cached = candidateCache.get(key);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.allowed;
  const allowed = Boolean(await Model.exists({ slug: key, visible: true }));
  candidateCache.set(key, { allowed, expiresAt: now + CANDIDATE_CACHE_MS });
  if (candidateCache.size > 500) candidateCache.delete(candidateCache.keys().next().value);
  return allowed;
}

function sendUnknownGame(res) {
  return res.status(400).json({ error: '등록되지 않은 게임입니다.', code: 'UNKNOWN_GAME' });
}

// Returns true when the request may continue; otherwise the response is sent.
async function applyRateLimit(res, { scope, userId, limit, windowMs = HOUR_MS, label, consume = consumeRateLimit }) {
  try {
    const rate = await consume({ scope, subject: `user:${userId}`, limit, windowMs });
    if (rate.allowed) return true;
    res.set?.('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({
      error: `${label} 너무 잦습니다. ${rate.retryAfterSec}초 후 다시 시도해주세요.`,
      code: 'RATE_LIMITED',
      retryAfterSec: rate.retryAfterSec,
    });
    return false;
  } catch (error) {
    console.error(`${scope} rate limit unavailable:`, error);
    res.status(503).json({ error: '저장 보호 서비스를 사용할 수 없습니다. 잠시 후 다시 시도해주세요.', code: 'RATE_LIMIT_UNAVAILABLE' });
    return false;
  }
}

class StoragePolicyError extends Error {
  constructor(code, message, status = 409) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function sendPolicyError(res, error) {
  if (!(error instanceof StoragePolicyError)) return false;
  res.status(error.status).json({ code: error.code, error: error.message });
  return true;
}

// Force competing transactions to contend on a real document before counting.
// Snapshot reads alone do not serialize inserts under different document IDs.
async function lockStorageAccount(userId, session, User = require('../models/User')) {
  const result = await User.updateOne({ _id: userId }, { $inc: { gameStorageMutationVersion: 1 } }, { session });
  if (result.matchedCount !== 1) throw new StoragePolicyError('STORAGE_ACCOUNT_MISSING', '참가자 계정을 찾을 수 없습니다.', 404);
}

async function checkRecordCapacity(GamePlayRecord, userId, gameSlug, session, amount = 1) {
  const stored = await GamePlayRecord.countDocuments({ userId, gameSlug }).session(session);
  if (stored + amount > LIMITS.recordsPerGame) {
    throw new StoragePolicyError('RECORD_LIMIT',
      `이 게임의 기록은 계정별로 ${LIMITS.recordsPerGame.toLocaleString('ko-KR')}개까지 보관할 수 있습니다. 게임 기록에서 오래된 순으로 정렬해 정리해 주세요.`);
  }
}

const activeRooms = (hostId) => ({ hostId, status: { $in: ['open', 'playing'] } });
function roomLimitError() {
  return new StoragePolicyError('ROOM_LIMIT',
    `진행 중인 방은 ${LIMITS.openRoomsPerHost}개까지 만들 수 있습니다. 끝난 방을 닫은 뒤 다시 시도해 주세요.`);
}

async function checkRoomCapacity(Room, hostId, session) {
  const open = await Room.countDocuments(activeRooms(hostId)).session(session);
  if (open >= LIMITS.openRoomsPerHost) throw roomLimitError();
}

function createRoomWithinLimit(Room, data) {
  return Room.db.transaction(async (session) => {
    await lockStorageAccount(data.hostId, session);
    await checkRoomCapacity(Room, data.hostId, session);
    const [room] = await Room.create([data], { session });
    return room;
  });
}

// Shared by the public and private room-create routes. Returns true when the
// request may create a room; otherwise the response has been sent.
async function guardRoomCreate(res, { userId, gameSlug, GameRoom }) {
  if (!(await isAllowedGameSlug(gameSlug))) {
    sendUnknownGame(res);
    return false;
  }
  const Room = GameRoom || require('../models/GameRoom');
  // Give fast feedback without consuming a rate-limit attempt. The transaction
  // checks this again after locking the host.
  if (await Room.countDocuments(activeRooms(userId)) >= LIMITS.openRoomsPerHost) {
    sendPolicyError(res, roomLimitError());
    return false;
  }
  return applyRateLimit(res, {
    scope: 'game-rooms:create',
    userId,
    limit: LIMITS.roomsPerHour,
    label: '방 만들기가',
  });
}

module.exports = {
  LIMITS, HOUR_MS, isAllowedGameSlug, sendUnknownGame, applyRateLimit, guardRoomCreate,
  StoragePolicyError, sendPolicyError, lockStorageAccount, checkRecordCapacity, checkRoomCapacity, createRoomWithinLimit,
};
