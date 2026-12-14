import {
  INGREDIENTS, METHODS, RECIPES, STUDENTS, DEFAULT_UNLOCKED_RECIPES, FACILITIES, COSMETICS,
  COSMETIC_SLOT_LABELS, DEFAULT_EQUIPPED_COSMETICS, DEFAULT_UNLOCKED_COSMETICS, TOURNAMENT_TIERS, clamp,
  makeStudents,
} from '../tonkatsuTeacherData.js';

export const METHOD_LEVEL_THRESHOLDS = [0, 3, 8, 15, 24, 35];

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  return {
      runId: options.runId || `tt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    startedAt: now,
    updatedAt: now,
    day: 1,
    gold: 260,
    reputation: 0,
    recipeShards: 8,
    floor: 1,
    businessMode: 'hall',
    dailyOrdersFulfilled: 0,
    facilityLevels: Object.fromEntries(FACILITIES.map((facility) => [facility.id, 1])),
    unlockedRecipeIds: DEFAULT_UNLOCKED_RECIPES,
    cosmeticsUnlocked: DEFAULT_UNLOCKED_COSMETICS,
    equippedCosmetics: { ...DEFAULT_EQUIPPED_COSMETICS },
    clearedTournamentTiers: [],
    tournamentHistory: [],
    inventory: {
      pork: 4,
      flour: 4,
      egg: 4,
      breadcrumb: 4,
      oil: 4,
      rice: 4,
      cabbage: 3,
      apple: 2,
      milk: 2,
      garlic: 2,
      soy_sauce: 2,
    },
    mealTokens: {},
    methodExperience: Object.fromEntries(METHODS.map((method) => [method.id, 0])),
    students: makeStudents(),
    lastCraft: null,
    judgeMatch: null,
    judgeHistory: [],
    lastJudgeBatch: null,
    counters: { purchases: 0, crafted: 0, craftFailures: 0, methodLevelUps: 0, sold: 0, battles: 0, victories: 0, supplied: 0, facilityUpgrades: 0, researches: 0, tournaments: 0, tournamentWins: 0, orders: 0, judgeMatches: 0, judgeCorrect: 0, cosmeticsBought: 0 },
    log: ['Day 1: 돈카츠 가게를 열었습니다. 재료를 관리하고 메뉴를 만들어 학생들을 지원하세요.'],
    ended: false,
  };
}

function normalizeUnlockedCosmetics(value) {
  const raw = Array.isArray(value) ? value : [];
  const valid = new Set(COSMETICS.map((item) => item.id));
  return Array.from(new Set([...DEFAULT_UNLOCKED_COSMETICS, ...raw].filter((id) => valid.has(id))));
}

function normalizeDailyOrdersFulfilled(value) {
  if (Number.isSafeInteger(value.dailyOrdersFulfilled) && value.dailyOrdersFulfilled >= 0) return value.dailyOrdersFulfilled;
  const prefix = `Day ${Number(value.day || 1)}: 일일 주문 `;
  return (Array.isArray(value.log) ? value.log : []).reduce((total, line) => {
    if (typeof line !== 'string' || !line.startsWith(prefix)) return total;
    const count = /^(\d+)건을 처리했습니다\./.exec(line.slice(prefix.length));
    return count ? total + Number(count[1]) : total;
  }, 0);
}

function normalizeEquippedCosmetics(value, unlockedIds = DEFAULT_UNLOCKED_COSMETICS) {
  const source = value && typeof value === 'object' ? value : {};
  const unlocked = new Set(unlockedIds);
  return Object.fromEntries(Object.keys(COSMETIC_SLOT_LABELS).map((slot) => {
    const requested = source[slot] || DEFAULT_EQUIPPED_COSMETICS[slot] || '';
    const item = COSMETICS.find((cosmetic) => cosmetic.id === requested && cosmetic.slot === slot);
    return [slot, item && unlocked.has(item.id) ? item.id : DEFAULT_EQUIPPED_COSMETICS[slot] || ''];
  }));
}

function normalizeMethodExperience(value) {
  const source = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(METHODS.map((method) => [
    method.id,
    Math.max(0, Math.floor(Number(source[method.id] || 0))),
  ]));
}

function normalizeStudents(value) {
  const source = Array.isArray(value) ? value : [];
  return STUDENTS.map((definition) => {
    const saved = source.find((student) => student?.id === definition.id || student?.name === definition.name) || {};
    return {
      ...definition,
      currentHp: clamp(Number(saved.currentHp ?? definition.hp), 0, definition.hp),
      morale: clamp(Number(saved.morale ?? 60), 0, 100),
      meal: RECIPES.some((recipe) => recipe.id === saved.meal) ? saved.meal : '',
      wins: Math.max(0, Math.floor(Number(saved.wins || 0))),
    };
  });
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  const facilityLevels = FACILITIES.reduce((next, facility) => ({
    ...next,
    [facility.id]: clamp(Number(value.facilityLevels?.[facility.id] || 1), 1, facility.maxLevel),
  }), {});
  const unlockedRecipeIds = Array.isArray(value.unlockedRecipeIds) && value.unlockedRecipeIds.length
    ? Array.from(new Set([...DEFAULT_UNLOCKED_RECIPES, ...value.unlockedRecipeIds]))
    : base.unlockedRecipeIds;
  const cosmeticsUnlocked = normalizeUnlockedCosmetics(value.cosmeticsUnlocked);
  const equippedCosmetics = normalizeEquippedCosmetics(value.equippedCosmetics, cosmeticsUnlocked);
  return {
    ...base,
    ...value,
    businessMode: value.businessMode === 'delivery' ? 'delivery' : 'hall',
    facilityLevels,
    unlockedRecipeIds,
    cosmeticsUnlocked,
    equippedCosmetics,
    dailyOrdersFulfilled: normalizeDailyOrdersFulfilled(value),
    clearedTournamentTiers: Array.isArray(value.clearedTournamentTiers) ? value.clearedTournamentTiers : base.clearedTournamentTiers,
    tournamentHistory: Array.isArray(value.tournamentHistory) ? value.tournamentHistory.slice(0, 30) : base.tournamentHistory,
    inventory: value.inventory && typeof value.inventory === 'object' ? value.inventory : base.inventory,
    mealTokens: value.mealTokens && typeof value.mealTokens === 'object' ? value.mealTokens : base.mealTokens,
    methodExperience: normalizeMethodExperience(value.methodExperience),
    students: normalizeStudents(value.students),
    lastCraft: value.lastCraft && typeof value.lastCraft === 'object' ? value.lastCraft : null,
    judgeMatch: value.judgeMatch && typeof value.judgeMatch === 'object' ? value.judgeMatch : null,
    judgeHistory: Array.isArray(value.judgeHistory) ? value.judgeHistory.slice(0, 50) : base.judgeHistory,
    lastJudgeBatch: value.lastJudgeBatch && typeof value.lastJudgeBatch === 'object' ? value.lastJudgeBatch : null,
    counters: value.counters && typeof value.counters === 'object' ? { ...base.counters, ...value.counters } : base.counters,
    log: Array.isArray(value.log) ? value.log.slice(0, 80) : base.log,
  };
}

export function ingredientName(id) {
  return INGREDIENTS.find((item) => item.id === id)?.name || id;
}

export function recipeName(id) {
  return RECIPES.find((item) => item.id === id)?.name || id;
}

export function facilityName(id) {
  return FACILITIES.find((item) => item.id === id)?.name || id;
}

export function tournamentTierName(id) {
  return TOURNAMENT_TIERS.find((item) => item.id === id)?.name || id;
}

const TIER_ORDER = {
  rookie: 1,
  intermediate: 2,
  advanced: 3,
};

export function isTierCleared(clearedTiers = [], tierId = '') {
  const required = Number(TIER_ORDER[tierId] || 0);
  if (!required) return false;
  return clearedTiers.some((cleared) => Number(TIER_ORDER[cleared] || 0) >= required);
}

export function addLog(state, message) {
  return {
    ...state,
    log: [`Day ${state.day}: ${message}`, ...state.log].slice(0, 80),
    updatedAt: new Date().toISOString(),
  };
}

export function hasIngredients(inventory, needs) {
  return Object.entries(needs).every(([id, qty]) => Number(inventory[id] || 0) >= Number(qty || 0));
}

export function spendIngredients(inventory, needs) {
  const next = { ...inventory };
  Object.entries(needs).forEach(([id, qty]) => {
    next[id] = Math.max(0, Number(next[id] || 0) - Number(qty || 0));
  });
  return next;
}

export function addInventory(inventory, id, qty) {
  return {
    ...inventory,
    [id]: Number(inventory[id] || 0) + Number(qty || 0),
  };
}

export function getStudent(state, studentId) {
  return state.students.find((student) => student.id === studentId) || state.students[0];
}

export function updateStudent(state, studentId, patch) {
  return {
    ...state,
    students: state.students.map((student) => (
      student.id === studentId ? { ...student, ...patch } : student
    )),
  };
}

export function averageStudents(state, key) {
  if (!state.students.length) return 0;
  return Math.round(state.students.reduce((sum, student) => sum + Number(student[key] || 0), 0) / state.students.length);
}

export function formatNeeds(needs) {
  return Object.entries(needs).map(([id, qty]) => `${ingredientName(id)} ${qty}`).join(', ');
}
