const express = require('express');
const mongoose = require('mongoose');
const { createHash, randomUUID } = require('node:crypto');
const { TextDecoder } = require('node:util');

const GameSaveSlot = require('../models/GameSaveSlot');
const HungerWorkspaceUpload = require('../models/HungerWorkspaceUpload');
const User = require('../models/User');
const { isAllowedGameSlug, sendUnknownGame } = require('../utils/gameStoragePolicy');

const router = express.Router();

const MAX_SAVE_BYTES = toPositiveInt(process.env.GAME_SAVE_MAX_BYTES, 1024 * 1024);
const MAX_SLOTS_PER_GAME = toPositiveInt(process.env.GAME_SAVE_MAX_SLOTS_PER_GAME, 20);
const HUNGER_WORKSPACE = { gameSlug: 'hunger-games', slotKey: 'workspace' };
const MAX_WORKSPACE_BYTES = 6 * 1024 * 1024;
const UPLOAD_PART_BYTES = 640 * 1024;
const DOWNLOAD_PART_BYTES = 2 * 1024 * 1024;
const UPLOAD_TTL_MS = 30 * 60 * 1000;
const SAVE_TRANSACTION_OPTIONS = {
  readPreference: 'primary',
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
};

class GameSaveRouteError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function acquireSaveMutationLock(userId, session) {
  const result = await User.updateOne(
    { _id: userId },
    { $inc: { gameSaveMutationVersion: 1 } },
    { session }
  );
  if (result.matchedCount !== 1) throw new GameSaveRouteError('GAME_SAVE_USER_NOT_FOUND');
}

function toPositiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function normalizeKey(value, fallback = '') {
  return String(value || fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function cleanSaveName(value) {
  const text = String(value || '').trim().replace(/\s+/g, ' ');
  return text.slice(0, 80) || '저장 슬롯';
}

function cleanVersion(value) {
  return String(value || '').trim().slice(0, 40);
}

function normalizeObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function getJsonBytes(value) {
  return Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');
}

function isHungerWorkspace(slot) {
  return slot.gameSlug === HUNGER_WORKSPACE.gameSlug && slot.slotKey === HUNGER_WORKSPACE.slotKey;
}

function workspaceDownload(row) {
  const data = Buffer.from(JSON.stringify(row.payload ?? {}), 'utf8');
  return { data, revision: createHash('sha256').update(data).digest('hex') };
}

function slotRevision(row) {
  return row ? `${row._id}:${new Date(row.updatedAt || 0).getTime()}:${row.workspaceRevision || ''}` : '';
}

// Compare the exact version the editor saw. An empty token means create only.
// The UUID also distinguishes writes with identical millisecond timestamps.
function checkBaseRevision(existing, expected) {
  if (slotRevision(existing) === (expected ?? '')) return;
  const error = new GameSaveRouteError('SAVE_CONFLICT');
  if (existing) error.current = { revision: slotRevision(existing), saveName: existing.saveName, updatedAt: existing.updatedAt };
  throw error;
}

function savePatch(userId, gameSlug, slotKey, body, payload, payloadBytes) {
  const lastPlayedAt = body?.lastPlayedAt ? new Date(body.lastPlayedAt) : null;
  const patch = {
    userId,
    gameSlug,
    slotKey,
    saveName: cleanSaveName(body?.saveName),
    version: cleanVersion(body?.version),
    summary: normalizeObject(body?.summary),
    payload,
    payloadBytes,
    lastPlayedAt: lastPlayedAt && !Number.isNaN(lastPlayedAt.getTime()) ? lastPlayedAt : new Date(),
  };
  patch.workspaceRevision = randomUUID();
  return patch;
}

async function upsertSaveSlot(patch, session, baseRevision, receiptOnly) {
  const { userId, gameSlug, slotKey } = patch;
  const key = { userId, gameSlug, slotKey };
  const existing = await GameSaveSlot.findOne(key).select('_id saveName updatedAt +workspaceRevision').session(session).lean();
  checkBaseRevision(existing, baseRevision);
  if (!existing) {
    const count = await GameSaveSlot.countDocuments({ userId, gameSlug }).session(session);
    if (count >= MAX_SLOTS_PER_GAME) throw new GameSaveRouteError('GAME_SAVE_SLOT_LIMIT');
  }
  return GameSaveSlot.findOneAndUpdate(
    key,
    { $set: patch },
    { new: true, upsert: true, setDefaultsOnInsert: true, session }
  ).select(receiptOnly ? '-payload +workspaceRevision' : '+workspaceRevision').lean();
}

function sendSaveError(res, error) {
  if (error?.code === 'SAVE_CONFLICT') {
    return res.status(409).json({
      code: error.code, current: error.current || null,
      error: '계정 저장본이 변경되었거나 삭제되었습니다. 현재 진행은 유지됩니다. 최신 저장본을 불러온 뒤 다시 시도해 주세요.',
    });
  }
  if (error?.code === 'GAME_SAVE_USER_NOT_FOUND') {
    return res.status(401).json({ error: '로그인이 필요합니다.' });
  }
  if (error?.code === 'GAME_SAVE_SLOT_LIMIT') {
    return res.status(400).json({ error: `게임별 저장 슬롯은 ${MAX_SLOTS_PER_GAME}개까지 만들 수 있습니다.` });
  }
  if (error?.code === 'HUNGER_WORKSPACE_CHANGED') {
    return res.status(409).json({ error: '계정 저장 내용이나 업로드 상태가 바뀌었습니다. 다시 저장해 주세요.' });
  }
  if (error?.code === 'HUNGER_WORKSPACE_INVALID') {
    return res.status(400).json({ error: '경기 저장 파일이 누락되었거나 올바르지 않습니다.' });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ error: '저장 슬롯이 충돌했습니다. 다시 시도해주세요.' });
  }
  console.error(error);
  return res.status(500).json({ error: '저장 슬롯 저장에 실패했습니다.' });
}

