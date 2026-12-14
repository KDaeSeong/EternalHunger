import { ZONES, ITEMS, RECIPES, clamp } from '../primitiveArchiveData.js';
import { itemName, subjectParticle, objectParticle } from '../primitiveArchiveText.js';
import { researchSystemStatus } from '../primitiveArchiveResearch.js';
import { GAMEPLAY_PERK_CODES } from '../../../../../utils/gameplayPerks.js';
import { recordFounderDeed } from '../primitiveArchiveFounders.js';
import { ancestralCareBonus, consumeAncestralFavor } from '../primitiveArchiveAncestralFaith.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import {
  SHOP_PERK_USE_LIMITS, CAREFUL_GATHER_BASIC_RESOURCES, shopPerkHas, spendShopPerkUse, normalizeState,
  addLog, addDialogueLog, spendResources, addItems, hasResources, withNormalizedAcademicSelections,
  hasTechPassive, getActor, livingActorForAction, updateActor,
} from './state.js';
import { formatRequires, formatGains } from './projects.js';
import {
  bookCampStaminaReduction, applyResearchBreakthroughs, recordResearchEvent, autoResearchForTurn,
  autoCivicsForTurn,
} from './advancement.js';
import {
  actionChance, staminaCostWithEquipment, campFireActive, DRILL_MAX_CHARGES, DRILL_CHANCE_BONUS,
  drillCharges,
} from './actionRules.js';
import {
  foodNutritionValue, foodHealValue, restHealValue, mealRecoveryFields, individualFoodWarmth,
} from './food.js';
import { afterAction, advanceDay } from './day.js';
import {
  updateActorAfterActionDamage, huntFailureDamage, applyExplorationEvent, resolveActionRegion,
  actionChanceForRegion, discoverRegionAfterAction, rollZoneGains, consumePatrolCharge,
  consumeDrillCharge, consumeRoadCharge,
} from './regions.js';
import { recipeUnlockInfo, hasTechCampUnlock, campActionRows } from './camp.js';

export const ROAD_MAX_CHARGES = 4;
export const ROAD_STAMINA_REDUCTION = 4;

export function roadCharges(state) {
  return Math.min(ROAD_MAX_CHARGES, Math.max(0, Number(state.exploration?.roadCharges || 0)));
}

export function fieldActionStaminaCost(state, actorId, action, baseCost) {
  const equippedCost = staminaCostWithEquipment(state, actorId, action, baseCost);
  return roadCharges(state) > 0 ? Math.max(1, equippedCost - ROAD_STAMINA_REDUCTION) : equippedCost;
}

export function safeGatherActionRows(state, actorId) {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  const actor = current.party.find((member) => member.id === actorId);
  const reason = current.ended
    ? '종료된 런에서는 안전 채집을 할 수 없습니다.'
    : !actor
      ? '현재 파티의 대원을 선택해야 합니다.'
      : Number(actor.hp || 0) <= 0
        ? '살아 있는 대원을 선택해야 합니다.'
        : Number(current.ap || 0) <= 0
          ? '안전 채집에 사용할 AP가 부족합니다.'
          : '';
  return [
    { id: 'berry', label: '안전 채집 · 베리', action: 'safe-gather', outcome: '베리 +2', costText: 'AP 1 · ST 6 · 허기 +1' },
    { id: 'wood', label: '안전 채집 · 나무', action: 'safe-gather', outcome: '나무 +1', costText: 'AP 1 · ST 6 · 허기 +1' },
  ].map((row) => ({ ...row, enabled: !reason, reason }));
}

export function runSafeGatherAction(state, actorId, resourceId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended) return state;
  const current = normalizeState(state);
  const actor = current.party.find((member) => member.id === actorId);
  if (current.ended) return addLog(current, '종료된 런에서는 안전 채집을 할 수 없습니다.');
  if (!actor) return addLog(current, '현재 파티의 대원을 선택해야 합니다.');
  if (Number(actor.hp || 0) <= 0) return addLog(current, '살아 있는 대원을 선택해야 합니다.');
  if (Number(current.ap || 0) <= 0) return addLog(current, '안전 채집에 사용할 AP가 부족합니다.');
  if (!['berry', 'wood'].includes(resourceId)) return addLog(current, '안전 채집은 베리 또는 나무만 선택할 수 있습니다.');

  const gains = { [resourceId]: resourceId === 'berry' ? 2 : 1 };
  const next = {
    ...current,
    inventory: addItems(current.inventory, Object.entries(gains)),
  };
  return afterAction(
    recordFounderDeed(addLog(next, `${actor.name}의 안전 채집. ${formatGains(Object.entries(gains))}.`), { actorId, kind: 'gather', success: true, target: resourceId, gains: Object.entries(gains) }),
    actorId,
    6,
    1,
    options,
  );
}

