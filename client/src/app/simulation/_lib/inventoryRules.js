import {
  compactIO,
  itemDisplayName,
  tierLabelKo,
} from './simulationCommon.js';
import {
  clampInventoryTier,
  getInvItemId,
  getInvRules,
  hasGoalInventoryTag,
  hasSpecialInventoryTag,
  inferEquipSlot,
  inferItemCategory,
  inventoryItemPriority,
} from './inventoryItemRules.js';
import { normalizeConsumeEffect } from '../../../utils/consumeEffectContract.js';
import { normalizeEquipmentEffects } from '../../../utils/equipmentEffectContract.js';

function equipmentEffectStackKey(item) {
  const result = normalizeEquipmentEffects(item?.equipmentEffects);
  return JSON.stringify(result.ok ? result.effects : item?.equipmentEffects);
}

function consumeEffectStackKey(item) {
  const result = normalizeConsumeEffect(item?.consumeEffect);
  // Invalid legacy inputs stay isolated and cannot erase an explicit effect.
  const value = result.ok ? result.effect : item?.consumeEffect;
  const ordered = value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, key === 'stats' && value.stats
      ? Object.fromEntries(Object.entries(value.stats).sort(([a], [b]) => a.localeCompare(b))) : value[key]])) : value;
  return JSON.stringify(ordered ?? null);
}

export {
  DEFAULT_INV_RULES,
  getInvItemId,
  getInvRules,
  getSimEquipExternalId,
  inferEquipSlot,
  inferItemCategory,
  isBandageLikeItem,
  isSimGeneratedEquipment,
  markInventoryGoalItem,
} from './inventoryItemRules.js';

function isAutoDroppableConsumable(entry, invCfg, incomingScore) {
  if (invCfg?.autoDropConsumablesForPriority === false) return false;
  const tier = clampInventoryTier(entry?.tier || 1, 'consumable');
  const maxTier = Math.max(1, Number(invCfg?.autoDropConsumableMaxTier ?? 2));
  const minIncomingScore = Math.max(0, Number(invCfg?.autoDropConsumableMinIncomingScore ?? 50));
  return tier <= maxTier && incomingScore >= minIncomingScore;
}

