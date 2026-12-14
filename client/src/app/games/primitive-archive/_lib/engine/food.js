import { ITEMS, clamp } from '../primitiveArchiveData.js';
import { hasTechPassive, passiveStackCount, livingParty } from './state.js';
import { hasCompletedProject } from './projects.js';
import { bestLivingActorFor, actionBodyTempDelta } from './actionRules.js';

export const FOOD_RECOVERY_IDS = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish', 'meat', 'grain', 'milk', 'berry'];

export function foodNutritionValue(state, foodId) {
  const food = ITEMS[foodId] || {};
  const cooked = ['packed_ration', 'cooked_meat', 'jerky'].includes(foodId);
  return Number(food.nutrition || 0)
    + (foodId === 'packed_ration' && hasTechPassive(state, 'STORAGE_RATIONS_UP') ? 6 : 0)
    + (cooked && hasTechPassive(state, 'COOKING_RECOVERY_UP') ? 4 : 0)
    + (cooked && hasTechPassive(state, 'COOKING_RECOVERY_UP_2') ? 4 : 0)
    + (hasCompletedProject(state, 'drying-rack') ? 2 : 0);
}

export function medicineResearchHealBonus(state) {
  return (hasTechPassive(state, 'MYSTIC_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'HERBAL_MEDICINE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'MEDIEVAL_MEDICINE_UP') ? 6 : 0)
    + (hasTechPassive(state, 'ANATOMY_RECOVERY_UP') ? 3 : 0)
    + (hasTechPassive(state, 'PHARMACOPOEIA_RECOVERY_UP') ? 6 : 0)
    + (hasTechPassive(state, 'PUBLIC_HEALTH_RECOVERY_UP') ? 5 : 0);
}

export function foodHealValue(state, foodId) {
  return Number(ITEMS[foodId]?.heal || 0)
    + (foodId === 'herb_tonic' ? medicineResearchHealBonus(state) : 0);
}

