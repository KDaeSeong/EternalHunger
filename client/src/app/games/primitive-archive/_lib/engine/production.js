import {
  IRRIGATION_PROJECT_ID, TRIBE_PROJECTS, TRIBE_JOBS, consumeTribeFood, tribeFoodStock, RECIPES, clamp,
  difficultyPreset, normalizeProjectState, normalizeResearch, normalizeCivics, normalizeTribeState,
} from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import {
  getTechnology, prereqsMet, researchSystemStatus, civicsSystemStatus,
} from '../primitiveArchiveResearch.js';
import { lineageHousehold } from '../primitiveArchiveLineage.js';
import {
  processingTraditionBonus, settleProcessingTradition, educationTraditionBonus, settleEducationTradition,
} from '../primitiveArchiveProjectTradition.js';
import { irrigationGrainForFarmers } from '../primitiveArchiveWorkPolicy.js';
import { isAnnualMode, annualCensus } from '../primitiveArchiveCalendar.js';
import { harvestGrainLossForFarmers, isAnnualHarvestFailureYear } from '../primitiveArchiveAnnualHarvest.js';
import {
  DEFAULT_TRIBE_PROCESSING_PLAN, normalizeTribeProcessingPlan,
} from '../primitiveArchiveProcessing.js';
import { DEFAULT_TRIBE_EDUCATION_PLAN, normalizeTribeEducationPlan, STUDY_BONUS_POINTS } from '../primitiveArchiveEducation.js';
import { spendResources, addItems, hasResources, nextAvailableTech, livingParty } from './state.js';
import { projectPrereqsMet } from './projects.js';
import { addCivicProgress, activeCivicForState } from './advancement.js';
import { FOOD_RECOVERY_IDS, foodNutritionValue } from './food.js';

export function annualIrrigationActive(state) {
  return isAnnualMode(state) && Boolean(state.projects?.completed?.[IRRIGATION_PROJECT_ID]);
}

export function tribeProductionForDay(assignments, day, state = null) {
  const jobActive = (jobId) => {
    const job = TRIBE_JOBS.find((row) => row.id === jobId);
    return !job?.techId || !state || Boolean(state.research?.completed?.[job.techId]);
  };
  const foragers = Math.max(0, Number(assignments?.forager || 0));
  const hunters = Math.max(0, Number(assignments?.hunter || 0));
  const loggers = jobActive('logger') ? Math.max(0, Number(assignments?.logger || 0)) : 0;
  const herbalists = jobActive('herbalist') ? Math.max(0, Number(assignments?.herbalist || 0)) : 0;
  const trappers = jobActive('trapper') ? Math.max(0, Number(assignments?.trapper || 0)) : 0;
  const farmers = jobActive('farmer') ? Math.max(0, Number(assignments?.farmer || 0)) : 0;
  const irrigationGrain = annualIrrigationActive(state) ? irrigationGrainForFarmers(farmers) : 0;
  const harvestGrainLoss = isAnnualHarvestFailureYear(state, day) ? harvestGrainLossForFarmers(farmers) : 0;
  const herders = jobActive('herder') ? Math.max(0, Number(assignments?.herder || 0)) : 0;
  const fishers = jobActive('fisher') ? Math.max(0, Number(assignments?.fisher || 0)) : 0;
  const miners = jobActive('miner') ? Math.max(0, Number(assignments?.miner || 0)) : 0;
  const quarrymen = jobActive('quarryman') ? Math.max(0, Number(assignments?.quarryman || 0)) : 0;
  const today = Math.max(1, Number(day || 1));
  const entries = {
    wood: Math.ceil(foragers / 2) + loggers,
    fiber: (foragers >= 2 && today % 2 === 0 ? Math.floor(foragers / 2) : 0)
      + (loggers >= 2 && today % 3 === 0 ? Math.floor(loggers / 2) : 0),
    berry: Math.ceil(foragers / 2) + (herbalists >= 2 && today % 2 === 0 ? Math.floor(herbalists / 2) : 0),
    resin: loggers > 0 && today % 2 === 0 ? Math.ceil(loggers / 2) : 0,
    grain: farmers + irrigationGrain - harvestGrainLoss,
    herb: (farmers >= 2 && today % 3 === 0 ? Math.floor(farmers / 2) : 0) + Math.ceil(herbalists / 2),
    fish: Math.ceil(fishers / 2),
    bone: fishers >= 2 && today % 3 === 0 ? Math.floor(fishers / 2) : 0,
    milk: Math.ceil(herders / 2),
    meat: Math.floor(hunters / 2)
      + (hunters % 2 > 0 && today % 2 === 0 ? 1 : 0)
      + Math.ceil(trappers / 2)
      + (herders >= 2 && today % 2 === 0 ? Math.floor(herders / 2) : 0),
    hide: Math.floor(hunters / 2)
      + (hunters % 2 > 0 && today % 3 === 0 ? 1 : 0)
      + (trappers >= 2 && today % 2 === 0 ? Math.floor(trappers / 2) : 0)
      + (herders >= 2 && today % 3 === 0 ? Math.floor(herders / 2) : 0),
    sinew: trappers >= 2 && today % 3 === 0 ? Math.floor(trappers / 2) : 0,
    stone: Math.ceil(miners / 2) + quarrymen,
    metal_ore: isAnnualMode(state) ? miners : 0,
    clay: quarrymen > 0 && today % 2 === 0 ? Math.ceil(quarrymen / 2) : 0,
    flint: (miners >= 2 && today % 2 === 0 ? Math.floor(miners / 2) : 0)
      + (quarrymen >= 2 && today % 3 === 0 ? Math.floor(quarrymen / 2) : 0),
    obsidian_shard: miners >= 3 && today % 4 === 0 ? 1 : 0,
  };
  const gains = Object.fromEntries(Object.entries(entries).filter(([, qty]) => qty > 0));
  return { gains, irrigationGrain, harvestGrainLoss };
}

