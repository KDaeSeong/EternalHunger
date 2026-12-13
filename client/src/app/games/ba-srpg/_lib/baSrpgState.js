import {
  GRID,
  COVER_MAX_HP,
  MISSIONS,
  MISSION_OBJECTIVES,
  MISSION_EVENTS,
  STUDENTS,
  MAX_FORMATION_SIZE,
  DEFAULT_FORMATION_IDS,
  FORMATION_SPAWNS,
  DIFFICULTY_RULES,
  STATUS_DEFS,
  SHOP_ITEMS,
  ECONOMY,
  PROPERTIES,
  EDICTS,
  COVER,
} from './baSrpgData.js';

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  const runId = options.runId || `srpg-${Date.now().toString(36)}`;
  return {
    runId,
    startedAt: now,
    updatedAt: now,
    day: 1,
    credit: ECONOMY.startingCredit,
    guildRep: 0,
    selectedMissionId: 'm001',
    selectedStudentIds: DEFAULT_FORMATION_IDS,
    inventory: { mat_wood: 3, con_bandage: 1 },
    equipment: [],
    weaponUid: '',
    battleWins: 0,
    battleWinLog: [],
    completedMissionIds: [],
    missionResults: {},
    completedQuestIds: [],
    questClaims: {},
    properties: { ownedIds: [], leasedOutIds: [], rented: {} },
    edictState: { monthly: null },
    shopState: createShopState(runId, 1),
    battle: createBattle('m001'),
    log: ['출정 준비가 끝났습니다. 학생을 선택하고 이동/공격으로 첫 임무를 정리하세요.'],
  };
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  const runId = String(value.runId || base.runId);
  const day = Math.max(1, Math.floor(Number(value.day || base.day || 1)));
  return {
    ...base,
    ...value,
    runId,
    day,
    inventory: value.inventory && typeof value.inventory === 'object' ? value.inventory : base.inventory,
    equipment: Array.isArray(value.equipment) ? value.equipment : base.equipment,
    battleWinLog: Array.isArray(value.battleWinLog) ? value.battleWinLog : base.battleWinLog,
    completedMissionIds: Array.isArray(value.completedMissionIds) ? value.completedMissionIds : base.completedMissionIds,
    missionResults: value.missionResults && typeof value.missionResults === 'object' ? value.missionResults : {},
    completedQuestIds: Array.isArray(value.completedQuestIds) ? value.completedQuestIds : base.completedQuestIds,
    questClaims: value.questClaims && typeof value.questClaims === 'object' ? value.questClaims : questClaimsFromCompleted(value.completedQuestIds),
    properties: normalizeProperties(value.properties),
    edictState: normalizeEdictState(value.edictState),
    shopState: normalizeShopState(value.shopState, runId, day),
    selectedStudentIds: normalizeFormationIds(value.selectedStudentIds),
    battle: value.battle && typeof value.battle === 'object'
      ? normalizeBattle(value.battle, normalizeFormationIds(value.selectedStudentIds))
      : createBattle(value.selectedMissionId || 'm001', normalizeFormationIds(value.selectedStudentIds)),
    log: Array.isArray(value.log) ? value.log.slice(0, 90) : base.log,
  };
}

