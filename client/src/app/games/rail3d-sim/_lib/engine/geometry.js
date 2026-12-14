import { TRACK, SERVICE } from './catalog.js';

export function formatTime(totalSeconds) {
  const safe = Math.max(0, Math.round(Number(totalSeconds || 0)));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function parseBlockKey(key) {
  const [edgeId, index] = String(key || '').split(':');
  return { edgeId, index: Number(index || 0) };
}

export function blockKey(edgeId, headS) {
  const edge = TRACK.edges.find((item) => item.id === edgeId);
  if (!edge) return '';
  const blockLength = Math.max(1, Number(TRACK.blockLengthM || 50));
  const index = Math.max(0, Math.min(Math.ceil(Number(edge.lengthM || 0) / blockLength) - 1, Math.floor(Number(headS || 0) / blockLength)));
  return `${edge.id}:${index}`;
}

export function servicesMap() {
  return Object.fromEntries((SERVICE.services || []).map((service) => [service.id, service]));
}

export function speedLimitForEdge(edgeId) {
  const limit = (TRACK.speedLimits || []).find((item) => item.edgeId === edgeId)?.limitKmh;
  return Number(limit || 120);
}

export function getStopPoint(stationId) {
  const station = TRACK.stations.find((item) => item.id === stationId);
  return station ? { ...station.stopPoint, dir: 1 } : { edgeId: TRACK.edges[0]?.id || '', headS: 0, dir: 1 };
}

export function normalizeTrainPose(pose = {}) {
  const headS = Number(pose.headS);
  const stationS = Number(pose.sM);
  return {
    ...pose,
    edgeId: String(pose.edgeId || TRACK.edges[0]?.id || ''),
    headS: Number.isFinite(headS) ? headS : Number.isFinite(stationS) ? stationS : 0,
    dir: Number(pose.dir) === -1 ? -1 : 1,
  };
}

export function stationName(stationId) {
  return TRACK.stations.find((station) => station.id === stationId)?.name || stationId;
}

export function interpolateStopPoints(fromPoint, toPoint, progress) {
  if (!fromPoint || !toPoint) return { edgeId: TRACK.edges[0]?.id || '', headS: 0, dir: 1 };
  const t = Math.max(0, Math.min(1, Number(progress || 0)));
  if (fromPoint.edgeId === toPoint.edgeId) {
    const headS = fromPoint.sM + (toPoint.sM - fromPoint.sM) * t;
    return { edgeId: fromPoint.edgeId, headS, dir: toPoint.sM >= fromPoint.sM ? 1 : -1 };
  }
  const fromEdge = TRACK.edges.find((edge) => edge.id === fromPoint.edgeId);
  const toEdge = TRACK.edges.find((edge) => edge.id === toPoint.edgeId);
  if (!fromEdge || !toEdge) return { edgeId: fromPoint.edgeId, headS: fromPoint.sM, dir: 1 };
  const shared = [fromEdge.from, fromEdge.to].find((nodeId) => nodeId === toEdge.from || nodeId === toEdge.to);
  if (!shared) return t < 0.5 ? { edgeId: fromPoint.edgeId, headS: fromPoint.sM, dir: 1 } : { edgeId: toPoint.edgeId, headS: toPoint.sM, dir: 1 };
  const junctionFromS = shared === fromEdge.from ? 0 : fromEdge.lengthM;
  const junctionToS = shared === toEdge.from ? 0 : toEdge.lengthM;
  const distA = Math.abs(junctionFromS - fromPoint.sM);
  const distB = Math.abs(toPoint.sM - junctionToS);
  const total = Math.max(1, distA + distB);
  const traveled = total * t;
  if (traveled <= distA) {
    const local = distA ? traveled / distA : 1;
    const headS = fromPoint.sM + (junctionFromS - fromPoint.sM) * local;
    return { edgeId: fromPoint.edgeId, headS, dir: junctionFromS >= fromPoint.sM ? 1 : -1 };
  }
  const local = distB ? (traveled - distA) / distB : 1;
  const headS = junctionToS + (toPoint.sM - junctionToS) * local;
  return { edgeId: toPoint.edgeId, headS, dir: toPoint.sM >= junctionToS ? 1 : -1 };
}

export function distanceBetweenStops(fromPoint, toPoint) {
  if (!fromPoint || !toPoint) return 0;
  if (fromPoint.edgeId === toPoint.edgeId) return Math.abs(toPoint.sM - fromPoint.sM);
  const fromEdge = TRACK.edges.find((edge) => edge.id === fromPoint.edgeId);
  const toEdge = TRACK.edges.find((edge) => edge.id === toPoint.edgeId);
  if (!fromEdge || !toEdge) return 0;
  const shared = [fromEdge.from, fromEdge.to].find((nodeId) => nodeId === toEdge.from || nodeId === toEdge.to);
  if (!shared) return Number(fromEdge.lengthM || 0) + Number(toEdge.lengthM || 0);
  const junctionFromS = shared === fromEdge.from ? 0 : fromEdge.lengthM;
  const junctionToS = shared === toEdge.from ? 0 : toEdge.lengthM;
  return Math.abs(junctionFromS - fromPoint.sM) + Math.abs(toPoint.sM - junctionToS);
}

export function pointOnEdge(edgeId, headS) {
  const edge = TRACK.edges.find((item) => item.id === edgeId);
  if (!edge) return { x: 0, z: 0 };
  const from = TRACK.nodes.find((node) => node.id === edge.from);
  const to = TRACK.nodes.find((node) => node.id === edge.to);
  if (!from || !to) return { x: 0, z: 0 };
  const t = Math.max(0, Math.min(1, Number(headS || 0) / Math.max(1, Number(edge.lengthM || 1))));
  return {
    x: from.x + (to.x - from.x) * t,
    z: from.z + (to.z - from.z) * t,
  };
}

export function addLog(state, message) {
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 120),
  };
}
