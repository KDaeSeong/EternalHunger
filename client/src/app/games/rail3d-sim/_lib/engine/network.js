import { TRACK, SEGMENTS } from './catalog.js';
import { normalizeState } from './state.js';
import { buildSegmentOwnerMap, segmentIdForPose, reservationLookaheadForTrain } from './movement.js';
import { blockKey, servicesMap, stationName, pointOnEdge } from './geometry.js';

export function trainRows(state) {
  const current = normalizeState(state);
  const servicesById = servicesMap();
  return current.trains.map((train) => {
    const service = servicesById[train.serviceId];
    const nextStop = service?.stops?.[train.nextStopIndex] || service?.stops?.[train.stopIndex] || null;
    const nextStation = nextStop ? stationName(nextStop.stationId) : '종착';
    const lastArrivalDelay = Object.entries(train.actualArriveS || {})
      .map(([index, actual]) => Number(actual) - Number(service?.stops?.[Number(index)]?.arriveS || 0))
      .filter((delay) => Number.isFinite(delay))
      .pop() || 0;
    return {
      id: train.id,
      serviceCode: service?.code || service?.id || train.serviceId,
      serviceName: service?.name || train.serviceId,
      serviceClass: service?.serviceClass || '일반',
      direction: service?.direction || '-',
      color: service?.color || '#4b91b5',
      phase: train.phase,
      signalState: train.signalState,
      blockedBy: train.blockedBy,
      stopReason: train.stopReason || null,
      tokenWait: train.tokenWait || null,
      segmentId: segmentIdForPose(train.pose),
      nextStation,
      edgeId: train.pose.edgeId,
      headS: Math.round(Number(train.pose.headS || 0)),
      speedKmh: Math.round(train.speedKmh),
      waitSeconds: Math.round(train.waitSeconds || 0),
      lastArrivalDelay,
      reservationLookahead: reservationLookaheadForTrain(current, train),
    };
  });
}

export function trainDebugDetail(state, trainId = '', rows) {
  const current = normalizeState(state);
  const servicesById = servicesMap();
  const train = current.trains.find((item) => item.id === trainId) || current.trains[0] || null;
  if (!train) return null;
  const service = servicesById[train.serviceId] || { id: train.serviceId, name: train.serviceId, stops: [] };
  const row = (rows ?? trainRows(current)).find((item) => item.id === train.id) || null;
  const occupiedBlockId = blockKey(train.pose.edgeId, train.pose.headS);
  const ownedBlocks = current.blocks
    .filter((block) => block.owner === train.id)
    .map((block) => ({
      id: block.id,
      edgeId: block.edgeId,
      range: `${Math.round(block.s0)}-${Math.round(block.s1)}m`,
      state: block.state,
    }));
  const segment = SEGMENTS.find((item) => item.id === row?.segmentId) || null;
  const segmentToken = current.segmentTokens.find((item) => item.segmentId === row?.segmentId) || null;
  const stops = (service.stops || []).map((stop, index) => {
    const actualArrive = train.actualArriveS?.[index];
    const actualDepart = train.actualDepartS?.[index];
    const hasArrived = Number.isFinite(Number(actualArrive));
    const hasDeparted = Number.isFinite(Number(actualDepart)) && (!hasArrived || Number(actualDepart) >= Number(actualArrive));
    let status = '대기';
    if (hasDeparted) status = '출발';
    else if (hasArrived || train.stopIndex === index) status = train.phase === 'DWELL' ? '정차' : '도착';
    else if (train.nextStopIndex === index && train.phase === 'RUNNING') status = '접근';
    if (train.phase === 'DONE' && index === (service.stops || []).length - 1) status = '종착';
    return {
      index,
      stationId: stop.stationId,
      stationName: stationName(stop.stationId),
      status,
      scheduledArriveS: Number(stop.arriveS || 0),
      scheduledDepartS: Number(stop.departS || stop.arriveS || 0),
      actualArriveS: hasArrived ? Number(actualArrive) : null,
      actualDepartS: hasDeparted ? Number(actualDepart) : null,
      arriveDelayS: hasArrived ? Number(actualArrive) - Number(stop.arriveS || 0) : null,
      departDelayS: hasDeparted ? Number(actualDepart) - Number(stop.departS || stop.arriveS || 0) : null,
    };
  });
  return {
    ...row,
    id: train.id,
    serviceId: service.id,
    serviceName: service.name || service.id,
    pose: { ...train.pose },
    stopIndex: train.stopIndex,
    nextStopIndex: train.nextStopIndex,
    currentStation: stops[train.stopIndex]?.stationName || '출발 전',
    nextStation: stops[train.nextStopIndex]?.stationName || row?.nextStation || '종착',
    occupiedBlockId,
    ownedBlocks,
    reservedBlocks: ownedBlocks.filter((block) => block.state === 'RESERVED'),
    occupiedBlocks: ownedBlocks.filter((block) => block.state === 'OCCUPIED'),
    reservationLookahead: reservationLookaheadForTrain(current, train),
    segmentEdges: segment?.edgeIds || [],
    segmentEntries: segment?.entryStations || [],
    segmentOwner: segmentToken?.owner || null,
    stops,
  };
}

export function blockSummary(state) {
  const current = normalizeState(state);
  return current.blocks.reduce((summary, block) => {
    summary.total += 1;
    summary[block.state] = (summary[block.state] || 0) + 1;
    return summary;
  }, { total: 0, FREE: 0, OCCUPIED: 0, RESERVED: 0 });
}

export function segmentSummary(state) {
  const current = normalizeState(state);
  const owners = buildSegmentOwnerMap(current.trains);
  return SEGMENTS.map((segment) => ({
    id: segment.id,
    name: segment.name || segment.id,
    edgeIds: segment.edgeIds || [],
    entryStations: segment.entryStations || [],
    owner: owners.get(segment.id) || null,
    waiting: current.trains
      .filter((train) => train.stopReason?.kind === 'TOKEN_WAIT' && train.tokenWait === segment.id)
      .map((train) => train.id),
  }));
}

export function mapViewState(state, sources = {}) {
  const current = normalizeState(state);
  return {
    nodes: TRACK.nodes,
    edges: TRACK.edges,
    stations: TRACK.stations,
    blocks: current.blocks,
    segments: sources.segments ?? segmentSummary(current),
    trains: current.trains.map((train) => {
      const service = servicesMap()[train.serviceId];
      return {
        ...train,
        color: service?.color || '#39c6f0',
        serviceCode: service?.code || service?.id || train.serviceId,
        point: pointOnEdge(train.pose.edgeId, train.pose.headS),
      };
    }),
  };
}
