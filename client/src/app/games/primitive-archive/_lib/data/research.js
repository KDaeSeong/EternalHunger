import { TECHNOLOGY_TREE, CIVIC_TREE } from './advancements.js';
import { PERK_DEFS } from './presets.js';

export function initResearchState() {
  return {
    selectedTechId: 'GATHERING',
    progress: {},
    completed: {},
    eureka: {},
    inspiration: {},
    lastCompletedTechId: '',
    lastCompletedTechName: '',
    lastUnlockText: '',
    lastUnlockedActions: [],
    completionSerial: 0,
    counters: {
      actionSuccess: {},
      actionFail: {},
      recipeCraft: {},
      campAction: {},
      weatherSeen: {},
      campFireDays: 0,
    },
  };
}

export function initCivicState() {
  return {
    selectedCivicId: CIVIC_TREE[0]?.id || '',
    progress: {},
    completed: {},
    inspiration: {},
    lastCompletedCivicId: '',
    lastCompletedCivicName: '',
    lastUnlockText: '',
    lastUnlockedActions: [],
    completionSerial: 0,
  };
}

export function initMetaState(value = {}) {
  const normalizeRewardInteger = (raw) => {
    const number = Number(raw || 0);
    if (!Number.isFinite(number)) return 0;
    return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(number)));
  };
  const sourceOwnedPerks = value.ownedPerks && typeof value.ownedPerks === 'object' && !Array.isArray(value.ownedPerks)
    ? value.ownedPerks
    : {};
  const ownedPerks = {};
  for (const perk of PERK_DEFS) {
    const level = sourceOwnedPerks[perk.id];
    if (!Number.isInteger(level) || level < 0) continue;
    const boundedLevel = Math.min(level, perk.maxLevel);
    if (boundedLevel > 0) ownedPerks[perk.id] = boundedLevel;
  }
  return {
    perkPoints: normalizeRewardInteger(value.perkPoints),
    ownedPerks,
    lifetimeScore: Math.max(0, Number(value.lifetimeScore || 0)),
    runsCompleted: Math.max(0, Number(value.runsCompleted || 0)),
    lastAward: normalizeRewardInteger(value.lastAward),
    lastSettledRunId: typeof value.lastSettledRunId === 'string' ? value.lastSettledRunId : '',
  };
}

function perkLevel(meta, perkId) {
  return Math.max(0, Number(meta?.ownedPerks?.[perkId] || 0));
}

export function applyOwnedPerks(state, meta) {
  const next = {
    ...state,
    inventory: { ...state.inventory },
    camp: { ...state.camp },
  };
  if (perkLevel(meta, 'perk_supply_pack') > 0) {
    next.inventory.berry = Number(next.inventory.berry || 0) + 3;
    next.inventory.wood = Number(next.inventory.wood || 0) + 2;
    next.inventory.stone = Number(next.inventory.stone || 0) + 2;
  }
  const craftLevel = perkLevel(meta, 'perk_craft_cache');
  if (craftLevel > 0) {
    next.inventory.fiber = Number(next.inventory.fiber || 0) + craftLevel;
    next.inventory.hide = Number(next.inventory.hide || 0) + craftLevel;
    next.inventory.bone = Number(next.inventory.bone || 0) + craftLevel;
  }
  const rationLevel = perkLevel(meta, 'perk_rations');
  if (rationLevel > 0) {
    next.inventory.cooked_meat = Number(next.inventory.cooked_meat || 0) + rationLevel;
    next.inventory.jerky = Number(next.inventory.jerky || 0) + rationLevel;
  }
  if (perkLevel(meta, 'perk_medicine_pouch') > 0) {
    next.inventory.herb = Number(next.inventory.herb || 0) + 2;
    next.inventory.berry = Number(next.inventory.berry || 0) + 1;
    next.inventory.herb_tonic = Number(next.inventory.herb_tonic || 0) + 1;
  }
  if (perkLevel(meta, 'perk_extra_ap') > 0) {
    next.apMax += 1;
    next.ap += 1;
  }
  if (perkLevel(meta, 'perk_start_fuel') > 0) next.camp.fuel += 6;
  return next;
}

