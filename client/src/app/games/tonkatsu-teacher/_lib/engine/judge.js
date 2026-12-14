import {
  RECIPES, DEFAULT_UNLOCKED_RECIPES, TOURNAMENT_THEMES, TOURNAMENT_TIERS, JUDGE_AI_CHEFS,
  JUDGE_BATCH_MODE_LABELS, JUDGE_HISTORY_MODE_LABELS, clamp,
} from '../tonkatsuTeacherData.js';
import { normalizeState, tournamentTierName, addLog } from './state.js';
import { computeRecipeScoreForTheme } from './tournament.js';

function judgeCandidateRecipes(tierId) {
  if (tierId === 'rookie') {
    return RECIPES.filter((recipe) => DEFAULT_UNLOCKED_RECIPES.includes(recipe.id));
  }
  if (tierId === 'intermediate') {
    return RECIPES.filter((recipe) => !['curry_tonkatsu'].includes(recipe.id));
  }
  return RECIPES;
}

function randomPick(list, fallback) {
  if (!Array.isArray(list) || !list.length) return fallback;
  return list[Math.floor(Math.random() * list.length)] || fallback;
}

function pickDistinctPair(list, fallback) {
  const first = randomPick(list, fallback);
  if (!list.length) return [fallback, fallback];
  const rest = list.filter((item) => item !== first);
  return [first, randomPick(rest.length ? rest : list, fallback)];
}

function buildChefEntry(state, recipe, theme, chef) {
  const preferHits = chef.preferTags.filter((tag) => recipe.tags.includes(tag)).length;
  const avoidHits = chef.avoidTags.filter((tag) => recipe.tags.includes(tag)).length;
  const themeHits = theme.targetTags.filter((tag) => recipe.tags.includes(tag)).length;
  const styleBonus = preferHits * 4 - avoidHits * 3 + themeHits * 2 + (Math.random() * 6 - 3);
  const score = computeRecipeScoreForTheme(state, recipe.id, theme, { styleBonus });
  const appealTags = Array.from(new Set([...theme.targetTags, ...chef.preferTags]))
    .filter((tag) => recipe.tags.includes(tag))
    .slice(0, 2);
  const appeal = appealTags.length
    ? `${chef.style} 감각으로 #${appealTags.join(' #')} 포인트를 밀어붙입니다.`
    : `${chef.style} 스타일로 안정적인 완성도를 노립니다.`;
  return {
    name: chef.name,
    recipeId: recipe.id,
    recipeName: recipe.name,
    appeal,
    total: score.total,
  };
}

