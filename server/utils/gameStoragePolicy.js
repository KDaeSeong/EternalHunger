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

// Shared by the public and private room-create routes. Returns true when the
// request may create a room; otherwise the response has been sent.
async function guardRoomCreate(res, { userId, gameSlug, GameRoom }) {
  if (!(await isAllowedGameSlug(gameSlug))) {
    sendUnknownGame(res);
    return false;
  }
  const Room = GameRoom || require('../models/GameRoom');
  const open = await Room.countDocuments({ hostId: userId, status: { $in: ['open', 'playing'] } });
  if (open >= LIMITS.openRoomsPerHost) {
    res.status(409).json({
      error: `진행 중인 방은 ${LIMITS.openRoomsPerHost}개까지 만들 수 있습니다. 끝난 방을 닫은 뒤 다시 시도해주세요.`,
      code: 'ROOM_LIMIT',
    });
    return false;
  }
  return applyRateLimit(res, {
    scope: 'game-rooms:create',
    userId,
    limit: LIMITS.roomsPerHour,
    label: '방 만들기가',
  });
}

module.exports = { LIMITS, HOUR_MS, isAllowedGameSlug, sendUnknownGame, applyRateLimit, guardRoomCreate };
