import { useEffect, useRef, useState } from 'react';
import { captureAuthSession, isCurrentAuthSession } from '../../../utils/api';
import { bindSimulationOwner, finishRestartInput, guardSimulationExit, RESTART_CHANGE, saveRestartInput } from './simulationRestart';
import { compareCompletedReplay, captureSimulationReplayResult, createSimulationRunInput, prepareSimulationRunInput, REPLAY_SCHEMA, validateSimulationReplayRecord } from './simulationReplayRuntime';
import { classifySimulationReplayStorageError, saveSimulationReplay } from './simulationReplayStorage';
import { measureObserverWork } from './observerWorkMeasurementRuntime.js';

export function useSimulationReplay(replayRecord = null) {
  const runInputRef = useRef(null);
  const runLockedRef = useRef(false);
  const preparedRunRef = useRef(null);
  const lastFrameRef = useRef(null);
  const savedRecordRef = useRef(null);
  const savingRef = useRef(false);
  const [replayStatus, setReplayStatus] = useState(null);
  const [owner] = useState(captureAuthSession);
  const restartId = useRef(null);
  const stopGuard = useRef(null);
  useEffect(() => () => stopGuard.current?.(), []);

  function prepareRun(state) {
    if (!runInputRef.current) {
      if (!state.evaluationMode && !isCurrentAuthSession(owner)) {
        throw Object.assign(new Error('경기 준비 중 계정이 변경되었습니다. 새로고침 후 다시 시작하세요.'),
          { code: 'SPONSOR_RUN_CONTEXT_CHANGED' });
      }
      // The archived input is read-only. prepareSimulationRunInput owns the
      // detached working copy, including the actors and item catalog.
      runInputRef.current = measureObserverWork('start.captureInput', () => replayRecord?.input ?? createSimulationRunInput(state));
      preparedRunRef.current = measureObserverWork('start.prepareInput', () => prepareSimulationRunInput(runInputRef.current));
      bindSimulationOwner(runInputRef.current, owner);
      if (typeof window !== 'undefined' && window.addEventListener) {
        stopGuard.current = guardSimulationExit(window);
        if (!state.evaluationMode && !state.devRunTainted && (!replayRecord || replayRecord.restart)) {
          try {
            restartId.current = saveRestartInput(runInputRef.current, owner.scope);
          } catch { restartId.current = null; }
          if (typeof CustomEvent === 'function') {
            window.dispatchEvent?.(new CustomEvent(RESTART_CHANGE, { detail: { saved: Boolean(restartId.current) } }));
          }
        }
      }
    }
    return preparedRunRef.current;
  }

  async function completeReplay({ events, random, ending, tainted }) {
    if (savingRef.current) return;
    savingRef.current = true;
    stopGuard.current?.();
    stopGuard.current = null;
    if (restartId.current) {
      try { finishRestartInput(restartId.current, owner.scope); } catch { /* 탭 저장이 차단되어도 완주 처리는 계속한다. */ }
      restartId.current = null;
    }
    if (tainted) {
      preparedRunRef.current = null;
      setReplayStatus({ kind: 'unavailable', text: '수동 조작이 들어간 경기는 동일 재경기로 보관하지 않습니다.' });
      savingRef.current = false;
      return;
    }
    let retryableRecord = null;
    try {
      if (!runInputRef.current || !lastFrameRef.current || !random) throw new Error('경기의 시작 조건 또는 종료 기록이 없습니다.');
      const resultInput = { events, finalFrame: lastFrameRef.current, random, ending };
      if (replayRecord && !replayRecord.restart) {
        setReplayStatus({ kind: 'comparing', text: '원본과 사건·최종 상태·종료 판정을 비교하고 있습니다.' });
        const comparison = await compareCompletedReplay(replayRecord, resultInput);
        savedRecordRef.current = replayRecord;
        setReplayStatus({ kind: comparison.matched ? 'matched' : 'different', comparison,
          text: comparison.matched
            ? `원본과 사건 ${comparison.actualEvents.toLocaleString()}개·최종 상태·종료 판정이 모두 일치합니다.`
            : `원본과 결과가 다릅니다.${comparison.firstDifference >= 0 ? ` 처음 다른 사건: ${comparison.firstDifference + 1}번째.` : ' 최종 상태·난수 또는 종료 판정 차이가 있습니다.'}` });
        return;
      }
      const actual = measureObserverWork('replay.captureResult', () => captureSimulationReplayResult(resultInput));
      setReplayStatus({ kind: 'saving', text: '동일 재경기를 위해 시작 조건과 전체 사건을 보관 중입니다.' });
      const record = { schema: REPLAY_SCHEMA, id: globalThis.crypto.randomUUID(), finishedAt: Date.now(),
        input: runInputRef.current, ...actual, summary: {
          ...actual.summary, participantCount: runInputRef.current.initialFrame.survivors.length,
          winnerTeamName: actual.finalFrame.survivors[0]?.matchTeamName || actual.finalFrame.survivors[0]?.teamName || '',
          winnerName: actual.finalFrame.survivors[0]?.name || '',
        } };
      // Keep the current completed run replayable even if browser storage fills.
      validateSimulationReplayRecord(record);
      savedRecordRef.current = record;
      if (!isCurrentAuthSession(owner)) {
        setReplayStatus({ kind: 'error', text: '계정이 바뀌어 다른 계정의 보관함에는 저장하지 않았습니다.' });
        return;
      }
      retryableRecord = record;
      await saveSimulationReplay(record);
      setReplayStatus({ kind: 'saved', text: '시작 조건과 전체 사건을 경기 보관함에 저장했습니다.' });
    } catch (error) {
      const classified = classifySimulationReplayStorageError(error);
      setReplayStatus({ kind: 'error', storageKind: classified.kind, canRetrySave: Boolean(retryableRecord),
        text: `경기 보관 실패: ${classified.text}` });
    } finally {
      // The completed session keeps its input and replay record for export,
      // comparison and retry, but no later phase may reuse this prepared cache.
      preparedRunRef.current = null;
      savingRef.current = false;
    }
  }

  async function retrySaveReplay() {
    const record = savedRecordRef.current;
    if (!record || savingRef.current) return;
    if (!isCurrentAuthSession(owner)) {
      setReplayStatus({ kind: 'error', text: '계정이 바뀌어 보관을 다시 시도할 수 없습니다.' });
      return;
    }
    savingRef.current = true;
    setReplayStatus({ kind: 'saving', text: '완주 기록을 다시 보관하는 중입니다.' });
    try {
      await saveSimulationReplay(record);
      setReplayStatus({ kind: 'saved', text: '완주 기록을 경기 보관함에 저장했습니다.' });
    } catch (error) {
      const classified = classifySimulationReplayStorageError(error);
      setReplayStatus({ kind: 'error', storageKind: classified.kind, canRetrySave: true,
        text: `경기 보관 실패: ${classified.text}` });
    } finally { savingRef.current = false; }
  }

  return { runInputRef, runLockedRef, lastFrameRef, savedRecordRef, replayStatus, prepareRun, completeReplay, retrySaveReplay };
}
