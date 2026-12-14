import { difficultyRule, createMissionObjective, getMission, createRng } from '../baSrpgState.js';
import { itemName, addLog, addItem } from './progression.js';
import { aliveUnits, aliveEnemies } from './battleRules.js';

export function applyBattleOutcome(state, battle) {
  if (!aliveEnemies(battle).length) {
    const objective = battle.objective || createMissionObjective(battle.missionId);
    if (objective.captured) return grantMissionReward(state, { ...battle, phase: 'cleared', lastResult: '승리' });
    const pendingMessage = `[목표 대기: ${objective.label}] 적은 전멸했습니다. 목표 칸 (${objective.x + 1},${objective.y + 1})을 확보하십시오.`;
    return {
      ...state,
      battle: { ...battle, phase: 'player', lastResult: pendingMessage },
    };
  }
  if (!aliveUnits(battle).length) {
    return addLog({
      ...state,
      battle: { ...battle, phase: 'failed', lastResult: '패배' },
    }, `${getMission(battle.missionId).name} 실패. 여관에서 재정비하세요.`);
  }
  return {
    ...state,
    battle,
  };
}

function rollMissionRewards(state, mission, rng) {
  let inventory = state.inventory;
  const gained = [];
  const rule = difficultyRule(mission.difficulty);
  const passes = 1 + Math.max(0, Number(rule.extraDropRolls || 0));
  for (let pass = 0; pass < passes; pass += 1) {
    mission.rewards.forEach((reward) => {
      const chanceMul = pass === 0 ? 1 : 0.45;
      if (rng() > Number(reward.chance || 0) * chanceMul) return;
      const min = Number(reward.qtyMin || 0);
      const max = Math.max(min, Number(reward.qtyMax || min));
      const qty = min + Math.floor(rng() * (max - min + 1));
      inventory = addItem(inventory, reward.itemId, qty);
      gained.push(`${itemName(reward.itemId)} ${qty}${pass > 0 ? ' 추가' : ''}`);
    });
  }
  return { inventory, gained };
}

export function missionStarTargetTurn(mission) {
  return difficultyRule(mission.difficulty).targetTurn;
}

export function missionStarResult(mission, battle) {
  if (!battle || battle.phase !== 'cleared') return { stars: 0, allSurvived: false, fastClear: false, targetTurn: missionStarTargetTurn(mission) };
  const units = Array.isArray(battle.units) ? battle.units : [];
  const living = units.filter((unit) => Number(unit.hp || 0) > 0);
  const allSurvived = Boolean(units.length) && living.length === units.length;
  const targetTurn = missionStarTargetTurn(mission);
  const fastClear = Number(battle.turn || 0) <= targetTurn;
  return {
    stars: 1 + (allSurvived ? 1 : 0) + (fastClear ? 1 : 0),
    allSurvived,
    fastClear,
    targetTurn,
  };
}

function grantMissionReward(state, battle) {
  const mission = getMission(battle.missionId);
  const rng = createRng(`${state.runId}|reward|${mission.id}|${state.battleWins}`);
  const rule = difficultyRule(mission.difficulty);
  const baseCredit = mission.creditMin + Math.floor(rng() * (mission.creditMax - mission.creditMin + 1));
  const credit = Math.round(baseCredit * Number(rule.rewardMul || 1));
  const rewards = rollMissionRewards(state, mission, rng);
  const completedSet = new Set(state.completedMissionIds);
  completedSet.add(mission.id);
  const starResult = missionStarResult(mission, battle);
  const previousResult = state.missionResults?.[mission.id] || {};
  const bestTurn = Number(previousResult.bestTurn || 0);
  const nextMissionResults = {
    ...(state.missionResults || {}),
    [mission.id]: {
      missionId: mission.id,
      clears: Number(previousResult.clears || 0) + 1,
      bestStars: Math.max(Number(previousResult.bestStars || 0), starResult.stars),
      bestTurn: bestTurn ? Math.min(bestTurn, Number(battle.turn || bestTurn)) : Number(battle.turn || 0),
      allSurvived: Boolean(previousResult.allSurvived) || starResult.allSurvived,
      fastClear: Boolean(previousResult.fastClear) || starResult.fastClear,
      targetTurn: starResult.targetTurn,
      lastClearedAtDay: Number(state.day || 1),
    },
  };
  const next = {
    ...state,
    credit: Number(state.credit || 0) + credit,
    inventory: rewards.inventory,
    battleWins: Number(state.battleWins || 0) + 1,
    battleWinLog: [
      { day: Number(state.day || 1), missionId: mission.id, credit },
      ...(Array.isArray(state.battleWinLog) ? state.battleWinLog : []),
    ].slice(0, 120),
    completedMissionIds: [...completedSet],
    missionResults: nextMissionResults,
    battle,
  };
  const rewardText = rewards.gained.length ? `, ${rewards.gained.join(', ')}` : '';
  return addLog(next, `${mission.name} 클리어. ★${starResult.stars}/3, +${credit} Cr${rewardText}`);
}
