import { ITEMS, RECIPES, clamp, seasonForDay } from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { researchSystemStatus } from '../primitiveArchiveResearch.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { normalizeState, hasResources, averageParty, getActor, updateActor, livingParty } from './state.js';
import { actorInsulation, buildEquipmentPool, equipmentScoreFor } from './equipment.js';
import { actionChance, campFireActive, actionBodyTempDelta, pickActorForAuto } from './actionRules.js';
import {
  FOOD_RECOVERY_IDS, foodNutritionValue, restHealValue, foodUnitCount, consumeRecoveryFood,
  mealRecoveryFields, individualFoodWarmth, recoveryFoodPlan, foodRecoveryTargets, foodAvailable,
} from './food.js';
import {
  nightBodyTemperature, nightSurvivalProjection, leastLivingInsulation, autoNightNeedsFire,
} from './night.js';
import {
  canSelectActionZone, regionRows, huntFailureDamage, revealedActionRegions, actionChanceForRegion,
  expectedZoneGains,
} from './regions.js';
import { recipeUnlockInfo, hasTechCampUnlock, campActionRows, campFacilityRows } from './camp.js';
import { restRecoveryFields } from './actions.js';
import {
  SPECIALIZED_ACTION_DEFS, resolveSpecializedActionRegion, specializedExpectedGains,
  specializedActionRows, utilityActionRows,
} from './communityActions.js';

export function pickAutoCareActor(state) {
  const candidates = livingParty(state);
  if (!candidates.length) return state.party[0]?.id || '';
  return candidates
    .map((member) => ({
      id: member.id,
      score: Number(member.hunger || 0) * 1.6
        + Math.max(0, 55 - Number(member.hp || 0)) * 1.25
        + Math.max(0, 45 - Number(member.stamina || 0))
        + Math.max(0, 35.2 - Number(member.bodyTemp ?? 37)) * 20,
    }))
    .sort((a, b) => b.score - a.score)[0].id;
}

function autoRecipeAllowed(state, recipe) {
  if (!recipe || !hasResources(state.inventory, recipe.requires)) return false;
  if (!recipeUnlockInfo(state, recipe.id).unlocked) return false;
  return true;
}

function autoRecipeNeeded(state, recipe, pool) {
  const living = livingParty(state);
  const mode = Number(state.weather?.cold || 0) >= 5 ? 'weather' : 'role';
  return Object.keys(recipe.reward || {}).some((itemId) => {
    const item = ITEMS[itemId];
    if (!item) return false;
    if (item.type === 'equip') {
      const recipients = living.filter((actor) => {
        const equippedId = state.equipment?.[actor.id]?.[item.slot];
        return !equippedId || equippedId === itemId
          || equipmentScoreFor(actor, itemId, mode, state.weather) > equipmentScoreFor(actor, equippedId, mode, state.weather);
      });
      return Number(pool[itemId] || 0) < recipients.length;
    }
    const target = item.type === 'book' ? (itemId === 'clay_tablet' ? 2 : 1)
      : item.type === 'food' ? living.length + 1 : Math.max(2, living.length);
    return Number(state.inventory[itemId] || 0) < target;
  });
}

export function pickAutoRecipe(state) {
  const priority = [
    'packed_ration',
    'jerky',
    'herb_tonic',
    'twine',
    'clay_tablet',
    'weather_totem',
    'bone_awl',
    'stone_axe',
    'bow',
    'obsidian_blade',
    'flint_knife',
    'bone_pick',
    'spear',
    'dino_scale_vest',
    'sling',
    'atlatl',
    'leather_strip',
    'hide_coat',
    'hide_pants',
    'shoes_leather',
    'hat_fur',
    'gloves',
    'earmuffs',
    'socks',
    'arm_warmers',
    'leggings',
    'pauldron',
    'fur_coat',
    'fur_pants',
    'fur_hat',
    'fur_boots',
    'fur_earmuffs',
    'fur_socks',
    'fur_gloves',
    'charm',
    'hunter_talisman',
    'crafter_amulet',
    'gatherer_charm',
    'book_craft_guide',
    'book_camp_manual',
  ];
  const pool = buildEquipmentPool(state);
  return priority
    .map((id) => RECIPES.find((recipe) => recipe.id === id))
    .find((recipe) => autoRecipeAllowed(state, recipe) && autoRecipeNeeded(state, recipe, pool)) || null;
}

