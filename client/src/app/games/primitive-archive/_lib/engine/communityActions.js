import {
  WORLD_REGIONS, consumeTribeFood, tribeFoodStock, clamp, difficultyPreset, normalizeExplorationState,
  normalizeTribeState,
} from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { getTechnology, getCivic } from '../primitiveArchiveResearch.js';
import { recordFounderDeed } from '../primitiveArchiveFounders.js';
import { consumeAncestralFavor } from '../primitiveArchiveAncestralFaith.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import {
  normalizeDeveloperTools, normalizeState, addLog, addDialogueLog, spendResources, addItems,
  hasResources, hasTechPassive, getActor, livingActorForAction, updateActor,
} from './state.js';
import { formatRequires, formatGains } from './projects.js';
import {
  addResearchProgress, addCivicProgress, recordResearchEvent, activeCivicForState, debateTargetsForState,
} from './advancement.js';
import {
  actionChance, staminaCostWithEquipment, DRILL_MAX_CHARGES, DRILL_CHANCE_BONUS, DRILL_DAMAGE_REDUCTION,
  drillCharges,
} from './actionRules.js';
import { foodNutritionValue } from './food.js';
import {
  tribeCapacity, FOOD_PRESERVATION_COST, FOOD_PRESERVATION_REWARD, PRODUCTION_ACTION_RECIPES,
  CIVILIZATION_ACTION_DEFS,
} from './production.js';
import { SEASON_PLAN_MAX_CHARGES, SEASON_PLAN_WEATHER_MULTIPLIER, seasonPlanCharges } from './night.js';
import { afterAction } from './day.js';
import {
  contactRivalTribeForRegion, getRegion, applyExplorationEvent, zoneEntryChance, zoneBonusQuantityChance,
  revealedActionRegions, discoverRegionAfterAction, rollZoneGains, expectedGainText, consumePatrolCharge,
  consumeDrillCharge, consumeIrrigationCharge, consumeRoadCharge,
} from './regions.js';
import { ROAD_MAX_CHARGES, ROAD_STAMINA_REDUCTION, roadCharges, fieldActionStaminaCost } from './actions.js';

export const SPECIALIZED_ACTION_DEFS = [
  {
    id: 'logging', label: '\uBC8C\uBAA9', icon: 'primitive-logging', techId: 'STONE_TOOLS', skill: 'gather', baseChance: 0.72,
    staminaCost: 14, hungerAdd: 2, zoneIds: ['forest'], zoneId: 'forest',
    gains: [['wood', 3], ['resin', 1, 0.5], ['fiber', 1, 0.35]],
  },
  {
    id: 'herbal', label: '\uC57D\uCD08 \uCC44\uC9D1', icon: 'primitive-herbalism', techId: 'HERBALISM', skill: 'gather', baseChance: 0.66,
    staminaCost: 13, hungerAdd: 2, zoneIds: ['forest', 'river'], zoneId: 'forest',
    gains: [['herb', 2], ['berry', 1, 0.55], ['resin', 1, 0.22]],
  },
  {
    id: 'fish', label: '\uC5B4\uB85C', icon: 'primitive-fishing', techId: 'FISHING', skill: 'gather', baseChance: 0.62,
    staminaCost: 16, hungerAdd: 3, zoneIds: ['river'], zoneId: 'river',
    gains: [['fish', 2], ['bone', 1, 0.2]],
  },
  {
    id: 'trap', label: '\uB36B \uC0AC\uB0E5', icon: 'primitive-trapping', techId: 'TRAPPING', skill: 'hunt', baseChance: 0.7,
    staminaCost: 15, hungerAdd: 3, zoneIds: ['forest', 'plains'], zoneId: 'forest',
    gains: [['meat', 2], ['hide', 1, 0.6], ['sinew', 1, 0.25], ['bone', 1, 0.25]],
  },
  {
    id: 'farm', label: '\uB18D\uC5C5', icon: 'primitive-farm', techId: 'AGRICULTURE', skill: 'gather', baseChance: 0.68,
    staminaCost: 15, hungerAdd: 3, zoneIds: [], zoneId: 'plains',
    gains: [['grain', 2], ['berry', 1, 0.65], ['herb', 1, 0.25]],
  },
  {
    id: 'herd', label: '\uBAA9\uCD95', icon: 'primitive-herd', techId: 'ANIMAL_HUSBANDRY', skill: 'hunt', baseChance: 0.66,
    staminaCost: 18, hungerAdd: 3, zoneIds: [], zoneId: 'plains',
    gains: [['milk', 2], ['meat', 1, 0.45], ['hide', 1, 0.28]],
  },
  {
    id: 'mine', label: '\uCC44\uAD11', icon: 'primitive-mining', techId: 'MINING', skill: 'gather', baseChance: 0.56,
    staminaCost: 22, hungerAdd: 4, zoneIds: ['cave'], zoneId: 'cave',
    gains: [['stone', 3], ['flint', 1, 0.7], ['metal_ore', 1, 0.38], ['obsidian_shard', 1, 0.22]],
  },
  {
    id: 'quarry', label: '\uCC44\uC11D', icon: 'primitive-quarry', techId: 'EARLY_CONSTRUCTION', skill: 'gather', baseChance: 0.62,
    staminaCost: 19, hungerAdd: 3, zoneIds: ['cave', 'plains'], zoneId: 'cave',
    gains: [['stone', 4], ['clay', 1, 0.65], ['flint', 1, 0.35]],
  },
];

