import { runDay1HeroGearDirectorWithLogs } from './phaseRouteProgressRuntime';
import { runSingleActorPhaseAction } from './phaseActorActionStepRuntime';
import { getLumiaWalkEtaSec } from './lumiaMapGeometryRuntime.js';
import { buildCraftGoal, chooseAiMoveTargets, computeLateGameUpgradeNeed, getActorPerkEffects, pickGoalLoadoutKeys } from './simulationEngine';
import { buildTeamCoordinationSteps } from './teamTacticsRuntime';
import { publishTeamRegroupDecision } from './teamRegroupRuntime';
import { createPlanningMovePowerSnapshot } from './movePowerRuntime';
import { hasActionBlockStatus, getForcedControlEffect, canMoveByStatus, getKnockbackDistance } from '../../../utils/statusLogic';
import { refreshActorGrowthPlan, getActorGrowthCraftGoal } from './growthPlanRuntime';
import { getGrowthSafeRoute } from './growthSafeRouteRuntime.js';
import { isOpeningFarmPhase } from './pvpPhaseRuntime.js';
import { getCombatIntentOpponents } from './combatTimingRuntime.js';
import { getActorDimensionRiftId } from './dimensionRiftSpaceRuntime.js';
import { getCombatSpaceId } from '../../../utils/combatSpaceLogic.js';
import { measureObserverWork } from './observerWorkMeasurementRuntime.js';
import { getRetreatAvoidZoneId } from './retreatDecisionMemoryRuntime.js';
import { getBossAssistOwner } from './bossAssistRuntime.js';
import { resolveActorNextMoveZone } from './actorMovementDecisionHelpers.js';
import { buildActorRecoveryPlan } from './recoveryPlanRuntime.js';

function buildBaseZonePopulations(roster) {
  const bySpace = new Map();
  for (const survivor of roster) {
    const spaceId = getCombatSpaceId(survivor);
    // Retain spaces first seen on dead/invalid rows and each zone's original
    // insertion order. Population counts are fresh for every action boundary.
    if (!bySpace.has(spaceId)) bySpace.set(spaceId, {});
    if (!survivor || Number(survivor.hp || 0) <= 0) continue;
    const zoneId = String(survivor.zoneId || '');
    if (!zoneId) continue;
    const baseZonePop = bySpace.get(spaceId);
    baseZonePop[zoneId] = (baseZonePop[zoneId] || 0) + 1;
  }
  return bySpace;
}

// Movement planning mutates only the actor's growth markers and inventory
// entries. Keep that planning copy isolated while avoiding a full clone of
// spatial/combat/status state that the planner only reads.
export function cloneMovementRosterForPlanning(phaseSurvivors = []) {
  return (Array.isArray(phaseSurvivors) ? phaseSurvivors : [])
    .filter((actor) => !getActorDimensionRiftId(actor))
    .map((actor) => {
      const planningActor = { ...actor };
      if (Array.isArray(actor.inventory)) planningActor.inventory = structuredClone(actor.inventory);
      return planningActor;
    });
}

