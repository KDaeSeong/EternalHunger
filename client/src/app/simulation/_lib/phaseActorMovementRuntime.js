import { canMoveByStatus } from '../../../utils/statusLogic.js';
import { retreatThreshold } from './squadStrategyRuntime.js';
import {
  areSameTeam,
  buildCraftGoal,
  chooseAiMoveTargets,
  computeLateGameUpgradeNeed,
  getActorPerkEffects,
  pickGoalLoadoutKeys,
  uniqStrings,
} from './simulationEngine';
import { formatMoveIntentLabel } from './moveIntentRuntime';
import {
  estimateMovePower,
  sortActorsByMovePowerDescending,
  shouldAvoidCombatByMovePower,
} from './movePowerRuntime';
import { advanceActorRouteProgressForGoal } from './phaseRouteProgressRuntime';
import {
  applyActorKnockbackMovement,
  clearActorMoveTargetMemory,
  initializeActorPhaseMovementState,
  resolveActorMoveTargetMemory,
  resolveActorNextMoveZone,
} from './actorMovementDecisionHelpers';
import { getLumiaWalkEtaSec } from './lumiaMapGeometryRuntime';
import { assessTeamCombat, getLocalTeamCombatants, pickTeamRetreatRoute, pickTeamSafeZone } from './teamTacticsRuntime';
import { getActorTeamId } from './teamRuntime';
import { refreshActorGrowthPlan, getActorGrowthCraftGoal } from './growthPlanRuntime';
import { getGrowthSafeRoute } from './growthSafeRouteRuntime.js';
import { followOpeningRoute } from './squadFormationRuntime.js';
import { pickEndgameMove } from './suddenDeathRuntime';
import { shareCombatSpace } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { captureCombatDecisionEvidence, describeCombatDecisionContext } from './combatDecisionEvidenceRuntime.js';
import { publishTeamRegroupDecision } from './teamRegroupRuntime.js';
import { getActorDimensionRiftId } from './dimensionRiftSpaceRuntime.js';
import { getAvailableMovementObjective, isMovementObjectiveAvailable, publishMovementObjective } from './movementObjectiveRuntime.js';
import { isOpeningFarmPhase } from './pvpPhaseRuntime.js';
import { buildActorRecoveryPlan } from './recoveryPlanRuntime.js';
import { getVisibleRetreatPursuer, reviewRetreatDeparture } from './squadWithdrawalRuntime.js';
import { exposedAtLanding } from './squadRecoveryRuntime.js';
import {
  consumeRetreatAvoidDecision,
  getRetreatAvoidZoneId,
  getRetreatExit,
  rememberRetreatOrigin,
} from './retreatDecisionMemoryRuntime.js';

export {
  applyActorKnockbackMovement,
  clearActorMoveTargetMemory,
  initializeActorPhaseMovementState,
  resolveActorMoveTargetMemory,
  resolveActorNextMoveZone,
};