export function resolveSpecializedActionRegion(state, profile, requestedRegionId = '') {
  const devTools = normalizeDeveloperTools(state?.devTools);
  if (!profile.zoneIds.length) return getRegion('camp-heart');
  const revealed = revealedActionRegions(state).filter((region) => profile.zoneIds.includes(region.zoneId));
  const previewRegions = devTools.enabled && devTools.unlockSpecializedActions
    ? WORLD_REGIONS.filter((region) => profile.zoneIds.includes(region.zoneId) && !region.safe)
    : [];
  const candidates = revealed.length ? revealed : previewRegions;
  return candidates.find((region) => region.id === requestedRegionId)
    || candidates.find((region) => region.id === state.exploration?.selectedRegionId)
    || candidates[0]
    || null;
}

const SEASON_PLAN_ACTION_COST = { fiber: 1, berry: 1 };
const DRILL_FOOD_COST = 2;
const DEBATE_RESEARCH_POINTS = 5;
const DEBATE_CIVIC_POINTS = 3;
const IRRIGATION_MAX_CHARGES = 3;
const IRRIGATION_CHANCE_BONUS = 0.12;
const IRRIGATION_ACTION_COST = { wood: 2, clay: 1 };
const MARKET_EXPORTS = [
  { itemId: 'pottery', qty: 2, rewardQty: 3 },
  { itemId: 'woven_cloth', qty: 2, rewardQty: 3 },
  { itemId: 'metal_ingot', qty: 1, rewardQty: 4 },
  { itemId: 'packed_ration', qty: 1, rewardQty: 3 },
  { itemId: 'resin', qty: 2, rewardQty: 3 },
  { itemId: 'hide', qty: 2, rewardQty: 3 },
];

const MARKET_IMPORTS = ['wood', 'stone', 'fiber', 'clay', 'grain', 'herb'];
const ROAD_ACTION_COST = { stone: 3, wood: 2 };
export const TRADE_ROUTE_MAX_CHARGES = 3;
export const TRADE_ROUTE_RELATION_BONUS = 3;
const TRADE_ROUTE_ACTION_COST = { wood: 2, stone: 1, resin: 1 };
const SETTLEMENT_MAX_LEVEL = 3;
const VOYAGE_ACTION_COST = { wood: 2, fiber: 2 };
const VOYAGE_REWARD = [['fish', 2], ['clay', 1]];

function irrigationCharges(state) {
  return Math.min(IRRIGATION_MAX_CHARGES, Math.max(0, Number(state.exploration?.irrigationCharges || 0)));
}

export function tradeRouteCharges(state) {
  return Math.min(TRADE_ROUTE_MAX_CHARGES, Math.max(0, Number(state.diplomacy?.tradeRouteCharges || 0)));
}

function settlementActionCost(level = 0) {
  const safeLevel = Math.min(SETTLEMENT_MAX_LEVEL - 1, Math.max(0, Number(level || 0)));
  return {
    wood: 4 + safeLevel * 2,
    stone: 3 + safeLevel * 2,
    fiber: 2 + safeLevel,
  };
}

function marketExchangeOffer(state) {
  const inventory = state?.inventory || {};
  const exportOffer = MARKET_EXPORTS
    .map((offer, index) => ({
      ...offer,
      index,
      stock: Number(inventory[offer.itemId] || 0),
      surplus: Number(inventory[offer.itemId] || 0) / Math.max(1, Number(offer.qty || 1)),
    }))
    .filter((offer) => offer.stock >= offer.qty)
    .sort((a, b) => b.surplus - a.surplus || a.index - b.index)[0];
  if (!exportOffer) return null;
  const importItemId = MARKET_IMPORTS
    .map((itemId, index) => ({ itemId, index, stock: Number(inventory[itemId] || 0) }))
    .sort((a, b) => a.stock - b.stock || a.index - b.index)[0]?.itemId;
  if (!importItemId) return null;
  return {
    cost: { [exportOffer.itemId]: exportOffer.qty },
    reward: [[importItemId, exportOffer.rewardQty]],
    sourceItemId: exportOffer.itemId,
    targetItemId: importItemId,
  };
}

export function effectiveTradeCost(cost, routeActive = false) {
  const entries = Object.entries(cost || {});
  if (!routeActive || !entries.length) return { ...(cost || {}) };
  return Object.fromEntries(entries.map(([itemId, qty], index) => [
    itemId,
    Math.max(0, Number(qty || 0) - (index === 0 ? 1 : 0)),
  ]).filter(([, qty]) => qty > 0));
}

function specializedActionGains(state, profile) {
  if (profile.id !== 'farm' || irrigationCharges(state) <= 0) return profile.gains;
  return profile.gains.map(([itemId, qty, entryChance]) => (
    itemId === 'grain' ? [itemId, Number(qty || 0) + 1, entryChance] : [itemId, qty, entryChance]
  ));
}

