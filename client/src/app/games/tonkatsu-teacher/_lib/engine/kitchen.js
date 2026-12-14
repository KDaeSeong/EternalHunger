import {
  INGREDIENTS, METHODS, RECIPES, DEFAULT_UNLOCKED_RECIPES, RESEARCH_PROJECTS, FACILITIES, COSMETICS,
  clamp,
} from '../tonkatsuTeacherData.js';
import {
  METHOD_LEVEL_THRESHOLDS, normalizeState, tournamentTierName, isTierCleared, addLog, hasIngredients,
  spendIngredients, addInventory, formatNeeds,
} from './state.js';

function applyCosmeticEffect(ctx, effect = {}) {
  if (effect.type === 'goldMultFromOrders') {
    ctx.goldMultFromOrders *= Number(effect.value || 1);
  } else if (effect.type === 'deliveryGoldMult') {
    ctx.deliveryGoldMult *= Number(effect.value || 1);
  } else if (effect.type === 'deliveryMaterialChance') {
    ctx.deliveryMaterialChance = Math.max(ctx.deliveryMaterialChance, Number(effect.value || 0));
  } else if (effect.type === 'rareDropPct') {
    ctx.rareDropPct = Math.max(ctx.rareDropPct, Number(effect.value || 0));
  } else if (effect.type === 'recipeShardBonus') {
    ctx.recipeShardBonus = Math.max(ctx.recipeShardBonus, Number(effect.value || 0));
  } else if (effect.type === 'production_mult') {
    const tag = String(effect.tag || '');
    if (tag) ctx.productionMultByTag[tag] = Number(ctx.productionMultByTag[tag] || 1) * Number(effect.value || 1);
  } else if (effect.type === 'failPctAdd') {
    const reduction = Math.max(0, -Number(effect.value || 0));
    if (effect.methodId) {
      ctx.failReduceByMethod[effect.methodId] = Number(ctx.failReduceByMethod[effect.methodId] || 0) + reduction;
    } else {
      ctx.failReduce += reduction;
    }
  } else if (effect.type === 'tokenBonusChance') {
    const tag = String(effect.tag || '');
    const chance = clamp(Number(effect.chance || 0), 0, 1);
    if (tag && chance > 0) {
      const previous = Number(ctx.tokenBonusChanceByTag[tag] || 0);
      ctx.tokenBonusChanceByTag[tag] = 1 - (1 - previous) * (1 - chance);
    }
  } else if (effect.type === 'contestScoreMult') {
    ctx.contestScoreMult *= Number(effect.value || 1);
  }
}

export function buildFacilityContext(state) {
  const current = normalizeState(state);
  const ctx = {
    storageCap: 40,
    rareDropPct: 0,
    recipeShardBonus: 0,
    productionMultByTag: {},
    failReduce: 0,
    failReduceByMethod: {},
    tokenBonusChanceByTag: {},
    dailyOrders: 3,
    goldMultFromOrders: 1,
    deliveryUnlocked: false,
    deliveryGoldMult: 1,
    deliveryMaterialChance: 0,
    contestScoreMult: 1,
  };

  FACILITIES.forEach((facility) => {
    const level = Number(current.facilityLevels[facility.id] || 1);
    facility.levels.filter((item) => item.level <= level).forEach((item) => {
      if (item.storageCap) ctx.storageCap = Math.max(ctx.storageCap, item.storageCap);
      if (item.rareDropPct) ctx.rareDropPct = Math.max(ctx.rareDropPct, item.rareDropPct);
      if (item.recipeShardBonus) ctx.recipeShardBonus = Math.max(ctx.recipeShardBonus, item.recipeShardBonus);
      if (item.productionMult && facility.effect) {
        ctx.productionMultByTag[facility.effect] = Number(ctx.productionMultByTag[facility.effect] || 1) * item.productionMult;
      }
      if (item.failReduce) ctx.failReduce += item.failReduce;
      if (item.bonusChance && facility.effect) {
        const previous = Number(ctx.tokenBonusChanceByTag[facility.effect] || 0);
        ctx.tokenBonusChanceByTag[facility.effect] = 1 - (1 - previous) * (1 - item.bonusChance);
      }
      if (item.dailyOrders) ctx.dailyOrders = Math.max(ctx.dailyOrders, item.dailyOrders);
      if (item.goldMult) ctx.goldMultFromOrders *= item.goldMult;
      if (item.deliveryUnlocked) ctx.deliveryUnlocked = true;
      if (item.deliveryGoldMult) ctx.deliveryGoldMult *= item.deliveryGoldMult;
      if (item.deliveryMaterialChance) ctx.deliveryMaterialChance = Math.max(ctx.deliveryMaterialChance, item.deliveryMaterialChance);
      if (item.contestMult) ctx.contestScoreMult *= item.contestMult;
    });
  });

  Object.values(current.equippedCosmetics || {}).forEach((cosmeticId) => {
    const cosmetic = COSMETICS.find((item) => item.id === cosmeticId);
    if (!cosmetic) return;
    (cosmetic.effects || []).forEach((effect) => applyCosmeticEffect(ctx, effect));
  });

  ctx.dailyOrdersRemaining = Math.max(0, ctx.dailyOrders - current.dailyOrdersFulfilled);
  return ctx;
}