// Retain the synchronous entry point for callers that already own a complete
// action boundary. The match loop drains the same steps cooperatively instead.
export function runPhaseActorActionPipeline(options = {}) {
  const steps = runPhaseActorActionPipelineSteps(options);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

export function* runPhaseActorActionPipelineSteps({
  state = {},
  actions = {},
} = {}) {
  const {
    itemMetaById,
    itemNameById,
    nextDay = 1,
    nextPhase = 'morning',
    pendingPickAssigned: initialPendingPickAssigned = false,
    phaseSurvivors = [],
    publicItems = [],
    ruleset,
  } = state;
  const {
    addLog = () => {},
  } = actions;

  const roster = Array.isArray(phaseSurvivors) ? phaseSurvivors : [];
  // Reward recipients must be live actors, never the isolated planning copies.
  const rewardRoster = [...roster];
  const scheduled = state.actionIntervalSec != null;
  const now = Number(state.currentActionSec?.() || 0);
  // Planning and execution must agree about who can act at this boundary.
  // Otherwise a gathered squad issues a shared rotation but only its first
  // ready member leaves, while the others are held by their individual clocks.
  const growthHoldStatus = (actor) => {
    if (getForcedControlEffect(actor)) return 'status';
    if (!scheduled) return '';
    if (getActorDimensionRiftId(actor)) return 'replanned';
    if (actor?._wildlifeHunt) return 'hunt';
    if (getBossAssistOwner(actor, rewardRoster, { nowSec: now, ruleset,
      isSoloMatch: state.isSoloMatch, forbiddenIds: state.forbiddenIds })) return 'hunt';
    if (actor?._pendingCharacterCast) return 'cast';
    if (!state.forbiddenIds?.has(String(actor?.zoneId))
      && getCombatIntentOpponents(actor, roster, now).length > 0) return 'combat';
    if (Number(actor?.hp || 0) <= 0 || hasActionBlockStatus(actor)) return 'status';
    if (Number(actor?._growthReadyAtSec || 0) > now || Number(actor?._actionReadyAtSec || 0) > now) return 'action_wait';
    return '';
  };
  // The world checks readiness each second; don't clone inventories or plan
  // every team's recipes when nobody can take a field action. Combat, status
  // and movement still advance on the separate elapsed-world path.
  // Only a completely idle roster can use this key. Stop at the first
  // ready actor and recheck live eligibility later as teammates act.
  const holds = [];
  const allHeld = scheduled && roster.every((actor) => {
    const reason = growthHoldStatus(actor);
    if (reason) holds.push(reason);
    return reason;
  });
  const holdKey = allHeld && state.growthHoldCache ? JSON.stringify([
    [...(state.forbiddenIds || [])], roster.map((actor, index) => [actor._id, actor.teamId,
      getCombatSpaceId(actor), actor.zoneId, actor.hp, actor.maxHp, holds[index]]),
  ]) : '';
  // Cache only a wholly held boundary, after publishing its real decisions
  // once. This phase-local cache is never attached to actors or saved frames.
  if (allHeld && holdKey && state.growthHoldCache.key === holdKey) {
    for (const actor of roster) {
      if (getActorDimensionRiftId(actor)) actor.aiCurrentAction = 'dimension_rift_wait';
      else if (actor?._wildlifeHunt) actor.aiCurrentAction = 'hunt_combat';
    }
    return { newlyDead: [], pendingPickAssigned: initialPendingPickAssigned,
      updatedSurvivors: roster.filter((actor) => Number(actor?.hp || 0) > 0) };
  }
  const baseZonePopBySpace = buildBaseZonePopulations(roster);
  // Every member plans from the same pre-action roster, not a partly moved team.
  const movementRoster = cloneMovementRosterForPlanning(roster);
  yield;
  for (const actor of movementRoster) {
    measureObserverWork('growth.refreshPlans', () => refreshActorGrowthPlan(actor, publicItems, state));
    yield;
  }
  const estimatePlanningPower = createPlanningMovePowerSnapshot(movementRoster, state.movePowerContext);
  const coordinationSteps = buildTeamCoordinationSteps({
      roster: movementRoster, zoneGraph: state.zoneGraph, forbiddenIds: state.forbiddenIds,
      day: nextDay, phase: nextPhase, isSoloMatch: state.isSoloMatch,
      spawnState: state.nextSpawn, ruleset, publicItems,
      mapObj: state.mapObj, kiosks: state.kiosks,
      nowSec: now, actionIntervalSec: Number(state.actionIntervalSec),
      travelTime: (from, to) => actions.isHyperloopTransit?.(from, to)
        ? Number(state.hyperloopDelaySec ?? 3) : getLumiaWalkEtaSec(from, to),
      // Predict only the farmer's next safe edge. Its actual movement, stock
      // checks, random draw and action cost still run on the live action path.
      getOpeningStep: scheduled ? (actor) => {
        const hold = growthHoldStatus(actor);
        if ((hold && hold !== 'action_wait') || !canMoveByStatus(actor) || getKnockbackDistance(actor) >= 1) return null;
        const growthPlan = actor._growthPlan;
        const route = !isOpeningFarmPhase(nextDay, nextPhase) && getGrowthSafeRoute({
          actor, growthPlan, roster: movementRoster, zoneGraph: state.zoneGraph, forbiddenIds: state.forbiddenIds,
          fieldResources: state.nextSpawn?.fieldResources, estimatePower: estimatePlanningPower,
        });
        if (route?.blocked) return null;
        return { nextStep: route?.nextStep || growthPlan.nextStep, pending: hold === 'action_wait' };
      } : null,
      getRotationHold: scheduled ? (actor) => {
        const reason = growthHoldStatus(actor) || (!canMoveByStatus(actor) ? 'status' : '');
        return reason ? { reason, readyAtSec: reason === 'action_wait'
          ? Math.max(Number(actor._growthReadyAtSec || 0), Number(actor._actionReadyAtSec || 0)) : null } : null;
      } : null,
      getRecoveryStep: scheduled ? (actor) => {
        const hold = growthHoldStatus(actor);
        if (hold || !canMoveByStatus(actor) || getKnockbackDistance(actor) >= 1) {
          return { nextStep: String(actor.zoneId), pending: hold === 'action_wait' };
        }
        const plan = buildActorRecoveryPlan(actor, publicItems, { ...state, movementRoster });
        return ['farm', 'craft', 'wait'].includes(plan?.mode) || getRetreatAvoidZoneId(actor)
          ? { nextStep: plan?.nextStep || String(actor.zoneId), missing: plan?.missing } : null;
      } : null,
      maxDepth: Math.max(1, Number(ruleset?.ai?.safeSearchDepth ?? 3)),
      estimatePower: estimatePlanningPower,
      chooseRoamStep: scheduled ? (actor, neighbors) => resolveActorNextMoveZone({ state: {
        actor, neighbors, currentZone: String(actor.zoneId), day: nextDay, phase: nextPhase,
        preserveGrowthPosition: !!actor._growthPlan, forbiddenIds: state.forbiddenIds, ruleset,
      } }).nextZoneId : null,
      chooseLeaderMove: (actor) => chooseAiMoveTargets({
        actor, zoneGraph: state.zoneGraph,
        craftGoal: getActorGrowthCraftGoal(actor, publicItems) || buildCraftGoal(actor.inventory, state.craftables, itemNameById, {
          goalTier: actor.goalGearTier, goalItemKeys: pickGoalLoadoutKeys(actor), perkEffects: getActorPerkEffects(actor),
        }),
        upgradeNeed: computeLateGameUpgradeNeed(actor, itemMetaById, itemNameById, nextDay, nextPhase, ruleset),
        mapObj: state.mapObj, spawnState: state.nextSpawn, forbiddenIds: state.forbiddenIds,
        day: nextDay, phase: nextPhase, kiosks: state.kiosks, publicItems, itemMetaById, itemNameById,
        nowSec: state.currentActionSec?.(), ruleset, isSoloMatch: state.isSoloMatch,
      }),
  });
  let coordinationStep;
  try {
    do {
      coordinationStep = measureObserverWork('growth.teamCoordination', () => coordinationSteps.next());
      if (!coordinationStep.done) yield;
    } while (!coordinationStep.done);
  } finally {
    if (!coordinationStep?.done) coordinationSteps.return();
  }
  const { movementPlans: teamMovementPlans, regroupDecisions } = coordinationStep.value;
  yield;
  const planningActorsById = new Map(movementRoster.map((actor) => [String(actor._id || actor.id || ''), actor]));
  const newlyDead = [];
  let pendingPickAssigned = initialPendingPickAssigned;

  const runDay1HeroGear = (actor, options) => runDay1HeroGearDirectorWithLogs({
    state: { actor, publicItems, itemNameById, itemMetaById, day: nextDay, phase: nextPhase, ruleset },
    actions: { addLog },
    options,
  });

  const processActor = (sourceActor) => {
    const regroupDecision = regroupDecisions.get(String(sourceActor?._id || sourceActor?.id || ''));
    const hold = (status) => {
      publishTeamRegroupDecision(sourceActor, regroupDecision, { status, at: actions.atNow?.(),
        emitRunEvent: actions.emitRunEvent, addLog, zoneName: actions.getZoneName });
      return sourceActor;
    };
    // Only field growth is held. The shared clock still advances internal
    // movement, statuses, consumables, attacks and casts, including at low HP.
    const heldBy = growthHoldStatus(sourceActor);
    if (heldBy) {
      if (scheduled && getActorDimensionRiftId(sourceActor)) sourceActor.aiCurrentAction = 'dimension_rift_wait';
      else if (heldBy === 'hunt') sourceActor.aiCurrentAction = 'hunt_combat';
      return hold(heldBy);
    }
    if (regroupDecision?.stage === 'rotation_wait') {
      // Do not start another hunt or advance this member's action clock while
      // waiting: staggered 20-second clocks would otherwise never align.
      return hold('rotation_wait');
    }
    if ((regroupDecision?.waitForOpening || regroupDecision?.waitForRecovery || regroupDecision?.waitForRally)
      && canMoveByStatus(sourceActor) && getKnockbackDistance(sourceActor) < 1) {
      // Waiting for an escort departure is not a new hunt or paid travel.
      // Existing movement, cast and combat clocks were checked above.
      return hold(regroupDecision.stage);
    }
    let moveCost = 1;
    const openingPlan = planningActorsById.get(String(sourceActor?._id || sourceActor?.id || ''))?._growthPlan;
    const hasOpeningWork = Boolean(openingPlan?.targetId && ((!openingPlan.openingComplete && openingPlan.totalSlots > 0)
      || openingPlan.stage === 'recovery'));
    if (scheduled) sourceActor._actionCycleKey = `${state.phaseIdxNow}:${now}`;
    const teamMovementPlan = teamMovementPlans.get(String(sourceActor?._id || sourceActor?.id || ''));
    const resourceGoal = teamMovementPlan?.objective?.type === 'natural_core' ? teamMovementPlan.objective : null;
    const beneficiaryId = resourceGoal?.beneficiary?.who;
    const beneficiary = planningActorsById.get(beneficiaryId);
    const beneficiaryPlan = teamMovementPlans.get(beneficiaryId);
    // Yield only to a teammate who can actually arrive in this action batch.
    // This is not a world reservation: other teams can still take the source,
    // and a failed/stale plan cannot make it permanently uncollectable.
    const deferredCoreSourceIds = beneficiary && beneficiaryId !== String(sourceActor._id || sourceActor.id || '')
      && beneficiaryPlan?.nextStep === resourceGoal.targetZoneId && !growthHoldStatus(beneficiary)
      && canMoveByStatus(beneficiary)
      && getRetreatAvoidZoneId(beneficiary) !== resourceGoal.targetZoneId
      && Number(beneficiary.hp) > Math.max(0, Number(ruleset?.ai?.recoverHpBelow ?? 38))
      ? resourceGoal.sourceIds : [];
    const actorStepResult = measureObserverWork('growth.singleActor', () => runSingleActorPhaseAction({
      actions: {
        ...actions,
        runDay1HeroGear,
        ...(scheduled ? { reserveActionSecond: (seconds) => { moveCost = Math.max(moveCost, Number(seconds) || 1); return now; } } : {}),
      },
      sourceActor,
      state: {
        ...state,
        baseZonePop: baseZonePopBySpace.get(getCombatSpaceId(sourceActor)) || {},
        movementRoster,
        rewardRoster,
        teamMovementPlan,
        // Everyone committed to the same physical route before the first
        // pickup. Loot and observation still recheck live source availability.
        teamMovementPlanCommitted: Boolean(resourceGoal?.beneficiary || (scheduled
          && teamMovementPlan?.mode === 'team_rotate' && teamMovementPlan.objective)),
        deferredCoreSourceIds,
        teamRegroupDecision: regroupDecision,
        pendingPickAssigned,
      },
    }));

    if (scheduled && actorStepResult.actor) {
      const actor = actorStepResult.actor;
      // Opening recipes use the selected action's real ETA, not a blanket
      // twenty-second pause after a one-second craft/search. Travel and any
      // longer cast lock still cost that actor time; no shared clock is spent.
      // Preserve the established late-game cadence after the basic loadout.
      const actionDurationSec = Math.max(moveCost, Number(actor.aiActionEtaSec) || 1);
      const durationSec = hasOpeningWork ? actionDurationSec
        : Math.max(actionDurationSec, Number(state.actionIntervalSec) || 20);
      actor._actionReadyAtSec = Math.max(Number(actor._actionReadyAtSec || 0),
        Math.round((now + actionDurationSec) * 1e6) / 1e6);
      actor._growthReadyAtSec = Math.max(actor._actionReadyAtSec, Math.round((now + durationSec) * 1e6) / 1e6);
      actions.emitRunEvent?.('action_cycle', {
        who: String(actor._id), teamId: actor.teamId, chosen: actor.aiCurrentAction,
        intervalSec: durationSec, readyAtSec: actor._growthReadyAtSec,
      }, actions.atNow?.());
    }

    pendingPickAssigned = actorStepResult.pendingPickAssigned;
    if (Array.isArray(actorStepResult.newlyDead) && actorStepResult.newlyDead.length) {
      newlyDead.push(...actorStepResult.newlyDead);
    }
    return actorStepResult.actor;
  };
  const processedActors = [];
  // These are checkpoints, not simulation time steps: preserve actor/RNG/shared
  // resource order and publish only after the entire batch has finished.
  for (const sourceActor of roster) {
    const processed = processActor(sourceActor);
    rewardRoster[processedActors.length] = processed;
    processedActors.push(processed);
    yield;
  }
  const updatedSurvivors = processedActors.filter((survivor) => Number(survivor?.hp || 0) > 0);
  if (state.growthHoldCache) state.growthHoldCache.key = allHeld ? holdKey : '';

  return {
    newlyDead,
    pendingPickAssigned,
    updatedSurvivors,
  };
}