export function runGatherAction(state, actorId, regionId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 채집할 수 있습니다.');
  }
  const rng = options.rng || Math.random;
  const current = normalizeState(state);
  const region = resolveActionRegion(current, regionId, rng);
  const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
  const actor = getActor(current, actorId);
  const chance = actionChanceForRegion(current, actorId, 'gather', region);
  const ok = rng() < chance;
  const roadApplied = roadCharges(current) > 0;
  let next = consumeAncestralFavor(current, 'gather', { attempted: true });
  if (ok) {
    let gains = rollZoneGains(current, zone.gather, rng, { action: 'gather', zoneId: zone.id, regionId: region.id, region });
    const carefulGatherAvailable = shopPerkHas(current, GAMEPLAY_PERK_CODES.CAREFUL_GATHER)
      && Number(current.shopPerks?.uses?.carefulGather || 0) < SHOP_PERK_USE_LIMITS.carefulGather;
    const bonusIndex = carefulGatherAvailable
      ? gains.findIndex(([itemId]) => CAREFUL_GATHER_BASIC_RESOURCES.has(itemId))
      : -1;
    if (bonusIndex >= 0) {
      gains = gains.map((entry, index) => (index === bonusIndex ? [entry[0], entry[1] + 1] : entry));
      next = spendShopPerkUse(next, 'carefulGather');
    }
    next = {
      ...next,
      inventory: addItems(next.inventory, gains),
      counters: { ...next.counters, gather: Number(next.counters.gather || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'gather', success: true, target: region.id, gains });
    const bonusText = bonusIndex >= 0 ? ` 꼼꼼한 채집: ${itemName(gains[bonusIndex][0])} +1 포함.` : '';
    next = addLog(next, `${actor.name}의 채집 성공. ${region.name}에서 ${formatGains(gains)}.${bonusText}`);
  } else {
    next = addLog(next, `${actor.name}의 채집 실패. ${region.name}의 날씨와 지형이 좋지 않았습니다.`);
  }
  if (roadApplied) next = addLog(next, `${actor.name}의 채집 이동에 정비된 도로 효과를 적용했습니다. ST ${ROAD_STAMINA_REDUCTION} 절약 · 남은 도로 ${roadCharges(current) - 1}/${ROAD_MAX_CHARGES}.`);
  next = addDialogueLog(next, actorId, 'gather', ok ? 'success' : 'fail', rng);
  next = applyExplorationEvent(next, { actorId, action: 'gather', zoneId: zone.id, ok, rng });
  next = discoverRegionAfterAction(next, region, ok, rng);
  next = consumePatrolCharge(next);
  next = consumeRoadCharge(next);
  return afterAction(recordResearchEvent(next, { kind: 'action', action: 'gather', ok }), actorId, fieldActionStaminaCost(current, actorId, 'gather', 15), 3, options);
}

export function runHuntAction(state, actorId, regionId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 사냥할 수 있습니다.');
  }
  const rng = options.rng || Math.random;
  const current = normalizeState(state);
  const region = resolveActionRegion(current, regionId, rng);
  const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
  const actor = getActor(current, actorId);
  const chance = actionChanceForRegion(current, actorId, 'hunt', region);
  const ok = rng() < chance;
  const roadApplied = roadCharges(current) > 0;
  const drillApplied = drillCharges(current) > 0;
  let next = consumeAncestralFavor(current, 'hunt', { attempted: true });
  if (ok) {
    const gains = rollZoneGains(current, zone.hunt, rng, { action: 'hunt', zoneId: zone.id, regionId: region.id, region });
    next = {
      ...next,
      inventory: addItems(next.inventory, gains),
      counters: { ...next.counters, hunt: Number(next.counters.hunt || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'hunt', success: true, target: region.id, gains });
    next = addLog(next, `${actor.name}의 사냥 성공. ${region.name}에서 ${formatGains(gains)}.`);
  } else {
    const target = getActor(next, actorId);
    const damage = huntFailureDamage(next);
    next = updateActorAfterActionDamage(next, actorId,
      { hp: clamp(Number(target.hp || 0) - damage, 0, 100) }, damage, '사냥 반격');
    next = addLog(next, `${actor.name}의 사냥 실패. ${region.name}에서 반격으로 HP -${damage}.`);
  }
  if (roadApplied) next = addLog(next, `${actor.name}의 사냥 이동에 정비된 도로 효과를 적용했습니다. ST ${ROAD_STAMINA_REDUCTION} 절약 · 남은 도로 ${roadCharges(current) - 1}/${ROAD_MAX_CHARGES}.`);
  if (drillApplied) next = addLog(next, `${actor.name}의 사냥에 훈련 태세를 적용했습니다. 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p · 남은 훈련 ${drillCharges(current) - 1}/${DRILL_MAX_CHARGES}.`);
  next = addDialogueLog(next, actorId, 'hunt', ok ? 'success' : 'fail', rng);
  next = applyExplorationEvent(next, { actorId, action: 'hunt', zoneId: zone.id, ok, rng });
  next = discoverRegionAfterAction(next, region, ok, rng);
  next = consumePatrolCharge(next);
  next = consumeRoadCharge(next);
  if (drillApplied) next = consumeDrillCharge(next);
  return afterAction(recordResearchEvent(next, { kind: 'action', action: 'hunt', ok }), actorId, fieldActionStaminaCost(current, actorId, 'hunt', 24), 5, options);
}