function specializedActionChance(state, actorId, profile, region) {
  const devTools = normalizeDeveloperTools(state?.devTools);
  if (devTools.enabled && devTools.guaranteedSuccess) return 1;
  const baseChance = actionChance(
    state,
    actorId,
    profile.skill,
    profile.baseChance,
    { includeDeveloperBonus: false },
  );
  const exactBonus = devTools.enabled ? Number(devTools.actionBonuses[profile.id] || 0) : 0;
  const preset = difficultyPreset(state);
  const irrigationBonus = profile.id === 'farm' && irrigationCharges(state) > 0 ? IRRIGATION_CHANCE_BONUS : 0;
  return clamp(
    baseChance + exactBonus + irrigationBonus - Number(region?.danger || 0) * 0.008,
    Number(preset.actionChanceFloor ?? 0.08),
    Number(preset.actionChanceCap ?? 0.95),
  );
}

export function specializedExpectedGains(state, profile, chance, region) {
  if (!region) return [];
  const context = { action: profile.skill, zoneId: region.zoneId || profile.zoneId, regionId: region.id, region };
  const bonusChance = zoneBonusQuantityChance(state, context);
  return specializedActionGains(state, profile).map(([itemId, qty, entryChance = 1]) => ({
    itemId,
    name: itemName(itemId),
    expected: chance * zoneEntryChance(state, entryChance, context) * (Number(qty || 0) + bonusChance),
  }));
}

export function specializedActionRows(state, actorId, requestedRegionId = '') {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  const devTools = normalizeDeveloperTools(current.devTools);
  const previewUnlocked = devTools.enabled && devTools.unlockSpecializedActions;
  const precise = hasTechPassive(current, 'FORECAST_DETAIL_UP');
  return SPECIALIZED_ACTION_DEFS.map((profile) => {
    const technology = getTechnology(profile.techId);
    const technologyComplete = Boolean(current.research.completed?.[profile.techId]);
    const unlocked = technologyComplete || previewUnlocked;
    const region = resolveSpecializedActionRegion(current, profile, requestedRegionId);
    const chance = unlocked && region ? specializedActionChance(current, actorId, profile, region) : 0;
    const gains = specializedExpectedGains(current, profile, chance, region);
    const baseLocation = profile.zoneIds.length ? region?.name || '\uD574\uB2F9 \uC9C0\uD615 \uBBF8\uBC1C\uACAC' : '\uC815\uCC29\uC9C0 \uC0DD\uC0B0 \uAD6C\uC5ED';
    const location = profile.id === 'farm' && irrigationCharges(current) > 0
      ? `${baseLocation} · 관개 ${irrigationCharges(current)}회`
      : baseLocation;
    const lockedReason = !unlocked
      ? `${technology?.name || profile.techId} \uC5F0\uAD6C \uD544\uC694`
      : !region
        ? `${profile.zoneIds.join('/')} \uC9C0\uC5ED \uBC1C\uACAC \uD544\uC694`
        : '';
    return {
      ...profile,
      available: unlocked && Boolean(region),
      chance,
      chancePct: Math.round(chance * 100),
      context: location,
      cost: `AP 1 \u00B7 ST ${profile.zoneIds.length
        ? fieldActionStaminaCost(current, actorId, profile.skill, profile.staminaCost)
        : staminaCostWithEquipment(current, actorId, profile.skill, profile.staminaCost)}`,
      devPreview: previewUnlocked && !technologyComplete,
      lockedReason,
      outcome: unlocked && region ? expectedGainText(gains, precise) : lockedReason,
      technologyComplete,
      technologyName: technology?.name || profile.techId,
      unlocked,
    };
  });
}

const ANNUAL_INACTIVE_UTILITY_ACTIONS = new Set(['patrol', 'drill', 'treatment', 'season_plan', 'irrigation', 'road']);

function surveyCandidates(state) {
  const exploration = normalizeExplorationState(state.exploration);
  const selected = getRegion(exploration.selectedRegionId) || getRegion('camp-heart');
  const direct = (selected?.neighbors || [])
    .map((regionId) => getRegion(regionId))
    .filter((region) => region && !exploration.revealed?.[region.id]);
  if (direct.length) return direct;
  return WORLD_REGIONS.filter((region) => (
    !exploration.revealed?.[region.id]
    && region.neighbors.some((neighborId) => exploration.revealed?.[neighborId])
  ));
}

function voyageCandidates(state) {
  const exploration = normalizeExplorationState(state.exploration);
  const reachableIds = new Set(
    WORLD_REGIONS
      .filter((region) => region.zoneId === 'river' && exploration.revealed?.[region.id])
      .flatMap((region) => region.neighbors || []),
  );
  return WORLD_REGIONS.filter((region) => reachableIds.has(region.id) && !exploration.revealed?.[region.id]);
}

