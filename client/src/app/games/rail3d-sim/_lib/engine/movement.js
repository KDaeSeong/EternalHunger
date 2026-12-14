import { TRACK, SEGMENTS } from './catalog.js';
import {
  parseBlockKey,
  blockKey,
  servicesMap,
  speedLimitForEdge,
  getStopPoint,
  interpolateStopPoints,
  distanceBetweenStops,
} from './geometry.js';

export function advanceTrain(state, train, nowS, dt, occupied, segmentOwners) {
  const service = servicesMap()[train.serviceId];
  if (!service) return train;
  const stops = service.stops || [];
  if (!stops.length || train.phase === 'DONE') return train;
  let next = {
    ...train,
    blockedBy: null,
    signalState: 'GO',
    stopReason: null,
    tokenWait: null,
  };
  const currentStop = stops[next.stopIndex];
  const targetStop = stops[next.nextStopIndex];
  if (!targetStop) {
    if (nowS >= Number(currentStop?.departS || currentStop?.arriveS || 0)) {
      next.phase = 'DONE';
      next.speedKmh = 0;
    }
    return next;
  }

  const plannedArrival = Number(currentStop.arriveS || 0);
  const plannedDeparture = Number(currentStop.departS ?? plannedArrival);
  const travelSeconds = Math.max(1, Number(targetStop.arriveS || plannedDeparture + 1) - plannedDeparture);
  const startingLeg = next.phase === 'DWELL';
  let departure = Number(next.actualDepartS?.[next.stopIndex] ?? plannedDeparture);
  if (startingLeg) {
    next.speedKmh = 0;
    const arrival = Number(next.actualArriveS?.[next.stopIndex] ?? plannedArrival);
    const dwellUntil = Math.max(plannedDeparture, arrival + Math.max(0, plannedDeparture - plannedArrival));
    if (nowS <= dwellUntil) return next;
    departure = Math.max(dwellUntil, nowS - dt);
  }

  const progress = Math.max(0, Math.min(1, (nowS - departure) / travelSeconds));
  const fromPoint = getStopPoint(currentStop.stationId);
  const toPoint = getStopPoint(targetStop.stationId);
  const desiredPose = interpolateStopPoints(fromPoint, toPoint, progress);
  const currentSegmentId = segmentIdForPose(next.pose);
  const desiredSegmentId = segmentIdForPose(desiredPose);
  if (desiredSegmentId) {
    const segmentOwner = segmentOwners.get(desiredSegmentId);
    if (segmentOwner && segmentOwner !== next.id) {
      return {
        ...next,
        signalState: 'STOP',
        blockedBy: segmentOwner,
        stopReason: { kind: 'TOKEN_WAIT', blockedBy: segmentOwner, segmentId: desiredSegmentId },
        tokenWait: desiredSegmentId,
        speedKmh: 0,
        waitSeconds: Number(next.waitSeconds || 0) + dt,
      };
    }
  }
  const key = blockKey(desiredPose.edgeId, desiredPose.headS);
  const blocker = key ? findBlocker(key, occupied, Number(state.lookaheadBlocks || 0)) : null;
  if (blocker && blocker !== next.id) {
    return {
      ...next,
      signalState: 'STOP',
      blockedBy: blocker,
      stopReason: { kind: 'BLOCKED', blockedBy: blocker, segmentId: desiredSegmentId },
      speedKmh: 0,
      waitSeconds: Number(next.waitSeconds || 0) + dt,
    };
  }

  if (currentSegmentId && currentSegmentId !== desiredSegmentId && segmentOwners.get(currentSegmentId) === next.id) {
    segmentOwners.delete(currentSegmentId);
  }
  if (desiredSegmentId) segmentOwners.set(desiredSegmentId, next.id);
  if (startingLeg) {
    next.phase = 'RUNNING';
    if (!Number.isFinite(Number(next.actualArriveS?.[next.stopIndex]))) {
      next.actualArriveS = { ...(next.actualArriveS || {}), [next.stopIndex]: plannedArrival };
    }
    next.actualDepartS = { ...(next.actualDepartS || {}), [next.stopIndex]: departure };
  }
  next.pose = desiredPose;
  next.speedKmh = Math.round(Math.min(
    distanceBetweenStops(fromPoint, toPoint) / travelSeconds * 3.6,
    speedLimitForEdge(desiredPose.edgeId),
  ));
  if (progress >= 1) {
    next.phase = 'DWELL';
    next.speedKmh = 0;
    next.pose = { ...toPoint, dir: desiredPose.dir };
    next.actualArriveS = { ...(next.actualArriveS || {}), [next.nextStopIndex]: nowS };
    next.stopIndex = next.nextStopIndex;
    next.nextStopIndex += 1;
    if (next.nextStopIndex >= stops.length && nowS >= Number(targetStop.departS || targetStop.arriveS || 0)) {
      next.phase = 'DONE';
    }
  }
  return next;
}

