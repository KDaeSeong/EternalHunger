import { IRRIGATION_PROJECT_ID, clamp, difficultyPreset, seasonForDay } from '../primitiveArchiveData.js';
import { ancestralActionChanceBonus } from '../primitiveArchiveAncestralFaith.js';
import {
  normalizeDeveloperTools, hasTechPassive, passiveStackCount, getActor, livingParty,
} from './state.js';
import { hasCompletedProject } from './projects.js';
import { bookCraftChanceBonus } from './advancement.js';
import { equipmentBonus, actorInsulation, isEquipped } from './equipment.js';

export function bestLivingActorFor(state, action = 'gather') {
  return pickActorForAuto(state, action);
}

export function actionChance(state, actorId, action, base = 0.55, options = {}) {
  const actor = getActor(state, actorId);
  const stat = Number(actor?.stats?.[action] || 5);
  const weather = Number(state.weather?.actionMod || 0);
  const camp = action === 'craft' ? Number(state.camp.workbenchLevel || 0) * 0.04 : 0;
  const book = action === 'craft' ? bookCraftChanceBonus(state) : 0;
  const equipment = equipmentBonus(state, actorId, 'successAdd', action);
  const season = seasonForDay(state.day);
  const seasonBonus = action === 'gather'
    ? Number(season.gatherMod || 0)
    : action === 'hunt'
      ? Number(season.huntMod || 0)
      : 0;
  const projectBonus = action === 'gather' && hasCompletedProject(state, IRRIGATION_PROJECT_ID) ? 0.05 : 0;
  const preset = difficultyPreset(state);
  const devTools = normalizeDeveloperTools(state?.devTools);
  if (devTools.enabled && devTools.guaranteedSuccess) return 1;
  const developerBonus = devTools.enabled && options.includeDeveloperBonus !== false
    ? Number(devTools.actionBonuses[action] || 0)
    : 0;
  const difficultyBonus = Number(preset.actionChanceBonus || 0);
  const researchBonus =
    (action === 'gather' && hasTechPassive(state, 'GATHER_SUCCESS_UP') ? 0.06 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'HUNT_SUCCESS_UP') ? 0.06 : 0)
    + (action === 'hunt' && isEquipped(state, actorId, 'bow') && hasTechPassive(state, 'BOW_HUNT_UP') ? 0.06 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'OBSIDIAN_HUNT_UP') ? 0.04 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'HUNT_SUCCESS_UP_2') ? 0.06 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'ANIMAL_YIELD_UP') ? 0.04 : 0)
    + (action === 'hunt' && drillCharges(state) > 0 ? DRILL_CHANCE_BONUS : 0)
    + (action === 'hunt' && hasTechPassive(state, 'HUNT_SUCCESS_UP_3') ? 0.08 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'CHIVALRY_HUNT_UP') ? 0.05 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'GUNPOWDER_HUNT_UP') ? 0.03 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'ARQUEBUS_HUNT_UP') ? 0.05 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'FIELD_ARTILLERY_HUNT_UP') ? 0.04 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'MILITARY_REVOLUTION_HUNT_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP_2') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'CROP_CALENDAR_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'THREE_FIELD_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'HEAVY_PLOUGH_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'CROP_ROTATION_YIELD_UP') ? 0.05 : 0)
    + (action === 'gather' && hasTechPassive(state, 'IMPROVED_AGRICULTURE_YIELD_UP') ? 0.06 : 0)
    + (action === 'gather' && hasTechPassive(state, 'BOTANY_GATHER_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'NEW_CROP_YIELD_UP') ? 0.05 : 0)
    + (action === 'gather' && hasTechPassive(state, 'SEED_SELECTION_YIELD_UP') ? 0.05 : 0)
    + (action === 'gather' && hasTechPassive(state, 'MODERN_AGRONOMY_YIELD_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'CRAFT_SUCCESS_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_CRAFT_UP') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_CRAFT_UP_2') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_CRAFT_UP_3') ? 0.05 : 0)
    + (action === 'craft' && hasTechPassive(state, 'IRON_CRAFT_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'LEVER_CRAFT_UP') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'QUENCHING_CRAFT_UP') ? 0.05 : 0)
    + (action === 'craft' && hasTechPassive(state, 'BLOOMERY_CRAFT_UP') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'STEEL_CRAFT_UP') ? 0.05 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_METALLURGY_CRAFT_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'MECHANICAL_ENGINEERING_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'EARLY_STEAM_ENGINE_PRODUCTION_UP') ? 0.06 : 0)
    + (action === 'gather' ? (
      passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK')
      + passiveStackCount(state, 'MODERN_SURVIVAL_CIVIC_STACK')
    ) * 0.01 : 0)
    + (action === 'hunt' ? (
      passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
      + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
    ) * 0.01 : 0)
    + (action === 'craft' ? (
      passiveStackCount(state, 'MODERN_ENGINEERING_TECH_STACK')
      + passiveStackCount(state, 'MODERN_ENGINEERING_CIVIC_STACK')
    ) * 0.01 : 0);
  return clamp(
    base + stat * 0.025 + weather + camp + book + equipment + seasonBonus + projectBonus + researchBonus + difficultyBonus + developerBonus
      + ancestralActionChanceBonus(state, action),
    Number(preset.actionChanceFloor ?? 0.08),
    Number(preset.actionChanceCap ?? 0.95),
  );
}

export function staminaCostWithEquipment(state, actorId, action, baseCost) {
  return Math.max(1, Math.round(Number(baseCost || 0) + equipmentBonus(state, actorId, 'staminaAdd', action)));
}

export function campFireActive(state) {
  return Number(state.camp?.fireLevel || 0) > 0 && Number(state.camp?.fuel || 0) > 0;
}

export function actionBodyTempDelta(state, actorId, warmthAdd = 0) {
  const weatherCold = Number(state.weather?.cold || 0);
  const fireWarmth = campFireActive(state) ? Number(state.camp.fireLevel || 0) * 0.65 : 0;
  const personalWarmth = actorInsulation(state, actorId) * 1.25 + fireWarmth;
  const coldPressure = Math.max(0, weatherCold - personalWarmth);
  const heatPressure = state.weather?.id === 'heat' ? 0.16 : 0;
  return warmthAdd - coldPressure * 0.035 + heatPressure;
}

export const DRILL_MAX_CHARGES = 3;
export const DRILL_CHANCE_BONUS = 0.1;
export const DRILL_DAMAGE_REDUCTION = 3;

export function drillCharges(state) {
  return Math.min(DRILL_MAX_CHARGES, Math.max(0, Number(state.exploration?.drillCharges || 0)));
}

export function pickActorForAuto(state, action = 'gather') {
  const candidates = livingParty(state);
  if (!candidates.length) return state.party[0]?.id || '';
  return candidates
    .map((member) => {
      const stamina = Number(member.stamina || 0);
      const hp = Number(member.hp || 0);
      const hungerSafety = 100 - Number(member.hunger || 0);
      return {
        id: member.id,
        score: actionChance(state, member.id, action, action === 'hunt' ? 0.42 : action === 'craft' ? 0.5 : 0.5) * 120
          + stamina * 0.28
          + hp * 0.16
          + hungerSafety * 0.1,
      };
    })
    .sort((a, b) => b.score - a.score)[0].id;
}
