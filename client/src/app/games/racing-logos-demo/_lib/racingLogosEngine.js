// Stable public API for racing-logos-demo.
export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  PLACEHOLDER_LOGO_BASE,
  CORE_TRACKS,
  CORE_EVENTS,
  SEASON_CALENDAR_TEMPLATE,
  EMPTY_LOCAL_PACK,
  RACE_ENTRIES,
  RACE_PHASES,
  RACE_STRATEGIES,
} from './engine/catalog.js';
export { createNewState, normalizeState } from './engine/state.js';
export {
  startRaceSessionAction,
  setRaceStrategyAction,
  advanceRaceSegmentAction,
  advanceRaceToFinishAction,
} from './engine/race.js';
export {
  applyLocalPackAction,
  clearLocalPackAction,
  setFilterAction,
  auditLogoPackAction,
  generateRaceCardAction,
  generateSeasonCardAction,
} from './engine/actions.js';
export { buildTracks, buildEvents, buildRaceCatalogView, localPackMatrix } from './engine/tracks.js';
export {
  seasonCalendarRows,
  seasonCalendarReport,
  dataPackReleaseReportForState,
  visibleTracks,
  visibleEvents,
  latestAudit,
  scoreState,
  getPlayTimeSec,
  summaryForState,
} from './engine/reports.js';
export {
  sampleLocalPackText,
  parseLocalPackText,
  getPlaceholderLogoUrl,
  getLocalLogoCandidates,
  normalizeKey,
} from './engine/packs.js';
export { formatRaceGap } from './engine/simulation.js';
