import { RECIPES, RESEARCH_PROJECTS, FACILITIES, clamp } from '../tonkatsuTeacherData.js';
import { normalizeState, addLog } from './state.js';
import { buildFacilityContext } from './kitchen.js';

export function nextDayAction(state) {
  const current = normalizeState(state);
  const ctx = buildFacilityContext(current);
  const shardBonus = Math.max(0, Math.round(Number(ctx.recipeShardBonus || 0)));
  const students = current.students.map((student) => ({
    ...student,
    currentHp: clamp(Number(student.currentHp || 0) + 18, 0, student.hp),
    morale: clamp(Number(student.morale || 0) - 4, 0, 100),
    meal: '',
  }));
  const ended = current.day >= 14;
  return addLog({
    ...current,
    day: current.day + 1,
    dailyOrdersFulfilled: 0,
    recipeShards: Number(current.recipeShards || 0) + shardBonus,
    students,
    ended,
  }, ended
    ? '2주 운영 리포트가 완성됐습니다. 결과를 전적에 기록하세요.'
    : `새 영업일이 시작됐습니다. 학생들이 회복하고 사기가 조금 가라앉았습니다.${shardBonus ? ` 코스메틱 보너스로 레시피 조각 +${shardBonus}.` : ''}`);
}

export function setBusinessModeAction(state, mode) {
  const current = normalizeState(state);
  const ctx = buildFacilityContext(current);
  const nextMode = mode === 'delivery' ? 'delivery' : 'hall';
  if (nextMode === 'delivery' && !ctx.deliveryUnlocked) return addLog(current, '배달 창구 Lv.2가 필요합니다.');
  return addLog({ ...current, businessMode: nextMode }, `영업 방식을 ${nextMode === 'delivery' ? '배달' : '홀 영업'}로 변경했습니다.`);
}

export function upgradeFacilityAction(state, facilityId) {
  const current = normalizeState(state);
  const facility = FACILITIES.find((item) => item.id === facilityId) || FACILITIES[0];
  const level = Number(current.facilityLevels[facility.id] || 1);
  if (level >= facility.maxLevel) return addLog(current, `${facility.name}은 이미 최대 레벨입니다.`);
  const nextLevel = level + 1;
  const spec = facility.levels.find((item) => item.level === nextLevel);
  const cost = Number(spec?.gold || 0);
  if (Number(current.gold || 0) < cost) return addLog(current, `${facility.name} Lv.${nextLevel} 업그레이드 실패. ${cost}G가 필요합니다.`);
  return addLog({
    ...current,
    gold: current.gold - cost,
    facilityLevels: { ...current.facilityLevels, [facility.id]: nextLevel },
    counters: { ...current.counters, facilityUpgrades: Number(current.counters.facilityUpgrades || 0) + 1 },
  }, `${facility.name}을 Lv.${nextLevel}로 업그레이드했습니다.`);
}

export function researchRecipeAction(state, recipeId) {
  const current = normalizeState(state);
  const project = RESEARCH_PROJECTS.find((item) => item.recipeId === recipeId);
  const recipe = RECIPES.find((item) => item.id === recipeId);
  if (!project || !recipe) return addLog(current, '연구할 레시피를 찾을 수 없습니다.');
  if (current.unlockedRecipeIds.includes(recipeId)) return addLog(current, `${recipe.name}은 이미 해금됐습니다.`);
  if (Number(current.gold || 0) < project.gold) return addLog(current, `${project.name} 실패. 골드 ${project.gold}G가 필요합니다.`);
  if (Number(current.recipeShards || 0) < project.recipeShards) return addLog(current, `${project.name} 실패. 레시피 조각 ${project.recipeShards}개가 필요합니다.`);
  return addLog({
    ...current,
    gold: current.gold - project.gold,
    recipeShards: current.recipeShards - project.recipeShards,
    unlockedRecipeIds: [...current.unlockedRecipeIds, recipeId],
    counters: { ...current.counters, researches: Number(current.counters.researches || 0) + 1 },
  }, `${project.name} 완료. ${recipe.name}을 사용할 수 있습니다.`);
}

export function fulfillDailyOrdersAction(state) {
  const current = normalizeState(state);
  const ctx = buildFacilityContext(current);
  let remaining = ctx.dailyOrdersRemaining;
  if (!remaining) return addLog(current, '오늘 영업 주문을 모두 처리했습니다. 다음 영업일에 다시 주문을 받을 수 있습니다.');
  let mealTokens = { ...current.mealTokens };
  let gold = Number(current.gold || 0);
  let reputation = Number(current.reputation || 0);
  let sold = 0;
  const candidates = Object.entries(mealTokens)
    .filter(([, qty]) => Number(qty || 0) > 0)
    .map(([recipeId, qty]) => ({ recipe: RECIPES.find((item) => item.id === recipeId), qty: Number(qty || 0) }))
    .filter((row) => row.recipe)
    .sort((a, b) => b.recipe.sellPrice - a.recipe.sellPrice);

  candidates.forEach((row) => {
    if (remaining <= 0) return;
    const amount = Math.min(remaining, row.qty);
    if (amount <= 0) return;
    remaining -= amount;
    sold += amount;
    mealTokens = { ...mealTokens, [row.recipe.id]: Number(mealTokens[row.recipe.id] || 0) - amount };
    gold += Math.round(row.recipe.sellPrice * amount * ctx.goldMultFromOrders);
    reputation += Math.max(1, Math.round(row.recipe.power / 10)) * amount;
  });

  if (!sold) return addLog(current, '처리할 영업 주문이 없습니다. 먼저 메뉴를 준비하세요.');
  return addLog({
    ...current,
    gold,
    reputation,
    mealTokens,
    dailyOrdersFulfilled: current.dailyOrdersFulfilled + sold,
    counters: {
      ...current.counters,
      sold: Number(current.counters.sold || 0) + sold,
      orders: Number(current.counters.orders || 0) + sold,
    },
  }, `일일 주문 ${sold}건을 처리했습니다. 영업 배율 x${ctx.goldMultFromOrders.toFixed(2)}`);
}

export function facilityRows(state) {
  const current = normalizeState(state);
  return FACILITIES.map((facility) => {
    const level = Number(current.facilityLevels[facility.id] || 1);
    const next = facility.levels.find((item) => item.level === level + 1);
    return {
      ...facility,
      level,
      maxed: level >= facility.maxLevel,
      nextCost: next?.gold || 0,
      canUpgrade: Boolean(next) && Number(current.gold || 0) >= Number(next.gold || 0),
    };
  });
}

export function researchRows(state) {
  const current = normalizeState(state);
  return RESEARCH_PROJECTS.map((project) => {
    const recipe = RECIPES.find((item) => item.id === project.recipeId);
    const done = current.unlockedRecipeIds.includes(project.recipeId);
    return {
      ...project,
      recipeName: recipe?.name || project.recipeId,
      done,
      canResearch: !done && Number(current.gold || 0) >= project.gold && Number(current.recipeShards || 0) >= project.recipeShards,
    };
  });
}
