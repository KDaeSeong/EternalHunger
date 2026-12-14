// Stable public API for primitive-archive data.
export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  BASE_LOG_LIMIT,
  ARCHIVE_LOG_LIMIT_BONUS,
  ARCHIVE_VICTORY_DAY,
  EQUIPMENT_SLOT_LABELS,
  EQUIPMENT_SLOTS,
  STUDENTS,
  DIALOGUES,
  makeParty,
  emptyEquipmentSlots,
  initEquipmentForParty,
  normalizeEquipment,
} from './data/roster.js';
export {
  ZONES,
  SEASONS,
  WORLD_REGIONS,
  IRRIGATION_PROJECT_ID,
  STONE_MONUMENT_PROJECT_ID,
  TRIBE_PROJECTS,
  TRIBE_JOBS,
  RIVAL_TRIBES,
  TRIBE_FOOD_VALUES,
  tribeFoodStock,
  consumeTribeFood,
} from './data/world.js';
export { ITEMS, RECIPES } from './data/items.js';
export {
  TECH_TIER_DEFS,
  CIVIC_TIER_DEFS,
  TECH_TREE,
  CIVIC_IDS,
  TECHNOLOGY_TREE,
  CIVIC_TREE,
} from './data/advancements.js';
export {
  PERK_DEFS,
  WEATHER,
  DIFFICULTY_PRESETS,
  difficultyRows,
  difficultyKey,
  difficultyPreset,
} from './data/presets.js';
export { clamp, seasonForDay, rollWeather } from './data/weather.js';
export {
  initExplorationState,
  normalizeExplorationState,
  initProjectState,
  normalizeProjectState,
  initTribeState,
  normalizeTribeState,
  initDiplomacyState,
  normalizeDiplomacyState,
} from './data/settlement.js';
export {
  initResearchState,
  initCivicState,
  initMetaState,
  applyOwnedPerks,
  normalizeResearch,
  normalizeCivics,
} from './data/research.js';