export function autoWarmClothingPlan(state) {
  if (isAnnualMode(state)) return null;
  const current = normalizeState(state);
  const living = livingParty(current);
  const studyThreshold = Math.max(1, Math.floor(Number(current.apMax || 1) / 2));
  const season = seasonForDay(current.day);
  if (current.ended || !living.length || Number(current.ap || 0) <= studyThreshold
    || !researchSystemStatus(current).unlocked
    || (!['autumn', 'winter'].includes(season.id) && Number(current.weather?.cold || 0) < 5)
    || foodUnitCount(current) < living.length + 1
    || living.some((member) => Number(member.hp || 0) <= 45 || Number(member.hunger || 0) >= 46
      || Number(member.stamina || 0) <= 28 || Number(member.bodyTemp ?? 37) <= 34.4)) return null;

  // Shared camp heat must not indefinitely replace basic personal protection.
  // Keep this bounded to a modest first layer before ordinary archive work.
  const basicInsulation = 2;
  const unprotected = living.filter((member) => actorInsulation(current, member.id) < basicInsulation);
  if (!unprotected.length) return null;
  const warmthGain = (itemId, member) => {
    const item = ITEMS[itemId];
    const previous = ITEMS[current.equipment?.[member.id]?.[item?.slot]];
    return Math.min(basicInsulation - actorInsulation(current, member.id),
      Number(item?.insulation || 0) - Number(previous?.insulation || 0));
  };
  // Existing stock is fitted by automatic operation before any new craft.
  if (Object.entries(current.inventory).some(([itemId, qty]) => Number(qty || 0) > 0
    && ITEMS[itemId]?.type === 'equip' && unprotected.some((member) => warmthGain(itemId, member) > 0))) return null;

  const pool = buildEquipmentPool(current);
  const candidates = RECIPES.filter((recipe) => autoRecipeAllowed(current, recipe) && autoRecipeNeeded(current, recipe, pool))
    .flatMap((recipe) => Object.keys(recipe.reward || {}).filter((itemId) => ITEMS[itemId]?.type === 'equip'
      && Number(ITEMS[itemId].insulation || 0) > 0).map((itemId) => ({
      recipe, itemId,
      gain: Math.max(...unprotected.map((member) => warmthGain(itemId, member))),
      materialUnits: Object.values(recipe.requires).reduce((sum, qty) => sum + Number(qty || 0), 0),
    }))).filter((candidate) => candidate.gain > 0)
    .sort((a, b) => b.gain - a.gain || a.materialUnits - b.materialUnits);
  const choice = candidates[0];
  if (!choice) return null;
  return { kind: 'craft', id: choice.recipe.id, itemId: choice.itemId, label: choice.recipe.name, cost: { ...choice.recipe.requires },
    reason: `개인 보온 대비: ${choice.recipe.name} 제작 · ${unprotected.map((member) => member.name).join('·')}의 겨울 의복을 먼저 확보합니다.` };
}

