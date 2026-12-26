import { simulationRandom } from '../../../utils/simulationRandom.js';
import {
  EFFECT_KNOCKBACK,
  getKnockbackDistance,
} from '../../../utils/statusLogic';
import { getMovementSpeedMasteryBonus } from '../../../utils/masteryLogic';
import { getActorDimensionRiftId } from './dimensionRiftSpaceRuntime.js';
import { captureMovementObjective, isMovementObjectiveAvailable } from './movementObjectiveRuntime.js';
import { getActorTeamId } from './teamRuntime.js';
import {
  bfsNextStepToAnyTarget,
  getEarlyRoutePlanTarget,
  getEquipMoveSpeed,
  normalizeInventory,
  randInt,
  removeActiveEffect,
} from './simulationEngine';

export function initializeActorPhaseMovementState(actor, {
  itemKeyById,
  ruleset,
} = {}) {
  const updated = actor || {};

  updated.simCredits = updated.simCredits ?? 0;
  updated.droneLastOrderIndex = updated.droneLastOrderIndex ?? -9999;
  updated.droneLastOrderAbsSec = updated.droneLastOrderAbsSec ?? -99999;
  updated.kioskLastInteractAbsSec = updated.kioskLastInteractAbsSec ?? -99999;
  updated.aiTargetZoneId = updated.aiTargetZoneId ?? null;
  updated.aiTargetTTL = updated.aiTargetTTL ?? 0;
  updated.inventory = Array.isArray(updated.inventory) ? updated.inventory : [];
  updated.inventory = normalizeInventory(updated.inventory, ruleset);
  updated._itemKeyById = itemKeyById;

  return updated;
}

export function applyActorKnockbackMovement({
  actions = {},
  state = {},
} = {}) {
  const {
    actor,
    forbiddenIds = new Set(),
    zoneGraph = {},
    zones = [],
  } = state;
  const {
    addLog = () => {},
    atNow = () => null,
    emitRunEvent = () => {},
    getZoneName = (zoneId) => String(zoneId || ''),
  } = actions;

  const updated = actor || {};
  let currentZone = String(updated.zoneId || zones[0]?.zoneId || '__default__');
  if (getActorDimensionRiftId(updated)) return { actor: updated, currentZone, neighbors: [] };
  let neighbors = Array.isArray(zoneGraph[currentZone]) ? zoneGraph[currentZone] : [];
  // Preserve the legacy field-region threshold; arena displacement uses meters.
  const knockbackDistance = Math.floor(getKnockbackDistance(updated));

  if (knockbackDistance > 0 && neighbors.length > 0) {
    const safeNeighbors = neighbors.filter((zoneId) => !forbiddenIds.has(String(zoneId)));
    const candidates = safeNeighbors.length ? safeNeighbors : neighbors;
    const pushedZone = String(candidates[Math.floor(simulationRandom() * candidates.length)] || currentZone);

    if (pushedZone && pushedZone !== currentZone) {
      updated.zoneId = pushedZone;
      removeActiveEffect(updated, EFFECT_KNOCKBACK);
      addLog(`↔️ [${updated.name}] 밀려남: ${getZoneName(currentZone)} → ${getZoneName(pushedZone)}`, 'system');
      emitRunEvent('move', {
        who: String(updated?._id || ''),
        name: updated?.name,
        from: currentZone,
        to: pushedZone,
        reason: 'knockback',
      }, atNow());
      currentZone = pushedZone;
      neighbors = Array.isArray(zoneGraph[currentZone]) ? zoneGraph[currentZone] : [];
    }
  }

  return {
    actor: updated,
    currentZone,
    neighbors,
  };
}

export function clearActorMoveTargetMemory(actor) {
  const updated = actor || {};

  updated.aiTargetZoneId = null;
  updated.aiTargetTTL = 0;
  updated.aiTargetObjectiveType = '';
  updated.aiTargetObjectiveSubkind = '';
  updated.aiTargetContestPressure = 0;
  updated.aiTargetObjective = null;
  updated.aiTargetReason = '';
  delete updated.aiTargetRequiresRequote;

  return updated;
}