export function annualCommunitySupplySources(state) {
  return TRIBE_JOBS.flatMap(job => {
    const completed = job.techId ? { ...state.research.completed, [job.techId]: true } : state.research.completed;
    // Three workers at the common 12-period boundary expose every existing
    // periodic job output. Only resource IDs are advertised, never these quantities.
    const { gains } = tribeProductionForDay({ [job.id]: 3 }, 12, { ...state, research: { ...state.research, completed } });
    const resourceIds = Object.keys(gains);
    return resourceIds.length ? [{ id: job.id, label: job.name, resourceIds,
      researchRequirements: productionGuideResearchRequirements(state, ['SETTLEMENT', job.techId].filter(Boolean)) }] : [];
  });
}

export function growthTargetForPopulation(population) {
  return 5 + Math.max(1, Number(population || 1));
}

export function tribeCapacity(state) {
  return clamp(
    4
      + Number(state?.camp?.shelterLevel || 0) * 2
      + (state?.research?.completed?.SETTLEMENT ? 2 : 0)
      + (state?.research?.completed?.STATE_WORKFORCE ? 2 : 0)
      + (state?.research?.completed?.EARLY_EMPIRE ? 2 : 0)
      + Number(normalizeTribeState(state?.tribe).settlementLevel || 0) * 2,
    4,
    24,
  );
}

export function productionPeriod(state, offset = 0) {
  return (isAnnualMode(state) ? state.calendar.completedYears : Number(state.day || 1)) + offset;
}

export function productionReceiptPeriod(state) {
  return isAnnualMode(state) && state.calendar.completedYears > 0
    && state.tribe?.lastProduction?.day === state.calendar.lastSettledDay
    ? `${state.calendar.completedYears}년차` : `${state.tribe?.lastProduction?.day}일차`;
}

export function communityFoodNeed(state) {
  return isAnnualMode(state) ? annualCensus(state).foodNeed
    : Math.ceil(Number(state.tribe.population || 0) / 4) + lineageHousehold(state).extraRations;
}

