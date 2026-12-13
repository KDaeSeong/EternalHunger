'use client';

import { useState } from 'react';
import { useStateGamePersistence } from '../../_hooks/useGamePersistence';
import {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  applyOfflineProgressAction,
  getPlayTimeSec,
  normalizeState,
  summaryForState,
} from '../_lib/schaleIdleEngine';

export default function useSchaleIdlePersistence({
  onLoaded,
  score,
  setState,
  showToast,
  state,
  token,
}) {
  const [message, setMessage] = useState('');

  const { busy, saveRun, loadRun, recordRun } = useStateGamePersistence({
    gameSlug: GAME_SLUG, slotKey: QUICK_SAVE_SLOT, version: SAVE_VERSION,
    state, token, showToast, summaryForState, normalizeState, getPlayTimeSec,
    publish: setMessage,
    login: {
      save: '로그인하면 Schale Idle RPG 진행 상태를 서버 저장 슬롯에 저장할 수 있습니다.',
      load: '로그인하면 저장된 Schale Idle RPG 진행 상태를 불러올 수 있습니다.',
      record: '로그인하면 Schale Idle RPG 진행 스냅샷을 전적에 남길 수 있습니다.',
    },
    empty: '저장된 Schale Idle RPG 진행 상태가 없습니다.',
    prepareSave: savedAt => ({ ...state, lastSavedAt: savedAt, updatedAt: savedAt }),
    restore: applyOfflineProgressAction,
    saveName: stateForSave => `Schale Idle F${stateForSave.maxClearedFloor} T${stateForSave.towerMaxCleared}`,
    record: {
      title: `Schale Idle RPG Floor ${state.maxClearedFloor}`,
      mode: 'idle-rpg',
      result: 'account-progress',
      score,
    },
    onSaved(body, savedAt) {
      setState(current => {
        if (current.runId !== state.runId || Date.parse(current.lastSavedAt) > Date.parse(savedAt)) return current;
        return current === state ? body.payload.state : { ...current, lastSavedAt: savedAt };
      });
      setMessage('Schale Idle RPG 진행 상태를 저장했습니다.');
      showToast({ tone: 'success', message: 'Schale Idle RPG 진행 상태를 저장했습니다.' });
    },
    onLoaded(restored) {
      setState(restored);
      onLoaded?.(restored);
      const offline = restored.offlineLastSummary;
      const loadedMessage = offline?.waves
        ? `저장된 Schale Idle RPG 진행 상태를 불러왔습니다. 오프라인 ${offline.waves}웨이브 보상을 반영했습니다.`
        : '저장된 Schale Idle RPG 진행 상태를 불러왔습니다.';
      setMessage(loadedMessage);
      showToast({ tone: 'success', message: loadedMessage });
    },
    onRecorded() {
      setMessage('Schale Idle RPG 진행 스냅샷을 전적에 기록했습니다.');
      showToast({ tone: 'success', message: 'Schale Idle RPG 진행 스냅샷을 전적에 기록했습니다.' });
    },
  });

  return {
    busy,
    loadRun,
    message,
    recordRun,
    saveRun,
    setMessage,
  };
}