export function autoArchiveDevelopmentPlan(state) {
  const current = normalizeState(state);
  if (current.ended || !livingParty(current).length) return null;
  const targets = ['book_craft_guide', 'book_camp_manual']
    .map((id) => RECIPES.find((recipe) => recipe.id === id))
    .filter((recipe) => Number(current.inventory[recipe.id] || 0) < 1 && recipeUnlockInfo(current, recipe.id).unlocked)
    .map((recipe) => ({ kind: 'craft', id: recipe.id, label: recipe.name, cost: recipe.requires }));
  targets.push(...campFacilityRows(current)
    .filter((facility) => facility.unlocked && !facility.maxed)
    .map((facility) => ({ kind: 'camp', id: facility.action, label: facility.name, cost: facility.cost })));
  const ready = targets.find((target) => hasResources(current.inventory, target.cost));
  if (ready) return { ...ready, reason: `아카이브 목표: ${ready.label} 완성` };

  const regions = regionRows(current).filter((region) => region.revealed && !region.safe);
  for (const target of targets) {
    const missing = Object.fromEntries(Object.entries(target.cost)
      .map(([itemId, qty]) => [itemId, Math.max(0, qty - Number(current.inventory[itemId] || 0))])
      .filter(([, qty]) => qty > 0));
    // Book goals currently need one crafted precursor (twine). Use the real
    // unlocked recipe; never manufacture an ingredient or bypass its cost.
    for (const itemId of Object.keys(missing)) {
      const precursor = RECIPES.find((recipe) => Number(recipe.reward?.[itemId] || 0) > 0
        && recipeUnlockInfo(current, recipe.id).unlocked);
      if (!precursor) continue;
      if (autoRecipeAllowed(current, precursor)) {
        return { kind: 'craft', id: precursor.id, label: precursor.name, cost: precursor.requires,
          reason: `아카이브 목표: ${target.label}에 필요한 ${precursor.name} 제작` };
      }
      delete missing[itemId];
      for (const [materialId, qty] of Object.entries(precursor.requires)) {
        missing[materialId] = Math.max(Number(missing[materialId] || 0), qty - Number(current.inventory[materialId] || 0));
      }
    }
    const sources = ['gather', 'hunt'].flatMap((action) => {
      const actorId = pickActorForAuto(current, action);
      return regions.map((region) => ({
        kind: action, actorId, regionId: region.id, danger: region.danger,
        score: expectedZoneGains(current, action, actorId, region.id)
          .reduce((sum, row) => sum + Math.min(row.expected, Math.max(0, Number(missing[row.itemId] || 0))), 0),
      }));
    }).filter((source) => source.score > 0).sort((a, b) => b.score - a.score || a.danger - b.danger);
    if (sources[0]) {
      const materialText = Object.entries(missing).filter(([, qty]) => qty > 0)
        .map(([itemId, qty]) => `${itemName(itemId)} ${qty}개`).join(' · ');
      return { ...sources[0], reason: `아카이브 목표: ${target.label} 재료 확보 (${materialText})` };
    }
  }
  return null;
}

export function autoNightHasHypothermiaRisk(state) {
  return livingParty(state).some((member) => nightBodyTemperature(state, member) < 34.5);
}

export function autoColdCampKind(state) {
  if (!campFireActive(state)) return '';
  const cold = Number(state.weather?.cold || 0);
  const warmth = Number(state.camp.fireLevel || 0) * 4
    + Number(state.camp.shelterLevel || 0) * 3 + leastLivingInsulation(state) * 2;
  if (cold <= warmth || (cold < 8 && livingParty(state).every((member) => Number(member.bodyTemp ?? 37) >= 35.2))) return '';
  const actions = campActionRows(state);
  return ['fire', 'shelter'].find((id) => actions.some((action) => action.id === id && action.enabled)) || '';
}

function autoCookingCampKind(state) {
  if (Number(state.camp.fireLevel || 0) <= 0 || !hasResources(state.inventory, { meat: 1 })) return '';
  const reserve = autoNightNeedsFire(state) ? 1 : 0;
  // Cooking must leave both an eating action and the fuel needed tonight.
  if (Number(state.camp.fuel || 0) > reserve && Number(state.ap || 0) >= 2) return 'cook';
  if (hasResources(state.inventory, { wood: 1 }) && Number(state.ap || 0) >= 3) return 'fuel';
  return '';
}

export function autoMealPlan(state, careActorId) {
  const hungry = foodRecoveryTargets(state).filter((member) => Number(member.hunger || 0) >= 46);
  // Casualties remain in the run record, but their hunger must not spend
  // living companions' food or action budget after everybody is fed.
  if (!foodAvailable(state) || !hungry.length) return null;
  const foodStock = foodUnitCount(state);
  const preparedFood = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish']
    .some((id) => Number(state.inventory[id] || 0) > 0);
  const scarceEmergency = livingParty(state).some((member) => Number(member.hunger || 0) >= 75)
    && foodStock < hungry.length;
  const cookingKind = preparedFood || scarceEmergency ? '' : autoCookingCampKind(state);
  if (cookingKind) return { kind: 'camp', campKind: cookingKind, actorId: pickActorForAuto(state, 'craft') };
  if (hungry.length >= 2 && foodStock >= 2) return { kind: 'ration_break', actorId: careActorId };
  return { kind: 'eat', actorId: hungry[0]?.id || careActorId };
}