export function runActorMovementDecisionPhase({
  actions = {},
  state = {},
} = {}) {
  const {
    actor,
    craftables,
    forbiddenIds = new Set(),
    hyperloopDelaySec = 3,
    isSoloMatch = false,
    itemKeyById,
    itemMetaById,
    itemNameById,
    kiosks,
    publicItems = [],
    mapObj,
    movePowerContext = {},
    nextDay,
    nextPhase,
    nextSpawn,
    phaseIdxNow = 0,
    phaseSurvivors = [],
    ruleset,
    teamMovementPlan = null,
    zoneGraph = {},
    zones = [],
  } = state;
  const {
    addLog = () => {},
    atNow = () => null,
    emitRunEvent = () => {},
    getZoneName = (zoneId) => String(zoneId || ''),
    grantMastery = () => {},
    isHyperloopTransit = () => false,
    reserveActionSecond = () => {},
  } = actions;

  if (getActorDimensionRiftId(actor)) {
    const currentZone = String(actor.zoneId || '');
    return { actor, currentZone, nextZoneId: currentZone, didMove: false, mustEscape: false,
      holdTarget: true, moveTargets: [], moveReason: 'dimension_rift_wait', moveEtaSec: 0,
      usedHyperloopMove: false, moveContestPressure: 0, moveObjectiveType: 'dimension_rift',
      moveObjectiveSubkind: '', fleeInterruptReason: '', recovering: false };
  }

  let updated = initializeActorPhaseMovementState(actor, {
    itemKeyById,
    ruleset,
  });

  const knockbackMovement = applyActorKnockbackMovement({
    state: {
      actor: updated,
      forbiddenIds,
      zoneGraph,
      zones,
    },
    actions: {
      addLog,
      atNow,
      emitRunEvent,
      getZoneName,
    },
  });
  updated = knockbackMovement.actor;
  const currentZone = knockbackMovement.currentZone;
  const travelTime = (from, to, viaLoop = isHyperloopTransit(from, to)) =>
    viaLoop ? hyperloopDelaySec : getLumiaWalkEtaSec(from, to);
  const neighbors = knockbackMovement.neighbors;
  const retreatAvoidZoneId = getRetreatAvoidZoneId(updated);
  const previousGrowth = updated._growthPlan;
  const growthPlan = refreshActorGrowthPlan(updated, state.publicItems, { mapObj, zoneGraph, forbiddenIds, nextSpawn, ruleset });
  if (previousGrowth?.targetZoneId && growthPlan?.targetZoneId !== previousGrowth.targetZoneId && nextSpawn?.fieldResources) {
    const exhausted = (previousGrowth.missing || []).filter((row) => row.zones.includes(previousGrowth.targetZoneId)
      && nextSpawn.fieldResources.byZone?.[previousGrowth.targetZoneId]?.[row.itemId]?.remaining === 0);
    if (exhausted.length) {
      emitRunEvent('resource_replan', { who: String(updated._id), from: previousGrowth.targetZoneId,
        to: growthPlan?.targetZoneId || '', itemIds: exhausted.map((row) => row.itemId), blocked: growthPlan?.blocked || '' }, atNow());
      addLog(`🧭 [${updated.name}] ${getZoneName(previousGrowth.targetZoneId)}의 필요한 재료 소진 → ${growthPlan?.targetZoneId ? getZoneName(growthPlan.targetZoneId) + ' 재탐색' : '다른 성장 목표 검토'}`, 'normal');
    }
  }

  const mustEscape = forbiddenIds.has(currentZone);
  const preGoal = getActorGrowthCraftGoal(updated, state.publicItems) || buildCraftGoal(updated.inventory, craftables, itemNameById, {
    goalTier: updated?.goalGearTier,
    goalItemKeys: pickGoalLoadoutKeys(updated),
    perkEffects: getActorPerkEffects(updated),
  });
  const upgradeNeed = computeLateGameUpgradeNeed(updated, itemMetaById, itemNameById, nextDay, nextPhase, ruleset);
  const aiCfg = ruleset?.ai || {};
  const recoverHpBelow = Math.max(0, Number(aiCfg?.recoverHpBelow ?? 38));
  const sameZoneOpponents = (Array.isArray(phaseSurvivors) ? phaseSurvivors : []).filter((target) => (
    target
    && shareCombatSpace(updated, target)
    && String(target?._id || '') !== String(updated?._id || '')
    && !areSameTeam(updated, target)
    && Number(target?.hp || 0) > 0
    && !isDimensionRiftDefeated(target)
    && String(target?.zoneId || '') === String(currentZone)
  ));
  const worstSameZoneOpponent = sortActorsByMovePowerDescending(sameZoneOpponents, movePowerContext)[0] || null;
  const avoidInfoNow = worstSameZoneOpponent ? shouldAvoidCombatByMovePower(updated, worstSameZoneOpponent, movePowerContext) : null;
  const estimatePower = (row) => estimateMovePower(row, movePowerContext);
  const teamAssessment = assessTeamCombat(updated, phaseSurvivors, {
    estimatePower, minRatio: retreatThreshold(updated, Number(aiCfg?.fightAvoidMinRatio ?? 0.4)),
  });
  const useTeamAssessment = !isSoloMatch && (teamAssessment.allyCount > 1 || teamAssessment.enemyCount > 1);
  const extremeRatio = retreatThreshold(updated, Number(aiCfg?.fightAvoidExtremeRatio ?? 0.30));
  const extremeDelta = Number(aiCfg?.fightAvoidExtremeDelta ?? 25);
  const pvpEnabled = !isOpeningFarmPhase(nextDay, nextPhase);
  const lowHpFleeInterrupt = pvpEnabled && !mustEscape && sameZoneOpponents.length > 0 && Number(updated.hp || 0) > 0 && Number(updated.hp || 0) <= recoverHpBelow;
  const powerFleeInterrupt = pvpEnabled && !mustEscape && (useTeamAssessment ? teamAssessment.shouldAvoid
    : !!avoidInfoNow && ((Number(avoidInfoNow?.ratio || 1) < extremeRatio) || ((Number(avoidInfoNow?.opP || 0) - Number(avoidInfoNow?.myP || 0)) >= extremeDelta)));
  const pursuer = pvpEnabled && !mustEscape && !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false
    && teamAssessment.allyCount === 1 && updated._retreatExit && sameZoneOpponents.length
    ? getVisibleRetreatPursuer(updated, sameZoneOpponents, atNow()?.sec ?? state.currentActionSec?.()) : null;
  const lethalContact = !pursuer && !lowHpFleeInterrupt && !powerFleeInterrupt && !mustEscape
    && !isSoloMatch && pvpEnabled && !nextSpawn?.endgame && ruleset?.pvp?.teamCombatEnabled !== false
    && sameZoneOpponents.length && getRetreatExit(updated)
    ? exposedAtLanding(updated, getLocalTeamCombatants(updated, phaseSurvivors), atNow()?.sec ?? state.currentActionSec?.()) : null;
  // 지역 전력 평가는 복귀 대기 중에도 본인 전력을 정상으로 계산한다.
  // 혼자 열세 지역에 도착했다면 집결 대기 중 사냥을 시작하지 않고
  // 다음 정규 이동 기회에 한 구간 더 빠진다. 적의 향후 이동은 조회하지 않는다.
  const stranded = !pursuer && !lethalContact && !powerFleeInterrupt && !lowHpFleeInterrupt
    && pvpEnabled && !isSoloMatch && !mustEscape && !nextSpawn?.endgame && ruleset?.pvp?.teamCombatEnabled !== false
    && teamAssessment.allyCount === 1 && teamAssessment.enemyCount > 0
    && teamAssessment.comparison.opP > teamAssessment.comparison.myP
    && updated._recentCombatUntil > (atNow()?.sec ?? state.currentActionSec?.()) && getRetreatExit(updated)?.contested === true;
  const fleeInterruptReason = mustEscape ? 'forbidden' : lowHpFleeInterrupt ? 'low_hp'
    : powerFleeInterrupt ? (useTeamAssessment ? teamAssessment.reason : 'power_gap')
      : pursuer ? 'pursuit' : lethalContact ? 'lethal_contact' : stranded ? 'exposed_landing' : '';
  const recovering = !mustEscape && !fleeInterruptReason && Number(updated.hp || 0) > 0 && Number(updated.hp || 0) <= recoverHpBelow;
  const recoveryPlan = recovering ? buildActorRecoveryPlan(updated, state.publicItems, {
    ...state, excludedZoneIds: retreatAvoidZoneId ? [retreatAvoidZoneId] : [],
  }) : null;
  // 회복 물자가 없어서 동료와 함께 있으려는 대원에게만 동행 경로를 적용한다.
  // 이미 떠났거나 새로 적이 들어온 경우에는 원래 회복 판단을 유지한다.
  if (recoveryPlan?.mode === 'regroup' && recoveryPlan.nextStep === currentZone && teamMovementPlan?.followForRecovery
    && !sameZoneOpponents.length && !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false) {
    const step = teamMovementPlan.nextStep;
    const local = getLocalTeamCombatants(updated, phaseSurvivors);
    if (step !== currentZone && neighbors.includes(step) && !forbiddenIds.has(step) && step !== retreatAvoidZoneId
      && local.allies.some(row => String(row._id) === teamMovementPlan.leaderId)
      && !getLocalTeamCombatants(updated, phaseSurvivors, step).enemies.length) {
      recoveryPlan.nextStep = recoveryPlan.targetZoneId = step;
    }
  }
  const attemptedDecisionEvidence = !mustEscape && (fleeInterruptReason || recovering)
    ? captureCombatDecisionEvidence({ actor: updated, opponent: fleeInterruptReason === 'pursuit' ? pursuer : lethalContact || worstSameZoneOpponent, roster: phaseSurvivors,
      reason: fleeInterruptReason || 'recover', at: atNow(),
      hpThreshold: lowHpFleeInterrupt || recovering ? recoverHpBelow : null,
      comparison: stranded ? { ...teamAssessment.comparison, minRatio: 0.5 } : powerFleeInterrupt && !lowHpFleeInterrupt
        ? (useTeamAssessment ? teamAssessment.comparison : avoidInfoNow) : null,
      thresholds: !useTeamAssessment && powerFleeInterrupt ? { extremeRatio, extremeDelta } : null }) : null;
  const growthActive = growthPlan && !growthPlan.openingComplete && !growthPlan.blocked;
  let activeTeamPlan = !mustEscape && !recovering && !fleeInterruptReason && !growthActive ? teamMovementPlan : null;
  if (!activeTeamPlan && !mustEscape && !recovering && !fleeInterruptReason && !growthActive
    && state.teamRegroupDecision?.stage === 'path_blocked') {
    // Do not turn a rejected enemy/forbidden rally path into random wandering
    // down that same path. Farming in this region remains an available action.
    activeTeamPlan = { mode: 'team_regroup_wait', nextStep: currentZone,
      targetZoneId: state.teamRegroupDecision.targetZoneId };
  }
  // A scheduled batch already committed everyone's movement from the same
  // pre-action world. A pickup earlier in that batch must not retroactively
  // scatter its later members. Live availability still governs loot and UI.
  if (!state.teamMovementPlanCommitted && activeTeamPlan?.objective && !isMovementObjectiveAvailable(activeTeamPlan.objective,
    { spawnState: nextSpawn, forbiddenIds, nowSec: atNow()?.sec, teamId: getActorTeamId(updated), actor: updated,
      roster: state.rewardRoster || phaseSurvivors, publicItems: state.publicItems })) activeTeamPlan = null;
  // The grouped-team planner has already made and paid for the leader's
  // objective choice. Do not run every member's individual random chooser or
  // allocate target-memory TTLs that are immediately discarded by that plan.
  const targetMemory = activeTeamPlan
    ? {
      actor: clearActorMoveTargetMemory(updated),
      holdTarget: null,
      moveTargets: [activeTeamPlan.nextStep],
      moveReason: activeTeamPlan.mode,
      moveObjectiveType: activeTeamPlan.objectiveType,
      moveObjectiveSubkind: activeTeamPlan.objectiveSubkind,
      moveObjective: activeTeamPlan.objective,
      moveContestPressure: activeTeamPlan.contestPressure,
    }
    : resolveActorMoveTargetMemory({
      state: {
        actor: updated,
        aiMove: chooseAiMoveTargets({
          actor: updated,
          craftGoal: preGoal,
          upgradeNeed,
          mapObj,
          spawnState: nextSpawn,
          forbiddenIds,
          day: nextDay,
          phase: nextPhase,
          kiosks,
          publicItems,
          itemMetaById,
          itemNameById,
          nowSec: atNow()?.sec ?? state.currentActionSec?.(),
          ruleset,
          isSoloMatch,
        }),
        currentZone,
        zoneGraph,
        day: nextDay,
        forbiddenIds,
        mustEscape,
        phase: nextPhase,
        ruleset,
        spawnState: nextSpawn,
        publicItems: state.publicItems,
        roster: state.rewardRoster || phaseSurvivors,
        nowSec: atNow()?.sec,
      },
    });
  updated = targetMemory.actor;
  const holdTarget = targetMemory.holdTarget;
  let moveTargets = targetMemory.moveTargets;
  let moveReason = targetMemory.moveReason;
  let moveObjectiveType = targetMemory.moveObjectiveType;
  let moveObjectiveSubkind = targetMemory.moveObjectiveSubkind;
  let moveContestPressure = targetMemory.moveContestPressure;
  let movementObjective = targetMemory.moveObjective || null;
  if (!mustEscape && !recovering && !fleeInterruptReason && growthPlan?.targetId && !growthPlan.blocked && !activeTeamPlan
    && !(growthPlan.openingComplete && moveObjectiveType === 'dimension_rift')) {
    updated = clearActorMoveTargetMemory(updated);
    if (pvpEnabled) {
      const safeRoute = getGrowthSafeRoute({ actor: updated, growthPlan, roster: phaseSurvivors,
        zoneGraph, forbiddenIds, fieldResources: nextSpawn?.fieldResources, estimatePower });
      if (safeRoute) Object.assign(growthPlan, safeRoute);
    }
    const openingRoute = state.teamRegroupDecision?.openingRoute;
    if (growthActive && openingRoute && !isSoloMatch && !mustEscape && !sameZoneOpponents.length
      && neighbors.includes(openingRoute.nextStep) && !forbiddenIds.has(openingRoute.nextStep)
      && !forbiddenIds.has(openingRoute.targetZoneId) && openingRoute.nextStep !== retreatAvoidZoneId
      && !getLocalTeamCombatants(updated, phaseSurvivors, openingRoute.nextStep).enemies.length) {
      followOpeningRoute(growthPlan, openingRoute, currentZone, nextSpawn?.fieldResources);
    }
    // Send only the safe adjacent step to the ordinary movement resolver; a
    // final destination could otherwise be reached through an unsafe shortcut.
    moveTargets = [growthPlan.nextStep || currentZone];
    moveReason = growthPlan.blocked ? 'growth_blocked' : growthPlan.readyCraftId ? 'growth_craft' : 'growth_farm';
    moveObjectiveType = '';
    moveObjectiveSubkind = '';
    moveContestPressure = 0;
    movementObjective = null;
  }

  moveTargets = uniqStrings(moveTargets.map((zoneId) => String(zoneId || ''))).filter((zoneId) => zoneId && !forbiddenIds.has(String(zoneId)));

  if (fleeInterruptReason) {
    movementObjective = null;
    updated = clearActorMoveTargetMemory(updated);
    moveObjectiveType = '';
    moveObjectiveSubkind = '';
    moveContestPressure = 0;
    const depthMax = Math.max(1, Math.floor(Number(aiCfg?.safeSearchDepth ?? 3)));
    const pick = pickTeamRetreatRoute(updated, phaseSurvivors, zoneGraph, forbiddenIds, {
      isSoloMatch, ruleset, travelTime,
      maxDepth: depthMax,
      estimatePower,
      enemyFree: lowHpFleeInterrupt || !!pursuer || !!lethalContact || stranded,
      excludedZoneIds: !mustEscape && retreatAvoidZoneId ? [retreatAvoidZoneId] : [],
    });
    moveTargets = [String(pick?.nextStep || currentZone)];
    moveReason = `flee:${String(fleeInterruptReason)}`;
  } else if (recovering) {
    movementObjective = null;
    updated = clearActorMoveTargetMemory(updated);
    moveObjectiveType = '';
    moveObjectiveSubkind = '';
    moveContestPressure = 0;

    const depthMax = Math.max(1, Math.floor(Number(aiCfg?.safeSearchDepth ?? 3)));
    const pick = pickTeamSafeZone(updated, phaseSurvivors, zoneGraph, forbiddenIds, {
      maxDepth: depthMax,
      estimatePower,
      enemyFree: true,
      excludedZoneIds: retreatAvoidZoneId ? [retreatAvoidZoneId] : [],
    });
    moveTargets = [String(recoveryPlan?.nextStep || pick?.nextStep || currentZone)];
    moveReason = recoveryPlan?.mode === 'wait' ? 'recover' : recoveryPlan?.reason || 'recover';
  }

  const endgameMove = pickEndgameMove(updated, nextSpawn?.endgame, forbiddenIds, zoneGraph, Number(atNow()?.sec || 0));
  if (endgameMove) {
    movementObjective = null;
    updated = clearActorMoveTargetMemory(updated);
    moveTargets = [endgameMove.nextStep];
    moveReason = 'endgame_rotate';
    moveObjectiveType = 'final_zone';
    moveObjectiveSubkind = 'survival';
    moveContestPressure = 1;
  }
  const nextMove = resolveActorNextMoveZone({
    state: {
      actor: updated,
      currentZone,
      day: nextDay,
      fleeInterruptReason,
      forbiddenIds,
      moveTargets,
      mustEscape,
      neighbors,
      phase: nextPhase,
      recovering,
      preserveGrowthPosition: !!growthPlan,
      committedNextStep: !endgameMove && activeTeamPlan ? activeTeamPlan.nextStep : undefined,
      ruleset,
      zoneGraph,
    },
  });
  // An announced closure takes priority over farming/holding. Still only take
  // one graph edge and charge its ordinary travel time below.
  if (endgameMove) nextMove.nextZoneId = endgameMove.nextStep;
  let retreatCooldownHeld = false;
  let retreatReview = null;
  if (!mustEscape && !endgameMove) {
    const heldForReentry = activeTeamPlan?.mode === 'team_regroup_wait'
      && state.teamRegroupDecision?.heldExit === retreatAvoidZoneId;
    // 긴급 후퇴 경로는 이미 직전 구역을 제외하고 탐색한 뒤, 유일하게
    // 비어 있는 출구인 경우에만 그 구역을 다시 허용했다.
    const immediateReturn = !fleeInterruptReason && retreatAvoidZoneId
      && (heldForReentry || String(nextMove.nextZoneId || '') === retreatAvoidZoneId);
    if (!immediateReturn && !isSoloMatch && pvpEnabled && !fleeInterruptReason && !recovering
      && ruleset?.pvp?.teamCombatEnabled !== false) {
      if (activeTeamPlan?.mode === 'team_regroup_wait') retreatReview = state.teamRegroupDecision?.retreatReview;
      else if (getRetreatExit(updated) && nextMove.nextZoneId !== currentZone
        && !(activeTeamPlan?.mode === 'team_rotate' && state.teamRegroupDecision?.stage === 'together')) {
        const arrival = assessTeamCombat(updated, phaseSurvivors, { estimatePower, zoneId: nextMove.nextZoneId });
        retreatReview = reviewRetreatDeparture(updated, nextMove.nextZoneId, arrival, ruleset, atNow()?.sec);
      }
    }
    if (immediateReturn || retreatReview) {
      if (immediateReturn) consumeRetreatAvoidDecision(updated);
      nextMove.nextZoneId = currentZone;
      retreatCooldownHeld = true;
      activeTeamPlan = null;
      movementObjective = null;
      updated = clearActorMoveTargetMemory(updated);
      moveTargets = [currentZone];
      moveReason = 'retreat_cooldown';
      moveObjectiveType = '';
      moveObjectiveSubkind = '';
      moveContestPressure = 0;
      addLog(retreatReview
        ? `🧭 [${updated.name}] 후퇴 후 ${getZoneName(retreatReview.zoneId)} 진입 보류 · 아군 ${retreatReview.allies}명 / 적 ${retreatReview.enemies}명`
        : `🧭 [${updated.name}] 직전 위험 지역(${getZoneName(retreatAvoidZoneId)}) 즉시 복귀를 한 차례 보류합니다.`, 'normal');
    }
  }
  // Keep the last escort while the other member cannot yet follow a farming
  // rotation. Safety moves, mandatory rotations and team orders take priority.
  const guardRecovery = !mustEscape && !endgameMove && !fleeInterruptReason && !recovering
    && !activeTeamPlan && !moveObjectiveType && !movementObjective && !nextSpawn?.endgame
    && pvpEnabled && !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false
    && teamAssessment.allyCount === 2 && !teamAssessment.enemyCount && nextMove.nextZoneId !== currentZone
    && canMoveByStatus(updated) && phaseSurvivors.find(row => row._id !== updated._id && row.hp > 0
      && row.zoneId === currentZone && shareCombatSpace(updated, row) && areSameTeam(updated, row)
      && !isDimensionRiftDefeated(row) && row._recentCombatUntil > atNow()?.sec
      && (row._recentCombatReason === 'revive' || getRetreatExit(row)));
  if (guardRecovery) {
    nextMove.nextZoneId = currentZone;
    moveTargets = [currentZone];
    moveReason = 'guard_recovery';
    addLog(`🤝 [${updated.name}] ${getZoneName(currentZone)}에서 ${guardRecovery.name}의 회복 대기 중 엄호`, 'normal');
  }
  const movementBlocked = !canMoveByStatus(updated);
  const nextZoneId = movementBlocked ? currentZone : nextMove.nextZoneId;
  if (movementBlocked && nextMove.nextZoneId !== currentZone) {
    moveReason = 'status_move_block';
    addLog(`⛓️ [${updated.name}] 이동 불가 상태로 ${getZoneName(currentZone)}에 머뭅니다.`, 'system');
    emitRunEvent('action_blocked', { who: String(updated._id), action: 'move', reason: moveReason, zoneId: currentZone }, atNow());
  }
  const usedHyperloopMove = isHyperloopTransit(currentZone, nextZoneId);
  const didChangeZone = String(nextZoneId) !== String(currentZone);
  const decisionEvidence = !endgameMove ? attemptedDecisionEvidence : null;
  const retreatOutcome = !decisionEvidence ? '' : movementBlocked ? 'status_blocked'
    : retreatCooldownHeld ? 'cooldown_hold' : didChangeZone ? 'moved' : fleeInterruptReason ? 'no_safe_path' : '';
  const decisionContext = describeCombatDecisionContext(decisionEvidence, retreatOutcome);
  const retreatMemoryConsulted = !!retreatAvoidZoneId && !mustEscape && !endgameMove
    && (!!fleeInterruptReason || recovering);
  // A hold or unrelated no-op must not consume the one-shot reversal guard.
  // Consume it after a safe-zone search used the exclusion, or after any real
  // move makes the remembered edge no longer an immediate return.
  if (!retreatCooldownHeld && (retreatMemoryConsulted || (!!retreatAvoidZoneId && didChangeZone))) {
    consumeRetreatAvoidDecision(updated);
  }
  if (didChangeZone && !mustEscape && (String(moveReason || '').startsWith('flee:') || moveReason === 'recover')) {
    rememberRetreatOrigin(updated, currentZone, { to: nextZoneId, isSoloMatch, ruleset });
  } else if (updated._retreatExit && (didChangeZone || currentZone !== updated._retreatExit.zoneId)) delete updated._retreatExit;
  const moveEtaSec = travelTime(currentZone, nextZoneId, usedHyperloopMove);
  if (didChangeZone && moveEtaSec > 1) reserveActionSecond(moveEtaSec);

  movementObjective = getAvailableMovementObjective(movementObjective,
    { spawnState: nextSpawn, forbiddenIds, nowSec: atNow()?.sec, teamId: getActorTeamId(updated), actor: updated,
      roster: state.rewardRoster || phaseSurvivors, publicItems: state.publicItems });
  publishMovementObjective(updated, movementObjective, { at: atNow(), emitRunEvent, addLog,
    zoneName: getZoneName, teamId: getActorTeamId(updated), shared: activeTeamPlan?.mode === 'team_rotate' });
  // Recovery, escape, status blocks and endgame overrides must not inherit a
  // discarded leader goal. The tactical reason itself remains unchanged.
  const sharedGoalReason = moveReason === 'team_rotate' ? String(activeTeamPlan?.sourceReason || '') : '';
  const movementTargetZoneId = movementObjective?.targetZoneId
    || (!endgameMove && recovering ? recoveryPlan?.targetZoneId || '' : '')
    || (moveReason === activeTeamPlan?.mode ? activeTeamPlan.targetZoneId : '')
    || (['growth_farm', 'growth_craft'].includes(moveReason) ? growthPlan?.targetZoneId || '' : '')
    || (moveReason === targetMemory.moveReason && !mustEscape ? holdTarget || '' : '');

  if (didChangeZone) {
    const supply = state.teamRegroupDecision?.openingSupply;
    const openingSupply = moveReason === 'growth_farm' && supply?.zoneId === nextZoneId
      && growthPlan?.targetId === supply.targetId ? supply : null;
    if (usedHyperloopMove) {
      addLog(`🌀 [${updated.name}] 하이퍼루프 이동(3초): ${getZoneName(currentZone)} → ${getZoneName(nextZoneId)}${decisionContext ? ` · ${decisionContext}` : ''}`, decisionEvidence ? 'combat-detail' : 'highlight');
    } else if (mustEscape) {
      addLog(`⚠️ [${updated.name}] 금지구역 이탈: ${getZoneName(currentZone)} → ${getZoneName(nextZoneId)}`, 'system');
    } else if (String(moveReason || '').startsWith('flee:')) {
      const fleeLabel = moveReason === 'flee:low_hp' ? '저HP' : moveReason === 'flee:pursuit' ? '추격 회피'
        : lethalContact ? '치명적 공격 회피' : stranded ? '전투 복귀 전 열세 지역 이탈'
        : fleeInterruptReason === 'team_outnumbered' ? '팀 인원·전력 열세' : powerFleeInterrupt ? '전투력 열세' : '긴급';
      addLog(`🏃 [${updated.name}] ${fleeLabel} 후퇴: ${getZoneName(currentZone)} → ${getZoneName(nextZoneId)} · ${decisionContext}`, 'system');
    } else if (forbiddenIds.has(String(nextZoneId))) {
      addLog(`⚠️ [${updated.name}] 금지구역 진입: ${getZoneName(currentZone)} → ${getZoneName(nextZoneId)}`, 'system');
    } else if (moveTargets.length) {
      if (['recover', 'recovery_supply', 'recovery_regroup'].includes(moveReason)) {
        const recoveryLabel = formatMoveIntentLabel(moveReason);
        const supplyLabel = moveReason === 'recovery_supply' && recoveryPlan?.targetName ? ` · 목표 ${recoveryPlan.targetName}` : '';
        addLog(`🛟 [${updated.name}] ${recoveryLabel}: ${getZoneName(currentZone)} → ${getZoneName(nextZoneId)}${supplyLabel} · ${decisionContext}`, 'system');
      } else {
        const intentLabel = formatMoveIntentLabel(moveReason, moveObjectiveType, moveObjectiveSubkind, movementObjective, sharedGoalReason);
        addLog(`🎯 [${updated.name}] ${intentLabel}: ${getZoneName(currentZone)} → ${getZoneName(nextZoneId)}`, 'normal');
      }
    } else {
      addLog(`🚶 [${updated.name}] 로테이션: ${getZoneName(currentZone)} → ${getZoneName(nextZoneId)}`, 'normal');
    }

    emitRunEvent('move', {
      who: String(updated?._id || ''),
      name: updated?.name,
      from: String(currentZone),
      to: String(nextZoneId),
      reason: mustEscape ? 'escape' : (String(moveReason || '').startsWith('flee:') ? String(moveReason) : (moveTargets.length ? String(moveReason || 'goal') : 'wander')),
      transport: usedHyperloopMove ? 'hyperloop' : 'walk',
      etaSec: moveEtaSec,
      objectiveType: moveObjectiveType,
      objectiveSubkind: moveObjectiveSubkind,
      movementObjective,
      sharedGoalReason,
      ...(openingSupply && { openingSupply }),
      ...(targetMemory.replan && { replan: targetMemory.replan }),
      targetZoneId: movementTargetZoneId,
      contestPressure: moveContestPressure,
      teamId: getActorTeamId(updated),
      teamAssessment,
      decisionEvidence,
      retreatOutcome,
    }, atNow());
    grantMastery(updated, 'movement', usedHyperloopMove ? 220 : 180, usedHyperloopMove ? '하이퍼루프 이동' : '지역 이동');
  } else if (mustEscape) {
    addLog(`⛔ [${updated.name}] 금지구역(${getZoneName(currentZone)})에 머무릅니다...`, 'death');
  } else if (decisionEvidence && retreatOutcome) {
    addLog(`🏃 [${updated.name}] 후퇴 판단 · ${decisionContext}`, 'system');
    emitRunEvent('retreat', { who: String(updated._id), reason: moveReason, from: currentZone, to: currentZone,
      decisionEvidence, retreatOutcome, moved: false }, atNow());
  }

  const publishPowerFleeDecision = !endgameMove && useTeamAssessment && powerFleeInterrupt;
  if (retreatCooldownHeld || activeTeamPlan || publishPowerFleeDecision || guardRecovery) {
    const reason = String(moveReason || '').replace(/^flee:/, '');
    updated._teamDecision = { ...teamAssessment, reason, leaderId: activeTeamPlan?.leaderId || '', targetZoneId: movementTargetZoneId || nextZoneId,
      objectiveType: moveObjectiveType, objectiveSubkind: moveObjectiveSubkind, movementObjective, sharedGoalReason,
      decisionEvidence, retreatOutcome, ...(retreatReview ? { retreatReview } : {}) };
    emitRunEvent('team_decision', {
      who: String(updated._id || ''), teamId: getActorTeamId(updated),
      from: currentZone, to: nextZoneId, moved: didChangeZone, ...updated._teamDecision,
    }, atNow());
    if (!didChangeZone && activeTeamPlan?.mode === 'team_regroup') {
      addLog(`🤝 [${updated.name}] ${getZoneName(currentZone)}에서 팀원 합류 대기`, 'normal');
    }
  } else updated._teamDecision = null;

  updated.zoneId = nextZoneId;
  publishTeamRegroupDecision(updated, state.teamRegroupDecision, { from: currentZone, to: nextZoneId,
    reason: moveReason, growthPlan, recoverHpBelow, at: atNow(), emitRunEvent, addLog, zoneName: getZoneName });
  if (growthPlan) emitRunEvent('growth_plan', {
    who: String(updated._id), teamId: getActorTeamId(updated), targetId: growthPlan.targetId,
    targetName: growthPlan.targetName, completedSlots: growthPlan.completedSlots, totalSlots: growthPlan.totalSlots,
    openingComplete: growthPlan.openingComplete, missing: growthPlan.missing.map(({ itemId, need }) => ({ itemId, need })),
    ...(growthPlan.goalIssues?.length ? { goalIssues: structuredClone(growthPlan.goalIssues) } : {}),
    targetZoneId: growthPlan.targetZoneId, reason: moveReason, blocked: growthPlan.blocked,
    movementObjective,
    sharedGoalReason,
    decisionEvidence,
    retreatOutcome,
  }, atNow());
  const objectiveTargets = activeTeamPlan ? [activeTeamPlan.targetZoneId] : moveTargets;
  const objectiveTargetSet = new Set((Array.isArray(objectiveTargets) ? objectiveTargets : []).map((zoneId) => String(zoneId || '')).filter(Boolean));
  if (moveObjectiveType && objectiveTargetSet.has(String(updated.zoneId || '')) && moveContestPressure > 0) {
    updated._objectiveContestType = moveObjectiveType;
    updated._objectiveContestSubkind = moveObjectiveSubkind;
    updated._objectiveContestPressure = moveContestPressure;
    updated._objectiveContestUntilPhaseIdx = phaseIdxNow;
  } else if (Number(updated?._objectiveContestUntilPhaseIdx ?? -1) < phaseIdxNow) {
    updated._objectiveContestType = '';
    updated._objectiveContestSubkind = '';
    updated._objectiveContestPressure = 0;
    updated._objectiveContestUntilPhaseIdx = null;
  }
  advanceActorRouteProgressForGoal({
    actor: updated,
    craftGoal: preGoal,
    ruleset,
    searched: false,
    zoneId: updated.zoneId,
  });

  return {
    actor: updated,
    currentZone,
    didMove: String(nextZoneId) !== String(currentZone),
    fleeInterruptReason,
    holdTarget,
    moveContestPressure,
    moveEtaSec,
    moveObjectiveSubkind,
    moveObjectiveType,
    moveReason,
    movementObjective,
    movementTargetZoneId,
    sharedGoalReason,
    decisionEvidence,
    retreatOutcome,
    moveTargets,
    mustEscape,
    nextZoneId,
    preGoal,
    recovering,
    recoveryPlan,
    retreatCooldownHeld,
    upgradeNeed,
    usedHyperloopMove,
  };
}