export function normalizeFormationIds(value) {
  const seen = new Set();
  const ids = Array.isArray(value) ? value : DEFAULT_FORMATION_IDS;
  const cleaned = ids
    .filter((id) => STUDENTS.some((student) => student.id === id))
    .filter((id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, MAX_FORMATION_SIZE);
  return cleaned.length ? cleaned : DEFAULT_FORMATION_IDS;
}

function questClaimsFromCompleted(completedQuestIds = []) {
  return Array.isArray(completedQuestIds)
    ? completedQuestIds.reduce((next, questId) => ({ ...next, [questId]: { lastPeriodKey: 'legacy-once' } }), {})
    : {};
}

export function normalizeProperties(value = {}) {
  const upgrades = value?.upgrades && typeof value.upgrades === 'object' && !Array.isArray(value.upgrades)
    ? Object.fromEntries(PROPERTIES.map((property) => {
      const maxLevel = Math.max(0, safeWholeNumber(property.maxLevel, 0));
      const level = Math.min(maxLevel, safeWholeNumber(value.upgrades[property.id], 0));
      return [property.id, level];
    }).filter(([, level]) => level > 0))
    : {};
  return {
    ownedIds: Array.isArray(value?.ownedIds) ? value.ownedIds.filter((id) => PROPERTIES.some((property) => property.id === id)) : [],
    leasedOutIds: Array.isArray(value?.leasedOutIds) ? value.leasedOutIds.filter((id) => PROPERTIES.some((property) => property.id === id)) : [],
    rented: value?.rented && typeof value.rented === 'object'
      ? Object.fromEntries(Object.entries(value.rented).filter(([id]) => PROPERTIES.some((property) => property.id === id)))
      : {},
    upgrades,
  };
}

function normalizeEdictState(value = {}) {
  const monthly = value?.monthly && typeof value.monthly === 'object' && EDICTS.some((edict) => edict.id === value.monthly.edictId)
    ? { periodKey: String(value.monthly.periodKey || ''), edictId: value.monthly.edictId }
    : null;
  return { monthly };
}

function createCoverHp() {
  return Object.fromEntries([...COVER].map((key) => [key, COVER_MAX_HP]));
}

function normalizeCoverHp(value) {
  const current = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.fromEntries([...COVER].map((key) => [
    key,
    Object.prototype.hasOwnProperty.call(current, key)
      ? clamp(safeWholeNumber(current[key], COVER_MAX_HP), 0, COVER_MAX_HP)
      : COVER_MAX_HP,
  ]));
}

function normalizeZones(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((zone) => zone?.type === 'Smoke' && inside(Number(zone.x), Number(zone.y)))
    .map((zone, index) => ({
      id: String(zone.id || `zone-${index}`),
      type: 'Smoke',
      x: safeWholeNumber(zone.x, 0),
      y: safeWholeNumber(zone.y, 0),
      radius: Math.max(0, safeWholeNumber(zone.radius, 1)),
      duration: Math.max(1, safeWholeNumber(zone.duration, 1)),
      accuracyMod: clamp(Number(zone.accuracyMod ?? -0.2), -0.5, 0),
      sourceId: String(zone.sourceId || ''),
    }));
}

export function normalizeBattle(battle, formationIds = DEFAULT_FORMATION_IDS) {
  const mission = getMission(battle.missionId || 'm001');
  const unitIds = normalizeFormationIds(formationIds);
  const fallbackUnits = createUnits(unitIds);
  const restoredUnits = Array.isArray(battle.units)
    ? battle.units.map(normalizeCombatActor).filter((unit) => unitIds.includes(unit.id))
    : fallbackUnits;
  const units = restoredUnits.length ? restoredUnits : fallbackUnits;
  return {
    ...createBattle(mission.id),
    ...battle,
    units,
    enemies: Array.isArray(battle.enemies)
      ? battle.enemies.map((enemy) => normalizeCombatActor({ ...enemy, patternId: enemy.patternId || inferEnemyPatternId(enemy) }))
      : createEnemies(mission),
    coverHp: normalizeCoverHp(battle.coverHp),
    zones: normalizeZones(battle.zones),
    objective: normalizeMissionObjective(mission.id, battle.objective),
    triggeredEventIds: normalizeTriggeredEventIds(mission.id, battle.triggeredEventIds),
    lastMissionEvent: battle.lastMissionEvent && typeof battle.lastMissionEvent === 'object'
      ? { ...battle.lastMissionEvent }
      : null,
    lastEnemyPattern: battle.lastEnemyPattern && typeof battle.lastEnemyPattern === 'object'
      ? { ...battle.lastEnemyPattern }
      : null,
    selectedUnitId: units.some((unit) => unit.id === battle.selectedUnitId) ? battle.selectedUnitId : units[0]?.id || '',
    targetEnemyId: battle.targetEnemyId || '',
  };
}

function createUnits(formationIds = DEFAULT_FORMATION_IDS) {
  const selectedIds = normalizeFormationIds(formationIds);
  return selectedIds.map((studentId, index) => {
    const student = STUDENTS.find((row) => row.id === studentId) || STUDENTS[0];
    const spawn = FORMATION_SPAWNS[index] || FORMATION_SPAWNS[0];
    return {
    ...student,
    x: spawn.x,
    y: spawn.y,
    maxHp: student.hp,
    ap: 2,
    acted: false,
    shield: null,
    statuses: [],
    modifiers: [],
    overwatch: null,
  };
  });
}

export function difficultyRule(difficulty) {
  return DIFFICULTY_RULES[String(difficulty || '').toLowerCase()] || DIFFICULTY_RULES.normal;
}

function missionObjectiveDefinition(missionId) {
  return MISSION_OBJECTIVES[missionId] || MISSION_OBJECTIVES.m001;
}

export function createMissionObjective(missionId) {
  return {
    ...missionObjectiveDefinition(missionId),
    captured: false,
    capturedBy: '',
    capturedTurn: 0,
  };
}

function normalizeMissionObjective(missionId, value) {
  const base = createMissionObjective(missionId);
  if (!value || typeof value !== 'object' || value.id !== base.id) return base;
  return {
    ...base,
    captured: Boolean(value.captured),
    capturedBy: String(value.capturedBy || ''),
    capturedTurn: Math.max(0, safeWholeNumber(value.capturedTurn, 0)),
  };
}

function normalizeTriggeredEventIds(missionId, value) {
  const validIds = new Set((MISSION_EVENTS[missionId] || []).map((event) => event.id));
  return Array.isArray(value) ? [...new Set(value.filter((id) => validIds.has(id)))] : [];
}

function inferEnemyPatternId(enemy) {
  const key = `${enemy?.id || ''} ${enemy?.name || ''}`.toLowerCase();
  if (/commander|boss|관리자|경비장/.test(key)) return 'command';
  if (/artillery|포대/.test(key)) return 'barrage';
  if (/shield|guard|blocker|방패|경비|장갑/.test(key)) return 'bulwark';
  if (/sniper|marksman|저격/.test(key)) return 'suppress';
  if (/drone|scout|드론|정찰/.test(key)) return 'targetLock';
  return 'assault';
}

export function createEnemy(enemy, rule) {
  return {
    ...enemy,
    hp: Math.max(1, Math.round(Number(enemy.hp || 1) * Number(rule.hpMul || 1))),
    atk: Math.max(1, Math.round(Number(enemy.atk || 1) * Number(rule.atkMul || 1))),
    maxHp: Math.max(1, Math.round(Number(enemy.hp || 1) * Number(rule.hpMul || 1))),
    ap: 2,
    shield: null,
    statuses: [],
    modifiers: [],
    overwatch: null,
    difficulty: rule.id,
    patternId: enemy.patternId || inferEnemyPatternId(enemy),
  };
}

function createEnemies(mission) {
  const rule = difficultyRule(mission.difficulty);
  return mission.enemies.map((enemy) => createEnemy(enemy, rule));
}

export function createBattle(missionId, formationIds = DEFAULT_FORMATION_IDS) {
  const mission = getMission(missionId);
  const units = createUnits(formationIds);
  return {
    missionId: mission.id,
    turn: 1,
    phase: 'player',
    selectedUnitId: units[0]?.id || '',
    targetEnemyId: '',
    units,
    enemies: createEnemies(mission),
    coverHp: createCoverHp(),
    zones: [],
    objective: createMissionObjective(mission.id),
    triggeredEventIds: [],
    lastMissionEvent: null,
    lastEnemyPattern: null,
    lastResult: '',
  };
}

export function normalizeCombatActor(actor = {}) {
  const maxHp = Math.max(1, safeWholeNumber(actor.maxHp ?? actor.hp, 1));
  const statuses = Array.isArray(actor.statuses)
    ? actor.statuses
      .filter((status) => STATUS_DEFS[status?.id])
      .map((status) => ({
        id: status.id,
        duration: Math.max(1, safeWholeNumber(status.duration, 1)),
        stacks: Math.max(1, Math.min(STATUS_DEFS[status.id].maxStacks || 1, safeWholeNumber(status.stacks, 1))),
      }))
    : [];
  const shieldAmount = safeWholeNumber(actor.shield?.amount, 0);
  const shieldDuration = safeWholeNumber(actor.shield?.duration, 0);
  const modifiers = Array.isArray(actor.modifiers)
    ? actor.modifiers
      .filter((modifier) => ['Accuracy', 'Evasion', 'Move', 'Defense'].includes(modifier?.stat))
      .map((modifier, index) => ({
        id: String(modifier.id || `${modifier.stat}-${index}`),
        stat: modifier.stat,
        add: Number(modifier.add || 0),
        duration: Math.max(1, safeWholeNumber(modifier.duration, 1)),
        source: String(modifier.source || ''),
      }))
    : [];
  const overwatchDuration = safeWholeNumber(actor.overwatch?.duration, 0);
  const overwatchShots = safeWholeNumber(actor.overwatch?.shots, 0);
  return {
    ...actor,
    maxHp,
    hp: clamp(safeWholeNumber(actor.hp, maxHp), 0, maxHp),
    ap: safeWholeNumber(actor.ap, 0),
    shield: shieldAmount > 0 && shieldDuration > 0 ? { amount: shieldAmount, duration: shieldDuration } : null,
    statuses,
    modifiers,
    overwatch: overwatchDuration > 0 && overwatchShots > 0
      ? {
        duration: overwatchDuration,
        shots: overwatchShots,
        range: Math.max(1, safeWholeNumber(actor.overwatch?.range, actor.range || 1)),
      }
      : null,
  };
}

export function getMission(missionId) {
  return MISSIONS.find((mission) => mission.id === missionId) || MISSIONS[0];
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

export function safeWholeNumber(value, fallback = 0) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) ? Math.max(0, number) : fallback;
}

