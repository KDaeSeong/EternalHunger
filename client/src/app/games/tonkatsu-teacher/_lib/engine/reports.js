import { INGREDIENTS, RECIPES, clamp } from '../tonkatsuTeacherData.js';
import { normalizeState, hasIngredients, averageStudents } from './state.js';
import { buildFacilityContext, methodRows, recipeRows, inventoryCount } from './kitchen.js';
import { battleForecast } from './training.js';
import { facilityRows, researchRows } from './business.js';
import { tournamentPreview } from './tournament.js';
import { judgeSummary } from './judge.js';
import { cosmeticRows } from './cosmetics.js';

export function mealTokenCount(state) {
  return Object.values(state.mealTokens).reduce((sum, qty) => sum + Number(qty || 0), 0);
}

function buildOperationAction(id, title, detail, priority = 'medium') {
  return { id, title, detail, priority };
}

function buildTutorialStep(id, title, detail, done, progressPct, actionHint) {
  return {
    id,
    title,
    detail,
    done: Boolean(done),
    progressPct: Math.round(clamp(progressPct, 0, 100)),
    actionHint,
  };
}

function buildBalanceRow(id, label, value, pct, tone, detail) {
  return {
    id,
    label,
    value,
    pct: Math.round(clamp(pct, 0, 100)),
    tone,
    detail,
  };
}

function buildProductionRow(id, title, trigger, detail, pct, tone = 'ready') {
  return {
    id,
    title,
    trigger,
    detail,
    pct: Math.round(clamp(pct, 0, 100)),
    tone,
  };
}