export function utilityActionRows(state, actorId) {
  const current = normalizeState(state);
  const actor = getActor(current, actorId);
  const previewUnlocked = current.devTools.enabled && current.devTools.unlockSpecializedActions;
  const candidates = surveyCandidates(current);
  const voyageTargets = voyageCandidates(current);
  const foodStock = tribeFoodStock(current.inventory);
  const patrolCharges = Number(current.exploration.patrolCharges || 0);
  const activeIrrigationCharges = irrigationCharges(current);
  const activeSeasonPlanCharges = seasonPlanCharges(current);
  const activeDrillCharges = drillCharges(current);
  const activeRoadCharges = roadCharges(current);
  const activeTradeRouteCharges = tradeRouteCharges(current);
  const settlementLevel = Math.min(SETTLEMENT_MAX_LEVEL, Math.max(0, Number(current.tribe.settlementLevel || 0)));
  const civic = activeCivicForState(current);
  const { technology: selectedTechnology, civic: debateCivic } = debateTargetsForState(current);
  const marketOffer = marketExchangeOffer(current);

  return CIVILIZATION_ACTION_DEFS.filter(profile => !profile.processingOnly
    && (!isAnnualMode(current) || !ANNUAL_INACTIVE_UTILITY_ACTIONS.has(profile.id))).map((profile) => {
    const technology = getTechnology(profile.techId) || getCivic(profile.techId);
    const technologyComplete = Boolean(current.research.completed?.[profile.techId]);
    const unlocked = technologyComplete || previewUnlocked;
    let requirementMet = true;
    let lockedReason = '';
    let context = technology?.name || profile.techId;
    let outcome = '';
    let materialText = '';

    // 수동 식량 보존은 기존 표시와 전용 행동 경로를 유지한다.
    const productionRecipe = profile.id === 'preserve' ? null : PRODUCTION_ACTION_RECIPES[profile.id];
    if (productionRecipe) {
      const materialsReady = hasResources(current.inventory, productionRecipe.cost);
      const outputItemId = productionRecipe.reward[0]?.[0] || '';
      requirementMet = materialsReady;
      lockedReason = materialsReady ? '' : `재료 부족: ${formatRequires(productionRecipe.cost)}`;
      context = `${productionRecipe.context} · ${itemName(outputItemId)} ${Number(current.inventory[outputItemId] || 0)}개 보유`;
      outcome = `${formatGains(productionRecipe.reward)} 생산`;
      materialText = formatRequires(productionRecipe.cost);
    } else if (profile.id === 'settlement') {
      const cost = settlementActionCost(settlementLevel);
      const materialsReady = hasResources(current.inventory, cost);
      requirementMet = settlementLevel < SETTLEMENT_MAX_LEVEL && materialsReady;
      lockedReason = settlementLevel >= SETTLEMENT_MAX_LEVEL
        ? '정착지가 이미 최대 단계입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(cost)}`
          : '';
      context = `정착지 Lv.${settlementLevel}/${SETTLEMENT_MAX_LEVEL} · 수용력 ${tribeCapacity(current)}명`;
      outcome = `정착지 Lv.${Math.min(SETTLEMENT_MAX_LEVEL, settlementLevel + 1)} · 부족 수용력 +2 · 사기 +4`;
      materialText = formatRequires(cost);
    } else if (profile.id === 'voyage') {
      const materialsReady = hasResources(current.inventory, VOYAGE_ACTION_COST);
      requirementMet = voyageTargets.length > 0 && materialsReady;
      lockedReason = voyageTargets.length <= 0
        ? '발견 가능한 물길 인접 지역이 없습니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(VOYAGE_ACTION_COST)}`
          : '';
      context = `${voyageTargets.length}개 물길 인접 미답 지역`;
      outcome = `미답 지역 1곳 발견 · ${formatGains(VOYAGE_REWARD)} · 발견 보상`;
      materialText = formatRequires(VOYAGE_ACTION_COST);
    } else if (profile.id === 'survey') {
      requirementMet = candidates.length > 0;
      lockedReason = requirementMet ? '' : '모든 접경 지역을 발견했습니다.';
      context = `${candidates.length}개 접경 후보`;
      outcome = requirementMet ? '미탐사 지역 1곳 발견 · 발견 보상 획득' : lockedReason;
    } else if (profile.id === 'patrol') {
      requirementMet = patrolCharges < 2;
      lockedReason = requirementMet ? '' : '경계 태세가 이미 최대입니다.';
      context = `경계 태세 ${patrolCharges}/2`;
      outcome = '다음 현장 행동 2회 · 피해 -4';
    } else if (profile.id === 'drill') {
      requirementMet = activeDrillCharges < DRILL_MAX_CHARGES && foodStock >= DRILL_FOOD_COST;
      lockedReason = activeDrillCharges >= DRILL_MAX_CHARGES
        ? '훈련 태세가 이미 최대입니다.'
        : foodStock < DRILL_FOOD_COST
          ? `식량 ${DRILL_FOOD_COST}단위가 필요합니다.`
          : '';
      context = `훈련 태세 ${activeDrillCharges}/${DRILL_MAX_CHARGES}`;
      outcome = `다음 사냥 계열 ${DRILL_MAX_CHARGES}회 · 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p · 피해 -${DRILL_DAMAGE_REDUCTION}`;
      materialText = `식량 ${DRILL_FOOD_COST}`;
    } else if (profile.id === 'treatment') {
      const needsCare = Number(actor?.hp || 0) < 100 || Number(actor?.bodyTemp ?? 37) < 36.8;
      const hasHerb = Number(current.inventory.herb || 0) >= 1;
      requirementMet = needsCare && hasHerb;
      lockedReason = !needsCare ? '선택 대원에게 치료가 필요하지 않습니다.' : !hasHerb ? '약초 1개가 필요합니다.' : '';
      context = actor?.name || '선택 대원';
      outcome = 'HP +24 · 체온 +0.4도';
      materialText = '약초 1';
    } else if (profile.id === 'festival') {
      requirementMet = foodStock >= 3;
      lockedReason = requirementMet ? '' : '식량 3단위가 필요합니다.';
      context = civic ? `목표 제도 ${civic.name}` : '공동체 결속';
      outcome = `부족 사기 +14${civic ? ' · 목표 제도 +5CP' : ''}`;
      materialText = '식량 3';
    } else if (profile.id === 'season_plan') {
      const materialsReady = hasResources(current.inventory, SEASON_PLAN_ACTION_COST);
      requirementMet = activeSeasonPlanCharges < SEASON_PLAN_MAX_CHARGES && materialsReady;
      lockedReason = activeSeasonPlanCharges >= SEASON_PLAN_MAX_CHARGES
        ? '계절 대비가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(SEASON_PLAN_ACTION_COST)}`
          : '';
      context = `계절 대비 ${activeSeasonPlanCharges}/${SEASON_PLAN_MAX_CHARGES}`;
      outcome = `다음 야영 ${SEASON_PLAN_MAX_CHARGES}회 · 추위 피해 ${Math.round((1 - SEASON_PLAN_WEATHER_MULTIPLIER) * 100)}% 감소`;
      materialText = formatRequires(SEASON_PLAN_ACTION_COST);
    } else if (profile.id === 'debate') {
      requirementMet = Boolean(selectedTechnology || debateCivic);
      lockedReason = requirementMet ? '' : '진행할 기술 또는 사회 제도가 없습니다.';
      context = [selectedTechnology?.name, debateCivic?.name].filter(Boolean).join(' · ') || '연구 목표 없음';
      outcome = `기술 +${selectedTechnology ? DEBATE_RESEARCH_POINTS : 0}RP · 사회 제도 +${debateCivic ? DEBATE_CIVIC_POINTS : 0}CP`;
    } else if (profile.id === 'irrigation') {
      const materialsReady = hasResources(current.inventory, IRRIGATION_ACTION_COST);
      requirementMet = activeIrrigationCharges < IRRIGATION_MAX_CHARGES && materialsReady;
      lockedReason = activeIrrigationCharges >= IRRIGATION_MAX_CHARGES
        ? '관개 효과가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(IRRIGATION_ACTION_COST)}`
          : '';
      context = `관개 효과 ${activeIrrigationCharges}/${IRRIGATION_MAX_CHARGES}`;
      outcome = `다음 농업 ${IRRIGATION_MAX_CHARGES}회 · 성공률 +${Math.round(IRRIGATION_CHANCE_BONUS * 100)}%p · 곡물 +1`;
      materialText = formatRequires(IRRIGATION_ACTION_COST);
    } else if (profile.id === 'preserve') {
      const materialsReady = hasResources(current.inventory, FOOD_PRESERVATION_COST);
      requirementMet = materialsReady;
      lockedReason = materialsReady ? '' : `재료 부족: ${formatRequires(FOOD_PRESERVATION_COST)}`;
      context = `보존식 ${Number(current.inventory.packed_ration || 0)}개 보유`;
      outcome = `${itemName('packed_ration')} 1 · 허기 -${foodNutritionValue(current, 'packed_ration')}`;
      materialText = formatRequires(FOOD_PRESERVATION_COST);
    } else if (profile.id === 'road') {
      const materialsReady = hasResources(current.inventory, ROAD_ACTION_COST);
      requirementMet = activeRoadCharges < ROAD_MAX_CHARGES && materialsReady;
      lockedReason = activeRoadCharges >= ROAD_MAX_CHARGES
        ? '도로 효과가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(ROAD_ACTION_COST)}`
          : '';
      context = `정비된 도로 ${activeRoadCharges}/${ROAD_MAX_CHARGES}`;
      outcome = `다음 현장 행동 ${ROAD_MAX_CHARGES}회 · ST -${ROAD_STAMINA_REDUCTION}`;
      materialText = formatRequires(ROAD_ACTION_COST);
    } else if (profile.id === 'market') {
      requirementMet = Boolean(marketOffer);
      lockedReason = marketOffer ? '' : '교환 가능한 잉여품이 없습니다. 토기·직물·금속 주괴·보존식·수지·가죽을 준비하세요.';
      context = marketOffer
        ? `${formatRequires(marketOffer.cost)} → ${formatGains(marketOffer.reward)}`
        : '잉여 생산품을 부족한 기초 자원으로 교환';
      outcome = marketOffer ? `즉시 ${formatGains(marketOffer.reward)} 획득` : lockedReason;
      materialText = marketOffer ? `제공 ${formatRequires(marketOffer.cost)}` : '';
    } else if (profile.id === 'trade_route') {
      const materialsReady = hasResources(current.inventory, TRADE_ROUTE_ACTION_COST);
      requirementMet = activeTradeRouteCharges < TRADE_ROUTE_MAX_CHARGES && materialsReady;
      lockedReason = activeTradeRouteCharges >= TRADE_ROUTE_MAX_CHARGES
        ? '교역로 효과가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(TRADE_ROUTE_ACTION_COST)}`
          : '';
      context = `교역로 효과 ${activeTradeRouteCharges}/${TRADE_ROUTE_MAX_CHARGES}`;
      outcome = `다음 성공 교역 ${TRADE_ROUTE_MAX_CHARGES}회 · 첫 요구 자원 -1 · 관계 +${TRADE_ROUTE_RELATION_BONUS}`;
      materialText = formatRequires(TRADE_ROUTE_ACTION_COST);
    }

    if (!unlocked) lockedReason = `${technology?.name || profile.techId} 연구 필요`;
    return {
      ...profile,
      available: unlocked && requirementMet && (!isAnnualMode(current) || (!current.ended && current.ap > 0)),
      context,
      staminaCost: isAnnualMode(current) ? 0 : profile.staminaCost,
      hungerAdd: isAnnualMode(current) ? 0 : profile.hungerAdd,
      cost: `AP 1 · ST ${isAnnualMode(current) ? 0 : profile.staminaCost}${materialText ? ` · ${materialText}` : ''}`,
      lockedReason,
      outcome,
      technologyComplete,
      technologyName: technology?.name || profile.techId,
      unlocked,
    };
  });
}