export function forecastTribeFood(state, assignments = state.tribe.assignments, includeParty = false, firstOffset = 1) {
  // Current stock and job yields only: future actions, population/technology
  // changes and unearned project rewards are not promised in this forecast.
  const need = communityFoodNeed(state);
  const party = includeParty && !isAnnualMode(state) ? livingParty(state) : [];
  const nightlyHunger = isAnnualMode(state) ? 0 : Math.round(8 * difficultyPreset(state).hungerMultiplier);
  let inventory = { ...state.inventory };
  const days = [];
  for (let offset = 1; offset <= 2; offset += 1) {
    const day = productionPeriod(state, offset + firstOffset - 1);
    const { gains } = tribeProductionForDay(assignments, day, state);
    const stock = tribeFoodStock(inventory);
    const produced = tribeFoodStock(gains);
    const availableInventory = addItems(inventory, Object.entries(gains));
    const food = consumeTribeFood(availableInventory, need);
    inventory = food.inventory;
    // Automatic workers share these supplies with the student party. Count
    // only the nutrition of real food left after whole-item tribe rations;
    // do not promise cooking, future expeditions, medicine or new technology.
    const partyNeed = party.reduce((sum, member) => sum + Math.max(
      0, Number(member.hunger || 0) + nightlyHunger * offset - 45,
    ), 0);
    const partyNutrition = includeParty && !isAnnualMode(state) ? FOOD_RECOVERY_IDS.reduce((sum, itemId) => (
      sum + Number(inventory[itemId] || 0) * foodNutritionValue(state, itemId)
    ), 0) : 0;
    days.push({
      day,
      stock,
      produced,
      available: stock + produced,
      need,
      provided: food.provided,
      shortage: food.shortage,
      reserve: tribeFoodStock(inventory),
      spent: food.spent,
      ...(includeParty ? { partyNeed, partyNutrition, partyShortage: Math.max(0, partyNeed - partyNutrition) } : {}),
    });
  }
  return {
    days,
    totalShortage: days.reduce((sum, row) => sum + row.shortage, 0),
    ...(includeParty ? { partyShortage: days.reduce((sum, row) => sum + row.partyShortage, 0) } : {}),
  };
}

export function tribeWorkPolicyUnlocked(state) {
  if (isAnnualMode(state)) return true;
  // STATE_WORKFORCE is a civic. Old saves may still carry its authoritative
  // completion in the legacy research map, which normalizeCivics already reads.
  return Boolean(normalizeCivics(state.civics, state.research).completed?.STATE_WORKFORCE);
}

export function tribeWorkPolicyTargets(state) {
  const projects = normalizeProjectState(state.projects);
  const project = TRIBE_PROJECTS.find(row => row.id === projects.selectedProjectId);
  const canBuild = project && !projects.completed?.[project.id] && projectPrereqsMet(state, project)
    && (projects.resourceCommitted?.[project.id] || hasResources(state.inventory, project.cost || {}));
  const research = normalizeResearch(state.research);
  const selected = getTechnology(research.selectedTechId);
  const tech = researchSystemStatus(state).unlocked
    ? selected && !research.completed?.[selected.id] && prereqsMet(research, selected) ? selected : nextAvailableTech(research)
    : null;
  return { projectRemaining: canBuild ? Math.max(0, project.work - Number(projects.progress?.[project.id] || 0)) : 0,
    researchRemaining: tech ? Math.max(0, tech.cost - Number(research.progress?.[tech.id] || 0)) : 0 };
}

export const FOOD_PRESERVATION_COST = { meat: 2, resin: 1, berry: 1, herb: 1 };
export const FOOD_PRESERVATION_REWARD = [['packed_ration', 1]];
export const PRODUCTION_ACTION_RECIPES = {
  ...Object.fromEntries(['twine', 'book_craft_guide', 'book_camp_manual'].map(id => {
    const recipe = RECIPES.find(row => row.id === id);
    return [`annual_${id}`, { context: recipe.name, cost: recipe.requires,
      reward: Object.entries(recipe.reward) }];
  })),
  kiln: { context: '점토를 굽는 가마', cost: { clay: 2, wood: 1 }, reward: [['pottery', 2]] },
  weave: { context: '섬유를 엮는 베틀', cost: { fiber: 3 }, reward: [['woven_cloth', 1]] },
  smelt: { context: '광석을 녹이는 제련로', cost: { metal_ore: 2, wood: 2 }, reward: [['metal_ingot', 1]] },
  forge: { context: '주괴를 두드리는 단조장', cost: { metal_ingot: 1, wood: 1 }, reward: [['metal_tools', 1]] },
  mill: { context: '곡물을 가는 수차 제분소', cost: { grain: 3 }, reward: [['milled_grain', 2]] },
  paper: { context: '나무와 섬유를 종이로 만드는 제지소', cost: { wood: 1, fiber: 1 }, reward: [['paper', 2]] },
  preserve: { context: '식량을 보존하는 가공대', cost: FOOD_PRESERVATION_COST, reward: FOOD_PRESERVATION_REWARD },
};

