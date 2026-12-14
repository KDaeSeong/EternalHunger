import { RECIPES, TOURNAMENT_THEMES, TOURNAMENT_TIERS, clamp } from '../tonkatsuTeacherData.js';
import { normalizeState, addLog } from './state.js';
import { buildFacilityContext, isRecipeUnlocked } from './kitchen.js';

export function currentTournamentTheme(state) {
  const current = normalizeState(state);
  const index = Math.abs((Number(current.day || 1) + Number(current.counters.tournaments || 0)) % TOURNAMENT_THEMES.length);
  return TOURNAMENT_THEMES[index] || TOURNAMENT_THEMES[0];
}

export function computeRecipeScoreForTheme(state, recipeId, theme, options = {}) {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  const ctx = buildFacilityContext(current);
  const tagHits = theme.targetTags.filter((tag) => recipe.tags.includes(tag)).length;
  const avoidHits = theme.avoidTags.filter((tag) => recipe.tags.includes(tag)).length;
  const themeScore = clamp(52 + tagHits * 22 - avoidHits * 16, 0, 100);
  const tagVariety = new Set(recipe.tags).size;
  const ingredientVariety = Object.keys(recipe.needs).length;
  const balance = clamp(55 + Math.min(30, ingredientVariety * 5) + (recipe.category === 'main' ? 4 : 0) - avoidHits * 8, 0, 100);
  const tech = clamp(48 + ingredientVariety * 6 + Number(recipe.power || 0) * 0.8 + Number(current.counters.crafted || 0) * 0.5, 0, 100);
  const creativity = clamp(35 + tagVariety * 7 + ingredientVariety * 4 + Math.min(20, Number(current.recipeShards || 0)), 0, 100);
  const styleBonus = Number(options.styleBonus || 0);
  const total = clamp((themeScore * 0.35 + balance * 0.25 + tech * 0.25 + creativity * 0.15) * ctx.contestScoreMult + styleBonus, 0, 150);
  return {
    recipe,
    theme,
    themeScore: Math.round(themeScore),
    balance: Math.round(balance),
    tech: Math.round(tech),
    creativity: Math.round(creativity),
    total: Math.round(total * 10) / 10,
  };
}

function computeTournamentScore(state, recipeId) {
  const current = normalizeState(state);
  const score = computeRecipeScoreForTheme(current, recipeId, currentTournamentTheme(current));
  return {
    ...score,
    total: Math.round(score.total),
  };
}

export function tournamentPreview(state, recipeId, tierId = 'rookie') {
  const current = normalizeState(state);
  const tier = TOURNAMENT_TIERS.find((item) => item.id === tierId) || TOURNAMENT_TIERS[0];
  const score = computeTournamentScore(current, recipeId);
  return {
    ...score,
    tier,
    win: score.total >= tier.targetScore,
  };
}

export function enterTournamentAction(state, recipeId, tierId = 'rookie') {
  const current = normalizeState(state);
  const tier = TOURNAMENT_TIERS.find((item) => item.id === tierId) || TOURNAMENT_TIERS[0];
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  if (!isRecipeUnlocked(current, recipe.id)) return addLog(current, `${recipe.name}은 아직 대회에 낼 수 없습니다.`);
  if (Number(current.gold || 0) < tier.entryGold) return addLog(current, `${tier.name} 대회 참가 실패. 참가비 ${tier.entryGold}G가 필요합니다.`);
  const preview = tournamentPreview(current, recipe.id, tier.id);
  const won = preview.win;
  const unlocked = won
    ? Array.from(new Set([...current.unlockedRecipeIds, ...tier.unlockRecipes]))
    : current.unlockedRecipeIds;
  const cleared = won
    ? Array.from(new Set([...current.clearedTournamentTiers, tier.id]))
    : current.clearedTournamentTiers;
  const historyEntry = {
    day: current.day,
    tierId: tier.id,
    recipeId: recipe.id,
    themeId: preview.theme.id,
    score: preview.total,
    won,
  };
  return addLog({
    ...current,
    gold: current.gold - tier.entryGold + (won ? tier.rewardGold : Math.round(tier.rewardGold * 0.25)),
    reputation: current.reputation + (won ? tier.rewardRep : Math.round(tier.rewardRep * 0.25)),
    recipeShards: current.recipeShards + (won ? tier.rewardShards : 1),
    unlockedRecipeIds: unlocked,
    clearedTournamentTiers: cleared,
    tournamentHistory: [historyEntry, ...current.tournamentHistory].slice(0, 30),
    counters: {
      ...current.counters,
      tournaments: Number(current.counters.tournaments || 0) + 1,
      tournamentWins: Number(current.counters.tournamentWins || 0) + (won ? 1 : 0),
    },
  }, `${tier.name} 대회 ${won ? '우승' : '참가'}: ${recipe.name} ${preview.total}점 / 목표 ${tier.targetScore}점`);
}
