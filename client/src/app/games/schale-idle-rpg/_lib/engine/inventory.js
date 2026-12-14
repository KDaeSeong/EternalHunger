import { RECIPES, UPGRADE_DEFS, SLOT_LABELS } from '../schaleIdleData.js';
import { normalizeState, getItem, createRng } from '../schaleIdleState.js';
import {
  itemName, slotLabel, addLog, addItem, hasItems, spendItems, bumpCounter, upgradeCost,
  addLifetimeCounters,
} from './resources.js';
import {
  salvageTargetRows, salvageTotals, normalizeSelectedSalvageUids, removeEquipmentUids, queueSalvage,
  syncSalvageQueueEquipment, putEquipmentOrQueue, makeEquipment, salvageRows,
} from './equipment.js';

export function applyUpgradeAction(state, upgradeId) {
  const current = normalizeState(state);
  const def = UPGRADE_DEFS.find((upgrade) => upgrade.id === upgradeId);
  if (!def) return addLog(current, '연구 항목을 찾을 수 없습니다.');
  const level = Math.max(0, Math.floor(Number(current.upgrades[def.id] || 0)));
  const cost = upgradeCost(def.id, level + 1);
  if (Number(current.credits || 0) < cost.credits) return addLog(current, `${def.name} 연구 실패. 크레딧이 부족합니다.`);
  if (!hasItems(current.inventory, cost.items)) return addLog(current, `${def.name} 연구 실패. 필요한 재료가 부족합니다.`);

  const next = addLifetimeCounters({
    ...current,
    credits: Number(current.credits || 0) - cost.credits,
    inventory: spendItems(current.inventory, cost.items),
    upgrades: {
      ...current.upgrades,
      [def.id]: level + 1,
    },
    counters: bumpCounter(current.counters, 'UPGRADE', 1),
  }, { UPGRADE: 1 });

  return addLog(next, `${def.name} Lv.${level} -> Lv.${level + 1} 연구 완료. 전투력이 상승했습니다.`);
}

export function craftRecipeAction(state, recipeId) {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  if (Number(current.credits || 0) < recipe.credits) return addLog(current, `${recipe.name} 실패. 크레딧이 부족합니다.`);
  if (!hasItems(current.inventory, recipe.requires)) return addLog(current, `${recipe.name} 실패. 필요한 재료가 부족합니다.`);

  const produced = getItem(recipe.produces.itemId);
  let equipment = current.equipment;
  let equipmentInventory = current.equipmentInventory;
  let salvageQueue = current.salvageQueue;
  let inventory = spendItems(current.inventory, recipe.requires);
  let equipmentChanged = false;
  let message = `${recipe.name} 완료.`;
  if (produced?.equip) {
    const rng = createRng(`${current.runId}|craft|${recipe.id}|${current.counters.CRAFT}`);
    const equip = makeEquipment(produced.id, 0, rng);
    const result = putEquipmentOrQueue(equipment, equipmentInventory, salvageQueue, equip, '제작 초과분');
    equipment = result.equipment;
    equipmentInventory = result.equipmentInventory;
    salvageQueue = result.salvageQueue;
    equipmentChanged = result.equipped;
    message = result.equipped
      ? `${recipe.name} 완료. 장착: ${produced.name}`
      : `${recipe.name} 완료. 기존 장비보다 약해 보관함으로 이동: ${produced.name}`;
  } else {
    inventory = addItem(inventory, recipe.produces.itemId, recipe.produces.qty);
  }

  return addLog(addLifetimeCounters({
    ...current,
    credits: Number(current.credits || 0) - recipe.credits,
    inventory,
    equipment,
    equipmentInventory,
    salvageQueue,
    activePresetId: equipmentChanged ? '' : current.activePresetId,
    counters: bumpCounter(current.counters, 'CRAFT', 1),
  }, { CRAFT: 1 }), message);
}