export function operationsReportForState(state) {
  const current = normalizeState(state);
  const ctx = buildFacilityContext(current);
  const recipes = recipeRows(current);
  const facilities = facilityRows(current);
  const researches = researchRows(current);
  const judge = judgeSummary(current);
  const tokenTotal = mealTokenCount(current);
  const ingredientTotal = inventoryCount(current);
  const unlockedRecipes = recipes.filter((recipe) => recipe.unlocked);
  const lockedRecipes = recipes.length - unlockedRecipes.length;
  const craftableRecipes = unlockedRecipes
    .filter((recipe) => Number(current.gold || 0) >= Number(recipe.craftCost || 0) && hasIngredients(current.inventory, recipe.needs))
    .sort((a, b) => Number(b.sellPrice || 0) - Number(a.sellPrice || 0));
  const bestCraftable = craftableRecipes[0] || null;
  const readyResearch = researches.find((project) => !project.done && project.canResearch) || null;
  const readyFacility = facilities.find((facility) => !facility.maxed && facility.canUpgrade) || null;
  const readyCosmetic = cosmeticRows(current).find((cosmetic) => !cosmetic.owned && cosmetic.canBuy) || null;
  const bestStudent = current.students.slice().sort((a, b) => (
    (Number(b.currentHp || 0) / Math.max(1, Number(b.hp || 1))) * 40 + Number(b.morale || 0)
    - ((Number(a.currentHp || 0) / Math.max(1, Number(a.hp || 1))) * 40 + Number(a.morale || 0))
  ))[0] || current.students[0];
  const battleChancePct = bestStudent ? battleForecast(current, bestStudent.id).chancePct : 0;
  const tournamentRecipe = bestCraftable || unlockedRecipes.slice().sort((a, b) => Number(b.power || 0) - Number(a.power || 0))[0] || RECIPES[0];
  const tournament = tournamentPreview(current, tournamentRecipe.id, 'rookie');
  const facilityTotal = facilities.reduce((sum, facility) => sum + Number(facility.level || 0), 0);
  const craftedCount = Number(current.counters?.crafted || 0);
  const soldCount = Number(current.counters?.sold || 0);
  const suppliedCount = Number(current.counters?.supplied || 0);
  const battleCount = Number(current.counters?.battles || 0);
  const growthCount = Number(current.counters?.facilityUpgrades || 0) + Number(current.counters?.researches || 0);
  const ingredientCostMap = INGREDIENTS.reduce((map, item) => ({ ...map, [item.id]: Number(item.price || 0) }), {});
  const loopRecipe = bestCraftable || unlockedRecipes[0] || RECIPES[0];
  const loopInputCost = Object.entries(loopRecipe.needs || {}).reduce((sum, [id, qty]) => sum + Number(ingredientCostMap[id] || 0) * Number(qty || 0), 0) + Number(loopRecipe.craftCost || 0);
  const loopOutputGold = Math.round(Number(loopRecipe.sellPrice || 0) * Math.max(1, Number(loopRecipe.yieldTokens || 1)) * Number(ctx.goldMultFromOrders || 1));
  const loopMargin = loopOutputGold - loopInputCost;
  const avgMorale = averageStudents(current, 'morale');
  const avgHpPct = Math.round(current.students.reduce((sum, student) => (
    sum + (Number(student.currentHp || 0) / Math.max(1, Number(student.hp || 1))) * 100
  ), 0) / Math.max(1, current.students.length));
  const readinessPct = Math.round(clamp(
    20
      + (unlockedRecipes.length / Math.max(1, recipes.length)) * 22
      + Math.min(18, tokenTotal * 4)
      + Math.min(14, facilityTotal * 1.4)
      + Math.min(12, Number(current.floor || 1) * 1.8)
      + avgMorale * 0.08
      + (judge.accuracy || 0) * 0.04,
    0,
    100,
  ));
  const recommendations = [];

  if (current.ended) {
    recommendations.push(buildOperationAction('record', '운영 기록', '2주 운영이 끝났습니다. 전적에 기록하고 새 운영을 시작할 차례입니다.', 'high'));
  } else if (tokenTotal > 0) {
    recommendations.push(buildOperationAction('orders', '일일 주문 처리', `준비된 메뉴 ${tokenTotal}개를 먼저 판매해 골드와 평판을 회수하세요.`, 'high'));
  } else if (bestCraftable) {
    recommendations.push(buildOperationAction('craft', '메뉴 제작', `${bestCraftable.name} 제작이 가능합니다. 판매가 ${bestCraftable.sellPrice}G라 회전율이 좋습니다.`, 'high'));
  } else {
    const missingRecipe = unlockedRecipes.find((recipe) => !hasIngredients(current.inventory, recipe.needs)) || RECIPES[0];
    recommendations.push(buildOperationAction('buy', '재료 매입', `${missingRecipe.name} 재료를 채우면 제작 루프를 다시 돌릴 수 있습니다.`, 'high'));
  }

  if (readyResearch) {
    recommendations.push(buildOperationAction('research', '레시피 연구', `${readyResearch.name}를 바로 진행할 수 있습니다. 메뉴 풀이 넓어집니다.`, 'medium'));
  }
  if (readyFacility) {
    recommendations.push(buildOperationAction('facility', '시설 강화', `${readyFacility.name} Lv.${Number(readyFacility.level || 1) + 1} 업그레이드가 가능합니다.`, 'medium'));
  }
  if (readyCosmetic) {
    recommendations.push(buildOperationAction('cosmetic', '코스메틱 구매', `${readyCosmetic.name} 구매가 가능합니다. ${readyCosmetic.effectText}`, 'medium'));
  }
  if (bestStudent && battleChancePct >= 55) {
    recommendations.push(buildOperationAction('battle', '전투 진행', `${bestStudent.name} 기준 ${current.floor}층 예상 승률이 ${battleChancePct}%입니다.`, 'medium'));
  } else if (bestStudent) {
    recommendations.push(buildOperationAction('feed', '학생 회복', `${bestStudent.name} 기준 승률이 ${battleChancePct}%라 배식 후 전투가 낫습니다.`, 'medium'));
  }
  if (tournament.win) {
    recommendations.push(buildOperationAction('tournament', '루키 대회 출전', `${tournamentRecipe.name} 예상 점수 ${tournament.total}점으로 우승권입니다.`, 'low'));
  }

  const tutorialRows = [
    buildTutorialStep('buy', '재료 매입', '돈카츠 제작 재료를 최소 5칸 확보합니다.', ingredientTotal >= 5 || craftedCount > 0, ingredientTotal / 5 * 100, '재료 상점에서 돼지고기와 빵가루를 먼저 채우세요.'),
    buildTutorialStep('craft', '첫 메뉴 제작', '기본 돈카츠나 샐러드를 만들어 판매 가능한 메뉴를 확보합니다.', craftedCount > 0 || tokenTotal > 0 || soldCount > 0, Math.max(craftedCount, tokenTotal) * 100, '주방/영업 탭에서 메뉴 제작을 누르세요.'),
    buildTutorialStep('sell', '영업 매출 회수', '준비된 메뉴를 팔거나 일일 주문으로 골드를 회수합니다.', soldCount > 0, soldCount / 3 * 100, '준비 메뉴가 생기면 일일 주문 처리를 우선 실행하세요.'),
    buildTutorialStep('feed', '학생 배식', '전투 전에 선호 태그가 맞는 메뉴를 배식해 HP와 사기를 올립니다.', suppliedCount > 0 || battleCount > 0, suppliedCount * 100, '학생/전투 탭에서 선택 메뉴 배식을 실행하세요.'),
    buildTutorialStep('battle', '첫 전투', '배식 후 예상 승률이 안정권이면 전투 보상을 회수합니다.', battleCount > 0, battleCount * 100, '예상 승률 55% 이상일 때 전투 진행이 효율적입니다.'),
    buildTutorialStep('growth', '시설 또는 연구', '골드와 조각을 써서 시설/레시피 중 하나를 확장합니다.', growthCount > 0, growthCount * 100, '성장/대회 탭에서 강화 가능 항목을 먼저 확인하세요.'),
  ];
  const tutorialPct = Math.round(tutorialRows.reduce((sum, row) => sum + Number(row.progressPct || 0), 0) / Math.max(1, tutorialRows.length));
  const balanceRows = [
    buildBalanceRow('economy', '제작 마진', `${loopRecipe.name} ${loopMargin >= 0 ? '+' : ''}${loopMargin}G`, 50 + loopMargin / 4, loopMargin >= 80 ? 'good' : loopMargin >= 20 ? 'watch' : 'risk', `투입 ${loopInputCost}G / 주문 매출 ${loopOutputGold}G 기준입니다.`),
    buildBalanceRow('storage', '보관 압박', `${ingredientTotal}/${ctx.storageCap}`, 100 - (ingredientTotal / Math.max(1, ctx.storageCap)) * 65, ingredientTotal >= ctx.storageCap ? 'risk' : ingredientTotal >= ctx.storageCap * 0.8 ? 'watch' : 'good', '보관 한도에 가까우면 제작 또는 시설 강화가 우선입니다.'),
    buildBalanceRow('student', '학생 컨디션', `${avgHpPct}% HP / 사기 ${avgMorale}`, (avgHpPct + avgMorale) / 2, avgHpPct < 45 ? 'risk' : avgMorale < 45 ? 'watch' : 'good', 'HP와 사기가 낮으면 배식 후 다음 전투를 진행하세요.'),
    buildBalanceRow('battle', '전투 난이도', `${battleChancePct}%`, battleChancePct, battleChancePct >= 65 ? 'good' : battleChancePct >= 45 ? 'watch' : 'risk', `추천 학생 ${bestStudent?.name || '없음'} 기준 ${current.floor}층 예상입니다.`),
    buildBalanceRow('tournament', '대회 격차', `${tournament.total}/${tournament.tier.targetScore}`, 50 + (tournament.total - tournament.tier.targetScore) * 1.2, tournament.win ? 'good' : tournament.total >= tournament.tier.targetScore - 18 ? 'watch' : 'risk', `${tournamentRecipe.name} 루키 대회 미리보기입니다.`),
    buildBalanceRow('judge', '심사 표본', `${judge.judged}판 / ${judge.accuracy}%`, Math.min(100, judge.judged * 7 + judge.accuracy * 0.4), judge.judged >= 10 && judge.accuracy >= 55 ? 'good' : judge.judged >= 5 ? 'watch' : 'risk', '심사 표본이 쌓이면 대회 판정 감각을 검증할 수 있습니다.'),
  ];
  const balanceScore = Math.round(balanceRows.reduce((sum, row) => sum + Number(row.pct || 0), 0) / Math.max(1, balanceRows.length));

  return {
    headline: current.ended
      ? '운영 종료'
      : readinessPct >= 75
        ? '확장 가능'
        : readinessPct >= 50
          ? '운영 안정'
          : '재료 회전 필요',
    readinessPct,
    tutorialPct,
    balanceScore,
    riskLabel: avgHpPct < 45 ? '학생 회복 필요' : ingredientTotal >= ctx.storageCap ? '보관 한도 초과' : tokenTotal > 0 ? '판매 대기' : '정상',
    tutorialRows,
    balanceRows,
    businessRows: [
      { label: '영업 방식', value: current.businessMode === 'delivery' ? '배달' : '홀' },
      { label: '주문 처리량', value: ctx.dailyOrders },
      { label: '보관 한도', value: `${ingredientTotal}/${ctx.storageCap}` },
      { label: '준비 메뉴', value: tokenTotal },
    ],
    kitchenRows: [
      { label: '제작 가능', value: `${craftableRecipes.length}/${unlockedRecipes.length}` },
      { label: '해금 메뉴', value: `${unlockedRecipes.length}/${recipes.length}` },
      { label: '잠김 메뉴', value: lockedRecipes },
      { label: '최고 제작 후보', value: bestCraftable?.name || '재료 부족' },
    ],
    growthRows: [
      { label: '시설 레벨 합', value: facilityTotal },
      { label: '연구 가능', value: readyResearch ? readyResearch.name : '없음' },
      { label: '강화 가능', value: readyFacility ? readyFacility.name : '없음' },
      { label: '심사 정확도', value: `${judge.accuracy}%` },
    ],
    battleRows: [
      { label: '추천 학생', value: bestStudent?.name || '없음' },
      { label: '평균 HP', value: `${avgHpPct}%` },
      { label: '평균 사기', value: avgMorale },
      { label: '전투 승률', value: `${battleChancePct}%` },
    ],
    recommendations: recommendations.slice(0, 5),
  };
}

