import {
  SAVE_VERSION,
  UPGRADE_DEFS,
  TOWER_SHOP_OFFERS,
  ITEM_LOOKUP,
  SLOT_LABELS,
  AFFIX_COUNT_BY_RARITY,
  AFFIX_TEMPLATES,
} from './schaleIdleData.js';

export const MAX_SALVAGE_QUEUE = 160;

const ENHANCE_PROTECTION_PREFERENCES = new Set(['AUTO', 'ALL_ONLY', 'DOWNGRADE_ONLY', 'DESTROY_ONLY']);

const ENHANCE_PITY_POLICIES = new Set(['KEEP', 'DECAY_1', 'RESET']);

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  return {
    version: SAVE_VERSION,
    runId: options.runId || `sir-${Date.now().toString(36)}`,
    startedAt: now,
    updatedAt: now,
    leaderStudentId: 'stu_noa',
    floor: 1,
    maxClearedFloor: 0,
    towerFloor: 1,
    towerMaxCleared: 0,
    towerLossStreak: 0,
    credits: 720,
    stamina: 100,
    basePower: 180,
    upgrades: defaultUpgrades(),
    equipment: {},
    equipmentInventory: {},
    equipmentPresets: [],
    activePresetId: '',
    autoUseProtectionTicket: true,
    protectionPreference: 'AUTO',
    pityPolicyOnProtection: 'KEEP',
    enhanceFailStreakByUid: {},
    lastEnhanceResult: null,
    inventory: {
      itm_scrap: 80,
      itm_bandage: 12,
      itm_battery: 6,
      itm_memory_chip: 3,
      itm_enhance_stone: 3,
      itm_tower_key: 5,
      itm_reroll_ticket: 1,
    },
    salvageQueue: [],
    salvageSettings: {
      candidateOnly: true,
    },
    towerShop: {
      dailyKey: '',
      dailyBought: {},
      weeklyKey: '',
      weeklyBought: {},
      seed: 0,
      rotation: null,
    },
    counters: {
      CLEAR_FLOOR: 0,
      KILL_BOSS: 0,
      ATTEMPT_TOWER: 0,
      CLEAR_TOWER: 0,
      CRAFT: 0,
      ENHANCE_TRY: 0,
      ENHANCE_SUCCESS: 0,
      REROLL: 0,
      SALVAGE: 0,
      SHOP_BUY: 0,
      SHOP_RESET: 0,
      UPGRADE: 0,
      EQUIP: 0,
      EQUIP_LOCK: 0,
      EQUIP_FAVORITE: 0,
      PRESET: 0,
    },
    claimedMissions: [],
    seasonRewardClaims: [],
    lifetimeCounters: {},
    achievementClaims: {},
    unlockedTitleIds: [],
    equippedTitleId: null,
    lastDutyReport: null,
    towerLastBatchReport: null,
    lastSavedAt: now,
    offlineLastSummary: null,
    log: ['샬레 당직이 시작됐습니다. 방치 정산으로 층을 밀고, 재료를 모아 장비를 제작하세요.'],
  };
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  const sourceInventory = value.inventory && typeof value.inventory === 'object' ? value.inventory : base.inventory;
  const stackInventory = sourceInventory.stack && typeof sourceInventory.stack === 'object'
    ? sourceInventory.stack
    : sourceInventory;
  const sourceEquipmentInventory = value.equipmentInventory && typeof value.equipmentInventory === 'object'
    ? value.equipmentInventory
    : sourceInventory.equip && typeof sourceInventory.equip === 'object'
      ? sourceInventory.equip
      : {};
  const equipmentState = normalizeEquipmentState({
    equipment: value.equipment,
    equipmentInventory: sourceEquipmentInventory,
    salvageQueue: value.salvageQueue,
  });
  const towerShop = normalizeTowerShop(value.towerShop, base.towerShop);
  return {
    ...base,
    ...value,
    version: SAVE_VERSION,
    inventory: normalizeStackInventory(stackInventory, base.inventory),
    upgrades: normalizeUpgrades(value.upgrades),
    equipment: equipmentState.equipment,
    equipmentInventory: equipmentState.equipmentInventory,
    equipmentPresets: normalizeEquipmentPresets(value.equipmentPresets),
    activePresetId: typeof value.activePresetId === 'string' ? value.activePresetId : '',
    autoUseProtectionTicket: value.autoUseProtectionTicket === undefined
      ? base.autoUseProtectionTicket
      : Boolean(value.autoUseProtectionTicket),
    protectionPreference: normalizeEnhanceProtectionPreference(value.protectionPreference),
    pityPolicyOnProtection: normalizeEnhancePityPolicy(value.pityPolicyOnProtection),
    enhanceFailStreakByUid: normalizeEnhanceFailStreaks(value.enhanceFailStreakByUid, equipmentState.equipmentInventory),
    lastEnhanceResult: value.lastEnhanceResult && typeof value.lastEnhanceResult === 'object'
      ? { ...value.lastEnhanceResult }
      : base.lastEnhanceResult,
    salvageQueue: normalizeSalvageQueue(value.salvageQueue, equipmentState),
    salvageSettings: normalizeSalvageSettings(value.salvageSettings, base.salvageSettings),
    towerShop,
    counters: value.counters && typeof value.counters === 'object' ? { ...base.counters, ...value.counters } : base.counters,
    claimedMissions: Array.isArray(value.claimedMissions) ? value.claimedMissions : base.claimedMissions,
    seasonRewardClaims: Array.isArray(value.seasonRewardClaims)
      ? Array.from(new Set(value.seasonRewardClaims.filter((item) => typeof item === 'string')))
      : base.seasonRewardClaims,
    lifetimeCounters: value.lifetimeCounters && typeof value.lifetimeCounters === 'object' ? normalizeCounters(value.lifetimeCounters) : base.lifetimeCounters,
    achievementClaims: value.achievementClaims && typeof value.achievementClaims === 'object' ? { ...value.achievementClaims } : base.achievementClaims,
    unlockedTitleIds: Array.isArray(value.unlockedTitleIds) ? Array.from(new Set(value.unlockedTitleIds.filter((item) => typeof item === 'string'))) : base.unlockedTitleIds,
    equippedTitleId: typeof value.equippedTitleId === 'string' ? value.equippedTitleId : null,
    lastDutyReport: value.lastDutyReport && typeof value.lastDutyReport === 'object' ? value.lastDutyReport : base.lastDutyReport,
    towerLastBatchReport: value.towerLastBatchReport && typeof value.towerLastBatchReport === 'object' ? value.towerLastBatchReport : base.towerLastBatchReport,
    lastSavedAt: typeof value.lastSavedAt === 'string' ? value.lastSavedAt : (typeof value.updatedAt === 'string' ? value.updatedAt : base.lastSavedAt),
    offlineLastSummary: value.offlineLastSummary && typeof value.offlineLastSummary === 'object' ? value.offlineLastSummary : base.offlineLastSummary,
    log: Array.isArray(value.log) ? value.log.slice(0, 90) : base.log,
  };
}