function uploadKey(userId, uploadId) {
  return { _id: userId, uploadId, expiresAt: { $gt: new Date() } };
}

function assembleWorkspaceUpload(upload) {
  const chunks = [];
  for (let offset = 0; offset < upload.payloadBytes; offset += UPLOAD_PART_BYTES) {
    const encoded = upload.parts?.[offset / UPLOAD_PART_BYTES];
    const size = Math.min(UPLOAD_PART_BYTES, upload.payloadBytes - offset);
    if (typeof encoded !== 'string') throw new GameSaveRouteError('HUNGER_WORKSPACE_INVALID');
    const part = Buffer.from(encoded, 'base64');
    if (part.length !== size) throw new GameSaveRouteError('HUNGER_WORKSPACE_INVALID');
    chunks.push(part);
  }
  try {
    const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) ?? {};
    if (getJsonBytes(payload) > MAX_WORKSPACE_BYTES) throw new Error('Workspace exceeds size limit');
    return payload;
  } catch {
    throw new GameSaveRouteError('HUNGER_WORKSPACE_INVALID');
  }
}

function mapSlot(row, options = {}) {
  if (!row) return null;
  const mapped = {
    id: String(row._id || ''),
    gameSlug: row.gameSlug || '',
    revision: slotRevision(row),
    slotKey: row.slotKey || '',
    saveName: row.saveName || '저장 슬롯',
    version: row.version || '',
    summary: normalizeObject(row.summary),
    payloadBytes: Number(row.payloadBytes || 0),
    lastPlayedAt: row.lastPlayedAt || null,
    createdAt: row.createdAt || null,
    updatedAt: row.updatedAt || null,
  };
  if (options.includePayload) mapped.payload = row.payload ?? {};
  return mapped;
}

function getUserObjectId(req, res) {
  const raw = String(req.user?.id || req.user?._id || '');
  if (!mongoose.Types.ObjectId.isValid(raw)) {
    res.status(401).json({ error: '로그인이 필요합니다.' });
    return null;
  }
  return new mongoose.Types.ObjectId(raw);
}