function previewReadyAutoMeal(state, meal) {
  // Forecast only the meal that can actually be eaten next, not future food,
  // discoveries, research unlocks or a favorable procurement RNG result.
  if (!meal || meal.kind === 'camp') return null;
  let inventory = { ...state.inventory };
  const updates = {};
  const targets = meal.kind === 'ration_break'
    ? recoveryFoodPlan(state, meal.actorId)
    : [{ member: getActor(state, meal.actorId), foodId: '' }];
  for (const target of targets) {
    const member = target.member;
    const consumed = consumeRecoveryFood(inventory, state, target.foodId);
    if (!consumed) break;
    inventory = consumed.inventory;
    const warmth = meal.kind === 'eat' ? individualFoodWarmth(consumed.foodId) : consumed.warmth;
    updates[member.id] = { ...member, ...mealRecoveryFields(member, { ...consumed, warmth }) };
  }
  const next = { ...state, inventory, party: state.party.map((member) => updates[member.id] || member) };
  const actor = getActor(next, meal.actorId);
  return updateActor(next, meal.actorId, {
    bodyTemp: clamp(Number(actor.bodyTemp ?? 37) + actionBodyTempDelta(next, meal.actorId), 25, 39),
  });
}

function restsNeededBeforeNight(state, member, budget) {
  let rested = member;
  for (let count = 1; count <= budget; count += 1) {
    rested = { ...rested, ...restRecoveryFields(state, rested) };
    if (nightSurvivalProjection(state, rested).hp > 0) return count;
  }
  return 0;
}

export function autoNightRescuePlan(state, meal) {
  const budget = Math.max(0, Math.floor(Number(state.ap || 0)));
  const endangered = livingParty(state).map((member) => {
    const night = nightSurvivalProjection(state, member);
    return { member, night, rests: night.hp <= 0 ? restsNeededBeforeNight(state, member, budget) : 0 };
  }).filter((candidate) => candidate.night.hp <= 0);
  const candidates = endangered.filter((candidate) => candidate.rests > 0)
    .sort((a, b) => a.rests - b.rests || Number(a.member.hp || 0) - Number(b.member.hp || 0));
  if (!candidates.length) return null;
  const afterMeal = previewReadyAutoMeal(state, meal);
  if (afterMeal) {
    let restBudget = budget;
    let protectedWithoutMeal = 0;
    for (const candidate of candidates) {
      if (candidate.rests > restBudget) break;
      restBudget -= candidate.rests;
      protectedWithoutMeal += 1;
    }
    let mealBudget = budget - 1;
    let protectedAfterMeal = 0;
    const neededAfterMeal = [];
    for (const candidate of endangered) {
      const fed = getActor(afterMeal, candidate.member.id);
      if (nightSurvivalProjection(afterMeal, fed).hp > 0) {
        protectedAfterMeal += 1;
      } else {
        const needed = restsNeededBeforeNight(afterMeal, fed, mealBudget);
        if (needed > 0) neededAfterMeal.push(needed);
      }
    }
    // The party shares one AP budget. A meal cannot reserve the same last
    // rest for several injured companions and call all of them protected.
    for (const needed of neededAfterMeal.sort((a, b) => a - b)) {
      if (needed > mealBudget) break;
      mealBudget -= needed;
      protectedAfterMeal += 1;
    }
    if (protectedAfterMeal >= protectedWithoutMeal) return null;
  }
  // Execute just one ordinary paid rest, then re-evaluate; do not save a
  // plan, grant extra AP, or revive someone who cannot survive this night.
  const { member, night, rests } = candidates[0];
  return { actorId: member.id,
    reason: `밤 생존 위험: ${member.name} · 현재 HP ${Math.round(member.hp)} · 예상 밤 피해 ${night.damage} (허기 ${night.hungerDamage} · 추위 ${night.coldDamage} · 저체온 ${night.hypothermiaDamage}) · 남은 AP ${budget} · 필요한 휴식 ${rests}회. 실제 휴식을 먼저 합니다.` };
}