function buildJudgeMatch(state, tierId = 'rookie') {
  const current = normalizeState(state);
  const tier = TOURNAMENT_TIERS.find((item) => item.id === tierId) || TOURNAMENT_TIERS[0];
  const previousThemeId = current.judgeMatch?.themeId;
  const themes = TOURNAMENT_THEMES.filter((theme) => theme.id !== previousThemeId);
  const theme = randomPick(themes.length ? themes : TOURNAMENT_THEMES, TOURNAMENT_THEMES[0]);
  const candidates = judgeCandidateRecipes(tier.id);
  const [chefA, chefB] = pickDistinctPair(JUDGE_AI_CHEFS, JUDGE_AI_CHEFS[0]);
  const [recipeA, recipeB] = pickDistinctPair(candidates, RECIPES[0]);
  const entryA = buildChefEntry(current, recipeA, theme, chefA);
  const entryB = buildChefEntry(current, recipeB, theme, chefB);
  return {
    id: `judge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    tierId: tier.id,
    tierName: tier.name,
    themeId: theme.id,
    themeName: theme.name,
    themeDesc: theme.desc,
    aiAName: entryA.name,
    aiBName: entryB.name,
    aiARecipeId: entryA.recipeId,
    aiBRecipeId: entryB.recipeId,
    aiARecipeName: entryA.recipeName,
    aiBRecipeName: entryB.recipeName,
    aiAAppeal: entryA.appeal,
    aiBAppeal: entryB.appeal,
    aiATotal: entryA.total,
    aiBTotal: entryB.total,
    createdAt: new Date().toISOString(),
    resolved: false,
  };
}

function winnerForJudgeMatch(match) {
  if (!match) return 'A';
  const a = Number(match.aiATotal || 0);
  const b = Number(match.aiBTotal || 0);
  if (Math.abs(a - b) <= 0.05) return 'A';
  return a >= b ? 'A' : 'B';
}

function resolveJudgeMatch(state, match, pick, judgeText = '') {
  const current = normalizeState(state);
  const judgePick = pick === 'B' ? 'B' : 'A';
  const winner = winnerForJudgeMatch(match);
  const tie = Math.abs(Number(match.aiATotal || 0) - Number(match.aiBTotal || 0)) <= 0.05;
  const correct = tie || judgePick === winner;
  const rewardGold = correct ? 50 : 20;
  const rewardShards = correct ? 3 : 1;
  const entry = {
    id: match.id,
    tierId: match.tierId,
    themeId: match.themeId,
    themeName: match.themeName,
    aiAName: match.aiAName,
    aiBName: match.aiBName,
    aiARecipeId: match.aiARecipeId,
    aiBRecipeId: match.aiBRecipeId,
    aiARecipeName: match.aiARecipeName,
    aiBRecipeName: match.aiBRecipeName,
    aiAAppeal: match.aiAAppeal,
    aiBAppeal: match.aiBAppeal,
    aiATotal: match.aiATotal,
    aiBTotal: match.aiBTotal,
    judgePick,
    winner,
    judgeText,
    correct,
    judgedAt: new Date().toISOString(),
  };
  return {
    ...current,
    gold: Number(current.gold || 0) + rewardGold,
    recipeShards: Number(current.recipeShards || 0) + rewardShards,
    judgeHistory: [entry, ...current.judgeHistory].slice(0, 50),
    judgeMatch: {
      ...match,
      resolved: true,
      judgePick,
      winner,
      judgeText,
      correct,
    },
    counters: {
      ...current.counters,
      judgeMatches: Number(current.counters.judgeMatches || 0) + 1,
      judgeCorrect: Number(current.counters.judgeCorrect || 0) + (correct ? 1 : 0),
    },
  };
}

export function startJudgeMatchAction(state, tierId = 'rookie') {
  const current = normalizeState(state);
  return addLog({
    ...current,
    judgeMatch: buildJudgeMatch(current, tierId),
  }, `${tournamentTierName(tierId)} 심사 매치를 준비했습니다.`);
}

export function submitJudgePickAction(state, pick, judgeText = '') {
  const current = normalizeState(state);
  const match = current.judgeMatch;
  if (!match || match.resolved) return addLog(current, '진행 중인 심사 매치가 없습니다. 새 심사 매치를 먼저 준비하세요.');
  const resolved = resolveJudgeMatch(current, match, pick, judgeText);
  const chosen = pick === 'B' ? resolved.judgeMatch.aiBName : resolved.judgeMatch.aiAName;
  return addLog(resolved, `${chosen} 선택: ${resolved.judgeMatch.correct ? '정답' : '오답'}입니다. 보상 +${resolved.judgeMatch.correct ? 50 : 20}G`);
}

export function runJudgeBatchAction(state, tierId = 'rookie', count = 10, mode = 'random') {
  let current = normalizeState(state);
  const total = clamp(Math.round(Number(count || 10)), 1, 50);
  const safeMode = Object.prototype.hasOwnProperty.call(JUDGE_BATCH_MODE_LABELS, mode) ? mode : 'random';
  const beforeCorrect = Number(current.counters.judgeCorrect || 0);
  const beforeMatches = Number(current.counters.judgeMatches || 0);
  for (let index = 0; index < total; index += 1) {
    const match = buildJudgeMatch(current, tierId);
    const winner = winnerForJudgeMatch(match);
    const loser = winner === 'A' ? 'B' : 'A';
    const pick = safeMode === 'strong' ? winner : safeMode === 'weak' ? loser : (Math.random() < 0.5 ? 'A' : 'B');
    current = resolveJudgeMatch(current, match, pick, `자동심사#${index + 1} [${JUDGE_BATCH_MODE_LABELS[safeMode]}]`);
  }
  const correct = Number(current.counters.judgeCorrect || 0) - beforeCorrect;
  const matches = Number(current.counters.judgeMatches || 0) - beforeMatches;
  const lastJudgeBatch = {
    tierId: TOURNAMENT_TIERS.find((tier) => tier.id === tierId)?.id || TOURNAMENT_TIERS[0].id,
    mode: safeMode,
    count: matches,
    correct,
    accuracy: matches ? Math.round((correct / matches) * 100) : 0,
    rewardGold: correct * 50 + (matches - correct) * 20,
    rewardShards: correct * 3 + (matches - correct),
    createdAt: new Date().toISOString(),
  };
  return addLog({
    ...current,
    lastJudgeBatch,
  }, `자동 심사 ${matches}판 완료: ${correct}/${matches} 정답 (${lastJudgeBatch.accuracy}%).`);
}

