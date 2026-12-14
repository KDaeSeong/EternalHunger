// Stable public API for ba-vanguard.
export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  DEFAULT_RULES,
  normalizeRules,
  CIRCLES,
  REAR_CIRCLES,
  PHASES,
  SIDE_LABELS,
  CARDS,
  CARD_MAP,
  vanguardPortingCoverageReport,
} from './engine/cards.js';
export {
  PRESET_DECKS,
  expandEntries,
  getCard,
  cardName,
  getPreset,
  countEntries,
  validateDeck,
  summarizeDeck,
  shuffle,
  drawOpeningHand,
  deckCompositionRows,
  openingHandStats,
  deckConsistencyReport,
  scoreDeck,
} from './engine/decks.js';
export {
  initDuelState,
  draw,
  mulliganAll,
  advancePhase,
  endTurn,
  rideReadiness,
  autoRideReadiness,
  rideFromHand,
  autoRide,
  callFromHand,
  retireCircle,
  strideWithAutoCost,
  activateVCAct,
} from './engine/duel.js';
export {
  canAttack,
  declareAttack,
  guardAddFromHand,
  guardGGuardian,
  guardEnd,
} from './engine/battle.js';
export { autoGuardPlayer, aiStep } from './engine/ai.js';
export { summarizeDuel, duelTacticalReport } from './engine/tactics.js';
export { vanguardReplayReport, vanguardReplayExportForState } from './engine/replay.js';
export { playtestMatchupReport } from './engine/playtest.js';