export const CIVILIZATION_ACTION_DEFS = [
  { id: 'annual_twine', label: '끈 공동 제작', icon: 'primitive-weave', techId: 'CORDAGE', annualOnly: true, processingOnly: true },
  { id: 'annual_book_craft_guide', label: '제작 안내서 공동 제작', icon: 'primitive-paper', techId: 'BOOKCRAFT', annualOnly: true, processingOnly: true },
  { id: 'annual_book_camp_manual', label: '캠프 운영서 공동 제작', icon: 'primitive-paper', techId: 'BOOKCRAFT', annualOnly: true, processingOnly: true },
  { id: 'survey', label: '지도 답사', icon: 'primitive-survey', techId: 'CARTOGRAPHY', staminaCost: 18, hungerAdd: 3 },
  { id: 'patrol', label: '순찰', icon: 'primitive-patrol', techId: 'MILITARY_TRADITION', staminaCost: 14, hungerAdd: 3 },
  { id: 'drill', label: '훈련 태세', icon: 'primitive-drill', techId: 'MILITARY_TRAINING', staminaCost: 18, hungerAdd: 3 },
  { id: 'treatment', label: '치료', icon: 'primitive-treatment', techId: 'MEDICAL_CORPUS', staminaCost: 8, hungerAdd: 1 },
  { id: 'festival', label: '축제', icon: 'primitive-festival', techId: 'DRAMA', staminaCost: 10, hungerAdd: 2 },
  { id: 'season_plan', label: '계절 대비', icon: 'primitive-season-plan', techId: 'CALENDAR', staminaCost: 10, hungerAdd: 2 },
  { id: 'debate', label: '학술 토론', icon: 'primitive-debate', techId: 'BASIC_PHILOSOPHY', staminaCost: 12, hungerAdd: 2 },
  { id: 'irrigation', label: '관개 정비', icon: 'primitive-irrigation', techId: 'IRRIGATION', staminaCost: 16, hungerAdd: 2 },
  { id: 'kiln', label: '가마 굽기', icon: 'primitive-kiln', techId: 'POTTERY', staminaCost: 12, hungerAdd: 2 },
  { id: 'weave', label: '방직', icon: 'primitive-weave', techId: 'CORDAGE', staminaCost: 12, hungerAdd: 2 },
  { id: 'smelt', label: '제련', icon: 'primitive-smelt', techId: 'BRONZE_WORKING', staminaCost: 18, hungerAdd: 3 },
  { id: 'forge', label: '단조', icon: 'primitive-forge', techId: 'EARLY_IRONWORKING', staminaCost: 18, hungerAdd: 3 },
  { id: 'mill', label: '제분', icon: 'primitive-mill', techId: 'WATERMILL', staminaCost: 12, hungerAdd: 2 },
  { id: 'paper', label: '제지', icon: 'primitive-paper', techId: 'PAPERMAKING', staminaCost: 12, hungerAdd: 2 },
  { id: 'preserve', label: '식량 보존', icon: 'primitive-preserve', techId: 'FOOD_STORAGE', staminaCost: 14, hungerAdd: 2 },
  { id: 'road', label: '도로 정비', icon: 'primitive-road', techId: 'ROAD_BUILDING', staminaCost: 18, hungerAdd: 3 },
  { id: 'trade_route', label: '교역로 개설', icon: 'primitive-trade-route', techId: 'EARLY_CURRENCY', staminaCost: 14, hungerAdd: 2 },
  { id: 'market', label: '시장 거래', icon: 'primitive-market', techId: 'EARLY_CURRENCY', staminaCost: 10, hungerAdd: 1 },
  { id: 'settlement', label: '정착지 확장', icon: 'primitive-settlement', techId: 'SETTLEMENT', staminaCost: 20, hungerAdd: 3 },
  { id: 'voyage', label: '항해 답사', icon: 'primitive-voyage', techId: 'BASIC_SAILING', staminaCost: 20, hungerAdd: 4 },
];

export function processingPlanFor(state) {
  return Object.hasOwn(state.tribe || {}, 'processingPlan')
    ? normalizeTribeProcessingPlan(state.tribe.processingPlan) : DEFAULT_TRIBE_PROCESSING_PLAN;
}