export function runCraftAction(state, actorId, recipeId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 제작할 수 있습니다.');
  }
  const recipe = RECIPES.find((row) => row.id === recipeId) || RECIPES[0];
  const actor = getActor(state, actorId);
  const unlock = recipeUnlockInfo(state, recipe.id);
  if (!unlock.unlocked) return addLog(state, unlock.lockedReason);
  if (!hasResources(state.inventory, recipe.requires)) {
    return addLog(state, `${recipe.name} 제작 재료가 부족합니다. 필요: ${formatRequires(recipe.requires)}.`);
  }
  const chance = actionChance(state, actorId, 'craft', recipe.baseChance - 0.18);
  const ok = (options.rng || Math.random)() < chance;
  let next = consumeAncestralFavor({ ...state, inventory: spendResources(state.inventory, recipe.requires) }, 'craft', { attempted: true });
  if (ok) {
    next = {
      ...next,
      inventory: addItems(next.inventory, Object.entries(recipe.reward)),
      counters: { ...next.counters, craft: Number(next.counters.craft || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'craft', success: true, target: recipe.id, gains: Object.entries(recipe.reward) });
    next = addLog(next, `${actor.name}의 제작 성공. ${objectParticle(recipe.name)} 만들었습니다.`);
    next = recordResearchEvent(next, { kind: 'recipe', recipeId: recipe.id, ok: true });
  } else {
    next = addLog(next, `${actor.name}의 제작 실패. 일부 재료를 잃었습니다.`);
  }
  next = addDialogueLog(next, actorId, 'craft', ok ? 'success' : 'fail', options.rng || Math.random);
  next = applyExplorationEvent(next, { actorId, action: 'craft', ok, recipe, rng: options.rng || Math.random });
  return afterAction(recordResearchEvent(next, { kind: 'action', action: 'craft', ok }), actorId, staminaCostWithEquipment(state, actorId, 'craft', 20), 4, options);
}

export function runEatAction(state, actorId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.lineage?.mode === 'hybrid' && (!state.party.some(member => member.id === actorId && Number(member.hp || 0) > 0))) {
    return addLog(state, '현재 활동 중인 생존 대원만 식사할 수 있습니다.');
  }
  const actor = getActor(state, actorId);
  const foodId = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish', 'meat', 'grain', 'milk', 'berry', 'herb_tonic']
    .find((id) => ITEMS[id]?.type === 'food' && Number(state.inventory[id] || 0) > 0) || '';
  if (!foodId) return addLog(state, '먹을 음식이 없습니다. 채집이나 사냥으로 식량을 확보하세요.');
  const nutrition = foodNutritionValue(state, foodId);
  const heal = foodHealValue(state, foodId);
  const warmth = individualFoodWarmth(foodId);
  const target = getActor(state, actorId);
  let next = {
    ...state,
    inventory: spendResources(state.inventory, { [foodId]: 1 }),
    counters: { ...state.counters, meals: Number(state.counters.meals || 0) + 1 },
  };
  next = updateActor(next, actorId, mealRecoveryFields(target, { nutrition, heal, warmth }));
  next = addLog(next, `${subjectParticle(actor.name)} ${objectParticle(itemName(foodId))} 먹었습니다. 허기 -${nutrition}, HP +${heal}${warmth ? `, 체온 +${warmth.toFixed(1)}` : ''}.`);
  next = addDialogueLog(next, actorId, 'eat', 'success', options.rng || Math.random);
  return afterAction(next, actorId, staminaCostWithEquipment(state, actorId, 'eat', 6), 0, options);
}

