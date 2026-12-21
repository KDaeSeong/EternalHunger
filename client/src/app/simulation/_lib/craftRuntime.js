import { simulationRandom } from '../../../utils/simulationRandom.js';
import { areEquipmentWeaponTypesCompatible, normalizeWeaponType } from '../../../utils/equipmentCatalog';
import {
  clampTier4,
  compactIO,
  tierLabelKo,
} from './simulationCommon';
import {
  canReceiveItem,
  inferEquipSlot,
  inferItemCategory,
  indexInventoryQuantities,
  invQty,
} from './inventoryRules';
import {
  normalizePerkEffects,
  perkNumber,
} from './perkRuntime';
import { getInvItemId, hasSpecialInventoryTag } from './inventoryItemRules.js';
import { markGrowthComponent } from './growthPlanRuntime';
import { craftCandidates, getCraftRecipeTerms, getPreparedIngredients } from './gearRecipeGuardRuntime.js';
import { prepareCraftTransaction } from './craftTransactionRuntime.js';
import { canCraftAlongsideGrowth } from './growthEquipmentRuntime.js';

function clampGearTier(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(6, Math.floor(n)));
}

export function classifySpecialByName(name) {
  const nm = String(name || '').toLowerCase();
  if (!nm) return '';
  if ((nm.includes('vf') && (nm.includes('혈액') || nm.includes('샘플') || nm.includes('sample'))) || nm.includes('blood sample')) return 'vf';
  if (nm.includes('운석') || nm.includes('meteor')) return 'meteor';
  if ((nm.includes('생명') && nm.includes('나무')) || nm.includes('tree of life') || nm.includes('life tree')) return 'life_tree';
  if (nm.includes('미스릴') || nm.includes('mithril')) return 'mithril';
  if ((nm.includes('포스') && nm.includes('코어')) || nm.includes('force core') || nm.includes('forcecore')) return 'force_core';
  return '';
}

export function isSpecialCoreKind(kind) {
  return kind === 'meteor' || kind === 'life_tree' || kind === 'mithril' || kind === 'force_core';
}

export function computeCraftTierFromIngredients(ingredients, itemMetaById, itemNameById) {
  const ings = Array.isArray(ingredients) ? ingredients : [];

  let hasVf = false;
  let hasLegendaryMat = false;
  let hasEquip = false;
  let maxEquipTier = 0;
  let lowMatCount = 0;

  for (const x of ings) {
    const id = String(x?.itemId || '');
    if (!id) continue;
    const qty = Math.max(1, Number(x?.qty || 1));

    const meta = (itemMetaById && itemMetaById[id]) ? itemMetaById[id] : null;
    const name = String(meta?.name || itemNameById?.[id] || '');
    const kind = classifySpecialByName(name);

    if (kind === 'vf') hasVf = true;
    if (isSpecialCoreKind(kind)) hasLegendaryMat = true;

    const pseudoItem = { name, type: meta?.type, tags: meta?.tags, tier: meta?.tier };
    const cat = inferItemCategory(pseudoItem);
    if (cat === 'equipment') {
      hasEquip = true;
      maxEquipTier = Math.max(maxEquipTier, clampGearTier(meta?.tier || pseudoItem?.tier || 1));
    } else if (cat === 'material') {
      if (!kind) lowMatCount += qty;
    }
  }

  if (hasVf) return 6;
  if (hasLegendaryMat) return 5;
  if (hasEquip && lowMatCount >= 1) return maxEquipTier >= 3 ? 4 : 3;
  if (!hasEquip && lowMatCount >= 2) return 1;
  return clampGearTier(Math.max(1, maxEquipTier || 1));
}

export function applyEquipTier(item, tier) {
  if (!item) return item;
  const t = clampGearTier(tier);
  return { ...item, tier: t, rarity: tierLabelKo(t) };
}

export function isItemInMapCrates(mapObj, itemId) {
  const id = String(itemId || '');
  if (!id) return false;
  const crates = Array.isArray(mapObj?.itemCrates) ? mapObj.itemCrates : [];
  for (const c of crates) {
    const lt = Array.isArray(c?.lootTable) ? c.lootTable : [];
    if (lt.some((e) => String(e?.itemId || '') === id)) return true;
  }
  return false;
}