function findAutoDropIndexForIncoming(list, incoming, ruleset) {
  if (!Array.isArray(list) || !list.length) return -1;
  const invCfg = ruleset?.inventory || {};
  if (invCfg.autoDropLowValue === false) return -1;

  const incomingScore = inventoryItemPriority(incoming);
  const minIncomingScore = Math.max(0, Number(invCfg.autoDropMinIncomingScore ?? 14));
  const scoreMargin = Math.max(0, Number(invCfg.autoDropScoreMargin ?? 8));
  if (incomingScore < minIncomingScore) return -1;

  const candidates = list
    .map((entry, index) => {
      const category = String(entry?.category || inferItemCategory(entry) || 'material');
      const tier = clampInventoryTier(entry?.tier || 1, category);
      const protectedEntry = category === 'equipment' || hasSpecialInventoryTag(entry) || hasGoalInventoryTag(entry) || tier >= 4;
      if (protectedEntry) return null;
      const disposableMaterial = category === 'material' && tier <= 2;
      const disposableConsumable = category === 'consumable' && isAutoDroppableConsumable(entry, invCfg, incomingScore);
      if (!disposableMaterial && !disposableConsumable) return null;

      const score = inventoryItemPriority(entry);
      if (score + scoreMargin > incomingScore) return null;
      return {
        index,
        score,
        qty: Math.max(1, Number(entry?.qty ?? 1)),
        acquiredDay: Number(entry?.acquiredDay ?? 0),
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.score - b.score) || (a.acquiredDay - b.acquiredDay) || (b.qty - a.qty));

  return candidates.length ? candidates[0].index : -1;
}

export function canReceiveItem(inventory, it, itemId, qty, ruleset) {
  const rules = getInvRules(ruleset);
  const list = Array.isArray(inventory) ? inventory : [];
  const key = String(it?._id || itemId || '');
  const want = Math.max(0, Number(qty || 0));
  if (!key || want <= 0) return false;

  const category = inferItemCategory(it);
  const maxStack = Math.max(1, Number(rules.stackMax?.[category] || 1));
  const idx = list.findIndex((x) => String(x?.itemId || x?.id || '') === key);
  if (idx >= 0) {
    if (consumeEffectStackKey(list[idx]) !== consumeEffectStackKey(it)
      || equipmentEffectStackKey(list[idx]) !== equipmentEffectStackKey(it)) return false;
    const have = Math.max(0, Number(list[idx]?.qty ?? 1));
    return have < maxStack;
  }

  if (category === 'equipment' && !it?.craftComponent) {
    const slot = inferEquipSlot(it);
    if (slot) {
      const existing = list.find((x) => !x.craftComponent && (String(x?.category || inferItemCategory(x)) === 'equipment') && String(x?.equipSlot || inferEquipSlot(x) || '') === slot);
      if (existing) {
        const cfg = ruleset?.equipment || {};
        const replaceOnlyIfBetter = cfg.replaceOnlyIfBetter !== false;
        const newTier = clampInventoryTier(it?.tier || 1, 'equipment');
        const oldTier = clampInventoryTier(existing?.tier || 1, 'equipment');
        if (replaceOnlyIfBetter) return newTier > oldTier || (!!it?._forceReplaceSameTier && newTier === oldTier);
        return true;
      }
    }
  }
  return list.length < rules.maxSlots || findAutoDropIndexForIncoming(list, it, ruleset) >= 0;
}

export function normalizeInventory(inventory, ruleset) {
  const rules = getInvRules(ruleset);
  const list = (Array.isArray(inventory) ? inventory : [])
    .map((x, index) => ({ ...x, _normIndex: index }))
    .filter((x) => (x?.itemId || x?.id) && Math.max(0, Number(x?.qty ?? 1)) > 0);

  for (let i = 0; i < list.length; i++) {
    const category = String(list[i]?.category || inferItemCategory(list[i]) || 'material');
    const maxStack = Math.max(1, Number(rules.stackMax?.[category] || 1));
    const q = Math.max(0, Number(list[i]?.qty ?? 1));
    list[i] = {
      ...list[i],
      category,
      equipSlot: category === 'equipment' ? (list[i]?.equipSlot || inferEquipSlot(list[i]) || '') : (list[i]?.equipSlot || ''),
      tier: clampInventoryTier(list[i]?.tier || 1, category),
      qty: Math.min(maxStack, q),
    };
  }

  const equipmentBySlot = new Map();
  const keptNonEquipment = [];
  const stackedNonEquipmentById = new Map();
  const isBetterEquipment = (next, prev) => {
    if (!prev) return true;
    const nextTier = clampInventoryTier(next?.tier || 1, 'equipment');
    const prevTier = clampInventoryTier(prev?.tier || 1, 'equipment');
    if (nextTier !== prevTier) return nextTier > prevTier;
    const nextScore = inventoryItemPriority(next);
    const prevScore = inventoryItemPriority(prev);
    if (nextScore !== prevScore) return nextScore > prevScore;
    const nextDay = Number(next?.acquiredDay ?? 0);
    const prevDay = Number(prev?.acquiredDay ?? 0);
    if (nextDay !== prevDay) return nextDay > prevDay;
    return Number(next?._normIndex ?? 0) > Number(prev?._normIndex ?? 0);
  };

  for (const entry of list) {
    const isEq = String(entry?.category || inferItemCategory(entry)) === 'equipment';
    const slot = isEq ? String(entry?.equipSlot || inferEquipSlot(entry) || '') : '';
    if (isEq && slot && !entry.craftComponent) {
      const prev = equipmentBySlot.get(slot);
      if (isBetterEquipment(entry, prev)) equipmentBySlot.set(slot, entry);
      continue;
    }
    const itemId = getInvItemId(entry);
    if (!itemId) {
      keptNonEquipment.push(entry);
      continue;
    }

    const stackKey = `${String(entry?.category || inferItemCategory(entry) || 'material')}:${itemId}:${consumeEffectStackKey(entry)}:${equipmentEffectStackKey(entry)}`;
    const previous = stackedNonEquipmentById.get(stackKey);
    if (!previous) {
      stackedNonEquipmentById.set(stackKey, entry);
      continue;
    }

    const category = String(entry?.category || previous?.category || inferItemCategory(entry) || 'material');
    const maxStack = Math.max(1, Number(rules.stackMax?.[category] || 1));
    const preferred = inventoryItemPriority(entry) > inventoryItemPriority(previous) ? entry : previous;
    const tags = [...new Set([
      ...(Array.isArray(previous?.tags) ? previous.tags : []),
      ...(Array.isArray(entry?.tags) ? entry.tags : []),
    ].map((tag) => String(tag || '')).filter(Boolean))];
    stackedNonEquipmentById.set(stackKey, {
      ...previous,
      ...preferred,
      _normIndex: Math.min(Number(previous?._normIndex ?? 0), Number(entry?._normIndex ?? 0)),
      qty: Math.min(
        maxStack,
        Math.max(0, Number(previous?.qty || 0)) + Math.max(0, Number(entry?.qty || 0)),
      ),
      tags,
      ...(previous?.goalItem === true || entry?.goalItem === true ? { goalItem: true } : {}),
    });
  }

  let kept = [...keptNonEquipment, ...stackedNonEquipmentById.values(), ...equipmentBySlot.values()]
    .sort((a, b) => Number(a?._normIndex ?? 0) - Number(b?._normIndex ?? 0));

  if (kept.length > rules.maxSlots) {
    kept = kept
      .map((entry) => ({ entry, score: inventoryItemPriority(entry) }))
      .sort((a, b) => (
        (Number(b.score || 0) - Number(a.score || 0)) ||
        (Number(b.entry?.acquiredDay ?? 0) - Number(a.entry?.acquiredDay ?? 0)) ||
        (Number(b.entry?._normIndex ?? 0) - Number(a.entry?._normIndex ?? 0))
      ))
      .slice(0, Math.max(0, rules.maxSlots))
      .map((row) => row.entry)
      .sort((a, b) => Number(a?._normIndex ?? 0) - Number(b?._normIndex ?? 0));
  }

  return kept.map(({ _normIndex, ...entry }) => ({ ...entry,
    ...(Object.hasOwn(entry, 'consumeEffect') ? { consumeEffect: structuredClone(entry.consumeEffect) } : {}),
    ...(Object.hasOwn(entry, 'equipmentEffects') ? { equipmentEffects: structuredClone(entry.equipmentEffects) } : {}),
  }));
}

export function formatInvRuleState(inventory, ruleset) {
  const rules = getInvRules(ruleset);
  const slots = Array.isArray(inventory) ? inventory.length : 0;
  const cap = rules?.stackMax || {};
  return ` [INV ${slots}/${rules.maxSlots} | 재료${cap.material}/소모${cap.consumable}/장비${cap.equipment}]`;
}

export function formatInvAddNote(meta, want, inventory, ruleset) {
  const reason = String(meta?.reason || '');
  const accepted = Math.max(0, Number(meta?.acceptedQty ?? want ?? 0));
  const dropped = Math.max(0, Number(meta?.droppedQty ?? 0));

  let note = '';
  if (reason === 'equip_replaced') {
    const slot = String(meta?.slot || '');
    const oldName = String(meta?.oldName || '');
    const newName = String(meta?.newName || '');
    const oldTier = Number(meta?.oldTier || 0);
    const newTier = Number(meta?.newTier || 0);
    const head = slot ? `[${slot}]` : '';
    const tOld = oldTier > 0 ? `T${oldTier} ` : '';
    const tNew = newTier > 0 ? `T${newTier} ` : '';
    note = ` (장비 교체${head}: ${tOld}${oldName} → ${tNew}${newName})`;
  } else if (reason === 'auto_dropped') {
    const roomName = String(meta?.roomItemName || meta?.droppedItemName || '');
    const roomQty = Math.max(1, Number(meta?.roomItemQty || meta?.droppedItemQty || 1));
    note = ` (공간 확보: ${roomName || '저가치 재료'}${roomQty > 1 ? ` x${roomQty}` : ''} 버림)`;
  } else if (reason === 'equip_not_better') {
    note = ' (장비 유지: 더 좋은 장비가 아님)';
  } else if (accepted <= 0 && dropped > 0) {
    if (reason === 'equip_slot_full') note = ' (장비 슬롯 가득: 획득 실패)';
    else if (reason === 'inventory_full') note = ' (가방 가득: 획득 실패)';
    else note = ' (획득 실패)';
  } else if (dropped > 0) {
    note = ` (스택/한도 초과 ${dropped}개 버림)`;
  }

  if (!note) return '';
  if (!inventory || !ruleset) return note;
  return `${note}${formatInvRuleState(inventory, ruleset)}`;
}

export function addItemToInventory(inventory, item, itemId, qty, day, ruleset) {
  const rules = getInvRules(ruleset);
  const list = Array.isArray(inventory) ? [...inventory] : [];
  const key = String(item?._id || itemId || '');
  const want = Math.max(0, Number(qty || 0));
  const category = inferItemCategory(item);
  const maxStack = Math.max(1, Number(rules.stackMax?.[category] || 1));
  const equipSlot = category === 'equipment' ? inferEquipSlot(item) : '';

  if (!key || want <= 0) {
    list._lastAdd = { itemId: key, acceptedQty: 0, droppedQty: want, reason: 'invalid' };
    return list;
  }

  const i = list.findIndex((x) => String(x?.itemId || x?.id || '') === key);
  if (i >= 0) {
    if (consumeEffectStackKey(list[i]) !== consumeEffectStackKey(item)
      || equipmentEffectStackKey(list[i]) !== equipmentEffectStackKey(item)) {
      list._lastAdd = { itemId: key, acceptedQty: 0, droppedQty: want, reason: 'effect_mismatch' };
      return list;
    }
    const cur = Math.max(0, Number(list[i]?.qty ?? 1));
    const next = Math.min(maxStack, cur + want);
    const accepted = Math.max(0, next - cur);
    const dropped = Math.max(0, (cur + want) - next);
    const nextTier = clampInventoryTier(item?.tier || list[i]?.tier || 1, category);
    list[i] = { ...list[i], qty: next, category, tier: nextTier,
      ...(item?.localItemProfile === true ? { localItemProfile: true } : {}),
      ...(Object.hasOwn(list[i], 'consumeEffect') ? { consumeEffect: structuredClone(list[i].consumeEffect) } : {}),
      ...(Object.hasOwn(list[i], 'equipmentEffects') ? { equipmentEffects: structuredClone(list[i].equipmentEffects) } : {}),
      ...(category === 'equipment' ? { rarity: tierLabelKo(nextTier) } : {}), ...(equipSlot ? { equipSlot } : {}) };
    list._lastAdd = { itemId: key, acceptedQty: accepted, droppedQty: dropped, reason: dropped > 0 ? 'stack_cap' : '' };
    return list;
  }

  if (category === 'equipment' && equipSlot && !item?.craftComponent) {
    const cfg = ruleset?.equipment || {};
    const replaceOnlyIfBetter = cfg.replaceOnlyIfBetter !== false;
    const j = list.findIndex((x) => !x.craftComponent && (String(x?.category || inferItemCategory(x)) === 'equipment') && String(x?.equipSlot || inferEquipSlot(x) || '') === equipSlot);
    if (j >= 0) {
      const oldTier = clampInventoryTier(list[j]?.tier || 1, 'equipment');
      const newTier = clampInventoryTier(item?.tier || 1, 'equipment');
      const forceSameTier = !!item?._forceReplaceSameTier && (newTier === oldTier);
      if (replaceOnlyIfBetter && !(newTier > oldTier) && !forceSameTier) {
        list._lastAdd = { itemId: key, acceptedQty: 0, droppedQty: want, reason: 'equip_not_better' };
        return list;
      }
      const oldName = String(list[j]?.name || itemDisplayName(list[j]) || '');
      const newName = String(item?.name || itemDisplayName(item) || '');
      list.splice(j, 1);
      list._lastAdd = { itemId: key, acceptedQty: 0, droppedQty: 0, reason: 'equip_replaced', slot: equipSlot, oldName, newName, oldTier, newTier };
    }
  }

  let roomMeta = String(list?._lastAdd?.reason || '') === 'equip_replaced' ? { ...list._lastAdd } : null;
  if (!roomMeta && list.length >= rules.maxSlots) {
    const dropIdx = findAutoDropIndexForIncoming(list, item, ruleset);
    if (dropIdx >= 0) {
      const droppedEntry = list[dropIdx];
      list.splice(dropIdx, 1);
      roomMeta = {
        itemId: key,
        acceptedQty: 0,
        droppedQty: 0,
        reason: 'auto_dropped',
        roomItemName: String(droppedEntry?.name || itemDisplayName(droppedEntry) || getInvItemId(droppedEntry) || ''),
        roomItemQty: Math.max(1, Number(droppedEntry?.qty ?? 1)),
      };
    }
  }

  if (!roomMeta && list.length >= rules.maxSlots) {
    list._lastAdd = { itemId: key, acceptedQty: 0, droppedQty: want, reason: 'inventory_full' };
    return list;
  }

  const replacedMeta = roomMeta;

  const accepted = Math.min(maxStack, want);
  const dropped = Math.max(0, want - accepted);
  list.push({
    itemId: item?._id || itemId,
    qty: accepted,
    name: item?.name,
    type: item?.type,
    tags: Array.isArray(item?.tags) ? item.tags : [],
    ...(item?.itemKey ? { itemKey: item.itemKey } : {}),
    ...(item?.externalId ? { externalId: item.externalId } : {}),
    ...(item?.erCode ? { erCode: item.erCode } : {}),
    ...(item?.weaponType ? { weaponType: item.weaponType } : {}),
    ...(item?.itemSubType ? { itemSubType: item.itemSubType } : {}),
    ...(item?.localItemProfile === true ? { localItemProfile: true } : {}),
    ...(item?.stats && typeof item.stats === 'object' ? { stats: { ...item.stats } } : {}),
    ...(item && Object.hasOwn(item, 'consumeEffect') ? { consumeEffect: structuredClone(item.consumeEffect) } : {}),
    ...(item && Object.hasOwn(item, 'equipmentEffects') ? { equipmentEffects: structuredClone(item.equipmentEffects) } : {}),
    ...(item?.baseCreditValue !== undefined ? { baseCreditValue: item.baseCreditValue } : {}),
    ...(hasGoalInventoryTag(item) ? { goalItem: true } : {}),
    ...(item?.craftComponent ? { craftComponent: true } : {}),
    ...(item?._growthReserved ? { _growthReserved: true } : {}),
    category,
    equipSlot: equipSlot || '',
    tier: clampInventoryTier(item?.tier || 1, category), ...(category === 'equipment' ? { rarity: tierLabelKo(clampInventoryTier(item?.tier || 1, category)) } : {}),
    acquiredDay: Number(day || 0),
  });
  list._lastAdd = replacedMeta
    ? { ...replacedMeta, itemId: key, acceptedQty: accepted, droppedQty: dropped }
    : { itemId: key, acceptedQty: accepted, droppedQty: dropped, reason: dropped > 0 ? 'stack_cap' : '' };
  return list;
}

// Build once per synchronous decision. Keep explicit zero entries for the
// planner without treating an invalid quantity as ownership.
export function indexInventoryQuantities(inventory) {
  const quantities = new Map();
  for (const entry of Array.isArray(inventory) ? inventory : []) {
    const id = getInvItemId(entry);
    quantities.set(id, id ? (quantities.get(id) || 0) + ownedItemQuantity(entry) : 0);
  }
  return quantities;
}

export function invQty(inventory, itemId) {
  const id = String(itemId || '');
  if (!id) return 0;
  return (Array.isArray(inventory) ? inventory : []).reduce(
    (sum, x) => (getInvItemId(x) === id ? sum + ownedItemQuantity(x) : sum),
    0
  );
}

function ownedItemQuantity(entry) {
  const raw = entry?.qty === undefined ? 1 : entry.qty;
  const qty = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
  return Number.isSafeInteger(qty) && qty > 0 ? qty : 0;
}

export function consumeIngredientsFromInv(inventory, ingredients) {
  const need = compactIO(ingredients);
  const list = Array.isArray(inventory) ? [...inventory] : [];
  for (const ing of need) {
    const id = String(ing.itemId || '');
    let remaining = Math.max(0, Number(ing.qty || 1));
    if (!id || remaining <= 0) continue;

    for (let i = 0; i < list.length && remaining > 0; i++) {
      if (getInvItemId(list[i]) !== id) continue;
      const have = ownedItemQuantity(list[i]);
      const take = Math.min(have, remaining);
      const next = have - take;
      remaining -= take;
      if (next <= 0) {
        list.splice(i, 1);
        i -= 1;
      } else {
        list[i] = { ...list[i], qty: next };
      }
    }
  }
  return list;
}