export function methodName(id) {
  return METHODS.find((method) => method.id === id)?.name || id;
}

export function methodLevelFromExperience(experience) {
  const value = Math.max(0, Math.floor(Number(experience || 0)));
  let level = 0;
  METHOD_LEVEL_THRESHOLDS.forEach((threshold, index) => {
    if (value >= threshold) level = index;
  });
  return Math.min(METHOD_LEVEL_THRESHOLDS.length - 1, level);
}

export function methodRows(state, recipeId = '') {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId);
  const selectedIds = new Set(recipe?.methods || []);
  return METHODS.map((method) => {
    const experience = Number(current.methodExperience?.[method.id] || 0);
    const level = methodLevelFromExperience(experience);
    const currentThreshold = METHOD_LEVEL_THRESHOLDS[level] || 0;
    const nextThreshold = METHOD_LEVEL_THRESHOLDS[level + 1] ?? currentThreshold;
    const progressPct = level >= METHOD_LEVEL_THRESHOLDS.length - 1
      ? 100
      : Math.round(((experience - currentThreshold) / Math.max(1, nextThreshold - currentThreshold)) * 100);
    return {
      ...method,
      experience,
      level,
      nextThreshold,
      progressPct: clamp(progressPct, 0, 100),
      selected: selectedIds.has(method.id),
      masteryText: level >= METHOD_LEVEL_THRESHOLDS.length - 1
        ? '최대 숙련'
        : `${experience}/${nextThreshold}회`,
    };
  });
}

export function recipeMethodProfile(state, recipeIdOrRecipe) {
  const current = normalizeState(state);
  const recipe = typeof recipeIdOrRecipe === 'string'
    ? RECIPES.find((item) => item.id === recipeIdOrRecipe)
    : recipeIdOrRecipe;
  const methods = (recipe?.methods || [])
    .map((id) => METHODS.find((method) => method.id === id))
    .filter(Boolean);
  const ctx = buildFacilityContext(current);
  const levels = methods.map((method) => methodLevelFromExperience(current.methodExperience?.[method.id]));
  const totalLevel = levels.reduce((sum, level) => sum + level, 0);
  const baseFailChance = methods.length
    ? Math.max(...methods.map((method) => Number(method.baseFailPct || 0)))
    : recipe?.category === 'main' ? 0.08 : 0.04;
  const methodFailReduce = methods.length
    ? methods.reduce((sum, method) => sum + Number(ctx.failReduceByMethod?.[method.id] || 0), 0) / methods.length
    : 0;
  const masteryFailReduce = totalLevel * 0.006;
  const failChance = clamp(baseFailChance - ctx.failReduce - methodFailReduce - masteryFailReduce, 0.01, 0.2);
  const productionMult = 1 + totalLevel * 0.03;
  return {
    methods,
    levels,
    totalLevel,
    failChance,
    failChancePct: Math.round(failChance * 1000) / 10,
    successPct: Math.round((1 - failChance) * 1000) / 10,
    productionMult,
    productionText: `x${productionMult.toFixed(2)}`,
  };
}

