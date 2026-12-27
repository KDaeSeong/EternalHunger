import { resolveCombatWinnerOutcome } from './phaseCombatDamageRuntime';
import { createPhaseCombatEliminationRuntime } from './phaseCombatEliminationRuntime';
import { createPhaseCombatFleeRuntime } from './phaseCombatFleeRuntime';
import { createPhaseCombatSkillSplashRuntime } from './phaseCombatSkillSplashRuntime';
import { createPhaseCombatTacticalRuntime } from './phaseCombatTacticalRuntime';
import { canJoinTeamCombat, runTeamCombatRound } from './teamCombatRuntime';
import { engageCombatParticipants } from './combatTimingRuntime.js';
import { shareSkillFocus } from './squadFocusRuntime.js';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime.js';
import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { getCharacterCastInvalidReason } from './characterCastRuntime.js';
import { getAssaultContact } from './squadEngagementRuntime.js';
import { areSameTeam } from './teamRuntime.js';
import { getRetreatAvoidZoneId, getRetreatExit } from './retreatDecisionMemoryRuntime.js';
import { pickTeamRetreatRoute } from './teamTacticsRuntime.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import { canMoveByStatus, isTargetableByStatus, getForcedControlEffect } from '../../../utils/statusLogic.js';
import { resolveEquipmentEffectDamage } from './equipmentEffectDamageRuntime.js';
import { settleEquipmentNotifications } from './equipmentEffectNotificationRuntime.js';
import { observeCombatParticipation } from './combatParticipationObservationRuntime.js';

export function runPhaseCombatEncounter(options = {}) {
  if (options.state?.actionType !== 'equipment_effect') return resolvePhaseCombatEncounter(options);
  // Include the shared shield/elimination callbacks, not just the blast's own
  // messages, so a failed observer cannot interrupt multi-target settlement.
  return settleEquipmentNotifications(options.actions, actions => resolvePhaseCombatEncounter({ ...options, actions }));
}