export function normalizeEnhanceProtectionPreference(value) {
  return ENHANCE_PROTECTION_PREFERENCES.has(value) ? value : 'AUTO';
}

export function normalizeEnhancePityPolicy(value) {
  return ENHANCE_PITY_POLICIES.has(value) ? value : 'KEEP';
}

function normalizeEnhanceFailStreaks(value, equipmentInventory = {}) {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(Object.entries(value)
    .filter(([uid]) => Boolean(equipmentInventory?.[uid]))
    .map(([uid, amount]) => [uid, Math.max(0, Math.floor(Number(amount || 0)))])
    .filter(([, amount]) => amount > 0));
}

export function getItem(id) {
  return ITEM_LOOKUP[id] || null;
}

export function createRng(seed) {
  let hash = 2166136261;
  String(seed).split('').forEach((char) => {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  });
  return () => {
    hash += 0x6D2B79F5;
    let t = hash;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeStackInventory(value = {}, fallback = {}) {
  if (!value || typeof value !== 'object') return { ...fallback };
  const entries = Object.entries(value)
    .filter(([, qty]) => Number.isFinite(Number(qty)))
    .map(([itemId, qty]) => [itemId, Math.max(0, Number(qty || 0))]);
  return Object.fromEntries(entries);
}

export function normalizeCounters(value = {}) {
  return Object.fromEntries(Object.entries(value || {}).map(([key, amount]) => [
    key,
    Math.max(0, Math.floor(Number(amount || 0))),
  ]));
}

function defaultUpgrades() {
  return Object.fromEntries(UPGRADE_DEFS.map((upgrade) => [upgrade.id, 0]));
}

function normalizeUpgrades(value = {}) {
  const base = defaultUpgrades();
  return Object.fromEntries(UPGRADE_DEFS.map((upgrade) => [
    upgrade.id,
    Math.max(0, Math.floor(Number(value?.[upgrade.id] ?? base[upgrade.id] ?? 0))),
  ]));
}

function defaultRolls() {
  return {
    powerAddMul: 1,
    powerMulMul: 1,
    staminaMulMul: 1,
  };
}

export function normalizeRolls(rolls) {
  return {
    powerAddMul: Number(rolls?.powerAddMul || 1),
    powerMulMul: Number(rolls?.powerMulMul || 1),
    staminaMulMul: Number(rolls?.staminaMulMul || 1),
  };
}

export function computeRollsFromAffixes(affixes = []) {
  return affixes.reduce((next, affix) => {
    const value = Number(affix.value || 1);
    if (affix.stat === 'POWER_ADD_MUL') return { ...next, powerAddMul: next.powerAddMul * value };
    if (affix.stat === 'POWER_MUL_MUL') return { ...next, powerMulMul: next.powerMulMul * value };
    if (affix.stat === 'STAMINA_MUL_MUL') return { ...next, staminaMulMul: next.staminaMulMul * value };
    if (affix.stat === 'GLOBAL_MUL') {
      return {
        powerAddMul: next.powerAddMul * value,
        powerMulMul: next.powerMulMul * value,
        staminaMulMul: next.staminaMulMul * value,
      };
    }
    return next;
  }, defaultRolls());
}

export function rollAffixes(rng, rarity = 'UNCOMMON', slot = 'WEAPON', lockedAffixes = []) {
  const count = Math.max(1, AFFIX_COUNT_BY_RARITY[rarity] || 2);
  const locked = lockedAffixes.slice(0, count).map((affix) => ({ ...affix, locked: true }));
  const used = new Set(locked.map((affix) => affix.id));
  const pool = AFFIX_TEMPLATES.filter((template) => !used.has(template.id));
  const picked = [...locked];
  while (picked.length < count && pool.length) {
    const index = Math.floor(rng() * pool.length);
    const template = pool.splice(index, 1)[0];
    const range = template.range[rarity] || template.range.UNCOMMON;
    const value = Number((range[0] + rng() * (range[1] - range[0])).toFixed(3));
    picked.push({
      id: template.id,
      label: slot === 'ARMOR' && template.id === 'AFF_FIREPOWER' ? '방호 보정' : template.label,
      stat: template.stat,
      value,
      locked: false,
    });
  }
  return picked;
}

export function normalizeEquipmentInstance(equip, fallbackSlot = '') {
  if (!equip || typeof equip !== 'object') return null;
  const def = getItem(equip.itemId);
  const slot = equip.slot || fallbackSlot || def?.equip?.slot || 'WEAPON';
  const rarity = equip.rarity || def?.rarity || 'COMMON';
  const uid = equip.uid || `${equip.itemId || 'legacy'}-${slot}-legacy`;
  const seededRng = createRng(`${uid}|${equip.itemId}|${slot}`);
  const affixes = Array.isArray(equip.affixes) && equip.affixes.length
    ? equip.affixes
    : rollAffixes(seededRng, rarity, slot);
  return {
    ...equip,
    uid,
    itemId: equip.itemId,
    name: equip.name || def?.name || equip.itemId,
    rarity,
    slot,
    enhance: Number(equip.enhance ?? equip.enhanceLevel ?? 0),
    rolls: equip.rolls ? normalizeRolls(equip.rolls) : computeRollsFromAffixes(affixes),
    affixes,
    rerollCount: Number(equip.rerollCount || 0),
    locked: Boolean(equip.locked),
    favorite: Boolean(equip.favorite),
    createdAt: Number(equip.createdAt || Date.now()),
  };
}

function normalizeEquipmentState({ equipment = {}, equipmentInventory = {}, salvageQueue = [] } = {}) {
  const inventory = {};
  const slotHints = new Map(Object.entries(equipment && typeof equipment === 'object' ? equipment : {})
    .filter(([, uid]) => typeof uid === 'string' && uid)
    .map(([slot, uid]) => [uid, slot]));
  const addEquipment = (equip, fallbackSlot = '') => {
    const normalized = normalizeEquipmentInstance(equip, fallbackSlot);
    if (!normalized?.uid || !normalized.itemId) return null;
    inventory[normalized.uid] = normalized;
    return normalized;
  };

  Object.entries(equipmentInventory || {}).forEach(([uid, equip]) => {
    addEquipment({ ...equip, uid: equip?.uid || uid }, slotHints.get(uid) || '');
  });
  (Array.isArray(salvageQueue) ? salvageQueue : []).forEach((entry) => {
    const uid = entry?.equip?.uid || entry?.uid;
    if (entry?.equip && !inventory[uid]) addEquipment({ ...entry.equip, uid });
  });

  const slots = {};
  Object.entries(equipment && typeof equipment === 'object' ? equipment : {}).forEach(([slot, value]) => {
    if (!value) return;
    const normalized = typeof value === 'string'
      ? inventory[value]
      : addEquipment(value, slot);
    if (!normalized?.uid) return;
    const targetSlot = SLOT_LABELS[slot] ? slot : normalized.slot;
    if (!SLOT_LABELS[targetSlot] || normalized.slot !== targetSlot) return;
    slots[targetSlot] = normalized.uid;
  });

  return {
    equipment: slots,
    equipmentInventory: inventory,
  };
}

export function cloneEquipmentInstance(equip) {
  const normalized = normalizeEquipmentInstance(equip);
  if (!normalized) return null;
  return {
    ...normalized,
    rolls: { ...normalizeRolls(normalized.rolls) },
    affixes: (normalized.affixes || []).map((affix) => ({ ...affix })),
  };
}

export function cloneEquipmentUidMap(equipment = {}) {
  return Object.entries(equipment || {}).reduce((next, [slot, uid]) => {
    const normalizedUid = typeof uid === 'string'
      ? uid
      : normalizeEquipmentInstance(uid, slot)?.uid;
    if (!normalizedUid || !SLOT_LABELS[slot]) return next;
    return { ...next, [slot]: normalizedUid };
  }, {});
}

export function normalizeEquipmentPresets(value = []) {
  if (!Array.isArray(value)) return [];
  return value
    .map((preset, index) => {
      if (!preset || typeof preset !== 'object') return null;
      const id = String(preset.id || `preset-${index + 1}`);
      const name = String(preset.name || `프리셋 ${index + 1}`);
      return {
        id,
        name,
        equipment: cloneEquipmentUidMap(preset.equipment || {}),
        createdAt: Number(preset.createdAt || Date.now()),
      };
    })
    .filter(Boolean)
    .slice(0, 12);
}

function normalizeSalvageQueue(value, equipmentState) {
  const equippedUids = new Set(Object.values(equipmentState.equipment || {}).filter(Boolean));
  const seen = new Set();
  const rows = (Array.isArray(value) ? value : []).reduce((nextRows, entry) => {
    const uid = typeof entry?.uid === 'string' ? entry.uid : entry?.equip?.uid;
    const equip = equipmentState.equipmentInventory?.[uid] || normalizeEquipmentInstance(entry?.equip);
    if (!uid || !equip || equippedUids.has(uid) || seen.has(uid)) return nextRows;
    seen.add(uid);
    nextRows.push({
      ...makeSalvageEntry(equip, entry.reason || '보관 장비'),
      createdAt: Number(entry.createdAt || Date.now()),
    });
    return nextRows;
  }, []);
  Object.values(equipmentState.equipmentInventory || {}).forEach((equip) => {
    if (!equip?.uid || equippedUids.has(equip.uid) || seen.has(equip.uid)) return;
    seen.add(equip.uid);
    rows.push(makeSalvageEntry(equip, '보관 장비'));
  });
  return rows.slice(0, MAX_SALVAGE_QUEUE);
}

function normalizeTowerShop(value, fallback) {
  const source = value && typeof value === 'object' ? value : fallback;
  return {
    dailyKey: source.dailyKey || '',
    dailyBought: source.dailyBought && typeof source.dailyBought === 'object' ? source.dailyBought : {},
    weeklyKey: source.weeklyKey || '',
    weeklyBought: source.weeklyBought && typeof source.weeklyBought === 'object' ? source.weeklyBought : {},
    seed: Number(source.seed || 0),
    rotation: source.rotation && typeof source.rotation === 'object' ? {
      dailyKey: source.rotation.dailyKey || '',
      dailyOfferIds: Array.isArray(source.rotation.dailyOfferIds) ? source.rotation.dailyOfferIds.filter((id) => offerExists(id)) : [],
      dailyResetsUsed: Math.max(0, Math.floor(Number(source.rotation.dailyResetsUsed || 0))),
      dailyNonce: Math.max(0, Math.floor(Number(source.rotation.dailyNonce || 0))),
      dailyPityCounter: Math.max(0, Math.floor(Number(source.rotation.dailyPityCounter || 0))),
      weeklyKey: source.rotation.weeklyKey || '',
      weeklyOfferIds: Array.isArray(source.rotation.weeklyOfferIds) ? source.rotation.weeklyOfferIds.filter((id) => offerExists(id)) : [],
      weeklyResetsUsed: Math.max(0, Math.floor(Number(source.rotation.weeklyResetsUsed || 0))),
      weeklyNonce: Math.max(0, Math.floor(Number(source.rotation.weeklyNonce || 0))),
      weeklyPityCounter: Math.max(0, Math.floor(Number(source.rotation.weeklyPityCounter || 0))),
    } : null,
  };
}

function normalizeSalvageSettings(value, fallback = { candidateOnly: true }) {
  const source = value && typeof value === 'object' ? value : fallback;
  return {
    candidateOnly: source.candidateOnly !== false,
  };
}

export function offerExists(offerId) {
  return TOWER_SHOP_OFFERS.some((offer) => offer.id === offerId);
}

export function makeSalvageEntry(equip, reason) {
  return {
    uid: equip.uid,
    itemId: equip.itemId,
    name: equip.name,
    rarity: equip.rarity,
    slot: equip.slot,
    enhance: Number(equip.enhance || 0),
    score: equipmentScore(equip),
    equip: cloneEquipmentInstance(equip),
    reason,
    createdAt: Date.now(),
  };
}

export function equipmentScore(equip) {
  const normalized = normalizeEquipmentInstance(equip);
  if (!normalized) return 0;
  const def = getItem(normalized.itemId);
  const stats = def?.equip || {};
  const enhance = Number(normalized.enhance || 0);
  const rolls = normalizeRolls(normalized.rolls);
  return Math.round(
    Number(stats.powerAdd || 0) * rolls.powerAddMul * (1 + enhance * 0.12)
    + ((Number(stats.powerMul || 1) * rolls.powerMulMul * (1 + enhance * 0.01)) - 1) * 900
    + ((Number(stats.staminaMul || 1) * rolls.staminaMulMul * (1 + enhance * 0.02)) - 1) * 450
    + enhance * 18
  );
}
