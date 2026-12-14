import { OFFLINE_CAP_MS, OFFLINE_WAVE_MS, TOWER } from '../schaleIdleData.js';
import { normalizeState, createRng } from '../schaleIdleState.js';
import {
  itemName, getLeader, addLog, clamp, addItem, bumpCounter, upgradeMultipliers, addLifetimeCounters,
} from './resources.js';
import { rewardCreditMul, teamPower } from './progression.js';

export function dutyDifficulty(floor) {
  const f = Math.max(1, Number(floor || 1));
  const bossMul = f % 20 === 0 ? 4 : f % 10 === 0 ? 2.5 : 1;
  return 100 * Math.pow(1.085, f - 1) * bossMul;
}

export function towerDifficulty(floor) {
  const f = Math.max(1, Number(floor || 1));
  return TOWER.D0 * Math.pow(1 + TOWER.growth, f - 1) * TOWER.bossMul;
}

export function winProb(power, difficulty, k = 1.6) {
  const ratio = power / (power + difficulty);
  return clamp(Math.pow(ratio, k), 0.04, 0.98);
}

function creditReward(floor) {
  return Math.round(10 * Math.pow(1.06, Math.max(1, floor) - 1));
}

function towerReward(floor) {
  return Math.round(TOWER.R0 * Math.pow(1 + TOWER.rewardGrowth, Math.max(1, floor) - 1));
}

function rollDrops(inventory, floor, rng) {
  let next = addItem(inventory, 'itm_scrap', 2 + Math.floor(floor / 8));
  if (rng() < 0.34) next = addItem(next, 'itm_bandage', 1);
  if (rng() < 0.22) next = addItem(next, 'itm_battery', 1);
  if (floor >= 20 && rng() < 0.13) next = addItem(next, 'itm_memory_chip', 1);
  if (floor >= 35 && rng() < 0.08) next = addItem(next, 'itm_alloy_plate', 1);
  if (floor % 10 === 0) next = addItem(next, 'itm_enhance_stone', 1);
  if (floor % 20 === 0) next = addItem(next, 'itm_tower_key', 1);
  return next;
}

function compressDutyHighlights(details, maxLines = 8) {
  const lines = [];
  let runStart = null;
  let runEnd = null;
  let runCredits = 0;
  const flush = () => {
    if (runStart == null || runEnd == null) return;
    lines.push(runStart === runEnd
      ? `F${runStart} 클리어 (+${Math.floor(runCredits)} Cr)`
      : `F${runStart}~F${runEnd} 클리어 (+${Math.floor(runCredits)} Cr)`);
    runStart = null;
    runEnd = null;
    runCredits = 0;
  };

  details.forEach((entry) => {
    if (entry.kind === 'FLOOR_CLEAR') {
      if (runStart == null) {
        runStart = entry.floor;
        runEnd = entry.floor;
        runCredits = Number(entry.creditsGained || 0);
      } else if (entry.floor === runEnd + 1) {
        runEnd = entry.floor;
        runCredits += Number(entry.creditsGained || 0);
      } else {
        flush();
        runStart = entry.floor;
        runEnd = entry.floor;
        runCredits = Number(entry.creditsGained || 0);
      }
      return;
    }
    flush();
    if (entry.kind === 'BOSS_RESULT') lines.push(`F${entry.floor} 보스전: ${entry.message}`);
    else if (entry.kind === 'LOOT') lines.push(`F${entry.floor} 전리품: ${entry.items.map((item) => `${itemName(item.itemId)}x${item.qty}`).join(', ')}`);
    else if (entry.kind === 'FAILED') lines.push(`F${entry.floor} 실패: ${entry.message}`);
  });
  flush();
  return lines.slice(0, maxLines);
}

function makeDutyReport({ fromFloor, toFloor, totalCreditsGained, stoppedReason, details }) {
  return {
    at: Date.now(),
    fromFloor,
    toFloor,
    totalCreditsGained: Math.round(totalCreditsGained),
    stoppedReason,
    highlights: compressDutyHighlights(details),
    details: details.slice(-40),
  };
}

