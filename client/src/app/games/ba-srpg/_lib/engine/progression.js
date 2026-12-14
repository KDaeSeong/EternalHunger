import { ITEMS, MISSIONS, ECONOMY, PROPERTIES, EDICTS } from '../baSrpgData.js';
import {
  normalizeState, normalizeProperties, difficultyRule, safeWholeNumber, normalizeShopState,
} from '../baSrpgState.js';

export function difficultyLabel(difficulty) {
  return difficultyRule(difficulty).label;
}

export function missionChapter(mission, index = MISSIONS.findIndex((item) => item.id === mission?.id)) {
  if (Number(mission?.chapter || 0) > 0) return Number(mission.chapter);
  return index < 4 ? 1 : 2;
}

export function difficultyUnlockState(state) {
  const current = normalizeState(state);
  const completedSet = new Set(current.completedMissionIds || []);
  const chapterOneStars = MISSIONS.reduce((sum, mission, index) => {
    if (missionChapter(mission, index) !== 1) return sum;
    if (difficultyRule(mission.difficulty).id !== 'easy' && difficultyRule(mission.difficulty).id !== 'normal') return sum;
    return sum + Math.max(0, Math.min(3, Number(current.missionResults?.[mission.id]?.bestStars || 0)));
  }, 0);
  const hardUnlocked = chapterOneStars >= 9;
  const hardCleared = MISSIONS.some((mission) => difficultyRule(mission.difficulty).id === 'hard' && completedSet.has(mission.id));
  const veryHardUnlocked = hardCleared;
  return {
    easy: true,
    normal: true,
    hard: hardUnlocked,
    veryhard: veryHardUnlocked,
    chapterOneStars,
    hardUnlocked,
    veryHardUnlocked,
    hardCleared,
    hardStarsNeeded: Math.max(0, 9 - chapterOneStars),
    veryHardRequirementText: hardCleared ? '해금 완료' : 'Hard 임무 클리어 필요',
  };
}

export function missionLockInfo(state, mission, index) {
  const current = normalizeState(state);
  const completedSet = new Set(current.completedMissionIds || []);
  const previousMission = MISSIONS[index - 1];
  if (previousMission && !completedSet.has(previousMission.id)) {
    return { locked: true, reason: `${previousMission.name} 클리어 필요` };
  }
  const unlocks = difficultyUnlockState(current);
  const difficultyId = difficultyRule(mission.difficulty).id;
  if (!unlocks[difficultyId]) {
    if (difficultyId === 'hard') return { locked: true, reason: `Hard 해금까지 챕터1 별 ${unlocks.hardStarsNeeded}개 필요` };
    if (difficultyId === 'veryhard') return { locked: true, reason: unlocks.veryHardRequirementText };
    return { locked: true, reason: `${difficultyLabel(mission.difficulty)} 난이도 잠김` };
  }
  return { locked: false, reason: '' };
}

export function getItem(itemId) {
  return ITEMS.find((item) => item.id === itemId) || null;
}

export function itemName(itemId) {
  return getItem(itemId)?.name || itemId;
}

export function addLog(state, message) {
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 90),
  };
}

export function addItem(inventory, itemId, qty) {
  return {
    ...inventory,
    [itemId]: Math.max(0, Number(inventory[itemId] || 0) + Number(qty || 0)),
  };
}

export function itemCount(state, itemId) {
  const inventoryCount = Number(state.inventory?.[itemId] || 0);
  const equipmentCount = (state.equipment || []).filter((item) => item.itemId === itemId).length;
  return inventoryCount + equipmentCount;
}

export function hasItems(inventory, items = []) {
  return items.every((item) => Number(inventory[item.itemId] || 0) >= Number(item.qty || 0));
}

export function spendItems(inventory, items = []) {
  return items.reduce((next, item) => addItem(next, item.itemId, -item.qty), inventory);
}

const SHOP_REFRESH_BASE_COST = 20;
const SHOP_REFRESH_COST_STEP = 10;

