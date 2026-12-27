import { simulationRandom } from '../../../utils/simulationRandom.js';
import { buildErBehaviorModifier } from '../../../utils/erMeta';
import {
  EFFECT_AIRBORNE,
  EFFECT_STUN,
  hasActionBlockStatus,
  canMoveByStatus,
  isTargetableByStatus,
  getForcedControlEffect,
} from '../../../utils/statusLogic';
import {
  areSameTeam,
  buildRuntimeSurvivorMap,
  getEquipMoveSpeed,
  getPerkAggressionBias,
  hasActiveEffect,
  isAiRecoveryLocked,
  normalizeRuntimeSurvivor,
  normalizeRuntimeSurvivorList,
  shuffleArray,
  upsertRuntimeSurvivor,
} from './simulationEngine';
import { decayActorSatiety } from './satietyRuntime';
import { createPhaseConsumableRuntime } from './consumableRuntime';
import { runPhaseCombatEncounter } from './phaseCombatEncounterRuntime';
import {
  estimatePvpPower,
  shouldAvoidCombatByPvpPower,
} from './pvpMatchupRuntime';
import {
  buildPvpPhaseRuntime,
  pickPvpTarget,
} from './pvpPhaseRuntime';
import { resolvePvpAvoidanceMove } from './phasePvpAvoidanceRuntime';
import { assessTeamCombat } from './teamTacticsRuntime';
import { retreatThreshold, squadStrategy } from './squadStrategyRuntime.js';
import { getRetreatExit } from './retreatDecisionMemoryRuntime.js';
import { getAssaultContact, shouldHoldAssaultEntry, shouldStayWithCommittedAlly } from './squadEngagementRuntime.js';
import { matchesLocalFight } from './squadFocusRuntime.js';
import { canCheckCombatSupplies, hasRecentPvpHit, shouldRegroupAfterCombat, trySquadRecovery } from './squadRecoveryRuntime.js';
import { findNextCombatAction, roundCombatTime } from './combatTimingRuntime.js';
import { startCharacterCast, finishCharacterCast, reconcileCharacterCasts, findAfterBattleHeal, findCharacterSkillChoice } from './characterCastRuntime.js';
import { resolveRiftKnockbacks } from './riftDisplacementRuntime.js';
import { getCombatIntentOpponents } from './combatTimingRuntime.js';
import { getActiveSimulationRandom, runSimulationSteps } from '../../../utils/simulationRandom.js';
import { filterObservableActors, syncSpatialPositions } from './combatSpatialRuntime.js';
import { reconcileForcedControls } from './forcedControlRuntime.js';
import { getCombatSpaceId } from '../../../utils/combatSpaceLogic.js';
import { getWildlifeMasteryEntries } from '../../../utils/masteryLogic.js';
import { findNextEquipmentEffectAction, reconcileEquipmentEffects } from './equipmentEffectRuntime.js';
import { runHuntAction } from './phaseHuntActionRuntime.js';
import { getBossAssistAssignments, getBossAssistOwner, reconcileBossAssists } from './bossAssistRuntime.js';
import { observeCombatParticipation } from './combatParticipationObservationRuntime.js';
import {
  collectTimedWildlifeOutcomes,
  completeTimedWildlifeEncounter,
  findNextWildlifeAction,
  getWildlifeCombatRoster,
  getWildlifeOwnerDamageDealt,
  getWildlifeOwnerDamageTaken,
  releaseTimedWildlifeEncounter,
  resolveTimedWildlifeAction,
  settleWildlifeClaim,
  transferTimedBossEncounter,
} from './wildlifeCombatRuntime.js';

export function runPvpActionLoop(options = {}) {
  return runSimulationSteps(getActiveSimulationRandom(), pvpActionSteps(options));
}

