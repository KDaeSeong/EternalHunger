import { UPGRADE_DEFS, MISSIONS, TITLES, ACHIEVEMENTS } from '../schaleIdleData.js';
import { normalizeState, getItem, normalizeRolls, normalizeEquipmentInstance } from '../schaleIdleState.js';
import { itemName, clamp, hasItems, upgradeCost, upgradeMultipliers } from './resources.js';
import { getEquippedList } from './equipment.js';

export function titleById(titleId) {
  return TITLES.find((title) => title.id === titleId) || null;
}

function getEquippedTitle(state) {
  const current = normalizeState(state);
  const title = titleById(current.equippedTitleId);
  if (!title || !current.unlockedTitleIds.includes(title.id)) return null;
  return title;
}

export function rewardCreditMul(state) {
  const title = getEquippedTitle(state);
  return title?.kind === 'REWARD_MUL' ? Number(title.mul || 1) : 1;
}

function powerTitleMul(state) {
  const title = getEquippedTitle(state);
  return title?.kind === 'POWER_MUL' ? Number(title.mul || 1) : 1;
}

function achievementProgress(current, achievement) {
  if (achievement.action === 'MAX_FLOOR') return Number(current.maxClearedFloor || 0);
  if (achievement.action === 'MAX_TOWER') return Number(current.towerMaxCleared || 0);
  if (achievement.action === 'ENHANCED_EQUIP') {
    return getEquippedList(current).some((equip) => Number(equip.enhance || 0) >= achievement.target) ? 1 : 0;
  }
  return Number(current.lifetimeCounters?.[achievement.action] || 0);
}

export function achievementRows(state) {
  const current = normalizeState(state);
  return ACHIEVEMENTS.map((achievement) => {
    const target = achievement.action === 'ENHANCED_EQUIP' ? 1 : Number(achievement.target || 1);
    const rawProgress = achievementProgress(current, achievement);
    const progress = achievement.action === 'ENHANCED_EQUIP' ? rawProgress : Math.min(rawProgress, target);
    const done = rawProgress >= target;
    const claimed = Boolean(current.achievementClaims?.[achievement.id]);
    return {
      ...achievement,
      progress,
      target,
      done,
      claimed,
      canClaim: done && !claimed,
      titleName: achievement.unlockTitleId ? titleById(achievement.unlockTitleId)?.name || achievement.unlockTitleId : '',
    };
  });
}

export function titleRows(state) {
  const current = normalizeState(state);
  return TITLES.map((title) => ({
    ...title,
    unlocked: current.unlockedTitleIds.includes(title.id),
    equipped: current.unlockedTitleIds.includes(title.id) && current.equippedTitleId === title.id,
  }));
}

export function teamPower(state) {
  const current = normalizeState(state);
  let add = 0;
  let mul = 1;
  let staminaMul = 1;
  const upgrades = upgradeMultipliers(current.upgrades);
  getEquippedList(current).forEach((equip) => {
    const normalized = normalizeEquipmentInstance(equip);
    const stats = getItem(normalized.itemId)?.equip || {};
    const enhance = Number(normalized.enhance || 0);
    const rolls = normalizeRolls(normalized.rolls);
    add += Number(stats.powerAdd || 0) * rolls.powerAddMul * (1 + enhance * 0.12);
    mul *= Number(stats.powerMul || 1) * rolls.powerMulMul * (1 + enhance * 0.01);
    staminaMul *= Number(stats.staminaMul || 1) * rolls.staminaMulMul * (1 + enhance * 0.02);
  });
  const staminaFactor = clamp(0.62 + (Number(current.stamina || 0) / 100) * 0.5 * upgrades.staminaMul, 0.45, 1.2);
  return Math.round((Number(current.basePower || 0) + add) * mul * staminaFactor * staminaMul * powerTitleMul(current) * upgrades.powerMul);
}

export function upgradeRows(state) {
  const current = normalizeState(state);
  return UPGRADE_DEFS.map((def) => {
    const level = Math.max(0, Math.floor(Number(current.upgrades[def.id] || 0)));
    const cost = upgradeCost(def.id, level + 1);
    const costItemText = Object.entries(cost.items)
      .map(([itemId, qty]) => `${itemName(itemId)} ${qty}`)
      .join(', ');
    const powerBonus = Math.round(Number(def.powerMulPerLevel || 0) * 100);
    const staminaBonus = Math.round(Number(def.staminaMulPerLevel || 0) * 100);
    return {
      ...def,
      level,
      nextLevel: level + 1,
      costCredits: cost.credits,
      costItems: cost.items,
      costItemText,
      bonusText: `${powerBonus ? `전투력 +${powerBonus}%/Lv` : ''}${staminaBonus ? ` · 스태미나 효율 +${staminaBonus}%/Lv` : ''}`.trim(),
      canUpgrade: Number(current.credits || 0) >= cost.credits && hasItems(current.inventory, cost.items),
    };
  });
}

export function missionRows(state) {
  const current = normalizeState(state);
  const claimed = new Set(current.claimedMissions);
  return MISSIONS.map((mission) => {
    const progress = Number(current.counters[mission.action] || 0);
    return {
      ...mission,
      progress,
      done: progress >= mission.target,
      claimed: claimed.has(mission.id),
    };
  });
}
