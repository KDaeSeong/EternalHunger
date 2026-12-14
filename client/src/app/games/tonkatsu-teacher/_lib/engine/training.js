import { RECIPES, clamp } from '../tonkatsuTeacherData.js';
import { normalizeState, addLog, getStudent, updateStudent } from './state.js';
import { buildFacilityContext } from './kitchen.js';

function mealSupportPreview(student, recipe) {
  const likes = Boolean(recipe?.tags?.includes(student.pref));
  const weak = Boolean(recipe?.tags?.includes(student.weak));
  const preferenceMult = likes ? Number(student.prefMult || 1.18) : 1;
  const weaknessDivisor = weak ? Number(student.weakPenalty || 1.15) : 1;
  return {
    likes,
    weak,
    moraleGain: Math.max(1, Math.round(12 * preferenceMult / weaknessDivisor)),
    heal: Math.max(1, Math.round(Number(recipe?.power || 0) * preferenceMult / weaknessDivisor)),
  };
}

export function battleForecast(state, studentId, recipeId = '', options = {}) {
  const current = normalizeState(state);
  const student = getStudent(current, studentId);
  const mealId = recipeId || student.meal;
  const meal = RECIPES.find((recipe) => recipe.id === mealId);
  const support = mealSupportPreview(student, meal);
  const morale = options.afterFeed && meal
    ? clamp(Number(student.morale || 0) + support.moraleGain, 0, 100)
    : Number(student.morale || 0);
  const statPower = Number(student.atk || 0) * 8
    + Number(student.def || 0) * 5
    + Number(student.crit || 0) * 100
    + Number(student.eva || 0) * 80
    + (Number(student.attackSpeed || 1) - 1) * 70;
  const mealPower = meal ? Number(meal.power || 0) : 0;
  const prefBonus = support.likes ? Math.round(10 * Number(student.prefMult || 1.18)) : 0;
  const weakPenalty = support.weak ? Math.round(8 * Number(student.weakPenalty || 1.15)) : 0;
  const power = Math.round(statPower + morale + mealPower + prefBonus - weakPenalty);
  const target = 116 + Number(current.floor || 1) * 18;
  const canBattle = student.currentHp > 0 || Boolean(options.afterFeed && meal && support.heal > 0);
  const chance = canBattle ? clamp(0.35 + (power - target) / 160, 0.12, 0.92) : 0;
  return {
    student,
    meal,
    ...support,
    morale,
    power,
    target,
    canBattle,
    chance,
    chancePct: Math.round(chance * 100),
  };
}

export function feedStudentAction(state, studentId, recipeId) {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  const student = getStudent(current, studentId);
  const have = Number(current.mealTokens[recipe.id] || 0);
  if (have <= 0) return addLog(current, `${recipe.name} 배식 실패. 준비된 메뉴가 없습니다.`);
  const support = mealSupportPreview(student, recipe);
  let next = {
    ...current,
    mealTokens: { ...current.mealTokens, [recipe.id]: have - 1 },
    counters: { ...current.counters, supplied: Number(current.counters.supplied || 0) + 1 },
  };
  next = updateStudent(next, student.id, {
    currentHp: clamp(Number(student.currentHp || 0) + support.heal, 0, student.hp),
    morale: clamp(Number(student.morale || 0) + support.moraleGain, 0, 100),
    meal: recipe.id,
  });
  const fitText = support.likes ? '선호 메뉴' : support.weak ? '약점 메뉴' : '보통 궁합';
  return addLog(next, `${student.name}에게 ${recipe.name}을 배식했습니다. ${fitText} · HP +${support.heal}, 사기 +${support.moraleGain}`);
}

export function battleAction(state, studentId, options = {}) {
  const current = normalizeState(state);
  const student = getStudent(current, studentId);
  const forecast = battleForecast(current, student.id);
  if (!forecast.canBattle) return addLog(current, `${student.name}의 체력이 0입니다. 배식하거나 다음 영업일에 회복한 뒤 출전할 수 있습니다.`);
  const ctx = buildFacilityContext(current);
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const won = rng() < forecast.chance;
  const rawDamage = won ? Math.max(6, 18 + current.floor * 2 - student.def) : Math.max(12, 34 + current.floor * 3 - student.def);
  const damage = Math.max(4, Math.round(rawDamage * (1 - Number(student.eva || 0) * 0.5)));
  const nextHp = clamp(Number(student.currentHp || 0) - damage, 0, student.hp);
  const rewardGold = won ? Math.round(30 * (1 + 0.13 * (current.floor - 1))) : 8;
  const shardGain = won && rng() < Math.min(0.45, 0.12 + 0.008 * current.floor + ctx.rareDropPct) ? 1 + ctx.recipeShardBonus : 0;
  let next = {
    ...current,
    gold: current.gold + rewardGold,
    recipeShards: current.recipeShards + shardGain,
    floor: won ? current.floor + 1 : current.floor,
    counters: {
      ...current.counters,
      battles: Number(current.counters.battles || 0) + 1,
      victories: Number(current.counters.victories || 0) + (won ? 1 : 0),
    },
  };
  next = updateStudent(next, student.id, {
    currentHp: nextHp,
    morale: clamp(Number(student.morale || 0) + (won ? 5 : -9), 0, 100),
    wins: Number(student.wins || 0) + (won ? 1 : 0),
    meal: '',
  });
  const message = won
    ? `${student.name}이 ${current.floor}층 전투에서 승리했습니다. 예상 승률 ${forecast.chancePct}% · +${rewardGold}G${shardGain ? `, 레시피 조각 +${shardGain}` : ''}`
    : `${student.name}이 ${current.floor}층에서 패배했습니다. 예상 승률 ${forecast.chancePct}% · 위로 보상 +${rewardGold}G`;
  return addLog(next, message);
}