export function clearJudgeHistoryAction(state) {
  const current = normalizeState(state);
  return addLog({
    ...current,
    judgeMatch: null,
    judgeHistory: [],
    lastJudgeBatch: null,
  }, '심사 기록과 현재 매치를 초기화했습니다.');
}

function judgeHistoryMode(entry) {
  const text = entry?.judgeText || '';
  if (text.includes(JUDGE_BATCH_MODE_LABELS.strong) || text.includes('[강]')) return 'strong';
  if (text.includes(JUDGE_BATCH_MODE_LABELS.weak) || text.includes('[약]')) return 'weak';
  if (text.includes(JUDGE_BATCH_MODE_LABELS.random) || text.includes('[랜]') || text.includes('자동심사')) return 'random';
  return 'manual';
}

function summarizeJudgeRows(rows = []) {
  const total = rows.length;
  const correct = rows.filter((entry) => entry.correct).length;
  const accuracy = total ? Math.round((correct / total) * 100) : 0;
  const rewardGold = rows.reduce((sum, entry) => sum + (entry.correct ? 50 : 20), 0);
  const rewardShards = rows.reduce((sum, entry) => sum + (entry.correct ? 3 : 1), 0);
  const rank = total < 5 ? '견습' : accuracy >= 90 ? 'S' : accuracy >= 80 ? 'A' : accuracy >= 70 ? 'B' : accuracy >= 60 ? 'C' : 'D';
  const modeCounts = rows.reduce((next, entry) => {
    const mode = judgeHistoryMode(entry);
    return { ...next, [mode]: Number(next[mode] || 0) + 1 };
  }, { manual: 0, random: 0, strong: 0, weak: 0 });
  return {
    total,
    correct,
    accuracy,
    rewardGold,
    rewardShards,
    rank,
    modeCounts,
  };
}

export function judgeSummary(state) {
  const current = normalizeState(state);
  const judged = current.judgeHistory.length;
  const correct = current.judgeHistory.filter((entry) => entry.correct).length;
  const accuracy = judged ? Math.round((correct / judged) * 100) : 0;
  const rank = judged < 5 ? '견습 심사원' : accuracy >= 75 ? '정밀 심사원' : accuracy >= 55 ? '실전 심사원' : '수련 심사원';
  const modeCounts = current.judgeHistory.reduce((next, entry) => {
    const mode = judgeHistoryMode(entry);
    return { ...next, [mode]: Number(next[mode] || 0) + 1 };
  }, { manual: 0, random: 0, strong: 0, weak: 0 });
  return {
    match: current.judgeMatch,
    history: current.judgeHistory.slice(0, 8),
    judged,
    correct,
    accuracy,
    rank,
    modeCounts,
    lastBatch: current.lastJudgeBatch,
  };
}

export function judgeRecentSummary(state, options = {}) {
  const current = normalizeState(state);
  const limit = clamp(Math.round(Number(options.limit || 10)), 1, 50);
  const mode = Object.prototype.hasOwnProperty.call(JUDGE_HISTORY_MODE_LABELS, options.mode) ? options.mode : 'all';
  const autoOnly = Boolean(options.autoOnly);
  const sourceRows = current.judgeHistory.filter((entry) => {
    const entryMode = judgeHistoryMode(entry);
    if (autoOnly && entryMode === 'manual') return false;
    if (mode !== 'all' && entryMode !== mode) return false;
    return true;
  });
  const rows = sourceRows.slice(0, limit).map((entry) => ({
    ...entry,
    judgeMode: judgeHistoryMode(entry),
  }));
  const summary = summarizeJudgeRows(rows);
  return {
    ...summary,
    rows,
    limit,
    mode,
    autoOnly,
    sourceCount: sourceRows.length,
    totalHistoryCount: current.judgeHistory.length,
  };
}
