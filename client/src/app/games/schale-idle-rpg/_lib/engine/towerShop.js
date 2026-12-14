import { TOWER_SHOP_OFFERS, TOWER_SHOP_ROTATION } from '../schaleIdleData.js';
import { normalizeState, createRng, offerExists } from '../schaleIdleState.js';
import { itemName, addLog, hash32, addItem, bumpCounter } from './resources.js';
import { putEquipmentOrQueue, makeEquipment } from './equipment.js';

function getKstDateParts(now = Date.now()) {
  const date = new Date(now + 9 * 60 * 60 * 1000);
  const dayKey = date.toISOString().slice(0, 10);
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start) / 86400000 / 7) + 1;
  return {
    dayKey,
    weekKey: `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`,
  };
}

function ensureTowerShopPeriod(towerShop, now = Date.now()) {
  const keys = getKstDateParts(now);
  return {
    dailyKey: towerShop.dailyKey === keys.dayKey ? towerShop.dailyKey : keys.dayKey,
    dailyBought: towerShop.dailyKey === keys.dayKey ? towerShop.dailyBought : {},
    weeklyKey: towerShop.weeklyKey === keys.weekKey ? towerShop.weeklyKey : keys.weekKey,
    weeklyBought: towerShop.weeklyKey === keys.weekKey ? towerShop.weeklyBought : {},
    seed: Number(towerShop.seed || 0),
    rotation: towerShop.rotation && typeof towerShop.rotation === 'object' ? { ...towerShop.rotation } : null,
  };
}