function paperInventoryQuantity(inventory) {
  const quantity = Object.hasOwn(inventory || {}, 'paper') ? inventory.paper : 0;
  return typeof quantity === 'number' && Number.isFinite(quantity)
    && quantity >= 0 && quantity <= Number.MAX_SAFE_INTEGER ? quantity : null;
}

function processingInventoryQuantity(inventory, itemId) {
  // Paper is a new resource with no legacy string/boolean stock format.
  if (itemId === 'paper') return paperInventoryQuantity(inventory);
  const quantity = Number(inventory?.[itemId] ?? 0);
  return Number.isFinite(quantity) && quantity >= 0 && quantity <= Number.MAX_SAFE_INTEGER ? quantity : null;
}

export function productionGuideResearchRequirements(state, technologyIds) {
  return [...new Set(technologyIds)].map(technologyId => ({ technologyId,
    name: getTechnology(technologyId)?.name || technologyId,
    completed: Boolean(state.research?.completed?.[technologyId]) }));
}

export function educationPlanFor(state) {
  return Object.hasOwn(state.tribe || {}, 'educationPlan')
    ? normalizeTribeEducationPlan(state.tribe.educationPlan) : DEFAULT_TRIBE_EDUCATION_PLAN;
}

export function tribeEducationUnlocked(state) {
  return Boolean(normalizeCivics(state.civics, state.research).completed.PUBLIC_EDUCATION);
}

export function tribeEducationCalculation(state, tribe) {
  const plan = educationPlanFor(state);
  const scholars = Number(tribe.assignments.scholar || 0);
  const paperStock = paperInventoryQuantity(state.inventory);
  const unlocked = tribeEducationUnlocked(state);
  const civic = civicsSystemStatus(state).unlocked ? activeCivicForState(state) : null;
  const civics = normalizeCivics(state.civics, state.research);
  const progressBefore = civic ? Number(civics.progress[civic.id] || 0) : 0;
  const remaining = civic ? Math.max(0, civic.cost - progressBefore) : 0;
  const blockedReason = state.ended ? '종료된 문명에서는 공교육을 운영하지 않습니다.'
    : !plan.teachers ? '공교육 계획이 꺼져 있습니다.'
      : !unlocked ? '사회 제도 「공교육」을 완료해야 운영할 수 있습니다.'
        : !scholars ? '직접 배치한 기록대 일손이 없습니다.'
          : !civic || !remaining ? '진행 가능한 미완료 사회 제도가 없습니다.'
            : paperStock === null ? '종이 재고 수량을 확인할 수 없어 수업을 중단했습니다.'
              : paperStock < 1 ? '종이가 부족합니다. 가공대의 제지 계획과 나무·섬유 비축을 확인하세요.' : '';
  const teachers = blockedReason ? 0
    : Math.min(plan.teachers, scholars, Math.floor(paperStock), Math.ceil(remaining / 2));
  const requestedPoints = teachers * 2;
  const expectedPoints = Math.min(remaining, requestedPoints);
  const generalScholars = scholars - teachers;
  const statusText = blockedReason || `교원 ${teachers}명 · 종이 ${teachers}장으로 ${civic.name} 최대 +${expectedPoints}CP. 일반 연구 일손 ${generalScholars}명. 목표 잔여 진척·종이·실제 인원 안에서 운영합니다.`;
  return { plan, scholars, paperStock, unlocked, civic, progressBefore, teachers, generalScholars,
    requestedPoints, expectedPoints, blockedReason, statusText };
}