export function restRecoveryFields(state, member) {
  const heal = restHealValue(state);
  const warmth = campFireActive(state) ? 0.75 : 0.25;
  return {
    stamina: clamp(Number(member.stamina || 0) + 42 + Number(state.camp.shelterLevel || 0) * 8, 0, 100),
    hp: clamp(Number(member.hp || 0) + heal, 0, 100),
    bodyTemp: clamp(Number(member.bodyTemp ?? 37) + warmth, 25, 39),
  };
}

export function runRestAction(state, actorId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.lineage?.mode === 'hybrid' && (!state.party.some(member => member.id === actorId && Number(member.hp || 0) > 0))) {
    return addLog(state, '현재 활동 중인 생존 대원만 휴식할 수 있습니다.');
  }
  const actor = getActor(state, actorId);
  let next = updateActor(state, actorId, restRecoveryFields(state, actor));
  const careBonus = !state.ended && Number(state.ap || 0) > 0
    ? ancestralCareBonus(state, Number(actor.hp || 0), Math.max(0, Number(getActor(next, actorId).hp) - Number(actor.hp))) : 0;
  if (careBonus > 0) {
    next = consumeAncestralFavor(updateActor(next, actorId, { hp: Math.min(100, Number(getActor(next, actorId).hp) + careBonus) }), 'care', { attempted: true });
    next = addLog(next, `선조의 돌봄 전승: ${actor.name} HP +${careBonus}.`);
  }
  next = addLog(next, `${subjectParticle(actor.name)} 휴식했습니다. 스태미나와 HP를 회복하고 체온을 안정시켰습니다.`);
  next = addDialogueLog(next, actorId, 'rest', 'success', options.rng || Math.random);
  next.ap = Math.max(0, Number(next.ap || 0) - 1);
  next = autoResearchForTurn(next);
  next = autoCivicsForTurn(next);
  if (next.ap <= 0 && !next.ended) next = advanceDay(next, options);
  return withNormalizedAcademicSelections(next);
}

