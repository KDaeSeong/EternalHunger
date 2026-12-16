'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import {
  apiGet, apiPost, apiPut, captureAuthSession, clearApiGetCache, isCurrentAuthSession,
} from '../../../utils/api';

const failures = { save: '저장에 실패했습니다.', load: '불러오기에 실패했습니다.', record: '전적 기록에 실패했습니다.' };
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

function checkSlot(row, gameSlug, slotKey, version, id) {
  if (!isObject(row) || typeof row.id !== 'string' || !row.id || (id && row.id !== id)
    || row.gameSlug !== gameSlug || row.slotKey !== slotKey || (row.version && row.version !== version)) {
    throw new Error('저장 슬롯 또는 버전이 일치하지 않아 현재 진행을 유지했습니다.');
  }
}

// Only adopt a revision after its payload has passed the game's checks and
// the same editor has accepted it. Reading a stale reply is not a restore.
async function readQuickSave({ gameSlug, slotKey, version, prepareLoad }, canApply, applySave, missing) {
  const list = await apiGet('/game-saves?gameSlug=' + gameSlug, { timeoutMs: 12000 });
  if (!canApply()) return;
  const slot = Array.isArray(list?.saves) && list.saves.find(row => row?.slotKey === slotKey);
  if (!slot) return missing();
  checkSlot(slot, gameSlug, slotKey, version);
  const { save, acceptRevision } = await apiGet('/game-saves/' + encodeURIComponent(slot.id), { timeoutMs: 12000, deferSaveRevision: true });
  if (!canApply()) return;
  checkSlot(save, gameSlug, slotKey, version, slot.id);
  if (!isObject(save.payload)) throw new Error('저장 데이터가 올바르지 않습니다. 현재 진행을 유지합니다.');
  if (prepareLoad) {
    // Optional assets may take longer than the save request. Recheck the
    // session and editor before publishing state or accepting its revision.
    await prepareLoad(save.payload);
    if (!canApply()) return;
  }
  applySave(save.payload, save);
  acceptRevision?.();
}

export default function useGamePersistence({
  gameSlug, slotKey, version, token, state, showToast, publish, login, empty,
  buildSave, onSaved, prepareLoad, applySave, buildRecord, onRecorded, onStart,
}) {
  const [busy, setBusy] = useState('');
  const request = useRef(null);
  const editor = useRef(null);
  const session = captureAuthSession();

  useLayoutEffect(() => {
    editor.current = { token, state, gameSlug, slotKey };
    if (request.current && (request.current.token !== token || request.current.gameSlug !== gameSlug
      || request.current.slotKey !== slotKey || !isCurrentAuthSession(request.current.session))) {
      request.current = null;
      setBusy('');
    }
  }, [token, state, gameSlug, slotKey, session.scope, session.revision, session.csrfToken]);
  useLayoutEffect(() => () => {
    editor.current = null;
    request.current = null;
  }, []);

  async function run(kind) {
    const active = () => editor.current?.token === token && editor.current?.gameSlug === gameSlug
      && editor.current?.slotKey === slotKey && isCurrentAuthSession(session);
    if (!active() || request.current || editor.current.state !== state) return;
    onStart?.();
    if (!token) return publish(login[kind]);
    const operation = { token, session, gameSlug, slotKey };
    request.current = operation;
    const owns = () => request.current === operation && active();
    const canApply = () => {
      if (!owns()) return false;
      if (editor.current.state === state) return true;
      publish('불러오는 동안 진행이 변경되어 현재 상태를 유지했습니다. 필요하면 다시 불러와 주세요.');
      return false;
    };
    setBusy(kind);
    try {
      if (kind === 'load') {
        await readQuickSave({ gameSlug, slotKey, version, prepareLoad }, canApply, applySave, () => publish(empty));
      } else if (kind === 'save') {
        const savedAt = new Date().toISOString();
        const body = buildSave(savedAt);
        await apiPut('/game-saves/' + gameSlug + '/' + slotKey, {
          ...body, version, lastPlayedAt: savedAt,
        }, { timeoutMs: 15000 });
        if (!owns()) return;
        clearApiGetCache('/game-saves');
        onSaved(body, savedAt);
      } else {
        const result = await apiPost('/game-records/' + gameSlug, buildRecord(), { timeoutMs: 15000 });
        if (!owns()) return;
        clearApiGetCache('/game-records');
        if (editor.current.state !== state) {
          publish('요청 당시의 결과를 기록했습니다. 이후 진행은 유지했습니다.');
          return;
        }
        onRecorded(result);
      }
    } catch (error) {
      if (!owns()) return;
      const message = error?.message || failures[kind];
      publish(message);
      showToast({ tone: 'danger', message });
    } finally {
      if (request.current === operation) {
        request.current = null;
        setBusy('');
      }
    }
  }

  return {
    busy, saveRun: () => run('save'), loadRun: () => run('load'),
    recordRun: buildRecord ? () => run('record') : undefined,
  };
}

export function useStateGamePersistence({
  state, summaryForState, normalizeState, getPlayTimeSec, saveName, record,
  prepareSave, restore, onLoaded, ...options
}) {
  return useGamePersistence({
    ...options, state,
    buildSave(savedAt) {
      const current = prepareSave ? prepareSave(savedAt) : state;
      const summary = summaryForState(current);
      return { saveName: saveName(current, summary), summary, payload: { state: current } };
    },
    applySave(payload) {
      if (!isObject(payload.state) || typeof payload.state.runId !== 'string' || !payload.state.runId.trim()) {
        throw new Error('저장된 진행 정보가 올바르지 않아 현재 상태를 유지했습니다.');
      }
      const next = normalizeState(payload.state);
      onLoaded(restore ? restore(next) : next);
    },
    buildRecord() {
      return {
        ...record, playTimeSec: getPlayTimeSec(state), summary: summaryForState(state), payload: { state },
      };
    },
  });
}