export function resolveDutyAction(state, minutes = 60) {
  let next = normalizeState(state);
  const leader = getLeader(next);
  const rng = createRng(`${next.runId}|duty|${next.floor}|${next.counters.CLEAR_FLOOR}|${minutes}`);
  let seconds = Math.max(60, Number(minutes || 60) * 60);
  let cleared = 0;
  let credits = 0;
  let bosses = 0;
  let floor = Number(next.floor || 1);
  let inventory = next.inventory;
  let stamina = Number(next.stamina || 0);
  const fromFloor = floor;
  const details = [];
  const rewardMul = rewardCreditMul(next);
  const fatigueMul = 1 / upgradeMultipliers(next.upgrades).staminaMul;

  while (seconds > 0 && stamina > 8) {
    const power = teamPower({ ...next, floor, stamina, inventory });
    const difficulty = dutyDifficulty(floor);
    const probability = winProb(power, difficulty);
    const clearSec = clamp(Math.round(34 * Math.pow(difficulty / Math.max(power, 1), 0.7)), 8, 180);
    if (seconds < clearSec) break;
    seconds -= clearSec;
    if (rng() > probability) {
      details.push({ kind: 'FAILED', floor, message: leader.lines.fail });
      const failedState = addLifetimeCounters({
        ...next,
        floor,
        maxClearedFloor: Math.max(Number(next.maxClearedFloor || 0), floor - 1),
        credits: Math.round(Number(next.credits || 0) + credits),
        stamina: Math.max(0, Math.round(stamina - 6)),
        inventory,
        counters: {
          ...next.counters,
          CLEAR_FLOOR: Number(next.counters.CLEAR_FLOOR || 0) + cleared,
          KILL_BOSS: Number(next.counters.KILL_BOSS || 0) + bosses,
        },
        lastDutyReport: makeDutyReport({
          fromFloor,
          toFloor: Math.max(fromFloor, floor - 1),
          totalCreditsGained: credits,
          stoppedReason: 'FAILED',
          details,
        }),
      }, {
        CLEAR_FLOOR: cleared,
        KILL_BOSS: bosses,
        EARN_CREDITS: credits,
      });
      return addLog({
        ...failedState,
      }, `${floor}층 정산 실패. ${leader.lines.fail}`);
    }

    const reward = Math.round(creditReward(floor) * rewardMul);
    credits += reward;
    cleared += 1;
    details.push({ kind: 'FLOOR_CLEAR', floor, creditsGained: reward });
    if (floor % 10 === 0) {
      bosses += 1;
      details.push({ kind: 'BOSS_RESULT', floor, win: true, message: '보스 처치 성공', creditsGained: reward });
    }
    inventory = rollDrops(inventory, floor, rng);
    stamina = clamp(stamina - (floor % 10 === 0 ? 3.2 : 1.3) * fatigueMul, 0, 100);
    floor += 1;
  }

  next = addLifetimeCounters({
    ...next,
    floor,
    maxClearedFloor: Math.max(Number(next.maxClearedFloor || 0), floor - 1),
    credits: Math.round(Number(next.credits || 0) + credits),
    stamina: Math.round(stamina),
    inventory,
    counters: {
      ...next.counters,
      CLEAR_FLOOR: Number(next.counters.CLEAR_FLOOR || 0) + cleared,
      KILL_BOSS: Number(next.counters.KILL_BOSS || 0) + bosses,
    },
    lastDutyReport: makeDutyReport({
      fromFloor,
      toFloor: Math.max(fromFloor, floor - 1),
      totalCreditsGained: credits,
      stoppedReason: seconds <= 0 ? 'TIME_OUT' : 'NONE',
      details,
    }),
  }, {
    CLEAR_FLOOR: cleared,
    KILL_BOSS: bosses,
    EARN_CREDITS: credits,
  });
  return addLog(next, `${minutes}분 방치 정산: ${cleared}층 클리어, +${Math.round(credits)} Cr, 보스 ${bosses}회. ${cleared ? leader.lines.clear : '추가 클리어는 없었습니다.'}`);
}

function parseSavedAt(value, fallback = Date.now()) {
  const raw = typeof value === 'number' ? value : new Date(value || '').getTime();
  return Number.isFinite(raw) ? raw : fallback;
}

