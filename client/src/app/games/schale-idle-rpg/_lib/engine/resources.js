import { STUDENTS, UPGRADE_DEFS, UPGRADE_COST_PARAMS, SLOT_LABELS, RARITY_RANK } from '../schaleIdleData.js';
import { getItem, normalizeCounters } from '../schaleIdleState.js';

export function itemName(id) {
  return getItem(id)?.name || id;
}

export function slotLabel(slot) {
  return SLOT_LABELS[slot] || slot;
}

export function getLeader(state) {
  return STUDENTS.find((student) => student.id === state.leaderStudentId) || STUDENTS[0];
}

export function addLog(state, message) {
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    log: [message, ...state.log].slice(0, 90),
  };
}

export function hash32(value) {
  let hash = 2166136261;
  String(value || '').split('').forEach((char) => {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  });
  return hash >>> 0;
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function addItem(inventory, itemId, qty) {
  return {
    ...inventory,
    [itemId]: Math.max(0, Number(inventory[itemId] || 0) + Number(qty || 0)),
  };
}

export function addItems(inventory, rewards = []) {
  return rewards.reduce((next, reward) => addItem(next, reward.itemId, reward.qty), inventory);
}

export function hasItems(inventory, needs = {}) {
  return Object.entries(needs).every(([itemId, qty]) => Number(inventory[itemId] || 0) >= Number(qty || 0));
}

export function spendItems(inventory, needs = {}) {
  return Object.entries(needs).reduce((next, [itemId, qty]) => addItem(next, itemId, -qty), inventory);
}

export function bumpCounter(counters, action, amount = 1) {
  return {
    ...counters,
    [action]: Number(counters[action] || 0) + Number(amount || 0),
  };
}

export function upgradeCost(id, nextLevel) {
  const params = UPGRADE_COST_PARAMS[id] || UPGRADE_COST_PARAMS.UPG_FIREPOWER;
  const level = Math.max(1, Math.floor(Number(nextLevel || 1)));
  const scale = Math.pow(Number(params.growth || 1.3), level - 1);
  const items = Object.fromEntries(Object.entries(params.baseItems || {}).map(([itemId, qty]) => [
    itemId,
    Math.max(1, Math.ceil(Number(qty || 0) * scale)),
  ]));
  return {
    credits: Math.max(1, Math.ceil(Number(params.baseCredits || 0) * scale)),
    items,
  };
}

export function upgradeMultipliers(upgrades = {}) {
  return UPGRADE_DEFS.reduce((next, def) => {
    const level = Math.max(0, Math.floor(Number(upgrades?.[def.id] || 0)));
    return {
      powerMul: next.powerMul * (1 + Number(def.powerMulPerLevel || 0) * level),
      staminaMul: next.staminaMul * (1 + Number(def.staminaMulPerLevel || 0) * level),
    };
  }, { powerMul: 1, staminaMul: 1 });
}

function bumpLifetimeCounter(state, action, amount = 1) {
  return {
    ...state,
    lifetimeCounters: bumpCounter(normalizeCounters(state.lifetimeCounters), action, amount),
  };
}

export function addLifetimeCounters(state, entries = {}) {
  return Object.entries(entries).reduce((next, [action, amount]) => (
    Number(amount || 0) > 0 ? bumpLifetimeCounter(next, action, amount) : next
  ), state);
}

export function rarityRank(rarity) {
  return RARITY_RANK[rarity] || RARITY_RANK.COMMON;
}
