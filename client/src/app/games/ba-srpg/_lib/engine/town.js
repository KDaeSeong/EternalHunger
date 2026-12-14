import { ECONOMY, PROPERTIES, EDICTS, QUESTS } from '../baSrpgData.js';
import { normalizeState, normalizeProperties, safeWholeNumber, normalizeShopState } from '../baSrpgState.js';
import {
  getItem, addLog, addItem, itemCount, shopRefreshCost, periodKeyFor, getProperty,
  hasOwnedActiveFacility, propertyUpgradeLevel, propertyUpgradeCost, propertyEffectText,
  activeMonthlyEdict, shopPriceMultiplier, innRestCost, guildRepReward, questCadence, questPeriodKey,
  hasClaimedQuest, battleWinCountForQuest,
} from './progression.js';

function questComplete(state, quest) {
  if (quest.requirement.type === 'battleWin') return battleWinCountForQuest(state, quest) >= quest.requirement.count;
  if (quest.requirement.type === 'haveItem') return itemCount(state, quest.requirement.itemId) >= quest.requirement.qty;
  return false;
}

function spendQuestRequirement(state, quest) {
  if (quest.requirement.type !== 'haveItem') return { inventory: state.inventory, equipment: state.equipment };
  const item = getItem(quest.requirement.itemId);
  if (item?.kind === 'equipment') {
    let remaining = Number(quest.requirement.qty || 0);
    const equipment = [];
    state.equipment.forEach((entry) => {
      if (entry.itemId === quest.requirement.itemId && remaining > 0) {
        remaining -= 1;
        return;
      }
      equipment.push(entry);
    });
    return { inventory: state.inventory, equipment, weaponUid: equipment.some((entry) => entry.uid === state.weaponUid) ? state.weaponUid : '' };
  }
  return { inventory: addItem(state.inventory, quest.requirement.itemId, -quest.requirement.qty), equipment: state.equipment };
}

function applyQuestReward(state, quest) {
  const spent = spendQuestRequirement(state, quest);
  let inventory = spent.inventory;
  let equipment = spent.equipment;
  (quest.reward.items || []).forEach((reward) => {
    const item = getItem(reward.itemId);
    if (item?.kind === 'equipment') {
      Array.from({ length: Number(reward.qty || 0) }).forEach(() => {
        equipment = [...equipment, { uid: `${item.id}-${Date.now().toString(36)}-${equipment.length}`, itemId: item.id }];
      });
      return;
    }
    inventory = addItem(inventory, reward.itemId, reward.qty);
  });
  return { inventory, equipment, weaponUid: spent.weaponUid ?? state.weaponUid };
}

export function claimQuestAction(state, questId) {
  const current = normalizeState(state);
  const quest = QUESTS.find((item) => item.id === questId) || QUESTS[0];
  if (hasClaimedQuest(current, quest)) return addLog(current, '이번 기간에는 이미 보고한 의뢰입니다.');
  if (!questComplete(current, quest)) return addLog(current, `${quest.title} 조건이 부족합니다.`);
  const completed = new Set(current.completedQuestIds);
  if (questCadence(quest) === 'once') completed.add(quest.id);
  const rep = guildRepReward(current, quest.repReward || 0);
  const rewardPayload = applyQuestReward(current, quest);
  const questClaims = {
    ...current.questClaims,
    [quest.id]: {
      lastPeriodKey: questPeriodKey(current, quest),
      cadence: questCadence(quest),
      claimedAtDay: Number(current.day || 1),
    },
  };
  return addLog({
    ...current,
    completedQuestIds: [...completed],
    questClaims,
    inventory: rewardPayload.inventory,
    equipment: rewardPayload.equipment,
    weaponUid: rewardPayload.weaponUid,
    credit: Number(current.credit || 0) + Number(quest.reward.credit || 0),
    guildRep: Number(current.guildRep || 0) + rep.total,
  }, `${quest.title} 완료. +${quest.reward.credit || 0} Cr, 평판 +${rep.total}${rep.bonus ? ` (시설 보너스 +${rep.bonus})` : ''}`);
}