export function equipEquipmentAction(state, uid) {
  const current = normalizeState(state);
  const equip = current.equipmentInventory?.[uid];
  if (!equip) return addLog(current, '장착할 장비를 보관함에서 찾을 수 없습니다.');
  const slot = equip.slot;
  if (!SLOT_LABELS[slot]) return addLog(current, '장착 슬롯이 올바르지 않습니다.');
  if (current.equipment?.[slot] === uid) return addLog(current, `이미 장착 중인 장비입니다: ${equip.name}`);

  const previousUid = current.equipment?.[slot];
  const previous = previousUid ? current.equipmentInventory?.[previousUid] : null;
  let salvageQueue = current.salvageQueue.filter((entry) => entry?.uid !== uid);
  if (previous) salvageQueue = queueSalvage(salvageQueue, previous, '수동 교체 장비');

  return addLog({
    ...current,
    equipment: { ...current.equipment, [slot]: uid },
    salvageQueue,
    activePresetId: '',
    counters: bumpCounter(current.counters, 'EQUIP', 1),
  }, `${slotLabel(slot)} 장착: ${equip.name}${previous ? ` / 이전 장비: ${previous.name}` : ''}`);
}

export function toggleEquipmentProtectionAction(state, uid, kind = 'locked') {
  const current = normalizeState(state);
  const equip = current.equipmentInventory?.[uid];
  if (!equip) return addLog(current, '보호 설정할 장비를 보관함에서 찾을 수 없습니다.');
  const key = kind === 'favorite' ? 'favorite' : 'locked';
  const counterKey = key === 'favorite' ? 'EQUIP_FAVORITE' : 'EQUIP_LOCK';
  const nextEquip = { ...equip, [key]: !equip[key] };
  return addLog({
    ...current,
    equipmentInventory: { ...current.equipmentInventory, [uid]: nextEquip },
    salvageQueue: syncSalvageQueueEquipment(current.salvageQueue, nextEquip),
    counters: bumpCounter(current.counters, counterKey, 1),
  }, `${equip.name} ${key === 'favorite' ? '즐겨찾기' : '잠금'} ${nextEquip[key] ? 'ON' : 'OFF'}`);
}

export function autoSalvageAction(state) {
  const current = normalizeState(state);
  const queue = Array.isArray(current.salvageQueue) ? current.salvageQueue : [];
  if (!queue.length) return addLog(current, '자동 분해할 장비가 없습니다.');
  const candidateOnly = current.salvageSettings?.candidateOnly !== false;
  const targetQueue = salvageTargetRows(salvageRows(current), candidateOnly);
  const targetUids = new Set(targetQueue.map((entry) => entry.uid));
  const remainingQueue = queue.filter((entry) => !targetUids.has(entry.uid));
  if (!targetQueue.length) return addLog(current, candidateOnly
    ? '후보만 분해 ON 상태에서 실행할 안전 후보가 없습니다. 위험 후보까지 확인하려면 후보만 분해를 끄세요.'
    : '잠금 또는 즐겨찾기로 보호된 장비만 남아 분해하지 않았습니다.');

  let inventory = current.inventory;
  const totals = salvageTotals(targetQueue);

  inventory = addItem(inventory, 'itm_scrap', totals.scrap);
  if (totals.stone > 0) inventory = addItem(inventory, 'itm_enhance_stone', totals.stone);
  if (totals.ticket > 0) inventory = addItem(inventory, 'itm_reroll_ticket', totals.ticket);

  return addLog({
    ...current,
    inventory,
    equipmentInventory: removeEquipmentUids(current.equipmentInventory, targetUids),
    salvageQueue: remainingQueue,
    counters: bumpCounter(current.counters, 'SALVAGE', targetQueue.length),
  }, `자동 분해 ${targetQueue.length}개 완료. 고철 +${totals.scrap}, 강화석 +${totals.stone}, 리롤권 +${totals.ticket}${remainingQueue.length ? ` / 보호로 ${remainingQueue.length}개 유지` : ''}`);
}