export function isRecipeUnlocked(state, recipeId) {
  const current = normalizeState(state);
  if (current.unlockedRecipeIds.includes(recipeId)) return true;
  const recipe = RECIPES.find((item) => item.id === recipeId);
  const unlock = recipe?.unlock;
  if (!unlock) return DEFAULT_UNLOCKED_RECIPES.includes(recipeId);
  if (unlock.type === 'facility') {
    return Number(current.facilityLevels?.[unlock.facilityId] || 1) >= Number(unlock.level || 1);
  }
  if (unlock.type === 'tournament') {
    return isTierCleared(current.clearedTournamentTiers, unlock.tier);
  }
  return false;
}

export function recipeRows(state) {
  const current = normalizeState(state);
  return RECIPES.map((recipe) => {
    const unlocked = isRecipeUnlocked(current, recipe.id);
    const research = RESEARCH_PROJECTS.find((project) => project.recipeId === recipe.id);
    const unlock = recipe.unlock || {};
    const facility = unlock.type === 'facility' ? FACILITIES.find((item) => item.id === unlock.facilityId) : null;
    const reason = unlocked
      ? ''
      : research
        ? `연구 필요: ${research.gold}G + 조각 ${research.recipeShards}`
        : unlock.type === 'facility'
          ? `${facility?.name || unlock.facilityId} Lv.${unlock.level || 1} 필요`
          : unlock.type === 'tournament'
            ? `${tournamentTierName(unlock.tier)} 대회 우승 필요`
            : '해금 필요';
    return { ...recipe, unlocked, reason };
  });
}

export function buyIngredientAction(state, ingredientId, qty = 1) {
  const current = normalizeState(state);
  const ctx = buildFacilityContext(current);
  const ingredient = INGREDIENTS.find((item) => item.id === ingredientId) || INGREDIENTS[0];
  const amount = Math.max(1, Number(qty || 1));
  const cost = ingredient.price * amount;
  if (inventoryCount(current) + amount > ctx.storageCap) return addLog(current, `${ingredient.name} 구매 실패. 냉장고 보관 한도 ${ctx.storageCap}칸을 초과합니다.`);
  if (current.gold < cost) return addLog(current, `${ingredient.name} 구매 실패. 골드가 부족합니다.`);
  return addLog({
    ...current,
    gold: current.gold - cost,
    inventory: addInventory(current.inventory, ingredient.id, amount),
    counters: { ...current.counters, purchases: Number(current.counters.purchases || 0) + amount },
  }, `${ingredient.name} ${amount}개를 구매했습니다. -${cost}G`);
}