router.get('/', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;

    const gameSlug = normalizeKey(req.query?.gameSlug);
    const query = { userId };
    if (gameSlug) query.gameSlug = gameSlug;

    const rows = await GameSaveSlot.find(query)
      .select('-payload +workspaceRevision')
      .sort({ updatedAt: -1, createdAt: -1 })
      .limit(200)
      .lean();

    res.json({ saves: rows.map((row) => mapSlot(row)) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '저장 슬롯을 불러오지 못했습니다.' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;
    const id = String(req.params?.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: '저장 슬롯 ID가 올바르지 않습니다.' });
    }

    const row = await GameSaveSlot.findOne({ _id: id, userId }).select('+workspaceRevision').lean();
    if (!row) return res.status(404).json({ error: '저장 슬롯을 찾을 수 없습니다.' });

    if (req.query?.parts === '1' && isHungerWorkspace(row) && row.payloadBytes > 1024 * 1024) {
      const { data, revision } = workspaceDownload(row);
      return res.json({ save: mapSlot(row), transfer: { bytes: data.length, partBytes: DOWNLOAD_PART_BYTES, revision } });
    }
    res.json({ save: mapSlot(row, { includePayload: true }) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '저장 슬롯을 불러오지 못했습니다.' });
  }
});

router.get('/:id/hunger-workspace-parts/:part', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;
    const { id, part } = req.params;
    const index = Number(part);
    const revision = String(req.query?.revision || '');
    if (!mongoose.Types.ObjectId.isValid(id) || !Number.isSafeInteger(index) || index < 0 || !/^[a-f0-9]{64}$/.test(revision)) {
      return res.status(400).json({ error: '불러올 저장 조각 정보가 올바르지 않습니다.' });
    }
    const row = await GameSaveSlot.findOne({ _id: id, userId, ...HUNGER_WORKSPACE }).lean();
    if (!row) return res.status(404).json({ error: '저장 슬롯을 찾을 수 없습니다.' });
    const download = workspaceDownload(row);
    if (download.revision !== revision) {
      return res.status(409).json({ error: '불러오는 동안 계정 저장이 바뀌었습니다. 다시 불러와 주세요.' });
    }
    const offset = index * DOWNLOAD_PART_BYTES;
    if (offset >= download.data.length) return res.status(400).json({ error: '불러올 저장 조각 번호가 올바르지 않습니다.' });
    return res.json({ data: download.data.subarray(offset, offset + DOWNLOAD_PART_BYTES).toString('base64') });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: '저장 내용을 불러오지 못했습니다.' });
  }
});

router.post('/hunger-games/workspace/uploads', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;
    const payloadBytes = req.body?.payloadBytes;
    if (!Number.isSafeInteger(payloadBytes) || payloadBytes < 1 || payloadBytes > MAX_WORKSPACE_BYTES) {
      return res.status(413).json({ error: '헝거게임 계정 저장은 6 MiB 이내여야 합니다.' });
    }
    const original = await GameSaveSlot.findOne({ userId, ...HUNGER_WORKSPACE }).select('_id saveName updatedAt +workspaceRevision').lean();
    checkBaseRevision(original, req.body?.baseRevision);
    const uploadId = randomUUID();
    await HungerWorkspaceUpload.updateOne(
      { _id: userId },
      { $set: { uploadId, payloadBytes, baseRevision: slotRevision(original), parts: {}, expiresAt: new Date(Date.now() + UPLOAD_TTL_MS) },
        $unset: { receipt: 1 } },
      { upsert: true }
    );
    return res.json({ uploadId, partBytes: UPLOAD_PART_BYTES });
  } catch (error) {
    return sendSaveError(res, error);
  }
});

router.put('/hunger-games/workspace/uploads/:uploadId/:part', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;
    const { uploadId, part } = req.params;
    const index = Number(part);
    const encoded = req.body?.data;
    const offset = index * UPLOAD_PART_BYTES;
    if (!Number.isSafeInteger(index) || index < 0 || offset >= MAX_WORKSPACE_BYTES ||
      typeof encoded !== 'string' || !encoded.length || encoded.length > 4 * Math.ceil(UPLOAD_PART_BYTES / 3)) {
      return res.status(400).json({ error: '저장 조각 정보가 올바르지 않습니다.' });
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.length > UPLOAD_PART_BYTES || bytes.toString('base64') !== encoded) {
      return res.status(400).json({ error: '저장 조각의 인코딩이 올바르지 않습니다.' });
    }
    const end = offset + bytes.length;
    const payloadBytes = bytes.length === UPLOAD_PART_BYTES ? { $gte: end } : end;
    const result = await HungerWorkspaceUpload.updateOne(
      { ...uploadKey(userId, uploadId), payloadBytes, receipt: { $exists: false } },
      { $set: { [`parts.${index}`]: encoded } }
    );
    if (!result.matchedCount) throw new GameSaveRouteError('HUNGER_WORKSPACE_CHANGED');
    return res.json({ received: true });
  } catch (error) {
    return sendSaveError(res, error);
  }
});