function* pvpActionSteps({
  actions = {},
  state = {},
} = {}) {
  const {
    battleSettings = {},
    canReviveThisMatch = false,
    craftables,
    currentActionSec = () => 0,
    fogLocalSec = 0,
    forbiddenIds = new Set(),
    getPhaseRuntimeOffsetSec = () => 0,
    isSoloMatch = false,
    itemMetaById,
    itemNameById,
    mapObj,
    nextDay = 1,
    nextPhase = 'morning',
    nextSpawn = null,
    phaseDurationSec = 0,
    phaseIdxNow = 0,
    phaseSurvivors = [],
    publicItems = [],
    reviveCutoffIdx = 0,
    ruleset = {},
    tickSec = 1,
    updatedSurvivors = [],
    useDetonation = false,
    zoneGraph = {},
  } = state;
  const {
    addEarnedCredits = () => {},
    applyLootCraftResult = () => {},
    advanceWorld = () => {},
    advanceWorldSteps,
    shouldEndMatch = () => false,
    resolveWorldObjectives = () => {},
    addLog = () => {},
    appendPhaseDeadSnapshots = (actor) => actor,
    applyErTraitAfterBattle = () => null,
    applyErWeaponSkillAfterCombat = () => null,
    atNow = () => null,
    emitConsumableRunEvent = () => {},
    emitDeathRunEventOnce = () => {},
    emitEffectRunEvents = () => {},
    emitItemGainIfAny = () => {},
    emitObjectiveRunEvent = () => {},
    emitRunEvent = () => {},
    observeCombatRuntime,
    flushDeadSnapshots = () => {},
    getZoneName = (zoneId) => String(zoneId || ''),
    grantPvpDamageMastery = () => {},
    grantPvpKillMastery = () => {},
    grantMasteries = () => {},
    reserveActionSecond = () => {},
    publishActionFrame = () => Promise.resolve(),
    requestMainThreadYield = () => null,
    setDeathMetadata = () => {},
  } = actions;
  const {
    assistWindowPhases,
    battleProb,
    isDay1MorningFarmPhase,
    isEarlyRouteFarmingActor,
    pvpMinSameZone,
    pvpProbCfg,
    restrictedRatio,
    suddenDeath,
    totalZonesCount,
  } = buildPvpPhaseRuntime({
    fogLocalSec,
    forbiddenIds,
    mapObj,
    nextDay,
    nextPhase,
    ruleset,
  });

  if (!battleSettings.battle) battleSettings.battle = {};
  battleSettings.battle.pressure = restrictedRatio;
  battleSettings.battle.isNight = (nextPhase === 'night');
  const pvpMatchupContext = { ruleset, battleSettings, nextDay };
  const survivorMap = buildRuntimeSurvivorMap(normalizeRuntimeSurvivorList(updatedSurvivors));
  const newDeadIds = [];
  const estimatePower = (actor) => estimatePvpPower(actor, pvpMatchupContext);
  const useSquadDecisions = !isSoloMatch && !suddenDeath && ruleset?.pvp?.teamCombatEnabled !== false;
  const combatSettings = isSoloMatch || ruleset?.pvp?.teamCombatEnabled === false
    ? { ...battleSettings, teamCombatEnabled: false }
    : { ...battleSettings, phaseIdxNow, forbiddenIds, guardRetreatLanding: useSquadDecisions && !nextSpawn?.endgame };
  const usesAssaultEntry = actor => useSquadDecisions && squadStrategy(actor) === 'attack';
  const shouldAvoidCombatByPower = (actor, opponent, contact = null) => {
    if (!contact && usesAssaultEntry(actor)) contact = getAssaultContact(actor, [...survivorMap.values()], newDeadIds);
    if (contact && !contact.enemies.some(row => row._id === opponent._id)) return null;
    const individual = shouldAvoidCombatByPvpPower(actor, opponent, pvpMatchupContext);
    if (isSoloMatch || suddenDeath) return individual;
    const info = assessTeamCombat(actor, contact ? [...contact.allies, ...contact.enemies] : [...survivorMap.values()], {
      estimatePower, minRatio: retreatThreshold(actor, Number(ruleset?.ai?.fightAvoidMinRatio ?? 0.4)),
    });
    if (info.allyCount <= 1 && info.enemyCount <= 1) return individual;
    if (useSquadDecisions && !nextSpawn?.endgame && info.shouldAvoid && info.allyCount > 1 && squadStrategy(actor) === 'avoid') {
      const local = contact || getAssaultContact(actor, [...survivorMap.values()], newDeadIds);
      if (shouldStayWithCommittedAlly(actor, info, local, { nowSec: currentActionSec(), ruleset, forbiddenIds })) return null;
    }
    return info.shouldAvoid ? { ...info, ...info.comparison } : null;
  };

  let todaysSurvivors = [];
  const refillActionWave = () => {
    // The queue only schedules identities and supplies team membership for assists.
    // Normalize the latest actor from survivorMap when the turn actually starts.
    const liveActors = Array.from(survivorMap.values())
      .filter((survivor) => survivor?._id && !newDeadIds.includes(survivor._id) && Number(survivor.hp || 0) > 0);
    todaysSurvivors = shuffleArray(liveActors);
    return todaysSurvivors.length;
  };

  const roundKills = {};
  const roundAssists = {};

  const consCfg = ruleset?.consumables || {};
  const { tryUseConsumable: consumeItem } = createPhaseConsumableRuntime({
    addLog,
    atNow,
    consCfg,
    emitConsumableRunEvent,
    emitEffectRunEvents,
    phaseIdxNow,
    survivorMap,
  });

  // 전투 후 재정비와 본인 차례가 같은 시각이라도 회복제를 두 번 쓰지 않는다.
  const tryUseConsumable = (actor, reason) => {
    const now = currentActionSec();
    if (useSquadDecisions && actor._lastPvpHit?.afterBattleUseSec === now && reason === 'turn_start') return false;
    const used = consumeItem(actor, reason);
    if (used && useSquadDecisions && canCheckCombatSupplies(actor, now, tickSec)) {
      const hit = { ...actor._lastPvpHit, checked: true, ...(reason === 'after_battle' && { afterBattleUseSec: now }) };
      actor._lastPvpHit = hit;
      // 소비 처리에서 정규화해 저장한 인스턴스도 동일한 판단을 유지한다.
      const live = survivorMap.get(String(actor._id));
      if (live) live._lastPvpHit = hit;
    }
    return used;
  };

  // Discovery and several scheduled strikes can share one instant. Remember
  // the last voluntary decision per actor without writing to replay state.
  const retreatDecisions = new Map();
  const runEncounter = (actor, target, actionType = 'discover', preparedSkill = null, equipmentEffectId = '') => runPhaseCombatEncounter({
    state: { actor, target, assistWindowPhases, battleSettings, canReviveThisMatch, craftables,
      currentActionSec, estimatePower, forbiddenIds, isSoloMatch, itemMetaById, itemNameById,
      newDeadIds, nextDay, phaseIdxNow, phaseSurvivors, publicItems, restrictedRatio,
      reviveCutoffIdx, roundAssists, roundKills, ruleset, shouldAvoidCombatByPower, retreatDecisions,
      survivorMap, todaysSurvivors, totalZonesCount, useDetonation, zoneGraph, approachCost: state.approachCost,
      actionType, preparedSkill, equipmentEffectId },
    actions: { addEarnedCredits, addLog, appendPhaseDeadSnapshots, applyErTraitAfterBattle,
      applyErWeaponSkillAfterCombat, atNow, emitDeathRunEventOnce, emitEffectRunEvents, emitRunEvent, observeCombatRuntime,
      flushDeadSnapshots, getZoneName, grantPvpDamageMastery, grantPvpKillMastery,
      setDeathMetadata, tryUseConsumable },
  });
  const castActions = { addLog, atNow, emitRunEvent };
  const bossAssistOptions = () => ({ nowSec: currentActionSec(), ruleset, isSoloMatch, forbiddenIds });
  const reconcileCasts = () => {
    reconcileBossAssists([...survivorMap.values()], bossAssistOptions(), castActions);
    const roster = getWildlifeCombatRoster([...survivorMap.values()]);
    resolveRiftKnockbacks(roster, currentActionSec(), castActions);
    reconcileCharacterCasts(roster, currentActionSec(), battleSettings, castActions);
    reconcileForcedControls(roster, currentActionSec(), castActions);
    reconcileEquipmentEffects([...survivorMap.values()], currentActionSec(), castActions);
  };
  const grantUnpaidHuntMastery = (encounter, actor, entries, source) => {
    encounter.masteryPaid ||= {};
    const paid = encounter.masteryPaid[String(actor._id)] ||= {};
    const pending = entries.map((entry) => ({ ...entry, amount: Math.max(0, entry.amount - Number(paid[entry.category] || 0)) }))
      .filter((entry) => entry.amount > 0);
    for (const entry of entries) paid[entry.category] = Math.max(Number(paid[entry.category] || 0), entry.amount);
    if (pending.length) grantMasteries(actor, pending, source);
  };
  const grantBossAssistMastery = (encounter) => {
    for (const [id, damageDealt] of Object.entries(encounter.assistDamageDealt || {})) {
      const helper = survivorMap.get(id);
      if (!helper || Number(helper.hp || 0) <= 0) continue;
      const entries = getWildlifeMasteryEntries({ damageDealt, damageTaken: encounter.assistDamageTaken?.[id] });
      grantUnpaidHuntMastery(encounter, helper, entries, '보스 공동 사냥');
    }
  };
  const transferBossHunt = (actor, reason) => transferTimedBossEncounter(actor, nextSpawn, [...survivorMap.values()],
    { ...bossAssistOptions(), phaseIdxNow, reason, actions: castActions });
  const reconcileWildlife = () => {
    for (const outcome of collectTimedWildlifeOutcomes([...survivorMap.values()])) {
      const { actor, encounter } = outcome;
      if (!actor?._wildlifeHunt || String(actor._wildlifeHunt.id) !== String(encounter.id)) continue;
      if (outcome.type === 'cancel') {
        if (!transferBossHunt(actor, outcome.reason)) {
          releaseTimedWildlifeEncounter(actor, nextSpawn, outcome.reason, castActions, currentActionSec());
        }
        continue;
      }
      if (outcome.type === 'hunter_defeated') {
        const actionKey = encounter.actionKey, startedHp = encounter.startedHp;
        const actorDamageDealt = getWildlifeOwnerDamageDealt(encounter), actorDamageTaken = getWildlifeOwnerDamageTaken(encounter);
        const successor = transferBossHunt(actor, '사망');
        if (!successor) {
          settleWildlifeClaim(nextSpawn, encounter, { defeated: false, actor, at: atNow() });
          actor._wildlifeHunt = null;
        }
        actor._huntActionKey = actionKey;
        actor.hp = 0;
        const priorDeathReason = String(actor._deathBy || actor.deathReason || '');
        const wildlifeCaused = !priorDeathReason || priorDeathReason === 'wildlife_hunt'
          || String(actor.lastDamagedBy || '') === String(encounter.target?._id || '');
        if (!wildlifeCaused) {
          emitRunEvent(successor ? 'hunt_participant_end' : 'hunt_end', { who: String(actor._id || ''), encounterId: encounter.id, kind: encounter.kind,
            zoneId: encounter.zoneId, wildlifeName: encounter.target?.name, outcome: 'interrupted_by_death',
            reason: actor._deathCauseName || actor.deathCauseName || priorDeathReason,
            damageDealt: actorDamageDealt, damageTaken: actorDamageTaken, continuedBy: successor?._id || null }, atNow());
          continue;
        }
        setDeathMetadata(actor, 'wildlife_hunt', { causeName: '야생동물의 실제 공격', by: String(encounter.target?._id || '') });
        actor.deadAtPhaseIdx = phaseIdxNow;
        actor.reviveEligible = canReviveThisMatch && phaseIdxNow <= reviveCutoffIdx;
        if (!successor) grantBossAssistMastery(encounter);
        const entries = getWildlifeMasteryEntries({ damageDealt: actorDamageDealt, damageTaken: actorDamageTaken });
        grantUnpaidHuntMastery(encounter, actor, entries, '실시간 사냥');
        actor.hp = 0;
        addLog(`💀 [${actor.name}]이(가) ${encounter.target?.name || '야생동물'}의 공격으로 사망했습니다.`, 'death');
        emitDeathRunEventOnce(actor, { reason: 'wildlife_hunt', cause: '야생동물의 실제 공격', by: String(encounter.target?._id || '') });
        // Ownership may continue after this hunter dies. Keep its contribution
        // receipt, but only a terminal encounter emits settlement/end events.
        emitRunEvent(successor ? 'hunt_participant_settlement' : 'hunt_settlement', { who: String(actor._id || ''), encounterId: encounter.id,
          actionKey, zoneId: encounter.zoneId, kind: encounter.kind, defeated: false, died: true,
          hpBefore: startedHp, hpAfter: 0, damage: actorDamageTaken, damageDealt: actorDamageDealt,
          credits: 0, receivedDrops: [], unreceivedDrops: [], posthumous: false,
          settlement: successor ? 'participant_contribution' : 'actual_encounter' }, atNow());
        emitRunEvent(successor ? 'hunt_participant_end' : 'hunt_end', { who: String(actor._id || ''), encounterId: encounter.id, kind: encounter.kind,
          zoneId: encounter.zoneId, wildlifeName: encounter.target?.name, outcome: 'hunter_defeated', damageDealt: actorDamageDealt,
          damageTaken: actorDamageTaken, continuedBy: successor?._id || null }, atNow());
        if (!newDeadIds.includes(String(actor._id))) newDeadIds.push(String(actor._id));
        flushDeadSnapshots(appendPhaseDeadSnapshots([actor]));
        continue;
      }
      if (outcome.type === 'target_defeated') {
        const completed = completeTimedWildlifeEncounter(actor, nextSpawn, { atNow, emitRunEvent });
        if (!completed) continue;
        grantBossAssistMastery(completed);
        runHuntAction({
          state: {
            actor,
            rewardRoster: [...survivorMap.values()],
            isSoloMatch,
            canReviveThisMatch,
            craftables,
            currentActionSec,
            itemMetaById,
            itemNameById,
            mapObj,
            nextDay,
            nextPhase,
            nextSpawn,
            phaseIdxNow,
            publicItems,
            reviveCutoffIdx,
            ruleset,
            preparedHunt: completed.reward,
            preparedHuntRole: completed.isBossReward ? 'boss' : completed.isMutantReward ? 'mutant' : 'ordinary',
            actualDamageDealt: getWildlifeOwnerDamageDealt(completed),
            actualDamageTaken: getWildlifeOwnerDamageTaken(completed),
            damageAlreadyApplied: true,
            encounterId: completed.id,
            settlementHpBefore: completed.startedHp,
          },
          actions: {
            addLog,
            applyLootCraftResult,
            atNow,
            emitDeathRunEventOnce,
            emitItemGainIfAny,
            emitObjectiveRunEvent,
            emitRunEvent,
            grantMasteries: (recipient, entries, source) => grantUnpaidHuntMastery(completed, recipient, entries, source),
            setDeathMetadata,
          },
        });
        emitRunEvent('hunt_end', { who: String(actor._id || ''), encounterId: completed.id, kind: completed.kind,
          zoneId: completed.zoneId, wildlifeName: completed.target?.name, outcome: 'victory', damageDealt: completed.damageDealt,
          damageTaken: completed.damageTaken, assistDamageDealt: completed.assistDamageDealt,
          elapsedSec: roundCombatTime(currentActionSec() - completed.startedAtSec) }, atNow());
      }
    }
  };
  let nextDecisionSec = roundCombatTime(currentActionSec() + tickSec);
  let lastRecoveryCheckSec = -Infinity;
  let worldUpdatePending = false;
  function* advanceWorldStep() {
    worldUpdatePending = true;
    const boundary = { survivorMap, newDeadIds, offsetSec: getPhaseRuntimeOffsetSec() };
    if (advanceWorldSteps) yield* advanceWorldSteps(boundary);
    else {
      const pending = advanceWorld(boundary);
      if (pending?.then) yield pending;
    }
    worldUpdatePending = false;
  }

  const initialWorldYield = requestMainThreadYield();
  if (initialWorldYield) yield initialWorldYield;
  yield* advanceWorldStep();
  syncSpatialPositions(getWildlifeCombatRoster([...survivorMap.values()]));
  reconcileWildlife();
  reconcileCasts();
  const initialPublishYield = requestMainThreadYield();
  if (initialPublishYield) yield initialPublishYield;
  yield publishActionFrame({ survivorMap, newDeadIds, roundKills, roundAssists, wait: false });
  const observeSelectedBasicGate = (reason, candidate) => {
    if (typeof observeCombatRuntime !== 'function' || candidate?.scheduler !== 'pvp'
      || candidate.actionType !== 'basic') return;
    observeCombatParticipation(observeCombatRuntime, { stage: 'encounter_gate', nowSec: currentActionSec(),
      roster: [...survivorMap.values()], newDeadIds, scheduled: candidate,
      encounterGate: { source: 'loop', reason, actionType: candidate.actionType,
        scheduledActorId: String(candidate.actorId || ''), scheduledTargetId: String(candidate.targetId || ''),
        teamCombatEnabled: !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false } });
  };
  while (getPhaseRuntimeOffsetSec() < phaseDurationSec) {
    yield* advanceWorldStep();
    syncSpatialPositions(getWildlifeCombatRoster([...survivorMap.values()]));
    reconcileWildlife();
    reconcileCasts();
    if (shouldEndMatch()) break;
    try {
      const assistOwners = getBossAssistAssignments([...survivorMap.values()], bossAssistOptions());
      if (useSquadDecisions && currentActionSec() > lastRecoveryCheckSec) {
        lastRecoveryCheckSec = currentActionSec();
        trySquadRecovery(survivorMap, lastRecoveryCheckSec, {
          consCfg, newDeadIds, forbiddenIds, assistOwners, tryUseConsumable, tickSec,
        });
      }
      const nextPvpCombat = findNextCombatAction(survivorMap, currentActionSec(), newDeadIds, combatSettings, assistOwners, observeCombatRuntime);
      if (typeof observeCombatRuntime === 'function') observeCombatParticipation(observeCombatRuntime, {
        stage: 'schedule', nowSec: currentActionSec(), roster: [...survivorMap.values()],
        newDeadIds, wildlifeAssistIds: assistOwners, scheduled: nextPvpCombat });
      const nextWildlifeCombat = findNextWildlifeAction(survivorMap, currentActionSec(), newDeadIds, battleSettings, ruleset,
        { isSoloMatch, forbiddenIds, assistOwners });
      const nextOrdinaryCombat = nextPvpCombat && (!nextWildlifeCombat || nextPvpCombat.atSec <= nextWildlifeCombat.atSec)
        ? { ...nextPvpCombat, scheduler: 'pvp' }
        : nextWildlifeCombat ? { ...nextWildlifeCombat, scheduler: 'wildlife' } : null;
      const nextEquipment = findNextEquipmentEffectAction(survivorMap, currentActionSec());
      const nextCombat = nextEquipment && (!nextOrdinaryCombat || nextEquipment.atSec <= nextOrdinaryCombat.atSec)
        ? nextEquipment : nextOrdinaryCombat;
      const scheduled = nextCombat && nextCombat.atSec <= nextDecisionSec;
      const actionAtSec = scheduled ? nextCombat.atSec : nextDecisionSec;
      const actionFromSec = currentActionSec();
      if (typeof observeCombatRuntime === 'function') observeCombatParticipation(observeCombatRuntime, {
        stage: 'arbitration', nowSec: currentActionSec(), roster: [...survivorMap.values()],
        newDeadIds, wildlifeAssistIds: assistOwners, scheduled: nextPvpCombat,
        arbitration: { selectedScheduler: nextCombat?.scheduler, selectedActorId: nextCombat?.actorId,
          selectedActionType: nextCombat?.actionType, selectedAtSec: nextCombat?.atSec,
          decisionSec: nextDecisionSec, scheduled: Boolean(scheduled) } });
      reserveActionSecond(Math.max(0, roundCombatTime(actionAtSec - currentActionSec())));
      yield* advanceWorldStep();
      reconcileWildlife();
      reconcileCasts();
      if (typeof observeCombatRuntime === 'function' && scheduled && nextCombat.scheduler === 'pvp') {
        observeCombatParticipation(observeCombatRuntime, { stage: 'post_world', nowSec: currentActionSec(),
          roster: [...survivorMap.values()], newDeadIds, wildlifeAssistIds: assistOwners, scheduled: nextCombat,
          worldStep: { fromSec: actionFromSec, toSec: currentActionSec(), decisionSec: nextDecisionSec } });
      }
      if (shouldEndMatch()) {
        if (scheduled) observeSelectedBasicGate('loop_match_end', nextCombat);
        break;
      }
      // Effects exactly on a phase boundary resolve at that instant, before
      // returning the roster. Later effects remain in the next phase's queue.
      if (scheduled && nextCombat.scheduler === 'equipment' && nextCombat.atSec <= currentActionSec()) {
        runEncounter(survivorMap.get(nextCombat.actorId), survivorMap.get(nextCombat.targetId), 'equipment_effect', null, nextCombat.effectId);
        continue;
      }
      if (getPhaseRuntimeOffsetSec() >= phaseDurationSec) {
        if (scheduled) observeSelectedBasicGate('loop_phase_end', nextCombat);
        break;
      }
      if (scheduled) {
        if (nextCombat.scheduler === 'wildlife') {
          const result = resolveTimedWildlifeAction(nextCombat, {
            survivorMap,
            nowSec: currentActionSec(),
            battleSettings,
            ruleset,
            isSoloMatch,
            forbiddenIds,
            phaseIdxNow,
            actions: { addLog, applyErTraitAfterBattle, applyErWeaponSkillAfterCombat, atNow,
              emitEffectRunEvents, emitRunEvent },
          });
          if (result.fled) {
            const fleeingActor = survivorMap.get(String(nextCombat.ownerId || ''));
            if (fleeingActor && !transferBossHunt(fleeingActor, '체력 열세로 후퇴')) {
              releaseTimedWildlifeEncounter(fleeingActor, nextSpawn, '체력 열세로 후퇴', castActions, currentActionSec());
            }
          }
          reconcileWildlife();
          continue;
        }
        const actor = survivorMap.get(nextCombat.actorId);
        const target = survivorMap.get(nextCombat.targetId);
        // Re-read after elapsed status/death/growth work; never use stale actors.
        if (actor && nextCombat.combatSpaceId !== getCombatSpaceId(actor)) {
          observeSelectedBasicGate('actor_space_changed', nextCombat);
          continue;
        }
        if (nextCombat.actionType === 'skill_expire' || nextCombat.actionType === 'approach' || nextCombat.actionType === 'status_boundary') continue;
        if (actor && nextCombat.actionType === 'skill_release') {
          const prepared = finishCharacterCast(actor, currentActionSec(), castActions);
          if (prepared && target) runEncounter(actor, target, 'skill_release', prepared);
        } else if (actor && nextCombat.actionType === 'skill_start') {
          const now = currentActionSec();
          const choose = (caster, roster) => nextCombat.afterBattle ? findAfterBattleHeal(caster, roster, now, combatSettings)
            : findCharacterSkillChoice(caster, getCombatIntentOpponents(caster, roster, now), roster, now, combatSettings);
          let caster = actor;
          let choice = choose(caster, [...survivorMap.values()]);
          // Only replace a new, non-finishing attack. Never interrupt a pending
          // release, an expiring recast, a rescue or a skill that creates space.
          if (useSquadDecisions && !isDay1MorningFarmPhase && !nextSpawn?.endgame && combatSettings.teamCombatEnabled !== false
            && choice?.atSec <= now && choice.stage === 1
            && (squadStrategy(actor) === 'avoid' || getRetreatExit(actor))
            && choice.def.type === 'attack_skill' && choice.def.useCondition !== 'defensive'
            && choice.decision.expectedDamage > 0 && choice.decision.reason !== 'killable'
            && !choice.decision.rescue && choice.decision.movementMode !== 'away_from_target') {
            const result = runEncounter(actor, survivorMap.get(choice.targetId), 'cast_retreat', choice);
            if (result.skipRemainingTurn) continue;
            if (result.recheckCast) {
              // A tactical heal or a control change can invalidate the original
              // choice. Re-evaluate before spending resources or starting a lock.
              caster = survivorMap.get(nextCombat.actorId);
              if (!caster || newDeadIds.includes(caster._id) || getForcedControlEffect(caster)) continue;
              choice = choose(caster, [...survivorMap.values()].filter(row => !newDeadIds.includes(row._id)));
            }
          }
          startCharacterCast(caster, choice, now, battleSettings, castActions);
        } else if (actor && target) runEncounter(actor, target, 'basic');
        else observeSelectedBasicGate('pair_missing', nextCombat);
        continue;
      }
      nextDecisionSec = roundCombatTime(nextDecisionSec + tickSec);
      if (todaysSurvivors.length <= 0) refillActionWave();
      const queuedActor = todaysSurvivors.pop();
      let actor = queuedActor?._id ? survivorMap.get(String(queuedActor._id)) : null;
      if (!actor) continue;
      actor = normalizeRuntimeSurvivor(actor);
      if (actor._wildlifeHunt || getBossAssistOwner(actor, [...survivorMap.values()], bossAssistOptions())) {
        upsertRuntimeSurvivor(survivorMap, actor);
        continue;
      }
      decayActorSatiety(actor, consCfg?.satietyDecayPerAction ?? 1);

      if (!actor?._id || newDeadIds.includes(actor._id) || actor.hp <= 0) continue;
      if (getForcedControlEffect(actor)) continue;
      if (actor._pendingCharacterCast || Number(actor._actionReadyAtSec || 0) > currentActionSec()) {
        // Growth/travel cooldowns must not starve automatic recovery forever.
        // Consumption still validates status, inventory and its own phase budget;
        // attacks and skill decisions remain locked until their normal ready time.
        tryUseConsumable(actor, 'turn_start');
        continue;
      }
      if (hasActionBlockStatus(actor)) {
        const blockName = hasActiveEffect(actor, EFFECT_STUN)
          ? EFFECT_STUN
          : hasActiveEffect(actor, EFFECT_AIRBORNE)
            ? EFFECT_AIRBORNE
            : '행동 불가';
        addLog(`💫 [${actor.name}] ${blockName} 상태로 행동하지 못했습니다.`, 'system');
        upsertRuntimeSurvivor(survivorMap, actor);
        continue;
      }

      tryUseConsumable(actor, 'turn_start');

      let gatherPvpBonus = 0;
      const gatherUntil = Number(actor?._gatherPvpBonusUntilPhaseIdx ?? -1);
      if (gatherUntil === phaseIdxNow) {
        gatherPvpBonus = Math.max(0, Number(actor?._gatherPvpBonus || 0));
      } else if (gatherUntil > -1 && gatherUntil < phaseIdxNow) {
        actor._gatherPvpBonus = 0;
        actor._gatherPvpBonusUntilPhaseIdx = null;
      }

      const actorRecoveryLocked = isAiRecoveryLocked(actor, currentActionSec());
      const targetRoster = [...survivorMap.values()];
      const targetCandidates = targetRoster.filter((target) => {
        if (!target || newDeadIds.includes(target._id)) return false;
        if (Number(target.hp || 0) <= 0) return false;
        if (!isTargetableByStatus(target)) return false;
        if (String(target?._id || '') === String(actor?._id || '')) return false;
        if (areSameTeam(actor, target)) return false;
        if (String(target?.zoneId || '') !== String(actor?.zoneId || '')) return false;
        if (actorRecoveryLocked) return false;
        return true;
      });
      const potentialTargets = filterObservableActors(actor, targetCandidates, targetRoster);
      const canDual = potentialTargets.length >= (pvpMinSameZone - 1);

      const dangerUntil = Number(actor?._immediateDangerUntilPhaseIdx ?? -1);
      if (dangerUntil > -1 && dangerUntil < phaseIdxNow) {
        actor._immediateDanger = 0;
        actor._immediateDangerUntilPhaseIdx = null;
      }

      const squadActor = !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false ? actor : null;
      const pvpTarget = canDual ? pickPvpTarget(potentialTargets, survivorMap, phaseIdxNow, simulationRandom, squadActor, currentActionSec()) : null;
      const rand = simulationRandom();

      const midgameCombatWindow = !suddenDeath && Number(nextDay || 0) >= 2 && Number(nextDay || 0) <= 4;
      const lowHpAvoidCombat = !suddenDeath && Number(actor.hp || 0) > 0 && Number(actor.hp || 0) <= Number(ruleset?.ai?.recoverHpBelow ?? 38);
      const densityFactor = Math.min(1, Math.max(0, potentialTargets.length / 3));
      const pressureMult = 0.75 + 0.25 * restrictedRatio;
      const densityMult = 0.55 + 0.45 * densityFactor;
      const nightMult = (nextPhase === 'night') ? 1.05 : 1.0;
      const actorAggro = getPerkAggressionBias(actor);
      const midgameEncounterBonus = midgameCombatWindow ? Math.max(0, Number(pvpProbCfg.midgameEncounterBonus ?? 0.10)) : 0;
      const lowHpEncounterMult = lowHpAvoidCombat
        ? Math.max(0.12, Math.min(1, Number(midgameCombatWindow ? (pvpProbCfg.midgameLowHpEncounterMult ?? 0.70) : (pvpProbCfg.lowHpEncounterMult ?? 0.38))))
        : 1;
      const battleProb2Base = suddenDeath ? Math.max(0.95, battleProb) : (battleProb * densityMult * pressureMult * nightMult * lowHpEncounterMult);
      const actorMs = getEquipMoveSpeed(actor);
      const actorEr = buildErBehaviorModifier(actor, battleSettings);
      const earlyRouteFarming = isEarlyRouteFarmingActor(actor);
      const immediateDangerNow = Number(actor?._immediateDanger || 0) > 0 && Number(actor?._immediateDangerUntilPhaseIdx ?? -1) === phaseIdxNow;
      const actorObjectivePressure = Number(actor?._objectiveContestUntilPhaseIdx ?? -1) === phaseIdxNow
        ? Math.max(0, Number(actor?._objectiveContestPressure || 0))
        : 0;
      if (Number(actor?._objectiveContestUntilPhaseIdx ?? -1) > -1 && Number(actor?._objectiveContestUntilPhaseIdx ?? -1) < phaseIdxNow) {
        actor._objectiveContestType = '';
        actor._objectiveContestSubkind = '';
        actor._objectiveContestPressure = 0;
        actor._objectiveContestUntilPhaseIdx = null;
      }
      const targetObjectivePressure = pvpTarget && Number(pvpTarget?._objectiveContestUntilPhaseIdx ?? -1) === phaseIdxNow
        ? Math.max(0, Number(pvpTarget?._objectiveContestPressure || 0))
        : 0;
      const objectiveEncounterBonus = suddenDeath ? 0 : Math.max(actorObjectivePressure, targetObjectivePressure);
      const earlyFarmEncounterMult = earlyRouteFarming ? Math.max(0.05, Math.min(1, Number(pvpProbCfg.earlyRouteFarmEncounterMult ?? 0.38))) : 1;
      const evadeBonus = suddenDeath ? 0 : Math.min(0.18, actorMs * 0.9);
      const aggressionEncounterBonus = suddenDeath ? 0 : Math.max(-0.06, Math.min(0.16, actorAggro * 0.18));
      const erEncounterBonus = suddenDeath ? 0 : Math.max(-0.08, Math.min(0.16, Number(actorEr?.aggressionBias || 0) + Number(actorEr?.chaseBonus || 0) * 0.35 - Number(actorEr?.escapeBonus || 0) * 0.45));
      const battleProb2 = isDay1MorningFarmPhase
        ? 0
        : Math.min(0.99, Math.max(0, battleProb2Base * earlyFarmEncounterMult + gatherPvpBonus * (earlyRouteFarming ? 0.55 : 1) + objectiveEncounterBonus + midgameEncounterBonus + aggressionEncounterBonus + erEncounterBonus - evadeBonus));

      if (canDual && earlyRouteFarming && rand < battleProb2 && pvpTarget && canMoveByStatus(actor)) {
        const baseAvoid = Number(pvpProbCfg.earlyRouteFarmAvoidChance ?? 0.72);
        const avoidChance = Math.max(0.12, Math.min(0.92,
          baseAvoid
          + Number(actorEr?.escapeBonus || 0) * 0.55
          - Math.max(0, actorAggro) * 0.12
          - (immediateDangerNow ? 0.28 : 0)
        ));
        if (simulationRandom() < avoidChance) {
          actor = upsertRuntimeSurvivor(survivorMap, actor);
          resolvePvpAvoidanceMove({
            actions: { addLog, atNow, emitRunEvent, getZoneName },
            state: {
              actor,
              currentActionSec,
              forbiddenIds,
              isSoloMatch,
              newDeadIds,
              opponent: pvpTarget,
              reason: 'early_route_avoid',
              recoverSec: 4,
              ruleset,
              estimatePower,
              safeZoneSec: 3,
              survivorMap,
              approachCost: state.approachCost,
              zoneGraph,
            },
            text: {
              holdLog: () => `🏃 [${actor.name}] 초반 루트 파밍 중 교전 회피`,
              holdReason: 'early_route_avoid_hold',
              holdRecoverSec: 3,
              moveLog: ({ dest, from }) => `🏃 [${actor.name}] 초반 루트 파밍 중 교전 회피: ${getZoneName(from)} → ${getZoneName(dest)}`,
            },
          });
          continue;
        }
      }

      if (canDual && rand < battleProb2) {
        const targetEval = pvpTarget;
        const assault = targetEval && usesAssaultEntry(actor);
        const recovering = targetEval && useSquadDecisions && hasRecentPvpHit(actor, currentActionSec())
          && !matchesLocalFight(actor, targetEval);
        const landed = targetEval && useSquadDecisions && getRetreatExit(actor) && !matchesLocalFight(actor, targetEval);
        const contact = assault || recovering || landed ? getAssaultContact(actor, targetRoster, newDeadIds) : null;
        const avoidInfo = targetEval ? shouldAvoidCombatByPower(actor, targetEval, assault || recovering ? contact : null) : null;
        const holdEntry = (assault && shouldHoldAssaultEntry(actor, targetEval, targetRoster, contact, {
          nowSec: currentActionSec(), ruleset, estimatePower, forbiddenIds, newDeadIds,
        })) || ((recovering || landed) && shouldRegroupAfterCombat(actor, targetEval, contact, {
          nowSec: currentActionSec(), ruleset, battleSettings, forbiddenIds,
        }));
        if (avoidInfo && canMoveByStatus(actor)) {
          const opponentName = String(targetEval?.name || '상대');
          const delta = Number(avoidInfo.opP || 0) - Number(avoidInfo.myP || 0);
          const avoidChanceBase = Number(ruleset?.ai?.fightAvoidChance ?? 0.75);
          const avoidChance = Math.min(0.95, avoidChanceBase + Math.min(0.25, actorMs * 1.5));
          const extremeRatio = retreatThreshold(actor, Number(ruleset?.ai?.fightAvoidExtremeRatio ?? 0.30));
          const extremeDelta = Number(ruleset?.ai?.fightAvoidExtremeDelta ?? 25);
          const willAvoid = suddenDeath ? false : ((avoidInfo.ratio < extremeRatio || delta >= extremeDelta) ? true : (simulationRandom() < avoidChance));

          if (willAvoid) {
            actor = upsertRuntimeSurvivor(survivorMap, actor);
            resolvePvpAvoidanceMove({
              actions: { addLog, atNow, emitRunEvent, getZoneName },
              state: {
                actor,
                currentActionSec,
                forbiddenIds,
                isSoloMatch,
                newDeadIds,
                opponent: targetEval,
                reason: 'avoid_power',
                avoidanceInfo: avoidInfo,
                decisionThresholds: { extremeRatio, extremeDelta, avoidChance,
                  testedRatio: avoidInfo.ratio, testedDelta: delta },
                recoverSec: 6,
                ruleset,
                estimatePower,
                safeZoneSec: 4,
                survivorMap,
                approachCost: state.approachCost,
                zoneGraph,
              },
              text: {
                holdLog: () => `🏃 [${actor.name}] 전투력 열세로 [${opponentName}] 교전 회피${avoidInfo.enemyCount ? ` (아군 ${avoidInfo.allyCount}명 / 적 ${avoidInfo.enemyCount}명)` : ''}`,
                holdReason: 'avoid_power_hold',
                holdRecoverSec: 4,
                moveLog: ({ dest, from }) => `🏃 [${actor.name}] 전투력 열세로 [${opponentName}] 교전 회피: ${getZoneName(from)} → ${getZoneName(dest)}${avoidInfo.enemyCount ? ` (아군 ${avoidInfo.allyCount}명 / 적 ${avoidInfo.enemyCount}명)` : ''}`,
              },
            });
            continue;
          }
          if (!holdEntry) {
            retreatDecisions.set(actor._id, { atSec: currentActionSec(), acceptedTargetId: targetEval._id });
            if (Number(actor.hp) > Number(ruleset?.ai?.escapeHpBelow ?? 42)) {
              addLog(`🔥 [${actor.name}] 불리하지만 [${opponentName}]과 교전합니다!`, 'highlight');
            }
          }
        }
        if (holdEntry) {
          upsertRuntimeSurvivor(survivorMap, actor);
          continue;
        }
      }

      if (canDual && rand < battleProb2) {
        let target = pvpTarget;
        if (!target) {
          upsertRuntimeSurvivor(survivorMap, actor);
          continue;
        }

        const targetIndex = todaysSurvivors.findIndex((candidate) => candidate._id === target._id);
        if (targetIndex > -1) todaysSurvivors.splice(targetIndex, 1);
        // Consumables and turn-start state belong to the authoritative roster.
        actor = upsertRuntimeSurvivor(survivorMap, actor);

        const combatEncounterResult = runEncounter(actor, target);
        actor = combatEncounterResult.actor || actor;
        target = combatEncounterResult.target || target;
        if (combatEncounterResult.skipRemainingTurn) continue;
      }

      upsertRuntimeSurvivor(survivorMap, actor);
    } finally {
      // A failed/interrupted growth batch is not a publishable world boundary.
      if (!worldUpdatePending) {
        resolveWorldObjectives({ survivorMap, newDeadIds });
        reconcileWildlife();
        reconcileCasts();
        // Including skipped, travelling, stunned, dead, and match-ending turns:
        // resolve first, let the browser handle input/paint, publish the complete
        // frame, then wait for display time. The yield changes no game state.
        const framePublishYield = requestMainThreadYield();
        if (framePublishYield) yield framePublishYield;
        yield publishActionFrame({ survivorMap, newDeadIds, roundKills, roundAssists });
      }
    }
  }
  yield* advanceWorldStep();
  reconcileWildlife();
  const matchEnded = shouldEndMatch();
  const phaseEnded = getPhaseRuntimeOffsetSec() >= phaseDurationSec;
  if (matchEnded || phaseEnded) {
    const releaseReason = matchEnded ? '경기 종료' : '시간대 전환';
    for (const actor of survivorMap.values()) {
      if (actor?._wildlifeHunt) releaseTimedWildlifeEncounter(actor, nextSpawn, releaseReason,
        { addLog, atNow, emitRunEvent }, currentActionSec());
    }
    reconcileCasts();
  }

  return {
    estimatePower,
    newDeadIds,
    roundAssists,
    roundKills,
    survivorMap,
  };
}
