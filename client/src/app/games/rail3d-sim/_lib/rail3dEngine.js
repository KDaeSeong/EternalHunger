// Stable public API for rail3d-sim.
export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  TRACK,
  SERVICE,
  SEGMENTS,
} from './engine/catalog.js';
export { createNewState, normalizeState } from './engine/state.js';
export {
  stepAction,
  runForAction,
  setStepSecondsAction,
  setLookaheadBlocksAction,
} from './engine/dispatch.js';
export {
  trainRows,
  trainDebugDetail,
  blockSummary,
  segmentSummary,
  mapViewState,
} from './engine/network.js';
export { scoreState, getPlayTimeSec, buildRailReports, summaryForState } from './engine/reports.js';
export {
  scheduleReport,
  bottleneckAnalysisReport,
  portingCompletionReport,
  stationBoardRows,
} from './engine/timetable.js';
export { formatTime, pointOnEdge } from './engine/geometry.js';