function shopSeedFor(runId, day, refreshCount) {
  return `${runId || GAME_SLUG}|shop|d${Math.max(1, safeWholeNumber(day, 1))}|r${safeWholeNumber(refreshCount, 0)}`;
}

function generatedShopRows(seed) {
  const rng = createRng(seed);
  const priceMin = Math.min(ECONOMY.shop.priceMulMin, ECONOMY.shop.priceMulMax);
  const priceMax = Math.max(ECONOMY.shop.priceMulMin, ECONOMY.shop.priceMulMax);
  const stockBumpMax = safeWholeNumber(ECONOMY.shop.stockBumpMax, 0);
  return SHOP_ITEMS.map((line) => {
    const basePrice = Math.max(0, Math.floor(Number(line.price || 0)));
    const priceMul = priceMin + rng() * (priceMax - priceMin);
    const price = Math.max(1, Math.floor(basePrice * priceMul));
    const hasStock = typeof line.stock === 'number';
    const stock = hasStock
      ? Math.max(0, Math.floor(Number(line.stock || 0)) + Math.floor(rng() * (stockBumpMax + 1)))
      : null;
    return { itemId: line.itemId, price, stock };
  });
}

export function createShopState(runId, day = 1, refreshCount = 0, paidRefreshCount = 0, freeRefreshUsed = false) {
  const safeDay = Math.max(1, safeWholeNumber(day, 1));
  const safeRefreshCount = safeWholeNumber(refreshCount, 0);
  const seed = shopSeedFor(runId, safeDay, safeRefreshCount);
  return {
    day: safeDay,
    seed,
    refreshCount: safeRefreshCount,
    paidRefreshCount: safeWholeNumber(paidRefreshCount, 0),
    freeRefreshUsed: freeRefreshUsed === true,
    rows: generatedShopRows(seed),
  };
}