export function refreshBlocks(state) {
  const blocks = buildBlocks();
  const occupied = new Set();
  const reserved = new Map();
  state.trains.forEach((train) => {
    if (!claimsMainline(train)) return;
    const key = blockKey(train.pose.edgeId, train.pose.headS);
    if (!key) return;
    occupied.add(key);
    const parsed = parseBlockKey(key);
    const lookahead = reservationLookaheadForTrain(state, train);
    for (let offset = 1; offset <= lookahead; offset += 1) {
      const reserveId = `${parsed.edgeId}:${parsed.index + offset * (train.pose.dir === -1 ? -1 : 1)}`;
      if (!occupied.has(reserveId)) reserved.set(reserveId, train.id);
    }
  });
  const nextBlocks = blocks.map((block) => {
    if (occupied.has(block.id)) {
      const owner = state.trains.find((train) => claimsMainline(train) && blockKey(train.pose.edgeId, train.pose.headS) === block.id)?.id || null;
      return { ...block, state: 'OCCUPIED', owner };
    }
    if (reserved.has(block.id)) return { ...block, state: 'RESERVED', owner: reserved.get(block.id) };
    return block;
  });
  return {
    ...state,
    blocks: nextBlocks,
    segmentTokens: buildSegmentTokens(state.trains),
  };
}

export function buildSegmentTokens(trains) {
  const owners = buildSegmentOwnerMap(trains);
  return SEGMENTS.map((segment) => ({
    segmentId: segment.id,
    owner: owners.get(segment.id) || null,
  }));
}

export function claimsMainline(train) {
  return Boolean(
    train
    && train.phase !== 'DONE'
    && train.phase !== 'DWELL'
    && train.stopReason?.kind !== 'TOKEN_WAIT',
  );
}

export function buildSegmentOwnerMap(trains) {
  const owners = new Map();
  (trains || []).forEach((train) => {
    // Stations act as passing sidings, so only trains occupying the main line
    // retain a block and a single-track token.
    if (!claimsMainline(train)) return;
    const segmentId = segmentIdForPose(train.pose);
    if (segmentId && !owners.has(segmentId)) owners.set(segmentId, train.id);
  });
  return owners;
}

export function segmentIdForPose(pose) {
  if (!pose?.edgeId) return '';
  const segment = SEGMENTS.find((item) => Array.isArray(item.edgeIds) && item.edgeIds.includes(pose.edgeId));
  return segment?.id || '';
}

export function buildBlocks() {
  const blockLength = Math.max(1, Number(TRACK.blockLengthM || 50));
  return TRACK.edges.flatMap((edge) => {
    const count = Math.max(1, Math.ceil(Number(edge.lengthM || 0) / blockLength));
    return Array.from({ length: count }, (_, index) => ({
      id: `${edge.id}:${index}`,
      edgeId: edge.id,
      s0: index * blockLength,
      s1: Math.min(Number(edge.lengthM || 0), (index + 1) * blockLength),
      state: 'FREE',
      owner: null,
    }));
  });
}

function findBlocker(key, occupied, lookaheadBlocks) {
  const exact = occupied.get(key);
  if (exact) return exact;
  const parsed = parseBlockKey(key);
  for (const [occupiedKey, owner] of occupied.entries()) {
    const other = parseBlockKey(occupiedKey);
    if (other.edgeId !== parsed.edgeId) continue;
    if (Math.abs(other.index - parsed.index) <= lookaheadBlocks) return owner;
  }
  return null;
}

export function reservationLookaheadForTrain(state, train) {
  const base = Math.max(0, Math.min(3, Math.round(Number(state.lookaheadBlocks || 0))));
  if (!base || train.phase === 'DONE') return 0;
  if (train.phase !== 'DWELL') return base;

  const service = servicesMap()[train.serviceId];
  const stop = service?.stops?.[train.stopIndex];
  if (!stop) return Math.min(1, base);

  const departS = Number(stop.departS || stop.arriveS || 0);
  const secondsUntilDepart = departS - Number(state.nowS || 0);
  if (secondsUntilDepart > 10) return Math.min(1, base);
  if (secondsUntilDepart > 3) return Math.min(2, base);
  return base;
}
