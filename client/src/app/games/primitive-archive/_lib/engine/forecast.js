import { ITEMS, RECIPES } from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { getTechnology } from '../primitiveArchiveResearch.js';
import { normalizeState, hasTechPassive, getActor } from './state.js';
import { formatRequires } from './projects.js';
import { activeCivicForState } from './advancement.js';
import { actionChance, staminaCostWithEquipment } from './actionRules.js';
import { foodNutritionValue, foodHealValue, restHealValue } from './food.js';
import {
  canSelectActionZone, huntFailureDamage, revealedActionRegions, resolveActionRegion,
  regionalActionChanceForNormalizedState, expectedZoneGains, expectedGainText,
} from './regions.js';
import { recipeUnlockInfo } from './camp.js';
import { fieldActionStaminaCost } from './actions.js';
import { specializedActionRows, utilityActionRows } from './communityActions.js';
import { researchActionEstimate, civicActionEstimate } from './researchActions.js';

export function actionForecastRows(state, actorId, requestedRegionId, recipeId) {
  const current = normalizeState(state);
  const actor = getActor(current, actorId);
  const zoneSelectionUnlocked = canSelectActionZone(current);
  const region = resolveActionRegion(current, requestedRegionId, () => 0);
  const precise = hasTechPassive(current, 'FORECAST_DETAIL_UP');
  const gatherChance = regionalActionChanceForNormalizedState(current, actorId, 'gather', requestedRegionId);
  const huntChance = regionalActionChanceForNormalizedState(current, actorId, 'hunt', requestedRegionId);
  const gatherGains = expectedZoneGains(current, 'gather', actorId, requestedRegionId);
  const huntGains = expectedZoneGains(current, 'hunt', actorId, requestedRegionId);
  const recipe = RECIPES.find((row) => row.id === recipeId) || RECIPES[0];
  const recipeInfo = recipeUnlockInfo(current, recipe.id);
  const craftChance = recipeInfo.unlocked ? actionChance(current, actorId, 'craft', recipe.baseChance - 0.18) : 0;
  const craftGains = Object.entries(recipe.reward || {}).map(([itemId, qty]) => ({
    itemId,
    name: itemName(itemId),
    expected: Number(qty || 0) * craftChance,
  }));
  const foodId = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish', 'meat', 'grain', 'milk', 'berry', 'herb_tonic']
    .find((id) => ITEMS[id]?.type === 'food' && Number(current.inventory[id] || 0) > 0) || '';
  const researchEstimate = researchActionEstimate(current, actorId);
  const selectedTech = getTechnology(current.research.selectedTechId);
  const civicEstimate = civicActionEstimate(current, actorId);
  const selectedCivic = activeCivicForState(current);
  const restHeal = restHealValue(current);
  const restStamina = Math.min(
    Math.max(0, 100 - Number(actor?.stamina || 0)),
    42 + Number(current.camp.shelterLevel || 0) * 8,
  );
  const revealedCount = revealedActionRegions(current).length;
  const locationLabel = zoneSelectionUnlocked ? region.name : `탐사된 ${revealedCount}개 지역 평균`;

  return [
    {
      id: 'gather',
      label: '채집',
      chancePct: Math.round(gatherChance * 100),
      context: locationLabel,
      outcome: expectedGainText(gatherGains, precise),
      cost: `AP 1 · ST ${fieldActionStaminaCost(current, actorId, 'gather', 15)}`,
    },
    {
      id: 'hunt',
      label: '사냥',
      chancePct: Math.round(huntChance * 100),
      context: locationLabel,
      outcome: expectedGainText(huntGains, precise),
      cost: `AP 1 · ST ${fieldActionStaminaCost(current, actorId, 'hunt', 24)} · 기대 피해 ${((1 - huntChance) * huntFailureDamage(current)).toFixed(1)}`,
    },
    {
      id: 'craft',
      label: '제작',
      chancePct: Math.round(craftChance * 100),
      context: recipe.name,
      outcome: recipeInfo.unlocked ? expectedGainText(craftGains, precise) : recipeInfo.lockedReason,
      cost: `AP 1 · ${formatRequires(recipe.requires)} · ST ${staminaCostWithEquipment(current, actorId, 'craft', 20)}`,
      locked: !recipeInfo.unlocked,
    },
    {
      id: 'consume',
      label: '식사',
      chancePct: 100,
      context: foodId ? itemName(foodId) : '보유 음식 없음',
      outcome: foodId ? `허기 -${foodNutritionValue(current, foodId)} · HP +${foodHealValue(current, foodId)}` : '채집이나 사냥으로 음식을 확보하세요.',
      cost: foodId ? `${itemName(foodId)} 1개 · AP 1` : '실행 불가',
      locked: !foodId,
    },
    {
      id: 'rest',
      label: '휴식',
      chancePct: 100,
      context: `대피소 Lv.${Number(current.camp.shelterLevel || 0)}`,
      outcome: `ST +${restStamina} · HP +${restHeal} · 체온 안정`,
      cost: 'AP 1',
    },
    {
      id: 'research',
      label: '연구',
      chancePct: researchEstimate.unlocked ? 100 : 0,
      context: researchEstimate.unlocked ? selectedTech?.name || '선택 기술 없음' : '수동 연구 행동 잠김',
      outcome: researchEstimate.unlocked && selectedTech
        ? `연구 포인트 +${researchEstimate.points}`
        : researchEstimate.lockedReason,
      cost: researchEstimate.unlocked ? `AP 1 · ST ${researchEstimate.staminaCost}` : '턴/일일 자동 연구만 진행',
      locked: !researchEstimate.unlocked || !selectedTech,
    },
    {
      id: 'civics',
      label: '부족 회의',
      chancePct: civicEstimate.unlocked ? 100 : 0,
      context: civicEstimate.unlocked ? selectedCivic?.name || '선택 제도 없음' : '사회 제도 행동 잠김',
      outcome: civicEstimate.unlocked && selectedCivic
        ? `문화 포인트 +${civicEstimate.points}`
        : civicEstimate.lockedReason,
      cost: civicEstimate.unlocked ? `AP 1 · ST ${civicEstimate.staminaCost}` : '턴/일일 자동 문화만 진행',
      locked: !civicEstimate.unlocked || !selectedCivic,
    },
    ...specializedActionRows(current, actorId, requestedRegionId).map((row) => ({
      id: row.id,
      label: row.label,
      chancePct: row.chancePct,
      context: row.context,
      outcome: row.outcome,
      cost: row.cost,
      locked: !row.available,
    })),
    ...utilityActionRows(current, actorId).map((row) => ({
      id: row.id,
      label: row.label,
      chancePct: row.unlocked ? 100 : 0,
      context: row.context,
      outcome: row.available ? row.outcome : row.lockedReason,
      cost: row.cost,
      locked: !row.available,
    })),
  ];
}