export function buyPropertyAction(state, propertyId) {
  const current = normalizeState(state);
  const property = getProperty(propertyId) || PROPERTIES[0];
  const properties = normalizeProperties(current.properties);
  if (properties.ownedIds.includes(property.id)) return addLog(current, '이미 소유한 부동산입니다.');
  if (Number(current.credit || 0) < property.buyPrice) return addLog(current, '부동산 구매 크레딧이 부족합니다.');
  const rented = { ...properties.rented };
  delete rented[property.id];
  return addLog({
    ...current,
    credit: Number(current.credit || 0) - Number(property.buyPrice || 0),
    properties: { ...properties, rented, ownedIds: [...properties.ownedIds, property.id] },
  }, `부동산 구매: ${property.name} · -${property.buyPrice} Cr`);
}

export function rentPropertyAction(state, propertyId) {
  const current = normalizeState(state);
  const property = getProperty(propertyId) || PROPERTIES[0];
  const properties = normalizeProperties(current.properties);
  if (properties.ownedIds.includes(property.id)) return addLog(current, '소유한 부동산은 임차할 수 없습니다.');
  if (properties.rented[property.id]) return addLog(current, '이미 임차 중인 부동산입니다.');
  if (Number(current.credit || 0) < property.rentFee) return addLog(current, '부동산 임차 크레딧이 부족합니다.');
  return addLog({
    ...current,
    credit: Number(current.credit || 0) - Number(property.rentFee || 0),
    properties: {
      ...properties,
      rented: {
        ...properties.rented,
        [property.id]: { untilDay: Number(current.day || 1) + 3 },
      },
    },
  }, `부동산 임차: ${property.name} · 3일 · -${property.rentFee} Cr`);
}

export function cancelRentPropertyAction(state, propertyId) {
  const current = normalizeState(state);
  const property = getProperty(propertyId) || PROPERTIES[0];
  const properties = normalizeProperties(current.properties);
  if (!properties.rented[property.id]) return addLog(current, '임차 중인 부동산이 아닙니다.');
  const rented = { ...properties.rented };
  delete rented[property.id];
  return addLog({
    ...current,
    properties: { ...properties, rented },
  }, `${property.name} 임차를 종료했습니다.`);
}

export function toggleLeasePropertyAction(state, propertyId) {
  const current = normalizeState(state);
  const property = getProperty(propertyId) || PROPERTIES[0];
  const properties = normalizeProperties(current.properties);
  if (!properties.ownedIds.includes(property.id)) return addLog(current, '소유한 부동산만 임대할 수 있습니다.');
  const leased = properties.leasedOutIds.includes(property.id);
  const level = propertyUpgradeLevel(current, property.id);
  const leaseIncome = Math.floor(Number(property.leaseIncomePerDay || 0) * (1 + level * 0.1));
  return addLog({
    ...current,
    properties: {
      ...properties,
      leasedOutIds: leased
        ? properties.leasedOutIds.filter((id) => id !== property.id)
        : [...properties.leasedOutIds, property.id],
    },
  }, leased ? `${property.name} 임대를 종료했습니다.` : `${property.name} 임대를 시작했습니다. 하루 +${leaseIncome} Cr`);
}

export function upgradePropertyAction(state, propertyId) {
  const current = normalizeState(state);
  const property = getProperty(propertyId) || PROPERTIES[0];
  const properties = normalizeProperties(current.properties);
  if (!properties.ownedIds.includes(property.id)) return addLog(current, '소유한 시설만 업그레이드할 수 있습니다.');
  if (properties.leasedOutIds.includes(property.id)) return addLog(current, '임대 중인 시설은 업그레이드할 수 없습니다.');
  const maxLevel = Math.max(0, safeWholeNumber(property.maxLevel, 0));
  const level = propertyUpgradeLevel(current, property.id);
  if (level >= maxLevel) return addLog(current, `${property.name}: 이미 최대 레벨입니다.`);
  const cost = propertyUpgradeCost(property, level);
  if (Number(current.credit || 0) < cost) return addLog(current, '시설 업그레이드 크레딧이 부족합니다.');
  const nextLevel = level + 1;
  return addLog({
    ...current,
    credit: Number(current.credit || 0) - cost,
    properties: {
      ...properties,
      upgrades: {
        ...properties.upgrades,
        [property.id]: nextLevel,
      },
    },
  }, `${property.name} 업그레이드 Lv.${nextLevel}. ${propertyEffectText(property, nextLevel)} (-${cost} Cr)`);
}