export function productionReportForState(state) {
  const current = normalizeState(state);
  const ctx = buildFacilityContext(current);
  const tokenTotal = mealTokenCount(current);
  const ingredientTotal = inventoryCount(current);
  const avgMorale = averageStudents(current, 'morale');
  const avgHpPct = Math.round(current.students.reduce((sum, student) => (
    sum + (Number(student.currentHp || 0) / Math.max(1, Number(student.hp || 1))) * 100
  ), 0) / Math.max(1, current.students.length));
  const counters = current.counters || {};
  const soldCount = Number(counters.sold || 0);
  const craftedCount = Number(counters.crafted || 0);
  const battleCount = Number(counters.battles || 0);
  const victoryCount = Number(counters.victories || 0);
  const tournamentWins = Number(counters.tournamentWins || 0);
  const judgeMatches = Number(counters.judgeMatches || 0);
  const cookingMethods = methodRows(current);
  const totalMethodLevel = cookingMethods.reduce((sum, method) => sum + Number(method.level || 0), 0);
  const facilityTotal = Object.values(current.facilityLevels || {}).reduce((sum, level) => sum + Number(level || 0), 0);
  const unlockedRecipes = recipeRows(current).filter((recipe) => recipe.unlocked).length;
  const bestStudent = current.students.slice().sort((a, b) => (
    Number(b.morale || 0) + Number(b.currentHp || 0) - Number(a.morale || 0) - Number(a.currentHp || 0)
  ))[0] || current.students[0];
  const phase = Number(current.day || 1) <= 3
    ? '오픈 초반'
    : Number(current.day || 1) <= 9
      ? '확장 운영'
      : '최종 정산';
  const salesScene = tokenTotal > 0
    ? `준비 메뉴 ${tokenTotal}개를 주문 처리 장면으로 바로 연결할 수 있습니다.`
    : ingredientTotal >= 4
      ? '재료는 있으니 주방 제작 장면을 먼저 잡는 흐름이 좋습니다.'
      : '재료 매입 장면부터 시작하면 다음 액션이 선명해집니다.';
  const battleScene = battleCount > victoryCount
    ? '최근 전투 실패가 있어 회복/배식 컷을 먼저 배치하는 편이 자연스럽습니다.'
    : avgHpPct >= 65 && avgMorale >= 55
      ? `${bestStudent?.name || '학생'} 중심의 다음 전투 컷을 바로 보여줄 수 있습니다.`
      : '학생 컨디션이 낮아 배식과 휴식 장면을 강조하는 편이 좋습니다.';
  const productionScore = Math.round(clamp(
    25
      + Math.min(16, soldCount * 3)
      + Math.min(14, craftedCount * 2)
      + Math.min(14, victoryCount * 4)
      + Math.min(10, tournamentWins * 6)
      + Math.min(10, judgeMatches)
      + Math.min(8, facilityTotal)
      + Math.min(8, unlockedRecipes)
      + Math.min(10, totalMethodLevel * 2)
      + (tokenTotal > 0 ? 5 : 0),
    0,
    100,
  ));
  const eventRows = [
    buildProductionRow(
      'lunch-rush',
      '점심 러시',
      current.businessMode === 'delivery' ? '배달 주문 폭주' : '홀 좌석 만석',
      '준비 메뉴가 많을수록 주문 처리와 평판 회수 장면을 강하게 보여줍니다.',
      30 + tokenTotal * 12 + soldCount * 2 + ctx.dailyOrders * 5,
      tokenTotal > 0 ? 'ready' : 'setup',
    ),
    buildProductionRow(
      'student-support',
      '학생 응원전',
      `${bestStudent?.name || '학생'} 배식/전투 연결`,
      '선호 태그 배식 후 전투에 들어가면 전투 연출과 보상 회수가 한 화면에서 이어집니다.',
      25 + avgHpPct * 0.35 + avgMorale * 0.35 + battleCount * 5,
      avgHpPct >= 55 ? 'ready' : 'setup',
    ),
    buildProductionRow(
      'judge-week',
      '미식 심사 주간',
      `${judgeMatches}회 심사 표본`,
      '심사 기록이 쌓이면 대회 전 판정 감각을 확인하는 이벤트 주간으로 전환됩니다.',
      20 + judgeMatches * 8,
      judgeMatches >= 5 ? 'ready' : 'setup',
    ),
    buildProductionRow(
      'festival-booth',
      '축제 부스 운영',
      `${unlockedRecipes}개 메뉴 / 시설 합 ${facilityTotal}`,
      '레시피와 시설이 충분하면 판매, 대회, 평판 보너스를 묶은 장기 이벤트로 씁니다.',
      20 + unlockedRecipes * 7 + facilityTotal * 4 + tournamentWins * 10,
      unlockedRecipes >= 6 && facilityTotal >= 8 ? 'ready' : 'setup',
    ),
  ];
  const sceneCues = [
    buildProductionRow('sales', '영업 컷', current.businessMode === 'delivery' ? '배달' : '홀', salesScene, tokenTotal > 0 ? 82 : ingredientTotal >= 4 ? 58 : 34, tokenTotal > 0 ? 'ready' : 'setup'),
    buildProductionRow('battle', '전투 컷', bestStudent?.name || '학생', battleScene, avgHpPct >= 65 ? 76 : 44, avgHpPct >= 65 ? 'ready' : 'setup'),
    buildProductionRow('growth', '성장 컷', `시설 합 ${facilityTotal}`, '시설/연구가 올라갈수록 주방이 넓어지는 장면으로 운영 성장을 보여줍니다.', 35 + facilityTotal * 6, facilityTotal >= 7 ? 'ready' : 'setup'),
  ];
  const methodSoundLabels = {
    m_fry: '튀김 지글',
    m_grill: '그릴 화염',
    m_boil: '물 끓음',
    m_simmer: '은근한 조리',
    m_sauce: '소스 붓기',
    m_dessert: '디저트 차임',
  };
  const soundCues = [
    ...cookingMethods.map((method) => ({
      id: method.id,
      cue: methodSoundLabels[method.id] || method.name,
      target: `조리 공정 · Lv.${method.level}`,
      detail: `${method.name} 성공 시 전용 효과음이 재생됩니다. ${method.masteryText}`,
    })),
    { id: 'bell', cue: '주문 벨', target: tokenTotal > 0 ? '주문 처리' : '메뉴 준비', detail: '영업 루프의 다음 행동을 짧게 알려줍니다.' },
    { id: 'battle', cue: victoryCount > 0 ? '승리 팡파르' : '전투 긴장음', target: '학생 전투', detail: '배식 후 전투 흐름을 분리해서 인지시키는 큐입니다.' },
    { id: 'judge', cue: judgeMatches >= 5 ? '심사 하이라이트' : '심사 대기음', target: '심사위원 모드', detail: '대회와 심사 데이터를 이어주는 소리 표식입니다.' },
  ];
  const recommendations = [];
  if (tokenTotal > 0) recommendations.push('준비 메뉴가 있으니 점심 러시 이벤트를 먼저 소화하세요.');
  if (avgHpPct < 55) recommendations.push('전투 컷 전에 학생 배식 장면을 먼저 넣는 편이 안정적입니다.');
  if (judgeMatches < 5) recommendations.push('심사 표본을 5회 이상 쌓으면 미식 심사 주간 이벤트가 열립니다.');
  if (unlockedRecipes < 6) recommendations.push('축제 부스 운영을 위해 레시피 연구를 더 진행하세요.');
  if (!recommendations.length) recommendations.push('장기 이벤트 조건이 충분합니다. 판매, 전투, 심사를 묶어 한 사이클로 진행하세요.');
  return {
    phase,
    productionScore,
    sceneCues,
    eventRows,
    soundCues,
    recommendations,
  };
}