export function settleTribeEducation(state, tribe) {
  const calculation = tribeEducationCalculation(state, tribe);
  const { plan, scholars, paperStock, civic, progressBefore, teachers, requestedPoints } = calculation;
  // Disabled plans preserve the old labor allocation and do not invent history.
  const pending = state.projectTradition?.pending?.kind === 'education' ? state.projectTradition.pending : null;
  if (!plan.teachers) return { state: pending ? settleEducationTradition(state) : state, teachers: 0, receipt: null };
  let next = teachers ? addCivicProgress(state, civic.id, requestedPoints, '공교육', { silent: true }) : state;
  const baseAfter = civic ? Number(normalizeCivics(next.civics, next.research).progress[civic.id] || 0) : 0;
  const basePoints = Math.max(0, baseAfter - progressBefore);
  const actualTeachers = basePoints > 0 ? teachers : 0;
  if (actualTeachers) next = { ...next, inventory: { ...next.inventory, paper: paperStock - actualTeachers } };
  const traditionArgs = { civicId: civic?.id || '', teachersRequested: plan.teachers, teachers: actualTeachers,
    paperSpent: actualTeachers, basePoints, progressBefore, remainingNeed: civic ? Math.max(0, civic.cost - progressBefore) : 0 };
  const eligibleBonus = pending ? educationTraditionBonus(next, traditionArgs) : 0;
  if (eligibleBonus > 0) next = addCivicProgress(next, civic.id, STUDY_BONUS_POINTS, '선조의 공교육 전승', { silent: true });
  const progressAfter = civic ? Number(normalizeCivics(next.civics, next.research).progress[civic.id] || 0) : 0;
  const bonusPoints = Math.max(0, progressAfter - baseAfter);
  const appliedPoints = Math.max(0, progressAfter - progressBefore);
  if (pending) next = settleEducationTradition(next, { ...traditionArgs, bonusPoints, progressAfter });
  const receipt = { teachersRequested: plan.teachers, scholarsAvailable: scholars,
    teachers: actualTeachers, generalScholars: scholars - actualTeachers, civicId: civic?.id || '',
    progressBefore, progressAfter, requestedPoints: actualTeachers ? requestedPoints + bonusPoints : 0, appliedPoints,
    paperBefore: paperStock, paperAfter: actualTeachers ? paperStock - actualTeachers : paperStock,
    spent: actualTeachers ? { paper: actualTeachers } : {},
    reason: actualTeachers ? calculation.statusText
      : calculation.blockedReason || '실제 진척을 적용하지 못해 종이를 소비하지 않고 기록대 일손을 일반 연구로 돌렸습니다.',
    ...(pending ? { basePoints, traditionPoints: bonusPoints, traditionFounderId: pending.founderId } : {}) };
  return { state: next, teachers: actualTeachers, receipt };
}

// Preview current stock only. The same calculation runs on the actual stock
// remaining after all existing morning work and communal/household meals.
export function tribeProcessingCalculation(state, tribe = normalizeTribeState(state.tribe)) {
  const plan = processingPlanFor(state);
  const workers = Number(tribe.assignments.artisan || 0);
  const recipe = PRODUCTION_ACTION_RECIPES[plan.actionId];
  const profile = CIVILIZATION_ACTION_DEFS.find(row => row.id === plan.actionId);
  const outputItemId = recipe?.reward[0]?.[0] || '';
  const outputQuantity = Number(recipe?.reward[0]?.[1] || 0);
  const currentStock = processingInventoryQuantity(state.inventory, outputItemId);
  const materials = recipe ? Object.fromEntries(Object.keys(recipe.cost).map(id =>
    [id, processingInventoryQuantity(state.inventory, id)])) : {};
  const invalidMaterial = Object.keys(materials).find(id => materials[id] === null);
  const blockedReason = state.ended ? '종료된 문명에서는 공동체 가공을 실행하지 않습니다.'
    : !recipe ? '가공 계획이 꺼져 있습니다.'
      : profile?.annualOnly && !isAnnualMode(state) ? '연간 공동체 운영에서만 실행할 수 있는 가공입니다.'
      : currentStock === null ? `${itemName(outputItemId)} 재고 수량을 확인할 수 없어 가공을 중단했습니다.`
        : invalidMaterial ? `${itemName(invalidMaterial)} 재료 재고 수량이 유효하지 않아 가공을 중단했습니다.`
      : !state.research?.completed?.SETTLEMENT ? '정착 연구가 필요합니다.'
        : !state.research?.completed?.[profile.techId] ? `${getTechnology(profile.techId)?.name || profile.techId} 연구가 필요합니다.`
          : workers <= 0 ? '직접 배치한 가공대 일손이 없습니다.'
            : currentStock >= plan.targetStock ? '목표 재고에 도달했습니다.' : '';
  const materialBatches = recipe && !invalidMaterial ? Math.min(...Object.entries(recipe.cost).map(([id, quantity]) =>
    Math.floor(materials[id] / quantity))) : 0;
  const neededBatches = outputQuantity > 0 && currentStock !== null ? Math.max(0, Math.ceil((plan.targetStock - currentStock) / outputQuantity)) : 0;
  const safeStockBatches = outputQuantity > 0 && currentStock !== null ? Math.max(0, Math.floor((Number.MAX_SAFE_INTEGER - currentStock) / outputQuantity)) : 0;
  const batches = blockedReason ? 0 : Math.max(0, Math.min(workers, materialBatches, neededBatches, safeStockBatches));
  const stockAfter = currentStock + batches * outputQuantity;
  let reason = blockedReason;
  if (!reason && stockAfter >= plan.targetStock) {
    const rounded = stockAfter > plan.targetStock ? `, 묶음 생산으로 ${stockAfter - plan.targetStock}개 초과` : '';
    reason = `${batches}묶음 생산. 목표 ${plan.targetStock}개 도달: ${currentStock}→${stockAfter}개${rounded}.`;
  }
  if (!reason) {
    const limits = [];
    const constrained = Object.entries(recipe.cost).filter(([id, quantity]) =>
      materials[id] - quantity * batches < quantity);
    if (constrained.length) limits.push(`재료 부족: ${constrained.map(([id, quantity]) =>
      `${itemName(id)} 잔여 ${materials[id] - quantity * batches}개(다음 묶음 ${quantity}개 필요)`).join(', ')}`);
    if (batches === workers) limits.push(`${isAnnualMode(state) ? '연간' : '하루'} 일손 한도: 가공대 ${workers}명 × 1묶음`);
    if (batches === safeStockBatches) limits.push('안전한 재고 수량 한도로 추가 묶음 중단');
    reason = `${batches}묶음 생산. ${limits.join(' · ')}.`;
  }
  return { plan, workers, recipe, profile, outputItemId, outputQuantity, currentStock, batches, reason, blockedReason,
    available: Boolean(recipe && (!profile?.annualOnly || isAnnualMode(state))
      && state.research?.completed?.SETTLEMENT && state.research?.completed?.[profile.techId]),
    quantityValid: currentStock !== null && !invalidMaterial, materialBatches, neededBatches, safeStockBatches };
}