export function applyOfflineProgressAction(state, nowMs = Date.now()) {
  const current = normalizeState(state);
  const lastMs = parseSavedAt(current.lastSavedAt || current.updatedAt || current.startedAt, nowMs);
  const deltaMs = Math.max(0, Math.min(OFFLINE_CAP_MS, nowMs - lastMs));
  const waves = Math.floor(deltaMs / OFFLINE_WAVE_MS);
  const nowIso = new Date(nowMs).toISOString();
  if (waves <= 0) {
    return {
      ...current,
      lastSavedAt: nowIso,
      updatedAt: nowIso,
      offlineLastSummary: null,
    };
  }

  const floorBase = Math.max(1, Math.floor(Number(current.towerMaxCleared || current.maxClearedFloor || current.floor || 1)));
  const creditsPerWave = Math.round((15 + floorBase * 2) * rewardCreditMul(current));
  const creditsGained = waves * creditsPerWave;
  const tokensGained = Math.floor(waves / 10);
  const next = addLifetimeCounters({
    ...current,
    credits: Math.round(Number(current.credits || 0) + creditsGained),
    inventory: addItem(current.inventory, 'itm_tower_token', tokensGained),
    lastSavedAt: nowIso,
    updatedAt: nowIso,
    offlineLastSummary: {
      at: nowIso,
      deltaMs,
      waves,
      creditsGained,
      tokensGained,
      capped: nowMs - lastMs > OFFLINE_CAP_MS,
    },
  }, {
    EARN_CREDITS: creditsGained,
  });

  const minutes = Math.floor(deltaMs / 60000);
  return addLog(next, `오프라인 진행: ${minutes}분 / ${waves}웨이브 보상, +${creditsGained} Cr, 시련 토큰 +${tokensGained}`);
}

export function restAction(state) {
  const current = normalizeState(state);
  const recovery = Math.round(35 * upgradeMultipliers(current.upgrades).staminaMul);
  return addLog({
    ...current,
    stamina: clamp(Number(current.stamina || 0) + recovery, 0, 100),
  }, `재정비로 스태미나를 ${recovery} 회복했습니다.`);
}

export function attemptTowerAction(state, count = 1, stopOnFail = true) {
  let next = normalizeState(state);
  const requested = Math.max(1, Number(count || 1));
  const rng = createRng(`${next.runId}|tower|${next.towerFloor}|${next.counters.ATTEMPT_TOWER}|${requested}|${stopOnFail ? 'stop' : 'run'}`);
  const rewardMul = rewardCreditMul(next);
  let successCount = 0;
  let failCount = 0;
  let credits = 0;
  let tokens = 0;
  const logs = [];

  for (let index = 0; index < requested; index += 1) {
    if (Number(next.inventory.itm_tower_key || 0) <= 0) {
      logs.push('열쇠가 부족해 배치 도전을 중단했습니다.');
      break;
    }
    const floor = Number(next.towerFloor || 1);
    const lossStreak = Math.max(0, Math.floor(Number(next.towerLossStreak || 0)));
    const catchup = 1 + clamp(0.06 * lossStreak, 0, 0.24);
    const probability = winProb(teamPower(next) * catchup, towerDifficulty(floor), 1.7);
    next = {
      ...next,
      inventory: addItem(next.inventory, 'itm_tower_key', -1),
      counters: bumpCounter(next.counters, 'ATTEMPT_TOWER', 1),
    };
    if (rng() < probability) {
      const reward = Math.round(towerReward(floor) * rewardMul);
      const tokenGain = 1 + Math.floor((floor - 1) / 10) + (floor % 5 === 0 ? 1 : 0);
      successCount += 1;
      credits += reward;
      tokens += tokenGain;
      logs.push(`F${floor} 성공: +${reward} Cr, 토큰 +${tokenGain}, 연패보정 x${catchup.toFixed(2)}`);
      let inventory = addItem(next.inventory, 'itm_tower_token', tokenGain);
      if (floor % TOWER.milestoneEvery === 0) inventory = addItem(inventory, 'itm_tower_key', 1);
      next = {
        ...next,
        towerFloor: floor + 1,
        towerMaxCleared: Math.max(Number(next.towerMaxCleared || 0), floor),
        towerLossStreak: 0,
        credits: Number(next.credits || 0) + reward,
        inventory,
        counters: bumpCounter(next.counters, 'CLEAR_TOWER', 1),
      };
    } else {
      failCount += 1;
      logs.push(`F${floor} 실패: 성공률 ${Math.round(probability * 100)}%, 연패보정 x${catchup.toFixed(2)}`);
      next = {
        ...next,
        towerLossStreak: Number(next.towerLossStreak || 0) + 1,
      };
      if (stopOnFail) break;
    }
  }

  next = addLifetimeCounters({
    ...next,
    towerLastBatchReport: {
      at: Date.now(),
      requested,
      stopOnFail: stopOnFail !== false,
      successes: successCount,
      failures: failCount,
      creditsGained: credits,
      tokensGained: tokens,
      logs: logs.slice(-30),
    },
  }, {
    ATTEMPT_TOWER: successCount + failCount,
    CLEAR_TOWER: successCount,
    EARN_CREDITS: credits,
  });
  return addLog(next, `시련의 탑 ${requested}회 요청: 성공 ${successCount}, 실패 ${failCount}, +${credits} Cr.`);
}