export function enactEdictAction(state, edictId) {
  const current = normalizeState(state);
  const edict = EDICTS.find((item) => item.id === edictId) || EDICTS[0];
  const periodKey = periodKeyFor('monthly', current.day);
  if (current.edictState?.monthly?.periodKey === periodKey) return addLog(current, '이번 달에는 이미 칙령을 발령했습니다.');
  return addLog({
    ...current,
    edictState: { monthly: { periodKey, edictId: edict.id } },
  }, `월간 칙령 발령: ${edict.name}`);
}

export function questRows(state) {
  const current = normalizeState(state);
  return QUESTS.map((quest) => ({
    ...quest,
    cadence: questCadence(quest),
    periodKey: questPeriodKey(current, quest),
    progress: quest.requirement.type === 'battleWin' ? battleWinCountForQuest(current, quest) : itemCount(current, quest.requirement.itemId),
    required: quest.requirement.type === 'battleWin' ? quest.requirement.count : quest.requirement.qty,
    done: questComplete(current, quest),
    claimed: hasClaimedQuest(current, quest),
  }));
}

export function propertyRows(state) {
  const current = normalizeState(state);
  const properties = normalizeProperties(current.properties);
  return PROPERTIES.map((property) => {
    const rented = properties.rented[property.id] || null;
    const owned = properties.ownedIds.includes(property.id);
    const leased = properties.leasedOutIds.includes(property.id);
    const level = propertyUpgradeLevel(current, property.id);
    const maxLevel = Math.max(0, safeWholeNumber(property.maxLevel, 0));
    const nextUpgradeCost = level < maxLevel ? propertyUpgradeCost(property, level) : 0;
    return {
      ...property,
      owned,
      leased,
      rented,
      active: (owned && !leased) || Boolean(rented),
      level,
      maxLevel,
      nextUpgradeCost,
      upgradeAvailable: owned && !leased && level < maxLevel,
      upgradeText: propertyEffectText(property, level),
      nextUpgradeText: level < maxLevel ? propertyEffectText(property, level + 1) : '최대 레벨',
      status: owned ? (leased ? '임대 중' : '소유/사용 중') : rented ? `임차 중(~${rented.untilDay}일)` : '미보유',
    };
  });
}

export function edictRows(state) {
  const current = normalizeState(state);
  const active = activeMonthlyEdict(current);
  return EDICTS.map((edict) => ({
    ...edict,
    active: active?.id === edict.id,
    available: !current.edictState?.monthly || current.edictState.monthly.periodKey !== periodKeyFor('monthly', current.day),
  }));
}

export function guildRankInfo(state) {
  const current = normalizeState(state);
  const rep = Math.max(0, Math.floor(Number(current.guildRep || 0)));
  const table = [...ECONOMY.guild.rankTable].sort((a, b) => a.minRep - b.minRep);
  const currentRank = table.filter((row) => rep >= row.minRep).at(-1) || table[0];
  return {
    rep,
    rank: currentRank.rank,
    nextRep: currentRank.nextRep,
    remaining: currentRank.nextRep == null ? 0 : Math.max(0, currentRank.nextRep - rep),
  };
}

export function townSummary(state) {
  const current = normalizeState(state);
  const properties = propertyRows(current);
  const edict = activeMonthlyEdict(current);
  const shopState = normalizeShopState(current.shopState, current.runId, current.day);
  const hasOwnedShop = hasOwnedActiveFacility(current, 'shop');
  return {
    restCost: innRestCost(current),
    shopDiscountPct: Math.max(0, Math.round((1 - shopPriceMultiplier(current)) * 100)),
    shopRefreshCost: shopRefreshCost(current),
    shopRefreshCount: shopState.refreshCount,
    shopPaidRefreshCount: shopState.paidRefreshCount,
    shopFreeRefreshUsed: shopState.freeRefreshUsed,
    shopFreeRefreshAvailable: hasOwnedShop && !shopState.freeRefreshUsed,
    shopFreeRefreshLeft: hasOwnedShop && !shopState.freeRefreshUsed ? 1 : 0,
    hasOwnedShop,
    activeProperties: properties.filter((property) => property.active).length,
    ownedProperties: properties.filter((property) => property.owned).length,
    rentedProperties: properties.filter((property) => property.rented).length,
    leasedProperties: properties.filter((property) => property.leased).length,
    propertyUpgradeTotal: properties.reduce((sum, property) => sum + Number(property.level || 0), 0),
    propertyUpgradeMax: properties.reduce((sum, property) => sum + Number(property.maxLevel || 0), 0),
    activeEdictName: edict?.name || '없음',
    guildRank: guildRankInfo(current).rank,
  };
}