export function normalizeGoalTier() {
  return 6;
}

export function pickGoalLoadoutBySlot(actor) {
  const g = actor?.goalLoadouts && typeof actor.goalLoadouts === 'object' ? actor.goalLoadouts : {};
  const plan = actor?._growthPlan;
  return Object.fromEntries(['weapon', 'head', 'clothes', 'arm', 'shoes'].map((slot) => [slot,
    String((plan?.targetSlot === slot && plan.targetKey)
      || g.transcend?.[`${slot}Key`] || g.legend?.[`${slot}Key`] || '').trim()]));
}

export function pickGoalLoadoutKeys(actor) {
  const b = pickGoalLoadoutBySlot(actor);
  return [b.weapon, b.head, b.clothes, b.arm, b.shoes].filter(Boolean);
}

export function getOneSpecialShortMissing(craftGoal) {
  const miss = Array.isArray(craftGoal?.missing) ? craftGoal.missing : [];
  const tier = Number(craftGoal?.tier || craftGoal?.target?.tier || 0);
  if (miss.length !== 1 || tier < 5) return null;
  const m = miss[0] || null;
  const key = String(m?.special || classifySpecialByName(m?.name) || '');
  if (!key || (!isSpecialCoreKind(key) && key !== 'vf')) return null;
  return { ...m, special: key, targetTier: tier, targetName: String(craftGoal?.target?.name || '') };
}

export function buildCraftGoal(inventory, craftables, itemNameById, opts) {
  const list = Array.isArray(craftables) ? craftables : [];
  if (!list.length) return null;

  const goalTier = normalizeGoalTier(opts?.goalTier ?? 6);
  const goalKeysRaw = opts?.goalItemKeys instanceof Set ? [...opts.goalItemKeys] : (Array.isArray(opts?.goalItemKeys) ? opts.goalItemKeys : []);
  const goalKeys = new Set(goalKeysRaw.map((x) => String(x || '').trim()).filter(Boolean));
  const perkFx = normalizePerkEffects(opts?.perkEffects);
  const goalWeightBonus = Math.max(0, perkNumber(perkFx.goalWeightPlus || 0));
  const craftBias = Math.max(0, perkNumber(perkFx.craftChancePlus || 0));

  const quantities = indexInventoryQuantities(inventory);
  let best = null;

  for (const it of craftCandidates(list, quantities.keys(), goalKeys)) {
    const tier = Number(it?.tier || 1);
    if (tier > goalTier) continue;

    // A prepared recipe has the same compact ingredient totals. Preserve
    // legacy partial rows for the preview when strict crafting rejects them.
    const ings = getPreparedIngredients(it) ?? compactIO(it?.recipe?.ingredients || []);
    if (!ings.length) continue;

    let haveSlots = 0;
    const missing = [];

    for (const ing of ings) {
      const id = String(ing?.itemId || '');
      const need = Math.max(1, Number(ing?.qty || 1));
      if (!id) continue;

      const haveQty = quantities.get(id) || 0;
      if (haveQty >= need) haveSlots += 1;
      else {
        missing.push({ itemId: id, need, have: haveQty });
        if (missing.length > 3) break;
      }
    }

    const k = String(it?.itemKey || it?.externalId || '').trim();
    const isGoal = goalKeys.size > 0 && k && goalKeys.has(k);

    if (haveSlots <= 0 && !isGoal) continue;
    if (missing.length > 3) continue;

    for (const row of missing) {
      row.name = itemNameById?.[row.itemId] || '';
      row.special = classifySpecialByName(row.name);
    }
    const ratio = haveSlots / Math.max(1, ings.length);
    let score = tier * 100 + ratio * (25 + craftBias * 6) - missing.length * 8;

    const oneSpecialShort = (missing.length === 1) && (tier >= 5) && (() => {
      const mk = String(missing?.[0]?.special || classifySpecialByName(missing?.[0]?.name) || '');
      return mk && (isSpecialCoreKind(mk) || mk === 'vf');
    })();

    if (oneSpecialShort) score += (tier >= 6 ? 900 : 700);

    if (goalKeys.size > 0) {
      score += isGoal ? (3000 + goalWeightBonus * 600) : -20;
      if (isGoal && oneSpecialShort) score += 500;
    }

    if (!best || score > best.score) {
      best = {
        score,
        target: it,
        tier,
        missing,
        haveSlots,
        totalSlots: ings.length,
      };
    }
  }

  return best;
}