function uniqueOfferIds(ids = []) {
  const seen = new Set();
  return ids.filter((id) => {
    if (!offerExists(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function pickUnique(pool, count, rng) {
  const rows = uniqueOfferIds(pool);
  for (let index = rows.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1));
    const temp = rows[index];
    rows[index] = rows[swapIndex];
    rows[swapIndex] = temp;
  }
  return rows.slice(0, Math.max(0, Math.min(count, rows.length)));
}

function makeTowerShopPick(pool, count, seed, key, nonce, fixed = [], exclude = new Set()) {
  const fixedIds = uniqueOfferIds(fixed).filter((id) => !exclude.has(id));
  const fixedSet = new Set(fixedIds);
  const filtered = uniqueOfferIds(pool).filter((id) => !fixedSet.has(id) && !exclude.has(id));
  const rng = createRng(`${seed}|${key}|${nonce}|tower-shop-pick`);
  const picked = pickUnique(filtered, Math.max(0, count - fixedIds.length), rng);
  return uniqueOfferIds([...fixedIds, ...picked]).slice(0, count);
}

function makeTowerShopPickWithBuckets(pool, count, seed, key, nonce, fixed = [], exclude = new Set(), buckets = []) {
  const picked = uniqueOfferIds(fixed).filter((id) => !exclude.has(id));

  buckets.forEach((bucket) => {
    const bucketFixed = uniqueOfferIds(bucket.fixedOfferIds || []).filter((id) => !exclude.has(id) && !picked.includes(id));
    bucketFixed.forEach((id) => picked.push(id));
    const need = Math.max(0, Number(bucket.pick || 0) - bucketFixed.length);
    if (!need) return;
    const ids = makeTowerShopPick(
      bucket.pool || [],
      need,
      seed,
      `${key}-${bucket.id}`,
      nonce + hash32(bucket.id),
      [],
      new Set([...exclude, ...picked]),
    );
    ids.forEach((id) => {
      if (!picked.includes(id)) picked.push(id);
    });
  });

  const need = Math.max(0, count - picked.length);
  if (need > 0) {
    const tail = makeTowerShopPick(pool, need, seed, `${key}-tail`, nonce, [], new Set([...exclude, ...picked]));
    tail.forEach((id) => {
      if (!picked.includes(id)) picked.push(id);
    });
  }

  if (picked.length < count) {
    return makeTowerShopPick(pool, count, seed, key, nonce, fixed, new Set());
  }

  return picked.slice(0, count);
}

function applyTowerShopPity(ids, pity, counter, exclude = new Set(), fixed = []) {
  if (!pity || Number(pity.trigger || 0) <= 0) return { ids, counter };
  const fixedSet = new Set(uniqueOfferIds(fixed));
  if ((pity.guaranteedOfferIds || []).some((id) => ids.includes(id))) return { ids, counter: 0 };

  const nextCounter = Number(counter || 0) + 1;
  if (nextCounter < Number(pity.trigger || 0)) return { ids, counter: nextCounter };

  const candidate = uniqueOfferIds(pity.guaranteedOfferIds || []).find((id) => !exclude.has(id));
  if (!candidate || ids.includes(candidate)) return { ids, counter: 0 };

  const next = ids.slice();
  let replaceIndex = -1;
  for (let index = next.length - 1; index >= 0; index -= 1) {
    if (!fixedSet.has(next[index])) {
      replaceIndex = index;
      break;
    }
  }
  next[replaceIndex >= 0 ? replaceIndex : Math.max(0, next.length - 1)] = candidate;
  return { ids: uniqueOfferIds(next).slice(0, ids.length), counter: 0 };
}

function normalizeTowerShopRotationForKeys(rotation, keys) {
  const source = rotation && typeof rotation === 'object' ? rotation : {};
  return {
    dailyKey: source.dailyKey === keys.dayKey ? source.dailyKey : keys.dayKey,
    dailyOfferIds: source.dailyKey === keys.dayKey ? uniqueOfferIds(source.dailyOfferIds || []) : [],
    dailyResetsUsed: source.dailyKey === keys.dayKey ? Math.max(0, Math.floor(Number(source.dailyResetsUsed || 0))) : 0,
    dailyNonce: source.dailyKey === keys.dayKey ? Math.max(0, Math.floor(Number(source.dailyNonce || 0))) : 0,
    dailyPityCounter: source.dailyKey === keys.dayKey ? Math.max(0, Math.floor(Number(source.dailyPityCounter || 0))) : 0,
    weeklyKey: source.weeklyKey === keys.weekKey ? source.weeklyKey : keys.weekKey,
    weeklyOfferIds: source.weeklyKey === keys.weekKey ? uniqueOfferIds(source.weeklyOfferIds || []) : [],
    weeklyResetsUsed: source.weeklyKey === keys.weekKey ? Math.max(0, Math.floor(Number(source.weeklyResetsUsed || 0))) : 0,
    weeklyNonce: source.weeklyKey === keys.weekKey ? Math.max(0, Math.floor(Number(source.weeklyNonce || 0))) : 0,
    weeklyPityCounter: source.weeklyKey === keys.weekKey ? Math.max(0, Math.floor(Number(source.weeklyPityCounter || 0))) : 0,
  };
}

function generateTowerShopPick(rotation, scope, seed, exclude = new Set()) {
  const isWeekly = scope === 'WEEKLY';
  const key = isWeekly ? rotation.weeklyKey : rotation.dailyKey;
  const nonce = isWeekly ? rotation.weeklyNonce : rotation.dailyNonce;
  const fixed = isWeekly ? TOWER_SHOP_ROTATION.weeklyFixedOfferIds : TOWER_SHOP_ROTATION.dailyFixedOfferIds;
  const pool = isWeekly ? TOWER_SHOP_ROTATION.weeklyPool : TOWER_SHOP_ROTATION.dailyPool;
  const pick = isWeekly ? TOWER_SHOP_ROTATION.weeklyPick : TOWER_SHOP_ROTATION.dailyPick;
  const buckets = isWeekly ? TOWER_SHOP_ROTATION.weeklyBuckets : TOWER_SHOP_ROTATION.dailyBuckets;
  const pity = isWeekly ? TOWER_SHOP_ROTATION.weeklyPity : TOWER_SHOP_ROTATION.dailyPity;
  const counter = isWeekly ? rotation.weeklyPityCounter : rotation.dailyPityCounter;
  const picked = makeTowerShopPickWithBuckets(pool, pick, seed, key, nonce, fixed, exclude, buckets);
  return applyTowerShopPity(picked, pity, counter, exclude, fixed);
}

function ensureTowerShopState(state, now = Date.now()) {
  const keys = getKstDateParts(now);
  const periodShop = ensureTowerShopPeriod(state.towerShop || {}, now);
  const seed = Number(periodShop.seed || 0) || hash32(`${state.runId || 'schale'}|tower-shop`);
  let rotation = normalizeTowerShopRotationForKeys(periodShop.rotation, keys);
  const avoidOverlap = Boolean(TOWER_SHOP_ROTATION.avoidCrossOverlap);
  const priority = TOWER_SHOP_ROTATION.crossOverlapPriority || 'WEEKLY';

  if (avoidOverlap && priority === 'DAILY') {
    if (!rotation.dailyOfferIds.length) {
      const daily = generateTowerShopPick(rotation, 'DAILY', seed);
      rotation = { ...rotation, dailyOfferIds: daily.ids, dailyPityCounter: daily.counter };
    }
    if (!rotation.weeklyOfferIds.length) {
      const weekly = generateTowerShopPick(rotation, 'WEEKLY', seed, new Set(rotation.dailyOfferIds));
      rotation = { ...rotation, weeklyOfferIds: weekly.ids, weeklyPityCounter: weekly.counter };
    }
  } else {
    if (!rotation.weeklyOfferIds.length) {
      const weekly = generateTowerShopPick(rotation, 'WEEKLY', seed);
      rotation = { ...rotation, weeklyOfferIds: weekly.ids, weeklyPityCounter: weekly.counter };
    }
    if (!rotation.dailyOfferIds.length) {
      const daily = generateTowerShopPick(rotation, 'DAILY', seed, avoidOverlap ? new Set(rotation.weeklyOfferIds) : new Set());
      rotation = { ...rotation, dailyOfferIds: daily.ids, dailyPityCounter: daily.counter };
    }
  }

  return {
    ...state,
    towerShop: {
      ...periodShop,
      seed,
      rotation,
    },
  };
}

function activeTowerShopOfferIdSet(towerShop) {
  const rotation = towerShop?.rotation || {};
  return new Set([...(rotation.dailyOfferIds || []), ...(rotation.weeklyOfferIds || [])]);
}

function towerShopPickupLabel(towerShop, offerId) {
  const rotation = towerShop?.rotation || {};
  const daily = (rotation.dailyOfferIds || []).includes(offerId);
  const weekly = (rotation.weeklyOfferIds || []).includes(offerId);
  if (daily && weekly) return '오늘+이번주 픽업';
  if (weekly) return '이번주 픽업';
  if (daily) return '오늘 픽업';
  return '비활성';
}

function getTowerShopBought(towerShop, offer) {
  const bucket = offer.limit?.period === 'WEEKLY' ? towerShop.weeklyBought : towerShop.dailyBought;
  return Number(bucket?.[offer.id] || 0);
}

function setTowerShopBought(towerShop, offer, value) {
  if (offer.limit?.period === 'WEEKLY') {
    return { ...towerShop, weeklyBought: { ...towerShop.weeklyBought, [offer.id]: value } };
  }
  return { ...towerShop, dailyBought: { ...towerShop.dailyBought, [offer.id]: value } };
}

function grantTowerShopReward(current, offer, rng) {
  let equipment = current.equipment;
  let equipmentInventory = current.equipmentInventory;
  let salvageQueue = current.salvageQueue;
  let inventory = current.inventory;
  let equipmentChanged = false;
  const reward = offer.reward;
  let label = '';

  if (reward.type === 'STACK') {
    inventory = addItem(inventory, reward.itemId, reward.qty);
    label = `${itemName(reward.itemId)} ${reward.qty}개`;
  }

  if (reward.type === 'EQUIP') {
    for (let index = 0; index < Math.max(1, Number(reward.qty || 1)); index += 1) {
      const equip = makeEquipment(reward.itemId, 0, rng);
      const result = putEquipmentOrQueue(equipment, equipmentInventory, salvageQueue, equip, '상점 초과분');
      equipment = result.equipment;
      equipmentInventory = result.equipmentInventory;
      salvageQueue = result.salvageQueue;
      equipmentChanged = equipmentChanged || result.equipped;
      label = `${equip.name}${result.equipped ? ' 장착' : ' 분해 대기'}`;
    }
  }

  if (reward.type === 'RANDOM_EQUIP') {
    const pool = Array.isArray(reward.pool) && reward.pool.length ? reward.pool : ['eq_tower_relic_alpha'];
    for (let index = 0; index < Math.max(1, Number(reward.qty || 1)); index += 1) {
      const itemId = pool[Math.floor(rng() * pool.length)];
      const equip = makeEquipment(itemId, 0, rng);
      const result = putEquipmentOrQueue(equipment, equipmentInventory, salvageQueue, equip, '상점 초과분');
      equipment = result.equipment;
      equipmentInventory = result.equipmentInventory;
      salvageQueue = result.salvageQueue;
      equipmentChanged = equipmentChanged || result.equipped;
      label = `${equip.name}${result.equipped ? ' 장착' : ' 분해 대기'}`;
    }
  }

  return { equipment, equipmentInventory, salvageQueue, inventory, label, equipmentChanged };
}

export function buyTowerShopOfferAction(state, offerId) {
  const current = ensureTowerShopState(normalizeState(state));
  const offer = TOWER_SHOP_OFFERS.find((item) => item.id === offerId);
  if (!offer) return addLog(current, '타워 상점 상품을 찾을 수 없습니다.');
  const towerShop = current.towerShop;
  const activeIds = activeTowerShopOfferIdSet(towerShop);
  if (!activeIds.has(offer.id)) return addLog(current, `${offer.name}은 현재 픽업 상품이 아닙니다.`);
  const bought = getTowerShopBought(towerShop, offer);
  const max = Number(offer.limit?.max || 999);
  if (bought >= max) return addLog(current, `${offer.name} 구매 제한에 도달했습니다.`);
  if (Number(current.inventory[offer.cost.itemId] || 0) < offer.cost.qty) return addLog(current, `${offer.name} 구매 실패. ${itemName(offer.cost.itemId)}이 부족합니다.`);

  const rng = createRng(`${current.runId}|tower-shop|${offer.id}|${bought}|${current.counters.SHOP_BUY}`);
  const paid = addItem(current.inventory, offer.cost.itemId, -offer.cost.qty);
  const granted = grantTowerShopReward({ ...current, inventory: paid }, offer, rng);
  return addLog({
    ...current,
    inventory: granted.inventory,
    equipment: granted.equipment,
    equipmentInventory: granted.equipmentInventory,
    salvageQueue: granted.salvageQueue,
    activePresetId: granted.equipmentChanged ? '' : current.activePresetId,
    towerShop: setTowerShopBought(towerShop, offer, bought + 1),
    counters: bumpCounter(current.counters, 'SHOP_BUY', 1),
  }, `${offer.name} 구매 완료. ${granted.label}`);
}

export function buyTowerShopOfferMaxAction(state, offerId) {
  const current = ensureTowerShopState(normalizeState(state));
  const offer = TOWER_SHOP_OFFERS.find((item) => item.id === offerId);
  if (!offer) return addLog(current, '대상 상점 상품을 찾을 수 없습니다.');

  const towerShop = current.towerShop;
  const activeIds = activeTowerShopOfferIdSet(towerShop);
  if (!activeIds.has(offer.id)) return addLog(current, `${offer.name}는 현재 픽업 상품이 아닙니다.`);

  const bought = getTowerShopBought(towerShop, offer);
  const limitMax = offer.limit ? Number(offer.limit.max || 0) : Number.POSITIVE_INFINITY;
  const remainingByLimit = Number.isFinite(limitMax) ? Math.max(0, limitMax - bought) : Number.POSITIVE_INFINITY;
  if (remainingByLimit <= 0) return addLog(current, `${offer.name} 구매 제한에 도달했습니다.`);

  const tokenCount = Number(current.inventory[offer.cost.itemId] || 0);
  const maxByCurrency = Math.floor(tokenCount / Math.max(1, Number(offer.cost.qty || 1)));
  const buyCount = Math.max(0, Math.floor(Math.min(maxByCurrency, remainingByLimit)));
  if (buyCount <= 0) return addLog(current, `${offer.name} 최대 구매 실패. ${itemName(offer.cost.itemId)}이 부족합니다.`);

  let next = {
    ...current,
    inventory: addItem(current.inventory, offer.cost.itemId, -offer.cost.qty * buyCount),
  };
  const sampleLabels = [];
  for (let index = 0; index < buyCount; index += 1) {
    const rng = createRng(`${current.runId}|tower-shop|max|${offer.id}|${bought + index}|${current.counters.SHOP_BUY}`);
    const granted = grantTowerShopReward(next, offer, rng);
    next = {
      ...next,
      inventory: granted.inventory,
      equipment: granted.equipment,
      equipmentInventory: granted.equipmentInventory,
      salvageQueue: granted.salvageQueue,
      activePresetId: granted.equipmentChanged ? '' : next.activePresetId,
    };
    if (sampleLabels.length < 3 && granted.label) sampleLabels.push(granted.label);
  }

  return addLog({
    ...next,
    towerShop: setTowerShopBought(towerShop, offer, bought + buyCount),
    counters: bumpCounter(current.counters, 'SHOP_BUY', buyCount),
  }, `${offer.name} 최대 구매 ${buyCount}회 완료. ${sampleLabels.join(', ')}${buyCount > sampleLabels.length ? ` 외 ${buyCount - sampleLabels.length}회` : ''}`);
}

export function resetTowerShopRotationAction(state, scope = 'DAILY') {
  const current = ensureTowerShopState(normalizeState(state));
  const isWeekly = scope === 'WEEKLY';
  const rotation = current.towerShop.rotation;
  const cost = isWeekly ? TOWER_SHOP_ROTATION.weeklyResetCost : TOWER_SHOP_ROTATION.dailyResetCost;
  const max = isWeekly ? TOWER_SHOP_ROTATION.weeklyResetMax : TOWER_SHOP_ROTATION.dailyResetMax;
  const used = isWeekly ? rotation.weeklyResetsUsed : rotation.dailyResetsUsed;
  const label = isWeekly ? '이번주 픽업' : '오늘 픽업';

  if (used >= max) return addLog(current, `${label} 리셋 한도에 도달했습니다.`);
  if (Number(current.inventory.itm_tower_token || 0) < cost) return addLog(current, `${label} 리셋 실패. ${itemName('itm_tower_token')} ${cost}개가 필요합니다.`);

  const towerShop = {
    ...current.towerShop,
    rotation: isWeekly ? {
      ...rotation,
      weeklyOfferIds: [],
      weeklyNonce: Number(rotation.weeklyNonce || 0) + 1,
      weeklyResetsUsed: used + 1,
    } : {
      ...rotation,
      dailyOfferIds: [],
      dailyNonce: Number(rotation.dailyNonce || 0) + 1,
      dailyResetsUsed: used + 1,
    },
  };
  const next = ensureTowerShopState({
    ...current,
    inventory: addItem(current.inventory, 'itm_tower_token', -cost),
    towerShop,
    counters: bumpCounter(current.counters, 'SHOP_RESET', 1),
  });
  return addLog(next, `${label} 상점을 리셋했습니다. ${itemName('itm_tower_token')} -${cost}`);
}

export function towerShopRows(state) {
  const current = ensureTowerShopState(normalizeState(state));
  const towerShop = current.towerShop;
  const activeIds = activeTowerShopOfferIdSet(towerShop);
  return TOWER_SHOP_OFFERS.filter((offer) => activeIds.has(offer.id)).map((offer) => {
    const bought = getTowerShopBought(towerShop, offer);
    const max = Number(offer.limit?.max || 999);
    const remaining = Math.max(0, max - bought);
    const maxBuyCount = Math.max(0, Math.floor(Math.min(
      remaining,
      Math.floor(Number(current.inventory[offer.cost.itemId] || 0) / Math.max(1, Number(offer.cost.qty || 1))),
    )));
    return {
      ...offer,
      bought,
      remaining,
      maxBuyCount,
      canBuy: remaining > 0 && Number(current.inventory[offer.cost.itemId] || 0) >= offer.cost.qty,
      canBuyMax: maxBuyCount > 1,
      costText: `${itemName(offer.cost.itemId)} ${offer.cost.qty}`,
      limitText: offer.limit ? `${offer.limit.period === 'WEEKLY' ? '주간' : '일일'} ${bought}/${max}` : '상시',
      pickupLabel: towerShopPickupLabel(towerShop, offer.id),
    };
  });
}

export function towerShopRotationSummary(state) {
  const current = ensureTowerShopState(normalizeState(state));
  const rotation = current.towerShop.rotation;
  const tokenCount = Number(current.inventory.itm_tower_token || 0);
  return {
    dailyKey: rotation.dailyKey,
    weeklyKey: rotation.weeklyKey,
    dailyCount: rotation.dailyOfferIds.length,
    weeklyCount: rotation.weeklyOfferIds.length,
    dailyResetsUsed: rotation.dailyResetsUsed,
    dailyResetMax: TOWER_SHOP_ROTATION.dailyResetMax,
    dailyResetCost: TOWER_SHOP_ROTATION.dailyResetCost,
    weeklyResetsUsed: rotation.weeklyResetsUsed,
    weeklyResetMax: TOWER_SHOP_ROTATION.weeklyResetMax,
    weeklyResetCost: TOWER_SHOP_ROTATION.weeklyResetCost,
    dailyPityCounter: rotation.dailyPityCounter,
    dailyPityTrigger: TOWER_SHOP_ROTATION.dailyPity?.trigger || 0,
    weeklyPityCounter: rotation.weeklyPityCounter,
    weeklyPityTrigger: TOWER_SHOP_ROTATION.weeklyPity?.trigger || 0,
    tokenCount,
    canResetDaily: rotation.dailyResetsUsed < TOWER_SHOP_ROTATION.dailyResetMax && tokenCount >= TOWER_SHOP_ROTATION.dailyResetCost,
    canResetWeekly: rotation.weeklyResetsUsed < TOWER_SHOP_ROTATION.weeklyResetMax && tokenCount >= TOWER_SHOP_ROTATION.weeklyResetCost,
  };
}