export function shopRefreshCost(state) {
  const shopState = normalizeShopState(state.shopState, state.runId, state.day);
  return SHOP_REFRESH_BASE_COST + safeWholeNumber(shopState.paidRefreshCount, 0) * SHOP_REFRESH_COST_STEP;
}

export function periodKeyFor(cadence = 'once', day = 1) {
  const safeDay = Math.max(1, Math.floor(Number(day || 1)));
  if (cadence === 'daily') return `d${safeDay}`;
  if (cadence === 'weekly') return `w${Math.floor((safeDay - 1) / 7) + 1}`;
  if (cadence === 'monthly') return `m${Math.floor((safeDay - 1) / 30) + 1}`;
  if (cadence === 'yearly') return `y${Math.floor((safeDay - 1) / 365) + 1}`;
  return 'once';
}

export function getProperty(propertyId) {
  return PROPERTIES.find((property) => property.id === propertyId) || null;
}

function hasActiveFacility(state, facility) {
  const properties = normalizeProperties(state.properties);
  return PROPERTIES.some((property) => {
    if (property.facility !== facility) return false;
    const ownedActive = properties.ownedIds.includes(property.id) && !properties.leasedOutIds.includes(property.id);
    const rentedActive = Boolean(properties.rented[property.id]);
    return ownedActive || rentedActive;
  });
}

export function hasOwnedActiveFacility(state, facility) {
  const properties = normalizeProperties(state.properties);
  return PROPERTIES.some((property) => (
    property.facility === facility
    && properties.ownedIds.includes(property.id)
    && !properties.leasedOutIds.includes(property.id)
  ));
}

export function propertyUpgradeLevel(state, propertyId) {
  const properties = normalizeProperties(state.properties);
  const property = getProperty(propertyId);
  return Math.min(
    Math.max(0, safeWholeNumber(property?.maxLevel, 0)),
    safeWholeNumber(properties.upgrades?.[propertyId], 0),
  );
}

function activeFacilityLevel(state, facility) {
  const properties = normalizeProperties(state.properties);
  return PROPERTIES.reduce((max, property) => {
    if (property.facility !== facility) return max;
    const ownedActive = properties.ownedIds.includes(property.id) && !properties.leasedOutIds.includes(property.id);
    if (!ownedActive) return max;
    return Math.max(max, propertyUpgradeLevel({ ...state, properties }, property.id));
  }, 0);
}

export function propertyUpgradeCost(property, level = 0) {
  const base = Math.max(0, safeWholeNumber(property?.upgradeBaseCost, 0));
  if (!base) return 0;
  return Math.max(1, Math.floor(base * (1 + Math.max(0, safeWholeNumber(level, 0)) * 0.55)));
}

export function propertyEffectText(property, level = 0) {
  const safeLevel = Math.max(0, safeWholeNumber(level, 0));
  if (property?.facility === 'shop') return `상점 가격 보정 -${2 + safeLevel}%`;
  if (property?.facility === 'inn') return `휴식 비용 -${10 + safeLevel * 2}%`;
  if (property?.facility === 'craft') return `제작 비용 -${5 + safeLevel}%`;
  if (property?.facility === 'guild') return `의뢰 평판 +${10 + safeLevel * 5}%`;
  return property?.effectLabel || property?.desc || '';
}

export function activeMonthlyEdict(state) {
  const current = normalizeState(state);
  const monthly = current.edictState?.monthly;
  if (!monthly?.edictId || monthly.periodKey !== periodKeyFor('monthly', current.day)) return null;
  return EDICTS.find((edict) => edict.id === monthly.edictId) || null;
}

function edictEffectMultiplier(edict, effectType) {
  const effect = edict?.effects?.find((item) => item.type === effectType);
  return Number.isFinite(effect?.value) ? Number(effect.value) : 1;
}

export function shopPriceMultiplier(state) {
  const edictMul = edictEffectMultiplier(activeMonthlyEdict(state), 'shop_price_multiplier');
  const shopFacilityMul = hasActiveFacility(state, 'shop') ? Math.max(0.94, 0.98 - activeFacilityLevel(state, 'shop') * 0.01) : 1;
  return edictMul * shopFacilityMul;
}

