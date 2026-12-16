'use client';

import { useState } from 'react';
import { prepareSavedTaskPack } from '../_lib/siCodingTaskPacks';
import { useStateGamePersistence } from '../../_hooks/useGamePersistence';
import {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  getPlayTimeSec,
  normalizeState,
  summaryForState,
} from '../_lib/siCodingSimEngine';

export default function useSiCodingSimPersistence({
  onLoaded,
  score,
  setActionResult,
  setState,
  showToast,
  state,
  token,
}) {
  const [message, setMessage] = useState('');
  const publishMessage = (nextMessage) => {
    setMessage(nextMessage);
    setActionResult?.(nextMessage);
  };

  const { busy, saveRun, loadRun, recordRun } = useStateGamePersistence({
    gameSlug: GAME_SLUG, slotKey: QUICK_SAVE_SLOT, version: SAVE_VERSION,
    state, token, showToast, summaryForState, normalizeState, getPlayTimeSec,
    publish: publishMessage, prepareLoad: prepareSavedTaskPack,
    login: {
      save: '로그인하면 SI Coding Sim 진행 상태를 저장할 수 있습니다.',
      load: '로그인하면 저장된 SI Coding Sim 진행 상태를 불러올 수 있습니다.',
      record: '로그인하면 SI Coding Sim 납품 기록을 전적에 남길 수 있습니다.',
    },
    empty: '저장된 SI Coding Sim 진행 상태가 없습니다.',
    saveName: (_state, summary) => `SI Coding ${summary.submittedTasks}/${summary.totalTasks}`,
    record: {
      title: `SI Coding Sim - ${state.taskSet?.title || 'Project'}`,
      mode: 'si-coding',
      result: 'delivery-score',
      score,
    },
    onSaved() {
      publishMessage('SI Coding Sim 진행 상태를 저장했습니다.');
      showToast({ tone: 'success', message: 'SI Coding Sim 진행 상태를 저장했습니다.' });
    },
    onLoaded(nextState) {
      setState(nextState);
      onLoaded?.(nextState);
      publishMessage('저장된 SI Coding Sim 진행 상태를 불러왔습니다.');
      showToast({ tone: 'success', message: '저장된 SI Coding Sim 진행 상태를 불러왔습니다.' });
    },
    onRecorded() {
      publishMessage('SI Coding Sim 납품 기록을 전적에 남겼습니다.');
      showToast({ tone: 'success', message: 'SI Coding Sim 납품 기록을 전적에 남겼습니다.' });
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