export function pickBestEquipBySlot(inventory, slot) {
  const s = String(slot || '').toLowerCase();
  const list = Array.isArray(inventory) ? inventory : [];
  const cand = list.filter((x) => String(x?.equipSlot || inferEquipSlot(x) || '').toLowerCase() === s);
  if (!cand.length) return null;
  cand.sort((a, b) => clampGearTier(Number(b?.tier || 1)) - clampGearTier(Number(a?.tier || 1)));
  return cand[0] || null;
}

// Route-goal tags protect future materials, but must not deadlock a full bag.
// Make room only when this pickup can complete a real recipe immediately.
export function prepareInventoryForCraftLoot(actor, loot, craftables, ruleset) {
  const inventory = Array.isArray(actor?.inventory) ? actor.inventory : [];
  if (!loot?.itemId || canReceiveItem(inventory, loot.item, loot.itemId, loot.qty, ruleset)) return { inventory };
  const growth = actor?._growthPlan;
  if (growth?.componentIds?.includes(String(loot.itemId))) {
    const index = inventory.findIndex((entry) => !growth.componentIds.includes(getInvItemId(entry))
      && !growth.targetIds.includes(getInvItemId(entry)) && inferItemCategory(entry) !== 'equipment'
      && !hasSpecialInventoryTag(entry) && Number(entry.tier || 1) <= 2);
    if (index >= 0) {
      const next = inventory.filter((_, i) => i !== index);
      if (canReceiveItem(next, loot.item, loot.itemId, loot.qty, ruleset)) return { inventory: next, dropped: inventory[index] };
    }
  }
  if (growth && !growth.openingComplete) return { inventory };
  const weapon = normalizeWeaponType(String(actor?.weaponType || ''));
  const candidates = (Array.isArray(craftables) ? craftables : [])
    .filter((item) => {
      const slot = inferEquipSlot(item);
      if (slot === 'weapon' && !areEquipmentWeaponTypesCompatible(weapon, item.weaponType)) return false;
      if (slot && Number(pickBestEquipBySlot(inventory, slot)?.tier || 0) >= Number(item.tier || 1)) return false;
      const ingredients = compactIO(item?.recipe?.ingredients || []);
      return ingredients.some((row) => row.itemId === loot.itemId)
        && ingredients.every((row) => invQty(inventory, row.itemId) + (row.itemId === loot.itemId ? Number(loot.qty || 1) : 0) >= row.qty);
    })
    .sort((a, b) => (inferItemCategory(b) === 'equipment') - (inferItemCategory(a) === 'equipment') || Number(b.tier) - Number(a.tier));
  for (const target of candidates) {
    const needed = new Set(target.recipe.ingredients.map((row) => String(row.itemId)));
    const index = inventory.findIndex((entry) => inferItemCategory(entry) === 'material'
      && Number(entry.tier || 1) <= 2 && !hasSpecialInventoryTag(entry)
      && !needed.has(getInvItemId(entry)) && getInvItemId(entry) !== loot.itemId);
    if (index < 0) continue;
    const next = inventory.filter((_, i) => i !== index);
    if (canReceiveItem(next, loot.item, loot.itemId, loot.qty, ruleset)) return { inventory: next, dropped: inventory[index] };
  }
  return { inventory };
}