router.post('/hunger-games/workspace/uploads/:uploadId/complete', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;
    const key = uploadKey(userId, req.params.uploadId);
    const save = await GameSaveSlot.db.transaction(async (session) => {
      await acquireSaveMutationLock(userId, session);
      const upload = await HungerWorkspaceUpload.findOne(key).session(session).lean();
      if (!upload) throw new GameSaveRouteError('HUNGER_WORKSPACE_CHANGED');
      if (upload.receipt) return upload.receipt;
      const payload = assembleWorkspaceUpload(upload);
      const patch = savePatch(userId, HUNGER_WORKSPACE.gameSlug, HUNGER_WORKSPACE.slotKey, req.body, payload, getJsonBytes(payload));
      const row = await upsertSaveSlot(patch, session, upload.baseRevision, true);
      const receipt = mapSlot(row);
      const committed = await HungerWorkspaceUpload.updateOne(key, { $set: { receipt }, $unset: { parts: 1 } }, { session });
      if (!committed.matchedCount) throw new GameSaveRouteError('HUNGER_WORKSPACE_CHANGED');
      return receipt;
    }, SAVE_TRANSACTION_OPTIONS);
    return res.json({ message: '저장 슬롯을 저장했습니다.', save });
  } catch (error) {
    return sendSaveError(res, error);
  }
});

router.put('/:gameSlug/:slotKey', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;

    const gameSlug = normalizeKey(req.params?.gameSlug);
    const slotKey = normalizeKey(req.params?.slotKey);
    if (!gameSlug || !slotKey) {
      return res.status(400).json({ error: '게임과 슬롯 키가 올바르지 않습니다.' });
    }
    // The per-game slot cap only bounds storage when the slug is a real game.
    if (!(await isAllowedGameSlug(gameSlug))) return sendUnknownGame(res);

    const payload = req.body?.payload ?? {};
    const payloadBytes = getJsonBytes(payload);
    if (payloadBytes > MAX_SAVE_BYTES) {
      return res.status(413).json({ error: `저장 데이터는 ${MAX_SAVE_BYTES.toLocaleString('ko-KR')}바이트 이내로 입력해주세요.` });
    }

    const patch = savePatch(userId, gameSlug, slotKey, req.body, payload, payloadBytes);

    const row = await GameSaveSlot.db.transaction(async (session) => {
      // This write is deliberately the first database operation in the transaction.
      // MongoDB write-conflict retries serialize save mutations for this account
      // across every server instance; counts use all existing slot rows.
      await acquireSaveMutationLock(userId, session);

      return upsertSaveSlot(patch, session, req.body?.baseRevision, req.body?.receiptOnly === true);
    }, SAVE_TRANSACTION_OPTIONS);

    res.json({ message: '저장 슬롯을 저장했습니다.', save: mapSlot(row, { includePayload: req.body?.receiptOnly !== true }) });
  } catch (err) {
    return sendSaveError(res, err);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const userId = getUserObjectId(req, res);
    if (!userId) return;
    const id = String(req.params?.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: '저장 슬롯 ID가 올바르지 않습니다.' });
    }

    await GameSaveSlot.db.transaction(async (session) => {
      // Keep deletion in the same per-user serialization order as create/update.
      await acquireSaveMutationLock(userId, session);
      const result = await GameSaveSlot.deleteOne({ _id: id, userId }).session(session);
      if (!result.deletedCount) throw new GameSaveRouteError('GAME_SAVE_NOT_FOUND');
    }, SAVE_TRANSACTION_OPTIONS);

    res.json({ message: '저장 슬롯을 삭제했습니다.' });
  } catch (err) {
    if (err?.code === 'GAME_SAVE_USER_NOT_FOUND') {
      return res.status(401).json({ error: '로그인이 필요합니다.' });
    }
    if (err?.code === 'GAME_SAVE_NOT_FOUND') {
      return res.status(404).json({ error: '저장 슬롯을 찾을 수 없습니다.' });
    }
    console.error(err);
    res.status(500).json({ error: '저장 슬롯 삭제에 실패했습니다.' });
  }
});

module.exports = router;