export function restHealValue(state) {
  return 4
    + (hasTechPassive(state, 'REST_HEAL_UP') ? 4 : 0)
    + (hasTechPassive(state, 'REST_HEAL_UP_2') ? 4 : 0)
    + (hasTechPassive(state, 'REST_HEAL_UP_3') ? 5 : 0)
    + (hasTechPassive(state, 'CLASSICAL_MEDICINE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'CIVIC_RITUAL_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'SURGICAL_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'HERBAL_MEDICINE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'MONASTIC_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'SACRED_MUSIC_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'MEDIEVAL_MEDICINE_UP') ? 7 : 0)
    + (hasTechPassive(state, 'CODIFIED_THEOLOGY_RECOVERY_UP') ? 6 : 0)
    + (hasTechPassive(state, 'ANATOMY_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'PHARMACOPOEIA_RECOVERY_UP') ? 6 : 0)
    + (hasTechPassive(state, 'TOLERANCE_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'POOR_RELIEF_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'ENLIGHTENED_THEOLOGY_CULTURE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'PUBLIC_HEALTH_RECOVERY_UP') ? 8 : 0)
    + passiveStackCount(state, 'MODERN_MEDICAL_TECH_STACK') * 2
    + passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK')
    + passiveStackCount(state, 'MODERN_FAITH_CIVIC_STACK') * 2;
}

export function foodUnitCount(state) {
  return FOOD_RECOVERY_IDS
    .reduce((sum, id) => sum + Number(state?.inventory?.[id] || 0), 0);
}

export function recoveryActionActorId(state, actorId = '', action = 'gather') {
  const requested = String(actorId || '').trim();
  const requestedActor = state.party.find((member) => member.id === requested);
  if (requestedActor && Number(requestedActor.hp || 0) > 0) return requested;
  return bestLivingActorFor(state, action);
}

export function consumeRecoveryFood(inventory, state, requestedFoodId = '') {
  const next = { ...inventory };
  const foodId = requestedFoodId
    ? (Number(next[requestedFoodId] || 0) > 0 ? requestedFoodId : '')
    : FOOD_RECOVERY_IDS.find((id) => Number(next[id] || 0) > 0);
  if (!foodId) return null;
  next[foodId] = Math.max(0, Number(next[foodId] || 0) - 1);
  const nutrition = foodNutritionValue(state, foodId);
  const warmth = foodId === 'cooked_meat' ? 0.45 : foodId === 'packed_ration' ? 0.18 : 0;
  return {
    foodId,
    inventory: next,
    heal: foodHealValue(state, foodId),
    nutrition,
    warmth,
  };
}

export function mealRecoveryFields(member, { nutrition, heal, warmth }) {
  return {
    hunger: clamp(Number(member.hunger || 0) - nutrition, 0, 100),
    hp: clamp(Number(member.hp || 0) + heal, 0, 100),
    bodyTemp: clamp(Number(member.bodyTemp ?? 37) + warmth, 25, 39),
  };
}

function hasRecoveryBenefit(member, { nutrition = 0, heal = 0, stamina = 0, warmth = 0 } = {}) {
  return (Number(member.hunger || 0) > 0 && nutrition > 0)
    || (Number(member.hp || 0) < 100 && heal > 0)
    || (Number(member.stamina || 0) < 100 && stamina > 0)
    || (Number(member.bodyTemp ?? 37) < 37 && warmth > 0);
}

function recoveryFoodHasUsefulEffect(state, member, consumed, actionActorId) {
  if (hasRecoveryBenefit(member, { nutrition: consumed.nutrition, heal: consumed.heal })) return true;
  const bodyTempBefore = Number(member.bodyTemp ?? 37);
  if (bodyTempBefore >= 37) return false;
  const bodyTempAfterMeal = clamp(bodyTempBefore + consumed.warmth, 25, 39);
  const bodyTempAfter = member.id === actionActorId
    ? clamp(bodyTempAfterMeal + actionBodyTempDelta(state, actionActorId), 25, 39)
    : bodyTempAfterMeal;
  return bodyTempAfter > bodyTempBefore;
}

export function individualFoodWarmth(foodId) {
  return foodId === 'cooked_meat' ? 1.1 : foodId === 'packed_ration' ? 0.4 : foodId === 'herb_tonic' ? 0.8 : 0;
}

function isCriticalFoodRecipient(member) {
  return Number(member?.hunger || 0) >= 75 && Number(member?.hp || 0) <= 30;
}

function orderedFoodRecoveryTargets(state) {
  // Hunger alone cannot distinguish a healthy hungry survivor from one who
  // is already dying. Keep ordinary hunger order outside that emergency.
  return livingParty(state).sort((a, b) => {
    const criticalA = isCriticalFoodRecipient(a);
    const criticalB = isCriticalFoodRecipient(b);
    return Number(criticalB) - Number(criticalA)
      || (criticalA ? Number(a.hp || 0) - Number(b.hp || 0) : 0)
      || Number(b.hunger || 0) - Number(a.hunger || 0);
  });
}

export function recoveryFoodPlan(state, actorId = '') {
  const actionActorId = recoveryActionActorId(state, actorId, 'camp');
  let inventory = { ...state.inventory };
  const plan = [];
  for (const member of orderedFoodRecoveryTargets(state)) {
    const foodId = FOOD_RECOVERY_IDS.find((id) => {
      if (Number(inventory[id] || 0) <= 0) return false;
      const nutrition = foodNutritionValue(state, id);
      const heal = foodHealValue(state, id);
      const warmth = id === 'cooked_meat' ? 0.45 : id === 'packed_ration' ? 0.18 : 0;
      return recoveryFoodHasUsefulEffect(state, member, { nutrition, heal, warmth }, actionActorId);
    });
    if (!foodId) continue;
    const consumed = consumeRecoveryFood(inventory, state, foodId);
    if (!consumed) continue;
    inventory = consumed.inventory;
    plan.push({ member, foodId });
  }
  return plan;
}

export function foodRecoveryTargets(state) {
  return orderedFoodRecoveryTargets(state).filter((member) => Number(member.hunger || 0) > 0
    || Number(member.hp || 0) < 100
    || Number(member.bodyTemp ?? 37) < 37);
}

export function foodRecoveryPriorityText(member) {
  return isCriticalFoodRecipient(member)
    ? `생존 우선 배분: ${member.name} (HP ${Math.round(member.hp)} · 허기 ${Math.round(member.hunger)})부터`
    : '';
}

export function foodAvailable(state) {
  return FOOD_RECOVERY_IDS
    .some((id) => Number(state.inventory[id] || 0) > 0);
}