export function tryAutoCraftFromLoot(inventory, lootedItemId, craftables, itemNameById, itemMetaById, day, ruleset, opts = {}) {
  const lootId = String(lootedItemId || '');
  if (!lootId) return null;

  const goalKeys = new Set(
    (Array.isArray(opts?.goalItemKeys) ? opts.goalItemKeys : [])
      .map((key) => String(key || '').trim())
      .filter(Boolean)
  );
  const scoreCandidate = (it) => {
    const cat = inferItemCategory(it);
    const key = String(it?.itemKey || it?.externalId || '').trim();
    const isGoal = key && goalKeys.has(key);
    const tier = clampGearTier(it?.tier || 1);
    const ingredients = compactIO(it?.recipe?.ingredients || []);
    return (
      (isGoal ? 10000 : 0) +
      (cat === 'equipment' ? 800 : (cat === 'consumable' ? -250 : 0)) +
      tier * 90 -
      ingredients.length * 4
    );
  };

  const candidates = craftCandidates(craftables, [lootId])
    .filter((it) => getCraftRecipeTerms(it)?.ingredients.some((ing) => ing.itemId === lootId))
    .filter((it) => canCraftAlongsideGrowth({ ...opts.craftActor, inventory,
      weaponType: opts.weaponType, _growthPlan: opts.growthPlan }, it))
    .filter((it) => {
      const slot = String(it?.equipSlot || inferEquipSlot(it) || '').toLowerCase();
      const weapon = normalizeWeaponType(String(it?.weaponType || ''));
      const actorWeapon = normalizeWeaponType(String(opts?.weaponType || ''));
      return opts.growthPlan?.componentIds?.includes(String(it._id)) || slot !== 'weapon'
        || areEquipmentWeaponTypesCompatible(actorWeapon, weapon);
    })
    .sort((a, b) => {
      if (opts.growthPlan?.targetId) {
        const order = (item) => {
          const index = opts.growthPlan.craftIds.indexOf(String(item._id));
          return index < 0 ? Number.MAX_SAFE_INTEGER : index;
        };
        if (order(a) !== order(b)) return order(a) - order(b);
      }
      const ds = scoreCandidate(b) - scoreCandidate(a);
      if (Math.abs(ds) > 0.001) return ds;
      return (Number(a.tier || 1) - Number(b.tier || 1)) || String(a.name).localeCompare(String(b.name));
    });

  const chance = (Number(day || 0) === 1) ? 0.75 : 0.35;
  if (!candidates.length || simulationRandom() >= chance) return null;

  for (const target of candidates) {
    const ings = compactIO(target?.recipe?.ingredients || []);
    const ok = ings.length > 0 && ings.every((ing) => invQty(inventory, ing.itemId) >= Number(ing.qty || 1));
    if (!ok) continue;

    const cat = inferItemCategory(target);
    const craftTier = (cat === 'equipment')
      ? clampGearTier(target?.tier || computeCraftTierFromIngredients(ings, itemMetaById, itemNameById))
      : clampTier4(target?.tier || 1);

    const craftedItem = markGrowthComponent((cat === 'equipment') ? applyEquipTier(target, craftTier) : target,
      { ...opts.craftActor, inventory, weaponType: opts.weaponType, _growthPlan: opts.growthPlan });

    // Standalone callers may preview legacy free recipes without an actor.
    // Product callers always supply the real actor context; commit verifies it.
    const transaction = prepareCraftTransaction({ hp: 1, ...opts.craftActor, inventory }, craftedItem, day, ruleset, opts.publicItems);
    if (!transaction.ok) continue;
    const receipt = transaction.receipt;

    const ingText = ings.map((x) => `${itemNameById?.[String(x.itemId)] || String(x.itemId)} x${x.qty}`).join(' + ');
    const tierText = (cat === 'equipment') ? ` (${tierLabelKo(craftTier)})` : '';
    return { inventory: transaction.inventory, transaction, receipt, craftedQty: receipt.qty,
      craftedId: String(craftedItem?._id || ''), craftedTier: Number(craftTier || craftedItem?.tier || 1), craftedName: String(craftedItem?.name || ''),
      log: `🛠️ 조합: ${ingText} → ${craftedItem?.name || '아이템'}${tierText} x${receipt.qty}${receipt.paidCost ? ` · 제작 비용 ${receipt.paidCost}Cr (${receipt.beforeCredits}→${receipt.afterCredits}Cr)` : ''}` };
  }
  return null;
}