export function normalizeShopState(value, runId, day) {
  const safeDay = Math.max(1, safeWholeNumber(day, 1));
  const refreshCount = safeWholeNumber(value?.refreshCount ?? value?.rerollCount, 0);
  const paidRefreshCount = safeWholeNumber(value?.paidRefreshCount ?? value?.rerollCount, 0);
  const freeRefreshUsed = value?.freeRefreshUsed === true || value?.freeRerollUsed === true;
  const generated = createShopState(runId, safeDay, refreshCount, paidRefreshCount, freeRefreshUsed);
  if (!value || typeof value !== 'object' || Math.max(1, safeWholeNumber(value.day, safeDay)) !== safeDay) {
    return generated;
  }
  const rows = Array.isArray(value.rows) ? value.rows : [];
  const normalizedRows = SHOP_ITEMS.map((line) => {
    const generatedRow = generated.rows.find((row) => row.itemId === line.itemId) || { price: line.price, stock: line.stock ?? null };
    const savedRow = rows.find((row) => row?.itemId === line.itemId) || null;
    const stockFromLegacy = value.stockByItemId && typeof value.stockByItemId === 'object'
      ? value.stockByItemId[line.itemId]
      : undefined;
    const rawStock = savedRow?.stock ?? stockFromLegacy ?? generatedRow.stock;
    return {
      itemId: line.itemId,
      price: Math.max(1, safeWholeNumber(savedRow?.price ?? generatedRow.price, line.price)),
      stock: rawStock == null && typeof line.stock !== 'number'
        ? null
        : Math.max(0, safeWholeNumber(rawStock, generatedRow.stock ?? 0)),
    };
  });
  return { ...generated, rows: normalizedRows };
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function inside(x, y) {
  return x >= 0 && y >= 0 && x < GRID.width && y < GRID.height;
}
