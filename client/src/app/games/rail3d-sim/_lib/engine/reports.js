import { normalizeState } from './state.js';
import { trainRows, segmentSummary } from './network.js';
import {
  scheduleReport,
  bottleneckAnalysisReport,
  portingCompletionReport,
  stationBoardRows,
} from './timetable.js';
import { formatTime } from './geometry.js';

export function scoreState(state, sources = {}) {
  const current = normalizeState(state);
  const rows = sources.rows ?? trainRows(current);
  const arrivedStops = current.trains.reduce((sum, train) => sum + Object.keys(train.actualArriveS || {}).length, 0);
  const totalDelay = rows.reduce((sum, row) => sum + Math.max(0, Number(row.lastArrivalDelay || 0)), 0);
  const totalWait = rows.reduce((sum, row) => sum + Number(row.waitSeconds || 0), 0);
  const tokenWait = rows.filter((row) => row.stopReason?.kind === 'TOKEN_WAIT').length;
  const completed = rows.filter((row) => row.phase === 'DONE').length;
  return Math.max(0, Math.round(arrivedStops * 180 + completed * 600 - totalDelay * 4 - totalWait * 0.5 - tokenWait * 120));
}

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function buildRailReports(state) {
  const rows = trainRows(state);
  const report = scheduleReport(state);
  const stationRows = stationBoardRows(state, { report });
  const segments = segmentSummary(state);
  const bottleneck = bottleneckAnalysisReport(state, { report, stationRows, segments });
  const porting = portingCompletionReport(state, { report, stationRows, segments, bottleneck });
  return { rows, report, stationRows, segments, bottleneck, porting, score: scoreState(state, { rows }) };
}

export function summaryForState(state) {
  const current = normalizeState(state);
  const { rows, bottleneck, porting, score } = buildRailReports(current);
  return {
    nowS: current.nowS,
    time: formatTime(current.nowS),
    trains: rows.length,
    completed: rows.filter((row) => row.phase === 'DONE').length,
    stopped: rows.filter((row) => row.signalState === 'STOP').length,
    tokenWaits: rows.filter((row) => row.stopReason?.kind === 'TOKEN_WAIT').length,
    waitSeconds: rows.reduce((sum, row) => sum + row.waitSeconds, 0),
    score,
    bottleneckScore: bottleneck.healthScore,
    bottleneckGrade: bottleneck.grade,
    topBottleneck: bottleneck.topBottleneck,
    portingCompletionPct: porting.completionPct,
    portingReady: porting.ready,
  };
}