export function salvageSelectedAction(state, selectedUids = []) {
  const current = normalizeState(state);
  const queue = Array.isArray(current.salvageQueue) ? current.salvageQueue : [];
  const selectedUidSet = normalizeSelectedSalvageUids(selectedUids);
  if (!selectedUidSet.size) return addLog(current, '선택 분해할 장비를 먼저 고르세요.');

  const selectedQueue = salvageRows(current).filter((entry) => selectedUidSet.has(entry.uid));
  if (!selectedQueue.length) return addLog(current, '선택한 장비가 분해 대기열에 없습니다.');

  const candidateOnly = current.salvageSettings?.candidateOnly !== false;
  const targetQueue = salvageTargetRows(selectedQueue, candidateOnly);
  if (!targetQueue.length) {
    return addLog(current, candidateOnly
      ? '후보만 분해 ON 상태라 선택한 장비가 모두 보호되었습니다.'
      : '선택한 장비 중 실행할 분해 후보가 없습니다.');
  }

  const targetUids = new Set(targetQueue.map((entry) => entry.uid));
  const remainingQueue = queue.filter((entry) => !targetUids.has(entry.uid));
  let inventory = current.inventory;
  const totals = salvageTotals(targetQueue);

  inventory = addItem(inventory, 'itm_scrap', totals.scrap);
  if (totals.stone > 0) inventory = addItem(inventory, 'itm_enhance_stone', totals.stone);
  if (totals.ticket > 0) inventory = addItem(inventory, 'itm_reroll_ticket', totals.ticket);

  const protectedCount = selectedQueue.length - targetQueue.length;
  return addLog({
    ...current,
    inventory,
    equipmentInventory: removeEquipmentUids(current.equipmentInventory, targetUids),
    salvageQueue: remainingQueue,
    counters: bumpCounter(current.counters, 'SALVAGE', targetQueue.length),
  }, `선택 분해 ${targetQueue.length}개 완료. 고철 +${totals.scrap}, 강화석 +${totals.stone}, 리롤권 +${totals.ticket}${protectedCount ? ` / 후보 보호 ${protectedCount}개` : ''}`);
}

export function setSalvageCandidateOnlyAction(state, enabled) {
  const current = normalizeState(state);
  const candidateOnly = enabled !== false;
  return addLog({
    ...current,
    salvageSettings: {
      ...current.salvageSettings,
      candidateOnly,
    },
  }, candidateOnly
    ? '후보만 분해를 켰습니다. 위험 후보와 잠금·즐겨찾기 장비를 보호합니다.'
    : '후보만 분해를 껐습니다. 잠금·즐겨찾기 장비를 제외한 대기열을 처리합니다.');
}

export function inventoryRows(state) {
  const current = normalizeState(state);
  return Object.entries(current.inventory)
    .filter(([, qty]) => Number(qty || 0) > 0)
    .map(([itemId, qty]) => ({ itemId, name: itemName(itemId), qty, rarity: getItem(itemId)?.rarity || 'COMMON' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko-KR'));
}

export function recipeCostPlan(state, recipeId) {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  const materialRows = Object.entries(recipe.requires || {}).map(([itemId, required]) => {
    const currentQty = Number(current.inventory?.[itemId] || 0);
    return {
      itemId,
      name: itemName(itemId),
      current: currentQty,
      required: Number(required || 0),
      met: currentQty >= Number(required || 0),
    };
  });
  const credits = Number(current.credits || 0);
  const creditReady = credits >= Number(recipe.credits || 0);
  const materialsReady = materialRows.every((row) => row.met);
  return {
    recipe,
    credits,
    creditReady,
    materialsReady,
    materialRows,
    canCraft: creditReady && materialsReady,
    shortageText: [
      !creditReady ? `크레딧 ${credits.toLocaleString('ko-KR')}/${Number(recipe.credits || 0).toLocaleString('ko-KR')}` : '',
      ...materialRows.filter((row) => !row.met).map((row) => `${row.name} ${row.current}/${row.required}`),
    ].filter(Boolean).join(' · '),
  };
}