export function autoWorkbenchMorningPlan(state) {
  // Reserve at most the first action of a stocked, non-emergency day for the
  // facility that opens research and better food production. Otherwise a
  // refuel/cook/eat loop can spend every AP preparing just one raw-meat portion.
  // This is a normal paid action, not a new saved schedule or free facility.
  if (Number(state.ap || 0) < 3 || Number(state.ap || 0) !== Number(state.apMax || 0)
    || Number(state.camp.fireLevel || 0) < 1 || Number(state.camp.shelterLevel || 0) < 1
    || Number(state.camp.workbenchLevel || 0) > 0 || !foodAvailable(state)
    || researchSystemStatus(state).unlocked || autoNightHasHypothermiaRisk(state)) return null;
  const living = livingParty(state);
  if (!living.length || living.some((member) => Number(member.hunger || 0) >= 75
    || Number(member.hp || 0) <= 45 || Number(member.stamina || 0) <= 28
    || Number(member.bodyTemp ?? 37) <= 34.4)) return null;
  const workbench = campActionRows(state).find((row) => row.id === 'workbench');
  if (workbench.enabled) return { kind: 'camp', reason: '생존 기반: 작업대를 갖춰 연구와 다음 식량 생산을 준비합니다.' };
  const missing = Object.fromEntries(workbench.materialRows
    .filter((row) => !row.met).map((row) => [row.id, row.required - row.current]));
  const regions = canSelectActionZone(state) ? revealedActionRegions(state) : [null];
  const sources = living.flatMap((actor) => regions.map((region) => {
    const regionId = region?.id || '';
    return {
      actorId: actor.id, regionId, danger: Number(region?.danger || 0),
      hp: Number(actor.hp || 0), stamina: Number(actor.stamina || 0),
      score: expectedZoneGains(state, 'gather', actor.id, regionId)
        .reduce((sum, row) => sum + Math.min(row.expected, Math.max(0, Number(missing[row.itemId] || 0))), 0),
    };
  })).filter((source) => source.score > 0)
    .sort((a, b) => b.score - a.score || a.danger - b.danger || b.hp - a.hp || b.stamina - a.stamina);
  if (!sources.length) return null;
  const materials = Object.entries(missing).map(([itemId, qty]) => `${itemName(itemId)} ${qty}개`).join(' · ');
  return { ...sources[0], kind: 'gather', reason: `생존 기반: 작업대 재료 확보 (${materials}). 오늘 남은 행동은 식사와 생존에 사용합니다.` };
}

export function pickAutoCampKind(state) {
  if (Number(state.camp.fireLevel || 0) < 1 && hasResources(state.inventory, { wood: 2, stone: 2 })) return 'fire';
  if (Number(state.camp.shelterLevel || 0) < 1 && hasResources(state.inventory, { wood: 3, fiber: 2, hide: 1 })) return 'shelter';
  if (Number(state.camp.workbenchLevel || 0) < 1 && hasResources(state.inventory, { wood: 4, stone: 2 })) return 'workbench';
  if (Number(state.camp.fireLevel || 0) > 0 && Number(state.camp.fuel || 0) < 2 && hasResources(state.inventory, { wood: 1 })) return 'fuel';
  const cookingKind = autoCookingCampKind(state);
  if (cookingKind) return cookingKind;
  if (hasTechCampUnlock(state, 'archive_room') && Number(state.camp.archiveRoomLevel || 0) < 1 && hasResources(state.inventory, { wood: 5, stone: 3, fiber: 3, hide: 1 })) return 'archive';
  if (hasTechCampUnlock(state, 'scribe_desk') && Number(state.camp.scribeDeskLevel || 0) < 1 && hasResources(state.inventory, { wood: 2, stone: 2, clay: 2, fiber: 2 })) return 'scribe';
  if (hasTechCampUnlock(state, 'library_shelf') && Number(state.camp.libraryShelfLevel || 0) < 1 && hasResources(state.inventory, { wood: 4, fiber: 4, resin: 2, clay: 2 })) return 'library';
  if (Number(state.camp.fireLevel || 0) < 3 && hasResources(state.inventory, { wood: 2, stone: 2 })) return 'fire';
  if (Number(state.camp.shelterLevel || 0) < 3 && hasResources(state.inventory, { wood: 3, fiber: 2, hide: 1 })) return 'shelter';
  if (Number(state.camp.workbenchLevel || 0) < 2 && hasResources(state.inventory, { wood: 4, stone: 2 })) return 'workbench';
  return '';
}

export function pickAutoZone(state, action) {
  if (action === 'hunt') {
    if (Number(state.inventory.meat || 0) < 2) return 'plains';
    if (Number(state.inventory.tooth || 0) < 1 || Number(state.inventory.sinew || 0) < 1) return 'forest';
    return 'cave';
  }
  if (Number(state.inventory.wood || 0) < 5 || Number(state.inventory.fiber || 0) < 5) return 'forest';
  if (Number(state.inventory.stone || 0) < 5 || Number(state.inventory.clay || 0) < 2 || Number(state.inventory.herb || 0) < 2) return 'river';
  if (Number(state.inventory.flint || 0) < 2 || Number(state.inventory.obsidian_shard || 0) < 1) return 'cave';
  return 'plains';
}

