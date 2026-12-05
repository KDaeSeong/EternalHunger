import { HUNGER_LIMITS } from './hungerGameContract.js';

const WORKSPACE_PATH = '/game-saves/hunger-games/workspace';
const REQUEST_TIMEOUT = { timeoutMs: 20000 };
const DIRECT_SAVE_BYTES = 1024 * 1024;

export function isHungerWorkspaceSave(gameSlug, slotKey) {
  return gameSlug === 'hunger-games' && slotKey === 'workspace';
}

function checkCurrent(isCurrent) {
  if (isCurrent && !isCurrent()) throw new Error('계정 저장 작업이 종료되었습니다.');
}

function encodePart(bytes) {
  const runs = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    runs.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return btoa(runs.join(''));
}

export async function saveHungerWorkspace({ payload, ...metadata }, { apiPut, apiPost, isCurrent }) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload ?? {}));
  if (bytes.length > HUNGER_LIMITS.packBytes) throw new Error('헝거게임 계정 저장은 6 MiB 이내여야 합니다.');
  checkCurrent(isCurrent);
  if (bytes.length <= DIRECT_SAVE_BYTES) {
    try {
      return await apiPut(WORKSPACE_PATH, { ...metadata, payload }, REQUEST_TIMEOUT);
    } catch (error) {
      if (error?.status !== 413) throw error;
    }
  }

  checkCurrent(isCurrent);
  const uploads = WORKSPACE_PATH + '/uploads';
  const { uploadId, partBytes } = await apiPost(uploads, { payloadBytes: bytes.length }, REQUEST_TIMEOUT);
  if (!uploadId || !Number.isSafeInteger(partBytes) || partBytes < 1 || partBytes > DIRECT_SAVE_BYTES) {
    throw new Error('서버의 저장 조각 정보를 읽지 못했습니다.');
  }
  const path = uploads + '/' + encodeURIComponent(uploadId);
  for (let offset = 0; offset < bytes.length; offset += partBytes) {
    checkCurrent(isCurrent);
    const data = encodePart(bytes.subarray(offset, offset + partBytes));
    await apiPut(path + '/' + (offset / partBytes), { data }, REQUEST_TIMEOUT);
  }
  checkCurrent(isCurrent);
  return apiPost(path + '/complete', metadata, REQUEST_TIMEOUT);
}

export async function loadHungerWorkspace(id, { apiGet, isCurrent }) {
  checkCurrent(isCurrent);
  const path = '/game-saves/' + encodeURIComponent(id);
  const result = await apiGet(path + '?parts=1', REQUEST_TIMEOUT);
  checkCurrent(isCurrent);
  if (!result?.transfer) return result;
  const { bytes, partBytes, revision } = result.transfer;
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > HUNGER_LIMITS.packBytes ||
      !Number.isSafeInteger(partBytes) || partBytes < 1 || partBytes > 2 * DIRECT_SAVE_BYTES ||
      !/^[a-f0-9]{64}$/.test(revision)) {
    throw new Error('서버의 저장 조각 정보를 읽지 못했습니다.');
  }
  const restored = new Uint8Array(bytes);
  for (let offset = 0; offset < bytes; offset += partBytes) {
    checkCurrent(isCurrent);
    const partPath = path + '/hunger-workspace-parts/' + (offset / partBytes) + '?revision=' + revision;
    const part = await apiGet(partPath, REQUEST_TIMEOUT);
    checkCurrent(isCurrent);
    const decoded = atob(part.data);
    if (decoded.length !== Math.min(partBytes, bytes - offset)) throw new Error('저장 조각이 누락되어 불러올 수 없습니다.');
    for (let index = 0; index < decoded.length; index++) restored[offset + index] = decoded.charCodeAt(index);
  }
  const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(restored));
  return { ...result, save: { ...result.save, payload } };
}