function isDay1MorningPhase(day, phase) {
  return Number(day || 0) === 1 && String(phase || '') === 'morning';
}

function pickNextRouteZoneAfterCurrent(actor, currentZone, forbiddenIds) {
  const plan = (Array.isArray(actor?.routePlanZoneIds) ? actor.routePlanZoneIds : [])
    .map((zoneId) => String(zoneId || '').trim())
    .filter(Boolean);
  if (!plan.length) return '';

  const current = String(currentZone || '').trim();
  const forb = forbiddenIds instanceof Set ? forbiddenIds : new Set();
  const routeIndex = Math.max(0, Math.floor(Number(actor?.routePlanIndex || 0)));
  let currentPlanIndex = -1;

  for (let i = routeIndex; i < plan.length; i += 1) {
    if (String(plan[i] || '') === current) {
      currentPlanIndex = i;
      break;
    }
  }

  const startIndex = Math.max(routeIndex, currentPlanIndex >= 0 ? currentPlanIndex + 1 : routeIndex);
  for (let i = startIndex; i < plan.length; i += 1) {
    const zoneId = String(plan[i] || '').trim();
    if (zoneId && zoneId !== current && !forb.has(zoneId)) return zoneId;
  }
  return '';
}

export function resolveActorMoveTargetMemory({
  state = {},
} = {}) {
  const {
    actor,
    aiMove,
    currentZone,
    day,
    forbiddenIds = new Set(),
    mustEscape = false,
    phase,
    ruleset,
    spawnState,
    publicItems,
    roster,
    nowSec,
    zoneGraph,
  } = state;
  let updated = actor || {};
  const hasAiMoveTargets = Array.isArray(aiMove?.targets) && aiMove.targets.length > 0;
  const earlyRouteTarget = getEarlyRoutePlanTarget(updated, forbiddenIds, day, phase);
  const earlyRouteAdvanceTarget = (
    isDay1MorningPhase(day, phase)
    && earlyRouteTarget
    && String(earlyRouteTarget) === String(currentZone)
    && Math.max(0, Number(updated.day1Moves || 0)) < 1
  )
    ? pickNextRouteZoneAfterCurrent(updated, currentZone, forbiddenIds)
    : '';
  const earlyRouteMoveTarget = earlyRouteAdvanceTarget || earlyRouteTarget;
  const earlyRoutePriorityPhase = Number(day || 0) === 1;
  const preferEarlyRoutePlan = !!earlyRouteMoveTarget && (
    (!hasAiMoveTargets)
    || earlyRoutePriorityPhase
  );
  const plannedMove = preferEarlyRoutePlan
    ? {
      targets: [earlyRouteMoveTarget],
      reason: earlyRouteAdvanceTarget
        ? 'early_route:advance'
        : (hasAiMoveTargets ? 'early_route:priority' : 'early_route'),
    }
    : aiMove;
  const aiCfg = ruleset?.ai || {};
  const ttlMin = Math.max(1, Number(aiCfg?.targetTtlMin ?? 2));
  const ttlMax = Math.max(ttlMin, Number(aiCfg?.targetTtlMax ?? 4));
  const clearOnReach = aiCfg?.clearOnReach !== false;
  const plannedObjectiveType = String(plannedMove?.objectiveType || '');
  const plannedObjectiveSubkind = String(plannedMove?.objectiveSubkind || '');
  const plannedContestPressure = Math.max(0, Number(plannedMove?.contestPressure || 0));

  let holdTarget = null;
  let replan;
  const reachable = zone => !zoneGraph || String(currentZone) === zone
    || !!bfsNextStepToAnyTarget(currentZone, [zone], zoneGraph, forbiddenIds).nextStep;

  if (mustEscape) {
    updated = clearActorMoveTargetMemory(updated);
  } else {
    const saved = String(updated.aiTargetZoneId || '');
    const ttlNow = Math.max(0, Number(updated.aiTargetTTL || 0));

    // Kiosk memory is a destination, not a reserved or paid order. Keep it
    // only while the fresh planner still quotes that same payable destination.
    // Generic routes retain their TTL and do not borrow a new shop's marker.
    const quoteStillAvailable = updated.aiTargetRequiresRequote !== true
      || (plannedMove?.requiresRequote === true && Array.isArray(plannedMove.targets)
        && plannedMove.targets.some(zoneId => String(zoneId) === saved));
    const sourceStillAvailable = quoteStillAvailable && (!updated.aiTargetObjective || !spawnState || isMovementObjectiveAvailable(updated.aiTargetObjective,
      { spawnState, forbiddenIds, nowSec, teamId: getActorTeamId(updated), actor: updated, roster, publicItems }));
    // 경유지 폐쇄 또는 단방향 이동으로 끊긴 경로는 목적지가 아직
    // 안전하더라도 유지할 수 없다. 기존 우회로가 있으면 그대로 쓴다.
    const blocked = saved && ttlNow > 0 && (forbiddenIds.has(saved) ? 'forbidden' : !quoteStillAvailable ? 'requote'
      : !sourceStillAvailable ? 'source_changed' : !reachable(saved) ? 'no_route' : '');
    if (blocked) replan = { previousZoneId: saved, previousReason: String(updated.aiTargetReason || ''),
      reason: blocked, remainingDecisions: ttlNow };
    if (!sourceStillAvailable || blocked) updated = clearActorMoveTargetMemory(updated);
    if (saved && ttlNow > 0 && !blocked) {
      holdTarget = saved;
      updated.aiTargetTTL = ttlNow - 1;
      if (clearOnReach && String(currentZone) === saved) {
        holdTarget = null;
        updated = clearActorMoveTargetMemory(updated);
      }
    }

    if (!holdTarget && Array.isArray(plannedMove?.targets) && plannedMove.targets.length > 0) {
      const pickedTarget = plannedMove.targets
        .map((zoneId) => String(zoneId || ''))
        .find((zoneId) => zoneId && !forbiddenIds.has(zoneId) && reachable(zoneId)) || '';
      if (pickedTarget) {
        updated.aiTargetZoneId = pickedTarget;
        updated.aiTargetTTL = randInt(ttlMin, ttlMax);
        updated.aiTargetObjectiveType = plannedObjectiveType;
        updated.aiTargetObjectiveSubkind = plannedObjectiveSubkind;
        updated.aiTargetContestPressure = plannedContestPressure;
        updated.aiTargetObjective = captureMovementObjective(plannedMove, pickedTarget, { spawnState, ruleset, publicItems });
        updated.aiTargetReason = String(plannedMove?.reason || 'goal');
        if (plannedMove?.requiresRequote === true) updated.aiTargetRequiresRequote = true;
        else delete updated.aiTargetRequiresRequote;
        holdTarget = pickedTarget;
      }
    }
  }

  return {
    actor: updated,
    holdTarget,
    moveObjective: holdTarget ? updated.aiTargetObjective || null : null,
    moveContestPressure: Math.max(0, Number(holdTarget ? updated.aiTargetContestPressure || 0 : plannedContestPressure)),
    moveObjectiveSubkind: String(holdTarget ? updated.aiTargetObjectiveSubkind || '' : plannedObjectiveSubkind),
    moveObjectiveType: String(holdTarget ? updated.aiTargetObjectiveType || '' : plannedObjectiveType),
    moveReason: holdTarget ? `${String(updated.aiTargetReason || 'goal')}:ttl` : String(plannedMove?.reason || ''),
    moveTargets: holdTarget ? [holdTarget] : [],
    ...(replan && { replan: { ...replan, replacementZoneId: holdTarget || '' } }),
    plannedMove,
  };
}