export function runUtilityAction(state, actorId, actionId, options = {}) {
  if (isAnnualMode(state) && ANNUAL_INACTIVE_UTILITY_ACTIONS.has(actionId)) return state;
  if (!livingActorForAction(state, actorId)) {
    return addLog(state, '활동 중인 생존 대원만 문명 운영 행동을 할 수 있습니다.');
  }
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '행동할 AP가 부족합니다.');
  const profile = CIVILIZATION_ACTION_DEFS.find((row) => row.id === actionId);
  if (!profile) return addLog(current, '알 수 없는 문명 운영 행동입니다.');
  const row = utilityActionRows(current, actorId).find((candidate) => candidate.id === actionId);
  if (!row?.available) return addLog(current, `${profile.label}: ${row?.lockedReason || '해금 조건 부족'}.`);

  const rng = options.rng || Math.random;
  const actor = getActor(current, actorId);
  let next = current;
  // 공동 가공은 같은 재료 정의를 공유하되 수동 행동의 기존 처리를 대체하지 않는다.
  const productionRecipe = profile.id === 'preserve' ? null : PRODUCTION_ACTION_RECIPES[profile.id];
  if (productionRecipe) {
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, productionRecipe.cost), productionRecipe.reward),
    };
    next = addLog(next, `${actor.name}의 ${profile.label} 완료. ${formatRequires(productionRecipe.cost)}을 가공해 ${formatGains(productionRecipe.reward)}을 생산했습니다.`);
  } else if (profile.id === 'settlement') {
    const tribe = normalizeTribeState(next.tribe);
    const level = Math.min(SETTLEMENT_MAX_LEVEL, Number(tribe.settlementLevel || 0) + 1);
    const cost = settlementActionCost(tribe.settlementLevel);
    next = {
      ...next,
      inventory: spendResources(next.inventory, cost),
      tribe: {
        ...tribe,
        settlementLevel: level,
        morale: clamp(Number(tribe.morale || 0) + 4, 0, 100),
      },
    };
    next = addLog(next, `${actor.name}의 정착지 확장 완료. ${formatRequires(cost)}을 사용해 정착지 Lv.${level}을 달성했습니다. 부족 수용력 +2, 사기 +4.`);
  } else if (profile.id === 'voyage') {
    const targets = voyageCandidates(current);
    const index = Math.min(targets.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * targets.length));
    const discovered = targets[index];
    const rewards = [...VOYAGE_REWARD, ...(discovered.discoveryReward || [])];
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, VOYAGE_ACTION_COST), rewards),
      exploration: {
        ...next.exploration,
        revealed: { ...next.exploration.revealed, [discovered.id]: true },
        lastDiscoveredId: discovered.id,
        discoverySerial: Number(next.exploration.discoverySerial || 0) + 1,
      },
    };
    next = addLog(next, `${actor.name}의 항해 답사 완료. ${discovered.name}을 발견하고 ${formatGains(rewards)}을 확보했습니다.`);
    next = contactRivalTribeForRegion(next, discovered.id);
  } else if (profile.id === 'survey') {
    const candidates = surveyCandidates(current);
    const index = Math.min(candidates.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * candidates.length));
    const discovered = candidates[index];
    const rewards = discovered.discoveryReward || [];
    next = {
      ...next,
      inventory: addItems(next.inventory, rewards),
      exploration: {
        ...next.exploration,
        revealed: { ...next.exploration.revealed, [discovered.id]: true },
        lastDiscoveredId: discovered.id,
        discoverySerial: Number(next.exploration.discoverySerial || 0) + 1,
      },
    };
    next = addLog(next, `${actor.name}의 지도 답사로 새 지역을 발견했습니다: ${discovered.name}. ${discovered.landmark}${rewards.length ? ` · 발견 보상 ${formatGains(rewards)}` : ''}.`);
    next = contactRivalTribeForRegion(next, discovered.id);
  } else if (profile.id === 'patrol') {
    next = { ...next, exploration: { ...next.exploration, patrolCharges: 2 } };
    next = addLog(next, `${actor.name}의 순찰로 경계 태세를 갖췄습니다. 다음 현장 행동 2회의 피해가 4 감소합니다.`);
  } else if (profile.id === 'drill') {
    const food = consumeTribeFood(next.inventory, DRILL_FOOD_COST);
    next = {
      ...next,
      inventory: food.inventory,
      exploration: { ...next.exploration, drillCharges: DRILL_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 훈련 태세 완료. 식량 ${food.provided}단위를 사용해 다음 사냥 계열 ${DRILL_MAX_CHARGES}회에 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p, 피해 -${DRILL_DAMAGE_REDUCTION} 효과를 적용합니다.`);
  } else if (profile.id === 'treatment') {
    next = { ...next, inventory: spendResources(next.inventory, { herb: 1 }) };
    next = updateActor(next, actorId, {
      hp: clamp(Number(actor.hp || 0) + 24, 0, 100),
      bodyTemp: clamp(Number(actor.bodyTemp ?? 37) + 0.4, 25, 39),
    });
    next = addLog(next, `${actor.name}의 치료 완료. 약초 1개를 사용해 HP +${Math.min(24, 100 - Number(actor.hp || 0))}, 체온을 안정시켰습니다.`);
  } else if (profile.id === 'festival') {
    const food = consumeTribeFood(next.inventory, 3);
    const tribe = normalizeTribeState(next.tribe);
    next = {
      ...next,
      inventory: food.inventory,
      tribe: { ...tribe, morale: clamp(Number(tribe.morale || 0) + 14, 0, 100) },
    };
    const civic = activeCivicForState(next);
    if (civic) next = addCivicProgress(next, civic.id, 5, `${actor.name} 축제`);
    next = addLog(next, `${actor.name}의 축제 운영. 식량 ${food.provided}단위를 나누어 부족 사기 +14${civic ? `, ${civic.name} +5CP` : ''}.`);
  } else if (profile.id === 'season_plan') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, SEASON_PLAN_ACTION_COST),
      exploration: { ...next.exploration, seasonPlanCharges: SEASON_PLAN_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 계절 대비 완료. ${formatRequires(SEASON_PLAN_ACTION_COST)}을 사용해 다음 야영 ${SEASON_PLAN_MAX_CHARGES}회의 추위 피해를 ${Math.round((1 - SEASON_PLAN_WEATHER_MULTIPLIER) * 100)}% 줄입니다.`);
  } else if (profile.id === 'debate') {
    const { technology: selectedTechnology, civic: selectedCivic } = debateTargetsForState(next);
    if (selectedTechnology) next = addResearchProgress(next, selectedTechnology.id, DEBATE_RESEARCH_POINTS, `${actor.name} 학술 토론`);
    if (selectedCivic) next = addCivicProgress(next, selectedCivic.id, DEBATE_CIVIC_POINTS, `${actor.name} 학술 토론`);
    next = addLog(next, `${actor.name}의 학술 토론 완료. ${selectedTechnology ? `${selectedTechnology.name} +${DEBATE_RESEARCH_POINTS}RP` : '기술 목표 없음'} · ${selectedCivic ? `${selectedCivic.name} +${DEBATE_CIVIC_POINTS}CP` : '사회 제도 목표 없음'}.`);
  } else if (profile.id === 'irrigation') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, IRRIGATION_ACTION_COST),
      exploration: { ...next.exploration, irrigationCharges: IRRIGATION_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 관개 정비 완료. ${formatRequires(IRRIGATION_ACTION_COST)}을 사용해 다음 농업 ${IRRIGATION_MAX_CHARGES}회에 성공률 +${Math.round(IRRIGATION_CHANCE_BONUS * 100)}%p, 곡물 +1 효과를 적용합니다.`);
  } else if (profile.id === 'preserve') {
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, FOOD_PRESERVATION_COST), FOOD_PRESERVATION_REWARD),
    };
    next = addLog(next, `${actor.name}의 식량 보존 완료. ${formatRequires(FOOD_PRESERVATION_COST)}을 가공해 ${itemName('packed_ration')} 1개를 만들었습니다.`);
  } else if (profile.id === 'road') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, ROAD_ACTION_COST),
      exploration: { ...next.exploration, roadCharges: ROAD_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 도로 정비 완료. ${formatRequires(ROAD_ACTION_COST)}을 사용해 다음 현장 행동 ${ROAD_MAX_CHARGES}회의 스태미나 소모를 ${ROAD_STAMINA_REDUCTION} 줄입니다.`);
  } else if (profile.id === 'market') {
    const offer = marketExchangeOffer(next);
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, offer.cost), offer.reward),
    };
    next = addLog(next, `${actor.name}의 시장 거래 완료. ${formatRequires(offer.cost)}을 내주고 ${formatGains(offer.reward)}을 확보했습니다.`);
  } else if (profile.id === 'trade_route') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, TRADE_ROUTE_ACTION_COST),
      diplomacy: { ...next.diplomacy, tradeRouteCharges: TRADE_ROUTE_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 교역로 개설 완료. ${formatRequires(TRADE_ROUTE_ACTION_COST)}을 사용해 다음 성공 교역 ${TRADE_ROUTE_MAX_CHARGES}회에 첫 요구 자원 -1, 관계 +${TRADE_ROUTE_RELATION_BONUS} 효과를 적용합니다.`);
  }

  next = {
    ...next,
    counters: { ...next.counters, [profile.id]: Number(next.counters[profile.id] || 0) + 1 },
  };
  next = recordFounderDeed(next, { actorId, kind: 'utility', success: true, target: profile.id });
  next = recordResearchEvent(next, { kind: 'action', action: profile.id, ok: true });
  return afterAction(next, actorId, profile.staminaCost, profile.hungerAdd, options);
}

export function runSpecializedAction(state, actorId, actionId, requestedRegionId = '', options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 특화 행동을 할 수 있습니다.');
  }
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) {
    return addLog(current, '\uD589\uB3D9\uD560 AP\uAC00 \uBD80\uC871\uD569\uB2C8\uB2E4.');
  }
  const profile = SPECIALIZED_ACTION_DEFS.find((row) => row.id === actionId);
  if (!profile) return addLog(current, '\uC54C \uC218 \uC5C6\uB294 \uD2B9\uD654 \uC0DD\uC5C5 \uD589\uB3D9\uC785\uB2C8\uB2E4.');
  const row = specializedActionRows(current, actorId, requestedRegionId).find((candidate) => candidate.id === profile.id);
  if (!row?.available) return addLog(current, `${profile.label}: ${row?.lockedReason || '\uD574\uAE08 \uC870\uAC74 \uBD80\uC871'}.`);

  const rng = options.rng || Math.random;
  const region = resolveSpecializedActionRegion(current, profile, requestedRegionId);
  const actor = getActor(current, actorId);
  const chance = specializedActionChance(current, actorId, profile, region);
  const ok = rng() < chance;
  const actionGains = specializedActionGains(current, profile);
  const irrigationApplied = profile.id === 'farm' && irrigationCharges(current) > 0;
  const drillApplied = profile.skill === 'hunt' && drillCharges(current) > 0;
  const roadApplied = profile.zoneIds.length > 0 && roadCharges(current) > 0;
  const context = { action: profile.skill, zoneId: region.zoneId || profile.zoneId, regionId: region.id, region };
  let next = consumeAncestralFavor(current, profile.skill, { attempted: true });
  if (ok) {
    const gains = rollZoneGains(current, actionGains, rng, context);
    next = {
      ...next,
      inventory: addItems(next.inventory, gains),
      counters: { ...next.counters, [profile.id]: Number(next.counters[profile.id] || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'specialized', success: true, target: profile.id, gains });
    next = addLog(next, `${actor.name}\uC758 ${profile.label} \uC131\uACF5. ${row.context}\uC5D0\uC11C ${formatGains(gains)}.${irrigationApplied ? ' 관개 효과를 1회 사용했습니다.' : ''}`);
  } else {
    next = addLog(next, `${actor.name}\uC758 ${profile.label} \uC2E4\uD328. ${row.context}\uC758 \uC870\uAC74\uC744 \uB2E4\uC2DC \uC810\uAC80\uD574\uC57C \uD569\uB2C8\uB2E4.${irrigationApplied ? ' 관개 효과는 1회 소모됐습니다.' : ''}`);
  }
  if (roadApplied) next = addLog(next, `${actor.name}의 현장 이동에 정비된 도로 효과를 적용했습니다. ST ${ROAD_STAMINA_REDUCTION} 절약 · 남은 도로 ${roadCharges(current) - 1}/${ROAD_MAX_CHARGES}.`);
  if (drillApplied) next = addLog(next, `${actor.name}의 ${profile.label}에 훈련 태세를 적용했습니다. 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p · 남은 훈련 ${drillCharges(current) - 1}/${DRILL_MAX_CHARGES}.`);
  next = addDialogueLog(next, actorId, profile.skill, ok ? 'success' : 'fail', rng);
  if (profile.zoneIds.length) {
    next = applyExplorationEvent(next, { actorId, action: profile.skill, zoneId: region.zoneId || profile.zoneId, ok, rng });
    next = discoverRegionAfterAction(next, region, ok, rng);
    next = consumePatrolCharge(next);
    next = consumeRoadCharge(next);
  }
  if (profile.id === 'farm') next = consumeIrrigationCharge(next);
  if (drillApplied) next = consumeDrillCharge(next);
  next = recordResearchEvent(next, { kind: 'action', action: profile.skill, ok });
  next = recordResearchEvent(next, { kind: 'action', action: profile.id, ok });
  return afterAction(
    next,
    actorId,
    profile.zoneIds.length
      ? fieldActionStaminaCost(current, actorId, profile.skill, profile.staminaCost)
      : staminaCostWithEquipment(current, actorId, profile.skill, profile.staminaCost),
    profile.hungerAdd,
    options,
  );
}