export function craftRecipeAction(state, recipeId, options = {}) {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  if (!isRecipeUnlocked(current, recipe.id)) return addLog(current, `${recipe.name} 제작 실패. 아직 해금되지 않은 레시피입니다.`);
  if (current.gold < recipe.craftCost) return addLog(current, `${recipe.name} 제작 실패. 제작비가 부족합니다.`);
  if (!hasIngredients(current.inventory, recipe.needs)) {
    return addLog(current, `${recipe.name} 제작 실패. 필요 재료: ${formatNeeds(recipe.needs)}.`);
  }
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const ctx = buildFacilityContext(current);
  const methodProfile = recipeMethodProfile(current, recipe);
  const matchingMult = recipe.tags.reduce((mult, tag) => mult * Number(ctx.productionMultByTag[tag] || 1), 1);
  const bonusChance = recipe.tags.reduce((chance, tag) => Math.max(chance, Number(ctx.tokenBonusChanceByTag[tag] || 0)), 0);
  const failed = rng() < methodProfile.failChance;
  const methodExperience = { ...current.methodExperience };
  const masteryRaised = [];
  (recipe.methods || []).forEach((methodId) => {
    const beforeExperience = Number(methodExperience[methodId] || 0);
    const beforeLevel = methodLevelFromExperience(beforeExperience);
    const afterExperience = beforeExperience + 1;
    const afterLevel = methodLevelFromExperience(afterExperience);
    methodExperience[methodId] = afterExperience;
    if (afterLevel > beforeLevel) {
      masteryRaised.push({ id: methodId, name: methodName(methodId), level: afterLevel });
    }
  });
  const serial = Number(current.counters.crafted || 0) + 1;
  const primaryMethodId = recipe.methods?.[0] || '';
  let next = {
    ...current,
    gold: current.gold - recipe.craftCost,
    inventory: spendIngredients(current.inventory, recipe.needs),
    methodExperience,
    counters: {
      ...current.counters,
      crafted: serial,
      craftFailures: Number(current.counters.craftFailures || 0) + (failed ? 1 : 0),
      methodLevelUps: Number(current.counters.methodLevelUps || 0) + masteryRaised.length,
    },
  };
  if (failed) {
    next = {
      ...next,
      lastCraft: {
        serial,
        recipeId: recipe.id,
        success: false,
        produced: 0,
        primaryMethodId,
        methodIds: [...(recipe.methods || [])],
        masteryRaised,
        failChancePct: methodProfile.failChancePct,
      },
    };
    const masteryText = masteryRaised.length
      ? ` ${masteryRaised.map((row) => `${row.name} Lv.${row.level}`).join(', ')} 숙련 상승.`
      : '';
    return addLog(next, `${recipe.name} 제작이 흔들렸습니다. 성공률 ${methodProfile.successPct}%. 재료와 제작비를 소모했습니다.${masteryText}`);
  }
  const rawYield = Math.max(1, Number(recipe.yieldTokens || 1) * matchingMult * methodProfile.productionMult);
  const guaranteedYield = Math.max(1, Math.floor(rawYield));
  const fractionalBonus = clamp(rawYield - guaranteedYield, 0, 1);
  const combinedBonusChance = 1 - (1 - bonusChance) * (1 - fractionalBonus);
  const produced = guaranteedYield + (rng() < combinedBonusChance ? 1 : 0);
  next = {
    ...next,
    mealTokens: {
      ...next.mealTokens,
      [recipe.id]: Number(next.mealTokens[recipe.id] || 0) + produced,
    },
    lastCraft: {
      serial,
      recipeId: recipe.id,
      success: true,
      produced,
      primaryMethodId,
      methodIds: [...(recipe.methods || [])],
      masteryRaised,
      failChancePct: methodProfile.failChancePct,
    },
  };
  const methodText = (recipe.methods || []).map((methodId) => methodName(methodId)).join(' → ');
  const masteryText = masteryRaised.length
    ? ` ${masteryRaised.map((row) => `${row.name} Lv.${row.level}`).join(', ')} 숙련 상승.`
    : '';
  return addLog(next, `${recipe.name} ${produced}개를 준비했습니다. ${methodText || '기본 조리'} · 생산 보정 x${(matchingMult * methodProfile.productionMult).toFixed(2)}.${masteryText}`);
}

export function sellRecipeAction(state, recipeId, qty = 1) {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  const amount = Math.max(1, Number(qty || 1));
  const have = Number(current.mealTokens[recipe.id] || 0);
  if (have < amount) return addLog(current, `${recipe.name} 판매 실패. 준비된 메뉴가 부족합니다.`);
  const ctx = buildFacilityContext(current);
  const isDelivery = current.businessMode === 'delivery' && ctx.deliveryUnlocked;
  const demand = 1 + Math.min(0.3, Number(current.reputation || 0) / 1000);
  const revenue = Math.round(recipe.sellPrice * amount * demand * (isDelivery ? ctx.deliveryGoldMult : 1));
  const repGain = Math.max(1, Math.round((recipe.power / 8) * amount));
  let inventory = current.inventory;
  if (isDelivery && Math.random() < ctx.deliveryMaterialChance) {
    const pool = INGREDIENTS.filter((item) => item.rarity <= 2);
    const pick = pool[Math.floor(Math.random() * pool.length)] || INGREDIENTS[0];
    inventory = addInventory(inventory, pick.id, 1);
  }
  return addLog({
    ...current,
    gold: current.gold + revenue,
    reputation: current.reputation + repGain,
    inventory,
    mealTokens: { ...current.mealTokens, [recipe.id]: have - amount },
    counters: { ...current.counters, sold: Number(current.counters.sold || 0) + amount },
  }, `${recipe.name} ${amount}개를 ${isDelivery ? '배달' : '판매'}했습니다. +${revenue}G, 평판 +${repGain}`);
}

export function inventoryCount(state) {
  return Object.values(state.inventory).reduce((sum, qty) => sum + Number(qty || 0), 0);
}
