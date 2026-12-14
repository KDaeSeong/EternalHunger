import { SERVICE, DEFAULT_STEP_SECONDS } from './catalog.js';
import { refreshBlocks, buildSegmentTokens, buildBlocks } from './movement.js';
import { servicesMap, getStopPoint, normalizeTrainPose } from './geometry.js';

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  const servicesById = servicesMap();
  const trains = SERVICE.trains.map((trainDef) => {
    const service = servicesById[trainDef.serviceId];
    const firstStop = service?.stops?.[0] || null;
    const firstPoint = firstStop ? getStopPoint(firstStop.stationId) : null;
    return {
      id: trainDef.id,
      serviceId: trainDef.serviceId,
      phase: 'DWELL',
      stopIndex: 0,
      nextStopIndex: 1,
      pose: normalizeTrainPose(firstPoint
        ? { ...firstPoint, dir: trainDef.spawn.dir || 1 }
        : { edgeId: trainDef.spawn.edgeId, headS: trainDef.spawn.headS, dir: trainDef.spawn.dir || 1 }),
      speedKmh: 0,
      signalState: 'GO',
      blockedBy: null,
      waitSeconds: 0,
      actualArriveS: firstStop && Number(firstStop.arriveS || 0) <= 0 ? { 0: 0 } : {},
      actualDepartS: {},
    };
  });
  const state = {
    runId: options.runId || `rail-${Date.now().toString(36)}`,
    startedAt: now,
    updatedAt: now,
    nowS: 0,
    stepSeconds: DEFAULT_STEP_SECONDS,
    lookaheadBlocks: 1,
    trains,
    blocks: buildBlocks(),
    segmentTokens: buildSegmentTokens(trains),
    log: ['동서 간선 운행을 시작했습니다. 5개 역, 4개 편성, 3개 단선 토큰의 교행을 관제하세요.'],
  };
  return refreshBlocks(state);
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  const trains = Array.isArray(value.trains) && value.trains.length
    ? value.trains.map((train) => ({ ...train, pose: normalizeTrainPose(train.pose) }))
    : base.trains;
  return refreshBlocks({
    ...base,
    ...value,
    trains,
    blocks: Array.isArray(value.blocks) && value.blocks.length ? value.blocks : base.blocks,
    segmentTokens: Array.isArray(value.segmentTokens) ? value.segmentTokens : base.segmentTokens,
    log: Array.isArray(value.log) ? value.log.slice(0, 120) : base.log,
  });
}