export function settleTribeProcessing(state) {
  const calculation = tribeProcessingCalculation(state);
  const { plan, workers, recipe, currentStock, batches: baseBatches, outputItemId } = calculation;
  const hasProcessingReservation = state.projectTradition?.pending?.kind === 'processing';
  const traditionArgs = { actionId: plan.actionId, targetStock: plan.targetStock, workers, baseBatches,
    available: calculation.available, quantityValid: calculation.quantityValid,
    materialBatches: calculation.materialBatches, neededBatches: calculation.neededBatches, safeStockBatches: calculation.safeStockBatches };
  // Off plans preserve the old economy and do not fabricate historic receipts.
  if (!plan.actionId) return hasProcessingReservation ? settleProcessingTradition(state, traditionArgs) : state;
  const bonusBatches = !hasProcessingReservation || calculation.blockedReason ? 0 : processingTraditionBonus(state, traditionArgs);
  const batches = baseBatches + bonusBatches;
  const spent = batches ? Object.fromEntries(Object.entries(recipe.cost).map(([id, count]) => [id, count * batches])) : {};
  const gains = batches ? Object.fromEntries(recipe.reward.map(([id, count]) => [id, count * batches])) : {};
  const inventory = batches ? addItems(spendResources(state.inventory, spent), Object.entries(gains)) : state.inventory;
  const stockAfter = processingInventoryQuantity(inventory, outputItemId);
  const reason = bonusBatches ? `${batches}묶음 생산: 기본 ${baseBatches} + 전승 1. 추가 재료를 전액 지불했습니다. ${stockAfter >= plan.targetStock ? `목표 ${plan.targetStock}개에 도달했습니다.` : isAnnualMode(state) ? '연간 기본 작업과 예약 전승 1회 한도입니다.' : '하루 기본 작업과 예약 전승 1회 한도입니다.'}` : calculation.reason;
  const processing = { actionId: plan.actionId, targetStock: plan.targetStock, workers, batches,
    stockBefore: currentStock, stockAfter, spent, gains, reason, ...(bonusBatches ? { bonusBatches } : {}) };
  const next = { ...state, inventory, tribe: { ...state.tribe,
    lastProduction: { ...state.tribe.lastProduction, processing } } };
  return hasProcessingReservation ? settleProcessingTradition(next, { ...traditionArgs, bonusBatches, batches,
    stockBefore: currentStock, stockAfter, spent, gains }) : next;
}