function resolvePhaseCombatEncounter({
  actions = {},
  state = {},
} = {}) {
  let {
    actor = null,
    target = null,
    assistWindowPhases = 0,
    battleSettings = {},
    canReviveThisMatch = false,
    craftables,
    currentActionSec = () => 0,
    estimatePower = () => 0,
    forbiddenIds = new Set(),
    isSoloMatch = false,
    itemMetaById,
    itemNameById,
    newDeadIds = [],
    nextDay = 1,
    phaseIdxNow = 0,
    phaseSurvivors = [],
    publicItems = [],
    restrictedRatio = 0,
    reviveCutoffIdx = 0,
    roundAssists = {},
    roundKills = {},
    ruleset = {},
    retreatDecisions,
    shouldAvoidCombatByPower = () => null,
    survivorMap = new Map(),
    todaysSurvivors = [],
    totalZonesCount = 0,
    useDetonation = false,
    zoneGraph = {},
    actionType = 'exchange',
    preparedSkill = null,
    equipmentEffectId = '',
  } = state;
  const {
    addEarnedCredits = () => {},
    addLog = () => {},
    appendPhaseDeadSnapshots = (victim) => victim,
    applyErTraitAfterBattle = () => null,
    applyErWeaponSkillAfterCombat = () => null,
    atNow = () => null,
    emitDeathRunEventOnce = () => {},
    emitEffectRunEvents = () => {},
    emitRunEvent = () => {},
    observeCombatRuntime,
    flushDeadSnapshots = () => {},
    getZoneName = (zoneId) => String(zoneId || ''),
    grantPvpDamageMastery = () => {},
    grantPvpKillMastery = () => {},
    setDeathMetadata = () => {},
    tryUseConsumable = () => {},
  } = actions;

  const equipmentAction = actionType === 'equipment_effect';
  const beforeCast = actionType === 'cast_retreat';
  const observeGate = (reason, outcome = null) => {
    if (typeof observeCombatRuntime !== 'function') return;
    observeCombatParticipation(observeCombatRuntime, { stage: 'encounter_gate', nowSec: currentActionSec(),
      roster: [...survivorMap.values()], newDeadIds, actor, target,
      encounterGate: { source: 'encounter', reason, actionType,
        scheduledActorId: String(actor?._id || ''), scheduledTargetId: String(target?._id || ''),
        teamCombatEnabled: !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false,
        escaped: outcome?.escaped === true, caught: outcome?.caught === true } });
  };
  if (!actor || !target && !equipmentAction) {
    observeGate('pair_missing');
    return { actor, target, skipRemainingTurn: false };
  }
  actor = survivorMap.get(String(actor._id || '')) || actor;
  target = survivorMap.get(String(target?._id || '')) || target;
  if (!equipmentAction && (!shareCombatSpace(actor, target) || String(actor.zoneId) !== String(target.zoneId))) {
    observeGate('pair_space_zone_changed');
    return { actor, target, skipRemainingTurn: true };
  }
  if (!equipmentAction && (Number(actor.hp || 0) <= 0 || Number(target.hp || 0) <= 0 || !isTargetableByStatus(target) || newDeadIds.includes(String(actor._id)) || newDeadIds.includes(String(target._id)))) {
    observeGate('pair_inactive_or_untargetable');
    return { actor, target, skipRemainingTurn: true };
  }

  const absNow = currentActionSec();
  let castRisk;
  if (beforeCast) {
    // A fresh cast choice is not a battle. A survival pair may also have
    // lost its third member to an ongoing withdrawal. Reassess before
    // committing the pair to another attack against a larger visible group.
    const unchanged = { actor, target, skipRemainingTurn: false };
    if (!preparedSkill || preparedSkill.targetId !== target._id || preparedSkill.atSec > absNow
      || getCombatSpaceId(actor) !== WORLD_COMBAT_SPACE || getForcedControlEffect(actor)) return unchanged;
    const roster = [...survivorMap.values()].filter(row => !newDeadIds.includes(row._id));
    const contact = getAssaultContact(actor, roster);
    const pair = contact.allies.length === 2 && squadStrategy(actor) === 'avoid';
    if ((!pair && contact.allies.length !== 1) || contact.enemies.length <= contact.allies.length
      || getCharacterCastInvalidReason(actor, { ...preparedSkill, zoneId: String(actor.zoneId) }, roster, battleSettings)) return unchanged;
    const regroup = roster.some(row => row.hp > 0 && !isDimensionRiftDefeated(row) && shareCombatSpace(actor, row)
      && row.zoneId !== actor.zoneId && areSameTeam(actor, row)
      && (!pair || (row._recentCombatUntil > absNow && getRetreatExit(row)?.from === actor.zoneId)));
    if (!regroup) {
      // A last survivor cannot regroup, but can still leave a landing overrun
      // by a new group. Check the actual next hop, including the return ban.
      const exit = getRetreatExit(actor);
      if (pair || !exit || isSoloMatch || ruleset?.pvp?.teamCombatEnabled === false) return unchanged;
      const avoid = getRetreatAvoidZoneId(actor);
      const route = pickTeamRetreatRoute(actor, roster, zoneGraph, forbiddenIds, {
        estimatePower, ruleset, approachCost: state.approachCost, maxDepth: 1, allowStay: false,
        excludedZoneIds: avoid ? [avoid] : [],
      });
      if (!route || route.nextStep === exit.from || route.assessment.enemyCount) return unchanged;
    }
    castRisk = shouldAvoidCombatByPower(actor, target, contact);
    if (!castRisk) return unchanged;
  } else if (!equipmentAction) {
    tryUseConsumable(actor, 'before_battle');
    tryUseConsumable(target, 'before_battle');
  }
  const tacticalRuntime = createPhaseCombatTacticalRuntime({
    state: {
      absNow,
      battleSettings,
      ruleset,
    },
    actions: {
      addLog,
      atNow,
      emitEffectRunEvents,
      emitRunEvent,
    },
  });
  const {
    applyCombatTacAttack,
    applyTacUse,
    canUseTac,
    normalizeTac,
    shieldBlock,
    tacModuleLevel,
  } = tacticalRuntime;
  const combatFleeRuntime = createPhaseCombatFleeRuntime({
    state: {
      approachCost: state.approachCost,
      battleSettings,
      currentActionSec,
      estimatePower,
      forbiddenIds,
      isSoloMatch,
      newDeadIds,
      restrictedRatio,
      ruleset,
      survivorMap,
      totalZonesCount,
      zoneGraph,
    },
    actions: {
      addLog,
      atNow,
      emitEffectRunEvents,
      emitRunEvent,
      getZoneName,
    },
    tactical: {
      applyTacUse,
      canUseTac,
      normalizeTac,
      tacModuleLevel,
    },
  });
  const {
    pickSparseSafeNeighbor,
    resolveFleeSequence,
  } = combatFleeRuntime;
  const pvpCfg = ruleset?.pvp || {};
  const combatEliminationRuntime = createPhaseCombatEliminationRuntime({
    state: {
      assistWindowPhases,
      canReviveThisMatch,
      craftables,
      currentActionSec,
      itemMetaById,
      itemNameById,
      isSoloMatch,
      newDeadIds,
      nextDay,
      phaseIdxNow,
      phaseSurvivors,
      publicItems,
      pvpCfg,
      reviveCutoffIdx,
      roundAssists,
      roundKills,
      ruleset,
      sourceActor: actor,
      survivorMap,
      todaysSurvivors,
      useDetonation,
    },
    actions: {
      addEarnedCredits,
      addLog,
      appendPhaseDeadSnapshots,
      applyErTraitAfterBattle,
      atNow,
      emitDeathRunEventOnce,
      emitRunEvent,
      flushDeadSnapshots,
      getZoneName,
      grantPvpKillMastery,
      pickSparseSafeNeighbor,
      setDeathMetadata,
      tryUseConsumable,
    },
  });
  const { applyCombatElimination } = combatEliminationRuntime;
  const onHostileHit = (striker, victim) => {
    // Prepared/area skills can hit a hunter without the discovery/basic path.
    // Stop only an actually HP-damaged, surviving owner; do not mobilize other
    // boss helpers or overwrite the attacker's existing combat target.
    if (!victim?._wildlifeHunt || Number(victim.hp || 0) <= 0 || Number(striker?.hp || 0) <= 0) return;
    victim._wildlifeHunt.pvpInterruptedBy = String(striker._id || '');
    victim._wildlifeHunt.pvpInterruptedAtSec = currentActionSec();
    victim._wildlifeHunt.pvpInterruptedOwnerId = String(victim._id || '');
    engageCombatParticipants(victim, striker, [victim], currentActionSec(), { teamCombat: false });
  };
  if (equipmentAction) return { actor, target, skipRemainingTurn: false, ...resolveEquipmentEffectDamage({
    actor, effectId: equipmentEffectId, survivorMap, nowSec: absNow, phaseIdxNow,
    actions: { addLog, emitRunEvent, atNow, shieldBlock, grantPvpDamageMastery, applyCombatElimination },
  }) };
  const skillSplashRuntime = createPhaseCombatSkillSplashRuntime({
    state: {
      newDeadIds,
      phaseIdxNow,
      survivorMap,
    },
    actions: {
      addLog,
      applyCombatElimination,
      atNow,
      emitRunEvent,
      grantPvpDamageMastery,
      shieldBlock,
      onHostileHit,
    },
  });
  const {
    applyCharacterSkillSplashDamage,
    getCharacterSkillSplashTargets,
  } = skillSplashRuntime;

  const escapeOutcome = (() => {
    if (actionType === 'skill_release') return null;
    const curZone = String(actor?.zoneId || target?.zoneId || '');
    if (!curZone) return null;

    const hpBelow = Number(ruleset?.ai?.escapeHpBelow ?? 42);
    const wantsRetreat = (member, enemy) => {
      if (!canMoveByStatus(member) || isAiRecoveryLocked(member, absNow) || member._pendingCharacterCast
        || member._wildlifeHunt || Number(member._actionReadyAtSec || 0) > absNow) return false;
      const prior = retreatDecisions?.get(member._id);
      if (prior?.atSec === absNow && prior.attempted) return false;
      // Newly critical HP still takes precedence over an accepted power gap.
      if (Number(member.hp) <= hpBelow) return { reason: 'low_hp', hpThreshold: hpBelow };
      if (prior?.atSec === absNow && prior.acceptedTargetId === enemy._id) return false;
      const gap = castRisk || shouldAvoidCombatByPower(member, enemy);
      return gap && { reason: gap.reason || 'power_gap', comparison: gap.comparison || gap };
    };
    const aWants = wantsRetreat(actor, target);
    const bWants = !beforeCast && wantsRetreat(target, actor);
    if (!aWants && !bWants) return null;

    let flee = null;
    let chaser = null;
    if (aWants && !bWants) {
      flee = actor;
      chaser = target;
    } else if (!aWants && bWants) {
      flee = target;
      chaser = actor;
    } else {
      const actorHp = Number(actor.hp || 0);
      const targetHp = Number(target.hp || 0);
      if (actorHp !== targetHp) {
        flee = (actorHp < targetHp) ? actor : target;
      } else {
        const actorRatio = Number(aWants.comparison?.ratio ?? 0.5);
        const targetRatio = Number(bWants.comparison?.ratio ?? 0.5);
        flee = (actorRatio < targetRatio) ? actor : target;
      }
      chaser = (flee === actor) ? target : actor;
    }
    const prior = retreatDecisions?.get(chaser._id);
    const disengaging = !!(aWants && bWants) || (prior?.atSec === absNow && prior.attempted)
      || (beforeCast && Number(chaser._actionReadyAtSec || 0) > absNow);
    retreatDecisions?.set(flee._id, { atSec: absNow, attempted: true });
    return resolveFleeSequence(flee, chaser, { curZone, disengaging, ...(flee === actor ? aWants : bWants) });
  })();

  if (escapeOutcome && escapeOutcome.escaped && !escapeOutcome.caught) {
    actor = survivorMap.get(actor._id) || actor;
    target = survivorMap.get(target._id) || target;
    observeGate('escaped', escapeOutcome);
    return { actor, target, skipRemainingTurn: true };
  }

  if (escapeOutcome && escapeOutcome.escaped && escapeOutcome.caught) {
    const fleeNow = survivorMap.get(escapeOutcome.fleeId);
    const chaserNow = survivorMap.get(escapeOutcome.chaserId);
    if (fleeNow && Number(fleeNow.hp || 0) <= 0 && chaserNow) {
      applyCombatElimination(chaserNow, fleeNow, { killText: '추격 제압' });
      observeGate('caught_elimination', escapeOutcome);
      return { actor, target, skipRemainingTurn: true };
    }
  }

  // A catch has already paid its pursuit costs and damage. Even a failed
  // escape cannot trigger a free strike, counterattack or new engagement.
  if (beforeCast) return { actor, target, skipRemainingTurn: !!escapeOutcome?.escaped, recheckCast: true };

  actor = survivorMap.get(actor._id) || actor;
  target = survivorMap.get(target._id) || target;

  if (actionType !== 'skill_release' && !getForcedControlEffect(actor)) engageCombatParticipants(actor, target, [...survivorMap.values()], currentActionSec(), {
    teamCombat: !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false,
  });
  if (actionType === 'discover') return { actor, target, skipRemainingTurn: false };

  const resolvePair = (striker, victim, strikeOnly = false) => resolveCombatWinnerOutcome({
    actions: { addLog, applyErTraitAfterBattle, applyErWeaponSkillAfterCombat, atNow, emitRunEvent, grantPvpDamageMastery, onHostileHit },
    combatElimination: { applyCombatElimination },
    flee: { resolveFleeSequence },
    skillSplash: { applyCharacterSkillSplashDamage, getCharacterSkillSplashTargets },
    state: { actor: striker, target: victim, battleSettings, currentActionSec, phaseIdxNow, pvpCfg,
      supportRoster: [...survivorMap.values()], strikeOnly, preparedSkill },
    tactical: { applyCombatTacAttack, shieldBlock },
  });

  if (actionType === 'skill_release') {
    const result = resolvePair(actor, target, true);
    if (result.performed && result.damageDealt > 0 && !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false) {
      shareSkillFocus(survivorMap.get(String(actor._id)), survivorMap.get(String(target._id)),
        preparedSkill, survivorMap, newDeadIds, currentActionSec());
    }
    return result;
  }

  if (!isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false) {
    const round = runTeamCombatRound({ actor, target, survivorMap, newDeadIds, nowSec: currentActionSec(), observeCombatRuntime,
      estimatePower, todaysSurvivors, onlyActorId: actionType === 'basic' ? String(actor._id) : '',
      addLog, emitRunEvent, at: atNow(),
      resolveStrike: (striker, victim) => {
        const result = resolvePair(striker, victim, true);
        survivorMap.set(String(striker._id), result.actor || striker);
        survivorMap.set(String(victim._id), result.target || victim);
        return result;
      },
    });
    if (round.handled) return { actor: survivorMap.get(String(actor._id)) || actor,
      target: survivorMap.get(String(target._id)) || target, teamRound: round, skipRemainingTurn: false };
  } else observeGate('team_disabled');
  const nowSec = currentActionSec();
  const canTakeTurn = (row) => canJoinTeamCombat(row, { nowSec, zoneId: String(actor.zoneId), newDeadIds,
    scheduledBasicTargetId: actionType === 'basic' && String(row._id) === String(actor._id) ? String(target._id) : '' });
  const eligible = (actionType === 'basic' ? [actor] : [actor, target]).filter(canTakeTurn);
  for (const striker of eligible) {
    const victim = striker === actor ? target : actor;
    // Recheck after the previous strike; only this scheduled actor's active
    // taunt can bypass AI recovery, never another participant's reserved turn.
    if (striker.hp <= 0 || victim.hp <= 0 || !canTakeTurn(striker)
      || String(striker.zoneId) !== String(victim.zoneId)) continue;
    resolvePair(striker, victim, true);
    survivorMap.set(String(striker._id), striker);
    survivorMap.set(String(victim._id), victim);
  }
  return { actor, target, skipRemainingTurn: false };
}