export function pickAutoSpecializedAction(state, actionIds) {
  for (const actionId of actionIds) {
    const profile = SPECIALIZED_ACTION_DEFS.find((row) => row.id === actionId);
    if (!profile) continue;
    const actorId = pickActorForAuto(state, profile.skill);
    const row = specializedActionRows(state, actorId).find((candidate) => candidate.id === actionId);
    if (row?.available && row.chance >= 0.35) return { actionId, actorId };
  }
  return null;
}

export function pickAutoProductionAction(state) {
  const targets = [
    ['forge', 'metal_tools', 1],
    ['smelt', 'metal_ingot', 2],
    ['kiln', 'pottery', 2],
    ['weave', 'woven_cloth', 2],
    ['mill', 'milled_grain', 4],
  ];
  const actorId = pickActorForAuto(state, 'craft');
  const rows = utilityActionRows(state, actorId);
  for (const [actionId, itemId, target] of targets) {
    if (Number(state.inventory[itemId] || 0) >= target) continue;
    const row = rows.find((candidate) => candidate.id === actionId);
    if (row?.available) return { actionId, actorId };
  }
  return null;
}

export function autoActionSignature(state) {
  return [
    state.day,
    state.ap,
    state.log.length,
    averageParty(state, 'hp'),
    averageParty(state, 'hunger'),
    averageParty(state, 'stamina'),
    Object.entries(state.inventory).reduce((sum, [, qty]) => sum + Number(qty || 0), 0),
  ].join(':');
}

export function pickAutoFoodSupplyPlan(state) {
  const candidates = [];
  const revealed = revealedActionRegions(state);
  const regions = canSelectActionZone(state) ? revealed : [null];
  const counterattack = huntFailureDamage(state);
  const restHeal = restHealValue(state);
  const addCandidate = (actor, candidate, gains) => {
    const nutrition = gains.reduce((sum, row) => sum + (
      FOOD_RECOVERY_IDS.includes(row.itemId) ? row.expected * foodNutritionValue(state, row.itemId) : 0
    ), 0);
    if (nutrition <= 0) return;
    candidates.push({
      ...candidate,
      actorId: actor.id,
      nutrition,
      // A hunt also costs the future recovery actions needed to repair its
      // expected counterattack damage. Use the real resting heal amount.
      netNutrition: nutrition / (1 + candidate.expectedDamage / restHeal) - candidate.hungerAdd,
      hp: Number(actor.hp || 0),
      stamina: Number(actor.stamina || 0),
    });
  };
  for (const actor of livingParty(state)) {
    for (const region of regions) {
      const regionId = region?.id || '';
      for (const kind of ['gather', 'hunt']) {
        const locations = region ? [region] : revealed;
        const chance = locations.length
          ? locations.reduce((sum, location) => sum + actionChanceForRegion(state, actor.id, kind, location), 0) / locations.length
          : actionChance(state, actor.id, kind, kind === 'hunt' ? 0.42 : 0.5);
        // A healthy companion can hunt for injured peers. Do not mistake the
        // party average for this hunter's HP or send a recovering survivor
        // into a counterattack they cannot safely absorb.
        if (kind === 'hunt' && (Number(actor.hp || 0) <= Math.max(45, counterattack) || chance < 0.46)) continue;
        addCandidate(actor, {
          kind, regionId, label: kind === 'hunt' ? '사냥' : '채집',
          context: region?.name || '지도 해금 전 발견 지역 무작위',
          hungerAdd: kind === 'hunt' ? 5 : 3,
          expectedDamage: kind === 'hunt' ? (1 - chance) * counterattack : 0,
        }, expectedZoneGains(state, kind, actor.id, regionId));
      }
    }
    // Specialized gathering can also yield real berries. Compare all
    // unlocked food work, rather than letting list order choose the diet.
    for (const row of specializedActionRows(state, actor.id)) {
      if (!['farm', 'fish', 'herd', 'trap', 'herbal'].includes(row.id) || !row.available) continue;
      const region = resolveSpecializedActionRegion(state, row, '');
      addCandidate(actor, {
        kind: 'specialized', actionId: row.id, label: row.label, context: row.context,
        hungerAdd: row.hungerAdd, expectedDamage: 0,
      }, specializedExpectedGains(state, row, row.chance, region));
    }
  }
  return candidates.sort((a, b) => b.netNutrition - a.netNutrition
    || a.expectedDamage - b.expectedDamage || b.hp - a.hp || b.stamina - a.stamina)[0] || null;
}
