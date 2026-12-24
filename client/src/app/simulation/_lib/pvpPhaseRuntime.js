import { simulationRandom } from '../../../utils/simulationRandom.js';
import { worldPhaseIndex } from './worldTime';
import { squadTargetPool } from './squadFocusRuntime.js';

function getForbiddenCount(forbiddenIds) {
  if (forbiddenIds instanceof Set) return forbiddenIds.size;
  if (Array.isArray(forbiddenIds)) return forbiddenIds.length;
  return 0;
}

export function isOpeningFarmPhase(day, phase) {
  return Number(day) === 1 && phase === 'morning';
}

function buildPvpPhaseRuntime(opts = {}) {
  const {
    fogLocalSec = null,
    forbiddenIds,
    mapObj,
    nextDay = 1,
    nextPhase = 'morning',
    ruleset = {},
  } = opts;

  const pvpProbCfg = ruleset?.pvp || {};
  const fogBonus = (ruleset.id === 'ER_S11' && fogLocalSec !== null && fogLocalSec !== undefined)
    ? Number(pvpProbCfg.encounterFogBonus ?? 0.08)
    : 0;
  const battleBase = Number(pvpProbCfg.encounterBase ?? 0.3);
  const battleScale = Number(pvpProbCfg.encounterDayScale ?? 0.05);
  const battleMax = Number(pvpProbCfg.encounterMax ?? 0.85);
  const suddenDeath = worldPhaseIndex(nextDay, nextPhase) >= worldPhaseIndex(6, 'night');

  const totalZonesCount = Math.max(1, Array.isArray(mapObj?.zones) ? mapObj.zones.length : 19);
  const restrictedRatio = Math.max(0, Math.min(1, getForbiddenCount(forbiddenIds) / totalZonesCount));
  const paceBonus = suddenDeath ? 0.35 : Math.min(0.25, 0.05 + Math.max(0, nextDay - 1) * 0.02 + restrictedRatio * 0.25);
  const battleCap = suddenDeath ? 0.99 : Math.max(battleMax, 0.88);
  const isDay1MorningFarmPhase = isOpeningFarmPhase(nextDay, nextPhase);
  const battleProb = isDay1MorningFarmPhase
    ? 0
    : Math.min(battleCap, battleBase + nextDay * battleScale + fogBonus + paceBonus);

  const pvpMinSameZone = Math.max(2, Math.floor(Number(pvpProbCfg.encounterMinSameZone ?? 2)));
  const assistWindowPhases = Math.max(1, Math.floor(Number(pvpProbCfg.assistWindowPhases ?? 2)));
  const earlyRouteFarmPhase = isDay1MorningFarmPhase || (nextDay === 1 && nextPhase === 'night') || (nextDay === 2 && nextPhase === 'morning');
  const isEarlyRouteFarmingActor = (actor) => {
    if (!earlyRouteFarmPhase || suddenDeath) return false;
    const plan = Array.isArray(actor?.routePlanZoneIds) ? actor.routePlanZoneIds : [];
    if (!plan.length) return false;
    return Math.max(0, Number(actor?.routePlanIndex || 0)) < plan.length;
  };

  return {
    assistWindowPhases,
    battleProb,
    earlyRouteFarmPhase,
    isDay1MorningFarmPhase,
    isEarlyRouteFarmingActor,
    pvpMinSameZone,
    pvpProbCfg,
    restrictedRatio,
    suddenDeath,
    totalZonesCount,
  };
}

function pickPvpTarget(list, survivorMap, phaseIdxNow, rng = simulationRandom, actor = null, nowSec = 0) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const choices = actor ? squadTargetPool(actor, list, survivorMap, nowSec) : list;
  if (!choices.length) return null;
  const noisy = choices.filter((target) => {
    const runtimeTarget = survivorMap?.get?.(target?._id);
    return Number(runtimeTarget?._immediateDanger || 0) > 0
      && Number(runtimeTarget?._immediateDangerUntilPhaseIdx ?? -1) === phaseIdxNow;
  });
  const pool = noisy.length ? noisy : choices;
  const picked = pool[Math.floor(rng() * pool.length)];
  return picked ? survivorMap?.get?.(picked._id) || null : null;
}

export {
  buildPvpPhaseRuntime,
  pickPvpTarget,
};