export function adjustedShopPrice(state, line) {
  return Math.max(1, Math.floor(Number(line.price || 0) * shopPriceMultiplier(state)));
}

export function innRestCost(state) {
  const edictMul = edictEffectMultiplier(activeMonthlyEdict(state), 'inn_rest_cost_multiplier');
  const innFacilityMul = hasActiveFacility(state, 'inn') ? Math.max(0.82, 0.9 - activeFacilityLevel(state, 'inn') * 0.02) : 1;
  return Math.max(0, Math.floor(ECONOMY.innRestCost * edictMul * innFacilityMul));
}

export function craftCost(state, recipe) {
  const craftFacilityMul = hasActiveFacility(state, 'craft') ? Math.max(0.9, 0.95 - activeFacilityLevel(state, 'craft') * 0.01) : 1;
  return Math.max(0, Math.floor(Number(recipe.costCredit || 0) * craftFacilityMul));
}

export function guildRepReward(state, baseRep) {
  const rep = Math.max(0, Math.floor(Number(baseRep || 0)));
  if (!rep) return { total: 0, bonus: 0 };
  const bonusRate = hasActiveFacility(state, 'guild') ? 0.1 + activeFacilityLevel(state, 'guild') * 0.05 : 0;
  const bonus = bonusRate > 0 ? Math.max(1, Math.floor(rep * bonusRate)) : 0;
  return { total: rep + bonus, bonus };
}

export function questCadence(quest) {
  return ['daily', 'weekly', 'monthly', 'yearly', 'once'].includes(quest?.cadence) ? quest.cadence : 'once';
}

export function questPeriodKey(state, quest) {
  return periodKeyFor(questCadence(quest), state.day);
}

export function hasClaimedQuest(state, quest) {
  const cadence = questCadence(quest);
  const entry = state.questClaims?.[quest.id];
  if (cadence === 'once') return Boolean(entry) || state.completedQuestIds.includes(quest.id);
  return entry?.lastPeriodKey === questPeriodKey(state, quest);
}

export function battleWinCountForQuest(state, quest) {
  const cadence = questCadence(quest);
  if (cadence === 'once') return Number(state.battleWins || 0);
  const periodKey = questPeriodKey(state, quest);
  return (state.battleWinLog || []).filter((entry) => periodKeyFor(cadence, entry.day) === periodKey).length;
}

export function settlePropertyDay(state, nextDay) {
  const properties = normalizeProperties(state.properties);
  const rented = { ...properties.rented };
  let leaseIncome = 0;
  let rentPaid = 0;
  let expiredCount = 0;
  let rentCanceled = 0;

  properties.leasedOutIds.forEach((propertyId) => {
    const property = getProperty(propertyId);
    const level = propertyUpgradeLevel({ ...state, properties }, propertyId);
    if (property && properties.ownedIds.includes(propertyId)) {
      leaseIncome += Math.floor(Number(property.leaseIncomePerDay || 0) * (1 + level * 0.1));
    }
  });

  Object.entries(rented).forEach(([propertyId, rentInfo]) => {
    const untilDay = Number(rentInfo?.untilDay || 0);
    if (untilDay < nextDay) {
      delete rented[propertyId];
      expiredCount += 1;
      return;
    }
    const property = getProperty(propertyId);
    rentPaid += Number(property?.rentCostPerDay || 0);
  });

  let credit = Number(state.credit || 0) + leaseIncome;
  if (rentPaid > credit) {
    rentCanceled = Object.keys(rented).length;
    Object.keys(rented).forEach((propertyId) => { delete rented[propertyId]; });
    rentPaid = 0;
  } else {
    credit -= rentPaid;
  }

  return {
    credit,
    properties: { ...properties, rented },
    leaseIncome,
    rentPaid,
    expiredCount,
    rentCanceled,
  };
}
