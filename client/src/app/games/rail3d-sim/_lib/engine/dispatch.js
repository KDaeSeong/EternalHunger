import { DEFAULT_STEP_SECONDS } from './catalog.js';
import { normalizeState } from './state.js';
import { formatTime, blockKey, addLog } from './geometry.js';
import { advanceTrain, refreshBlocks, claimsMainline, buildSegmentOwnerMap } from './movement.js';

export function stepAction(state, seconds = null) {
  let current = normalizeState(state);
  const dt = Number(seconds || current.stepSeconds || DEFAULT_STEP_SECONDS);
  const nextNow = Number(current.nowS || 0) + dt;
  const occupied = new Map();
  const segmentOwners = buildSegmentOwnerMap(current.trains);
  const nextTrains = current.trains.map((train) => {
    const advanced = advanceTrain(current, train, nextNow, dt, occupied, segmentOwners);
    const key = blockKey(advanced.pose.edgeId, advanced.pose.headS);
    if (key && claimsMainline(advanced)) occupied.set(key, advanced.id);
    return advanced;
  });
  current = refreshBlocks({
    ...current,
    nowS: nextNow,
    trains: nextTrains,
  });
  const stopped = nextTrains.filter((train) => train.signalState === 'STOP').length;
  const done = nextTrains.filter((train) => train.phase === 'DONE').length;
  return addLog(current, `${formatTime(nextNow)} 진행. STOP ${stopped}편, 종착 ${done}/${nextTrains.length}편.`);
}

export function runForAction(state, seconds = 300) {
  let current = normalizeState(state);
  const step = Math.max(5, Number(current.stepSeconds) || DEFAULT_STEP_SECONDS);
  const duration = Number(seconds);
  if (!Number.isFinite(duration)) return current;
  for (let remaining = duration; remaining > 0; remaining -= step) {
    current = stepAction(current, Math.min(step, remaining));
  }
  return current;
}

export function setStepSecondsAction(state, seconds) {
  const current = normalizeState(state);
  return {
    ...current,
    updatedAt: new Date().toISOString(),
    stepSeconds: Math.max(5, Math.min(300, Math.round(Number(seconds || DEFAULT_STEP_SECONDS)))),
  };
}

export function setLookaheadBlocksAction(state, blocks) {
  const current = normalizeState(state);
  return addLog({
    ...current,
    lookaheadBlocks: Math.max(0, Math.min(3, Math.round(Number(blocks || 0)))),
  }, `신호 예약 lookahead를 ${Math.max(0, Math.min(3, Math.round(Number(blocks || 0))))}블록으로 조정했습니다.`);
}