// Id lookups run for every normalize call, so they use sets instead of tree scans.
const TECHNOLOGY_ID_SET = new Set(TECHNOLOGY_TREE.map((tech) => tech.id));

export function normalizeResearch(value = {}) {
  const base = initResearchState();
  return {
    ...base,
    ...value,
    selectedTechId: TECHNOLOGY_ID_SET.has(value.selectedTechId) ? value.selectedTechId : base.selectedTechId,
    progress: value.progress && typeof value.progress === 'object' ? value.progress : base.progress,
    completed: value.completed && typeof value.completed === 'object' ? value.completed : base.completed,
    eureka: value.eureka && typeof value.eureka === 'object' ? value.eureka : base.eureka,
    inspiration: value.inspiration && typeof value.inspiration === 'object' ? value.inspiration : base.inspiration,
    lastCompletedTechId: TECHNOLOGY_ID_SET.has(value.lastCompletedTechId) ? value.lastCompletedTechId : '',
    lastCompletedTechName: typeof value.lastCompletedTechName === 'string' ? value.lastCompletedTechName : '',
    lastUnlockText: typeof value.lastUnlockText === 'string' ? value.lastUnlockText : '',
    lastUnlockedActions: Array.isArray(value.lastUnlockedActions)
      ? value.lastUnlockedActions.filter((label) => typeof label === 'string')
      : [],
    completionSerial: Math.max(0, Number(value.completionSerial || 0)),
    counters: {
      ...base.counters,
      ...(value.counters || {}),
      actionSuccess: { ...(value.counters?.actionSuccess || {}) },
      actionFail: { ...(value.counters?.actionFail || {}) },
      recipeCraft: { ...(value.counters?.recipeCraft || {}) },
      campAction: { ...(value.counters?.campAction || {}) },
      weatherSeen: { ...(value.counters?.weatherSeen || {}) },
      campFireDays: Math.max(0, Number(value.counters?.campFireDays || 0)),
    },
  };
}

function civicStateMap(value, legacyValue) {
  const source = value && typeof value === 'object' ? value : {};
  const legacy = legacyValue && typeof legacyValue === 'object' ? legacyValue : {};
  const result = {};
  for (const civic of CIVIC_TREE) {
    if (Object.hasOwn(source, civic.id)) result[civic.id] = source[civic.id];
    else if (Object.hasOwn(legacy, civic.id)) result[civic.id] = legacy[civic.id];
  }
  return result;
}

const CIVIC_ID_LOOKUP = new Set(CIVIC_TREE.map((civic) => civic.id));

export function normalizeCivics(value = {}, legacyResearch = {}) {
  const base = initCivicState();
  const legacySelected = CIVIC_ID_LOOKUP.has(legacyResearch?.selectedTechId)
    ? legacyResearch.selectedTechId
    : '';
  const selectedCivicId = CIVIC_ID_LOOKUP.has(value.selectedCivicId)
    ? value.selectedCivicId
    : legacySelected || base.selectedCivicId;
  const lastCompletedCivicId = CIVIC_ID_LOOKUP.has(value.lastCompletedCivicId)
    ? value.lastCompletedCivicId
    : CIVIC_ID_LOOKUP.has(legacyResearch?.lastCompletedTechId)
      ? legacyResearch.lastCompletedTechId
      : '';
  return {
    ...base,
    ...value,
    selectedCivicId,
    progress: civicStateMap(value.progress, legacyResearch?.progress),
    completed: civicStateMap(value.completed, legacyResearch?.completed),
    inspiration: civicStateMap(value.inspiration, legacyResearch?.inspiration),
    lastCompletedCivicId,
    lastCompletedCivicName: typeof value.lastCompletedCivicName === 'string' ? value.lastCompletedCivicName : '',
    lastUnlockText: typeof value.lastUnlockText === 'string' ? value.lastUnlockText : '',
    lastUnlockedActions: Array.isArray(value.lastUnlockedActions)
      ? value.lastUnlockedActions.filter((label) => typeof label === 'string')
      : [],
    completionSerial: Math.max(0, Number(value.completionSerial || 0)),
  };
}