export function runCampAction(state, actorId, kind, options = {}) {
  if (isAnnualMode(state) && (state.ended || Number(state.ap || 0) <= 0
    || !['shelter', 'workbench', 'archive', 'scribe', 'library'].includes(kind) || !livingActorForAction(state, actorId))) return state;
  const actor = getActor(state, actorId);
  const baseAction = campActionRows(state).find((action) => action.id === kind);
  if (baseAction && !baseAction.enabled) {
    return addLog(state, `${baseAction.label}: ${baseAction.reason}`);
  }
  const researchWasUnlocked = researchSystemStatus(state).unlocked;
  let next = state;
  if (kind === 'fuel') {
    if (!hasResources(next.inventory, { wood: 1 })) return addLog(next, '연료로 넣을 나무가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 1 }), camp: { ...next.camp, fuel: Number(next.camp.fuel || 0) + 2 } };
    next = addLog(next, `${subjectParticle(actor.name)} 모닥불 연료를 보충했습니다. 연료 +2.`);
  }
  if (kind === 'fire') {
    if (!hasResources(next.inventory, { wood: 2, stone: 2 })) return addLog(next, '모닥불 업그레이드 재료가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 2, stone: 2 }), camp: { ...next.camp, fireLevel: clamp(Number(next.camp.fireLevel || 0) + 1, 0, 3) } };
    next = addLog(next, `${subjectParticle(actor.name)} 모닥불을 업그레이드했습니다. Lv.${next.camp.fireLevel}.`);
  }
  if (kind === 'shelter') {
    if (!hasResources(next.inventory, { wood: 3, fiber: 2, hide: 1 })) return addLog(next, '대피소 재료가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 3, fiber: 2, hide: 1 }), camp: { ...next.camp, shelterLevel: clamp(Number(next.camp.shelterLevel || 0) + 1, 0, 3) } };
    next = addLog(next, `${subjectParticle(actor.name)} 대피소를 보강했습니다. Lv.${next.camp.shelterLevel}.`);
  }
  if (kind === 'workbench') {
    if (!hasResources(next.inventory, { wood: 4, stone: 2 })) return addLog(next, '작업대 재료가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 4, stone: 2 }), camp: { ...next.camp, workbenchLevel: clamp(Number(next.camp.workbenchLevel || 0) + 1, 0, 2) } };
    next = addLog(next, `${subjectParticle(actor.name)} 작업대를 만들었습니다. Lv.${next.camp.workbenchLevel}.`);
  }
  if (kind === 'archive') {
    if (!hasTechCampUnlock(next, 'archive_room')) return addLog(next, '기록실은 기록 보관 연구를 완료한 뒤 지을 수 있습니다.');
    if (Number(next.camp.archiveRoomLevel || 0) >= 1) return addLog(next, '기록실은 이미 완성되어 있습니다.');
    if (!hasResources(next.inventory, { wood: 5, stone: 3, fiber: 3, hide: 1 })) return addLog(next, '기록실 재료가 부족합니다.');
    next = {
      ...next,
      inventory: spendResources(next.inventory, { wood: 5, stone: 3, fiber: 3, hide: 1 }),
      camp: { ...next.camp, archiveRoomLevel: 1 },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 기록실을 세웠습니다. 로그 저장량과 일일 연구가 증가합니다.`);
  }
  if (kind === 'scribe') {
    if (!hasTechCampUnlock(next, 'scribe_desk')) return addLog(next, '필사대는 문자 연구를 완료한 뒤 만들 수 있습니다.');
    if (Number(next.camp.scribeDeskLevel || 0) >= 1) return addLog(next, '필사대는 이미 완성되어 있습니다.');
    if (!hasResources(next.inventory, { wood: 2, stone: 2, clay: 2, fiber: 2 })) return addLog(next, '필사대 재료가 부족합니다.');
    next = {
      ...next,
      inventory: spendResources(next.inventory, { wood: 2, stone: 2, clay: 2, fiber: 2 }),
      camp: { ...next.camp, scribeDeskLevel: 1 },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 필사대를 만들었습니다. 연구 행동과 일일 연구가 강화됩니다.`);
  }
  if (kind === 'library') {
    if (!hasTechCampUnlock(next, 'library_shelf')) return addLog(next, '서가는 서가 정리 연구를 완료한 뒤 세울 수 있습니다.');
    if (Number(next.camp.libraryShelfLevel || 0) >= 1) return addLog(next, '서가는 이미 완성되어 있습니다.');
    if (!hasResources(next.inventory, { wood: 4, fiber: 4, resin: 2, clay: 2 })) return addLog(next, '서가 재료가 부족합니다.');
    next = {
      ...next,
      inventory: spendResources(next.inventory, { wood: 4, fiber: 4, resin: 2, clay: 2 }),
      camp: { ...next.camp, libraryShelfLevel: 1 },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 서가를 세웠습니다. 책 보너스와 일일 연구가 강화됩니다.`);
  }
  if (kind === 'cook') {
    if (Number(next.camp.fireLevel || 0) <= 0 || Number(next.camp.fuel || 0) <= 0) return addLog(next, '고기를 구우려면 모닥불과 연료가 필요합니다.');
    if (!hasResources(next.inventory, { meat: 1 })) return addLog(next, '구울 고기가 없습니다.');
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, { meat: 1 }), [['cooked_meat', 1]]),
      camp: { ...next.camp, fuel: Math.max(0, Number(next.camp.fuel || 0) - 1) },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 고기를 구웠습니다. 구운 고기 +1.`);
  }
  if (!researchWasUnlocked && researchSystemStatus(next).unlocked) {
    next = addLog(next, '부족 발전 단계 달성: 모닥불, 대피소, 작업대가 갖춰져 연구 체계가 해금되었습니다.');
    next = applyResearchBreakthroughs(next);
  }
  if (baseAction && next.camp !== state.camp) next = recordFounderDeed(next, { actorId, kind: 'camp', success: true, target: kind });
  next = addDialogueLog(next, actorId, 'camp', 'success', options.rng || Math.random);
  if (!isAnnualMode(state)) next = applyExplorationEvent(next, { actorId, action: 'camp', ok: true, rng: options.rng || Math.random });
  next.counters = { ...next.counters, camp: Number(next.counters.camp || 0) + 1 };
  const campStaminaCost = Math.max(
    4,
    staminaCostWithEquipment(state, actorId, 'camp', 14)
      - bookCampStaminaReduction(next)
      - (hasTechPassive(next, 'CAMP_ACTION_STAMINA_DOWN') ? 3 : 0)
      - (hasTechPassive(next, 'MECHANICAL_ENGINEERING_UP') ? 2 : 0)
      - (hasTechPassive(next, 'EARLY_STEAM_ENGINE_PRODUCTION_UP') ? 2 : 0),
  );
  return afterAction(recordResearchEvent(next, { kind: 'camp', campKind: kind }), actorId, campStaminaCost, 2, options);
}
