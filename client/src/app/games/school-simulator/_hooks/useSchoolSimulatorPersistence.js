'use client';

import { useState } from 'react';
import { useStateGamePersistence } from '../../_hooks/useGamePersistence';
import {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  getPlayTimeSec,
  normalizeState,
  summaryForState,
} from '../_lib/schoolSimulatorEngine';
import { actionFeedbackText } from '../_lib/schoolSimulatorPlayHelpers';

export default function useSchoolSimulatorPersistence({
  onLoaded,
  score,
  setActionResult,
  setState,
  showToast,
  state,
  token,
}) {
  const [message, setMessage] = useState('');

  const { busy, saveRun, loadRun, recordRun } = useStateGamePersistence({
    gameSlug: GAME_SLUG, slotKey: QUICK_SAVE_SLOT, version: SAVE_VERSION,
    state, token, showToast, summaryForState, normalizeState, getPlayTimeSec,
    publish: text => { setMessage(text); setActionResult(text); },
    login: {
      save: '로그인하면 School Simulator 진행 상태를 저장할 수 있습니다.',
      load: '로그인하면 저장된 School Simulator 진행 상태를 불러올 수 있습니다.',
      record: '로그인하면 School Simulator 운영 기록을 전적에 남길 수 있습니다.',
    },
    empty: '저장된 School Simulator 진행 상태가 없습니다.',
    saveName: () => `School Y${state.school.year}-${state.school.semester} W${state.school.week}`,
    record: {
      title: `School Simulator - ${state.school.year}년 ${state.school.semester}학기 ${state.school.week}주`,
      mode: 'school-sim',
      result: 'term-report',
      score,
    },
    onSaved() {
      setMessage('School Simulator 진행 상태를 저장했습니다.');
      setActionResult(`School Simulator 진행 상태를 저장했습니다. ${state.school.year}년 ${state.school.semester}학기 ${state.school.week}주차.`);
      showToast({ tone: 'success', message: 'School Simulator 진행 상태를 저장했습니다.' });
    },
    onLoaded(nextState) {
      setState(nextState);
      onLoaded?.(nextState);
      setMessage('저장된 School Simulator 진행 상태를 불러왔습니다.');
      setActionResult(actionFeedbackText(state, nextState, '불러오기', '저장된 School Simulator 진행 상태를 불러왔습니다.'));
      showToast({ tone: 'success', message: '저장된 School Simulator 진행 상태를 불러왔습니다.' });
    },
    onRecorded() {
      setMessage('School Simulator 운영 기록을 전적에 남겼습니다.');
      setActionResult(`School Simulator 운영 기록을 전적에 남겼습니다. 점수 ${score.toLocaleString('ko-KR')}.`);
      showToast({ tone: 'success', message: 'School Simulator 운영 기록을 전적에 남겼습니다.' });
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
