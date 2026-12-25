import { runFacilityGatherPhase } from './phaseFacilityGatherRuntime';
import { runFieldLootPhase } from './phaseFieldLootRuntime';
import { runWorldSpawnPickupPhase } from './phaseWorldSpawnPickupRuntime';

export function runActorLootStep({
  actions = {},
  actor = null,
  movementResult = {},
  state = {},
} = {}) {
  const {
    craftables,
    itemMetaById,
    itemNameById,
    mapObj,
    nextDay = 1,
    nextPhase = 'morning',
    nextSpawn,
    pendingPickAssigned: initialPendingPickAssigned = false,
    pendingTranscendPick = null,
    phaseIdxNow = 0,
    publicItems = [],
    ruleset,
    selectedCharId = '',
    showMarketPanel = false,
  } = state;
  const {
    addLog = () => {},
    applyLootCraftResult = () => null,
    atNow = () => null,
    emitItemGainIfAny = () => {},
    emitObjectiveRunEvent = () => {},
    emitRunEvent = () => {},
    getZoneName = (zoneId) => String(zoneId || ''),
    grantMastery = () => {},
    setPendingTranscendPick = () => {},
  } = actions;

  let updated = actor;
  let pendingPickAssigned = initialPendingPickAssigned;

  const facilityGatherResult = runFacilityGatherPhase({
    state: {
      actor: updated,
      mapObj,
      nextSpawn,
      nextDay,
      publicItems,
      ruleset,
    },
    actions: {
      addLog,
      atNow,
      emitItemGainIfAny,
      getZoneName,
      emitRunEvent,
    },
  });
  updated = facilityGatherResult.actor;

  const fieldLootResult = runFieldLootPhase({
    state: {
      actor: updated,
      craftables,
      didMove: movementResult.didMove,
      deferredFieldItemIds: ['team_rotate', 'team_regroup'].includes(movementResult.moveReason)
        && String(updated.zoneId) === state.teamMovementPlan?.nextStep ? state.teamMovementPlan.deferredFieldItemIds : null,
      nextSpawn,
      itemMetaById,
      itemNameById,
      mapObj,
      nextDay,
      nextPhase,
      pendingPickAssigned,
      pendingTranscendPick,
      preGoal: movementResult.preGoal,
      recoveryPlan: movementResult.recoveryPlan,
      movementRoster: state.movementRoster || state.phaseSurvivors,
      zoneGraph: state.zoneGraph,
      forbiddenIds: state.forbiddenIds,
      publicItems,
      ruleset,
      selectedCharId,
      showMarketPanel,
    },
    actions: {
      addLog,
      applyLootCraftResult,
      atNow,
      emitItemGainIfAny,
      getZoneName,
      grantMastery,
      emitRunEvent,
      setPendingTranscendPick,
    },
  });
  updated = fieldLootResult.actor;
  pendingPickAssigned = fieldLootResult.pendingPickAssigned;

  const worldSpawnPickupResult = runWorldSpawnPickupPhase({
    state: {
      actor: updated,
      deferredCoreSourceIds: state.deferredCoreSourceIds,
      preferredCoreSourceIds: movementResult.movementObjective?.type === 'natural_core'
        ? movementResult.movementObjective.sourceIds : [],
      craftables,
      didMove: movementResult.didMove,
      itemMetaById,
      itemNameById,
      nextDay,
      nextPhase,
      nextSpawn,
      pendingPickAssigned,
      pendingTranscendPick,
      phaseIdxNow,
      preGoal: movementResult.preGoal,
      publicItems,
      ruleset,
      selectedCharId,
      showMarketPanel,
    },
    actions: {
      addLog,
      applyLootCraftResult,
      atNow,
      emitItemGainIfAny,
      emitObjectiveRunEvent,
      emitRunEvent,
      getZoneName,
      grantMastery,
      setPendingTranscendPick,
    },
  });
  updated = worldSpawnPickupResult.actor;
  pendingPickAssigned = worldSpawnPickupResult.pendingPickAssigned;

  return {
    actor: updated,
    fieldLootResult,
    pendingPickAssigned,
    worldSpawnPickupResult,
  };
}