export function buildCraftDebugInfo(actor, craftables, itemNameById, ruleset) {
  const inv0 = Array.isArray(actor?.inventory) ? actor.inventory : [];
  const actorWNorm = normalizeWeaponType(String(actor?.weaponType || '').trim());
  const quantities = indexInventoryQuantities(inv0);
  let hasRecipe = false;

  const goalBySlot = pickGoalLoadoutBySlot(actor);
  let bestTarget = null;
  let bestIngredients = [];
  let bestScore = -1;
  let weaponMismatch = 0;
  let tierBlocked = 0;
  let receiveBlocked = 0;
  let creditBlocked = null;
  let readyCount = 0;

  for (const it of Array.isArray(craftables) ? craftables : []) {
    const ings = getCraftRecipeTerms(it)?.ingredients;
    if (!ings) continue;
    hasRecipe = true;
    let have = 0;
    for (const ing of ings) {
      if ((quantities.get(ing.itemId) || 0) >= ing.qty) have += 1;
    }
    const score = (have * 100) - (ings.length - have);
    if (score > bestScore) {
      bestScore = score;
      bestTarget = it;
      bestIngredients = ings;
    }
    if (have < ings.length) continue;
    readyCount += 1;

    const cat = inferItemCategory(it);
    if (cat === 'equipment') {
      const slot = String(it?.equipSlot || inferEquipSlot(it) || '').toLowerCase();
      if (slot === 'weapon') {
        const w = normalizeWeaponType(String(it?.weaponType || ''));
        if (!actor._growthPlan?.componentIds?.includes(String(it._id)) && !areEquipmentWeaponTypesCompatible(actorWNorm, w)) {
          weaponMismatch += 1;
          continue;
        }
      }
      const curBest = slot ? pickBestEquipBySlot(inv0, slot) : null;
      const curTier = curBest ? clampGearTier(Number(curBest?.tier || 1)) : 0;
      const tgtTier = clampGearTier(Number(it?.tier || 1));
      const wantKey = String(goalBySlot?.[slot] || '').trim();
      const candKey = String(it?.itemKey || it?.externalId || '').trim();
      const wantGoal = !!(wantKey && candKey && wantKey === candKey);
      if (!wantGoal && tgtTier <= curTier) {
        tierBlocked += 1;
        continue;
      }
    }
    const prepared = prepareCraftTransaction(actor, markGrowthComponent(it, actor), 1, ruleset);
    if (prepared.reason === 'insufficient_credits') { creditBlocked ??= prepared; continue; }
    if (!prepared.ok) {
      receiveBlocked += 1;
      continue;
    }
  }

  if (!hasRecipe) return { code: 'recipe_none', text: '유효한 레시피가 있는 제작 대상이 없습니다.' };
  if (readyCount <= 0) {
    // Format only the winning candidate, after the original tie-break order.
    const bestMissing = [];
    for (const { itemId, qty } of bestIngredients) {
      const missing = qty - (quantities.get(itemId) || 0);
      if (missing > 0) bestMissing.push(`${itemNameById?.[itemId] || itemId} x${missing}`);
    }
    const targetName = String(bestTarget?.name || '목표 없음');
    const missText = bestMissing.length > 0 ? ` / 부족: ${bestMissing.slice(0, 3).join(', ')}` : '';
    return { code: 'missing_ing', targetName, missing: bestMissing, text: `${targetName} 제작 재료 부족${missText}` };
  }
  if (weaponMismatch > 0) {
    return { code: 'weapon_mismatch', targetName: String(bestTarget?.name || ''), text: '무기 타입이 맞지 않아 제작 후보에서 제외되었습니다.' };
  }
  if (creditBlocked) return { code: 'insufficient_credits', targetName: String(bestTarget?.name || ''),
    text: `제작 비용 부족 · 필요 ${creditBlocked.required}Cr / 보유 ${creditBlocked.available}Cr` };
  if (receiveBlocked > 0) {
    return { code: 'inventory_full', targetName: String(bestTarget?.name || ''), text: '인벤/슬롯 제한으로 결과물을 받을 수 없습니다.' };
  }
  if (tierBlocked > 0) {
    return { code: 'tier_blocked', targetName: String(bestTarget?.name || ''), text: '동일 슬롯에 동급 이상 장비가 있어 제작을 보류했습니다.' };
  }
  return { code: 'no_candidate', targetName: String(bestTarget?.name || ''), text: '제작 가능한 후보를 찾지 못했습니다.' };
}