export function resolveActorNextMoveZone({
  state = {},
} = {}) {
  const {
    actor,
    currentZone,
    day,
    fleeInterruptReason = '',
    forbiddenIds = new Set(),
    moveTargets = [],
    mustEscape = false,
    neighbors = [],
    phase,
    recovering = false,
    preserveGrowthPosition = false,
    committedNextStep,
    ruleset,
    zoneGraph = {},
  } = state;

  const updated = actor || {};
  if (committedNextStep != null && !mustEscape && !fleeInterruptReason && !recovering) {
    const step = String(committedNextStep);
    const reachable = step === String(currentZone) || neighbors.map(String).includes(step);
    const nextZoneId = reachable && !forbiddenIds.has(step) ? step : String(currentZone);
    return { moveChance: 1, nextZoneId, willMove: nextZoneId !== String(currentZone) };
  }
  const forbidCfg = ruleset?.forbidden || {};
  const escapeMoveChance = Math.min(1, Math.max(0, Number(forbidCfg.escapeMoveChance ?? 0.85)));
  const curDet = Number.isFinite(Number(updated.detonationSec)) ? Number(updated.detonationSec) : 999;
  const dangerForceSec = Math.max(0, Number(ruleset?.detonation?.criticalSec ?? 5) + 2);
  const escapeChance = (mustEscape && curDet <= dangerForceSec) ? 1 : escapeMoveChance;

  const equipMoveSpeed = getEquipMoveSpeed(updated);
  const masteryMoveSpeed = getMovementSpeedMasteryBonus(updated);
  const moveSpeedBonus = Math.min(0.18, equipMoveSpeed * 0.9 + masteryMoveSpeed);
  const forceFirstDayMorningMove = !mustEscape
    && !preserveGrowthPosition
    && !fleeInterruptReason && !recovering
    && isDay1MorningPhase(day, phase)
    && Math.max(0, Number(updated.day1Moves || 0)) < 1
    && neighbors.length > 0;
  let baseMoveChance = mustEscape
    ? escapeChance
    : (fleeInterruptReason ? 1 : (recovering ? 0.95 : (moveTargets.length ? 0.88 : 0.6)));
  if (!mustEscape && isDay1MorningPhase(day, phase)) {
    baseMoveChance = Math.max(baseMoveChance, 0.92);
  }
  const moveChance = Math.min(0.98, baseMoveChance + moveSpeedBonus);
  let willMove = simulationRandom() < moveChance;

  if (forceFirstDayMorningMove) willMove = true;

  let nextZoneId = currentZone;
  if (willMove) {
    if (mustEscape) {
      if (neighbors.length > 0) {
        const safeNeighbors = neighbors.filter((zoneId) => !forbiddenIds.has(String(zoneId)));
        const candidates = safeNeighbors.length ? safeNeighbors : neighbors;
        const plannedEscape = moveTargets.find((zoneId) => safeNeighbors.includes(zoneId));
        nextZoneId = String(plannedEscape || candidates[Math.floor(simulationRandom() * candidates.length)] || currentZone);
      } else {
        nextZoneId = currentZone;
      }
    } else if (moveTargets.length) {
      const targetSet = new Set(moveTargets.map((zoneId) => String(zoneId)));
      const stepRes = bfsNextStepToAnyTarget(currentZone, targetSet, zoneGraph, forbiddenIds);
      const picked = stepRes.nextStep || currentZone;
      if (picked && !forbiddenIds.has(String(picked))) nextZoneId = String(picked);
    } else if (neighbors.length > 0) {
      const safeNeighbors = neighbors.filter((zoneId) => !forbiddenIds.has(String(zoneId)));
      // Voluntary wandering must not turn a blocked safe position into a
      // forbidden-zone visit. Forced escape and knockback keep their own rules.
      if (safeNeighbors.length > 0) {
        nextZoneId = String(safeNeighbors[Math.floor(simulationRandom() * safeNeighbors.length)] || currentZone);
      }
    } else {
      nextZoneId = currentZone;
    }
  }

  if (forceFirstDayMorningMove && String(nextZoneId) === String(currentZone)) {
    const safeNeighbors = neighbors.filter((zoneId) => !forbiddenIds.has(String(zoneId)));
    if (safeNeighbors.length > 0) {
      nextZoneId = String(safeNeighbors[Math.floor(simulationRandom() * safeNeighbors.length)] || currentZone);
    }
  }

  return {
    moveChance,
    nextZoneId,
    willMove,
  };
}
