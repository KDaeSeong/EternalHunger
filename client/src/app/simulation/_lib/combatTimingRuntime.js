import { getCombatStats } from './combatDamageRuntime.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { getActiveStatusEffects, getStoredActiveStatusEffects, getForcedControlEffect, canBasicAttackByStatus } from '../../../utils/statusLogic.js';
import { areSameTeam, getActorTeamId } from './teamRuntime.js';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime.js';
import { findAfterBattleHeal, findCharacterSkillChoice, getCharacterCastInvalidReason } from './characterCastRuntime.js';
import { simulationRandom } from '../../../utils/simulationRandom.js';
import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { observeCombatParticipation } from './combatParticipationObservationRuntime.js';
import { activeFocusId, chooseBasicFocus, compareTeamTargets, FOCUS_DURATION_SEC, imminentBasicFocus, setTeamFocus, sharedTargetId } from './squadFocusRuntime.js';
import { chooseSquadApproach, keepPendingHealInRange, planSquadAssist, planSquadSpacing, steerSquadPursuit } from './squadPositioningRuntime.js';
import { alignSpatialPatrols } from './squadPatrolRuntime.js';
import { canObserveActor, spatialDistance, getSpatialStats, planSpatialApproach, planSpatialPatrol, rememberSpatialContact,
  getForcedControlMotion, isInBasicAttackRange, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';

const idOf = (actor) => String(actor?._id || actor?.id || '');
export const roundCombatTime = (value) => Math.round(Number(value) * 1e6) / 1e6;

export function getBasicAttackIntervalSec(actor) {
  // Actor stat rules already cap attack speed at 3 before equipment. Apply
  // that same project cap to the final equipped rate used by the clock.
  const speed = Math.max(0.1, Math.min(3, getCombatStats(actor).attackSpeed));
  return roundCombatTime(1 / speed);
}

export function isBasicAttackReady(actor, nowSec) {
  return Number(actor?._basicAttackReadyAtSec || 0) <= Number(nowSec);
}

export function reserveBasicAttack(actor, nowSec) {
  const intervalSec = getBasicAttackIntervalSec(actor);
  actor._lastBasicAttackAtSec = Number(nowSec);
  actor._basicAttackReadyAtSec = roundCombatTime(Number(nowSec) + intervalSec);
  return intervalSec;
}

function statusReleaseDelay(actor, tag) {
  return getActiveStatusEffects(actor).reduce((delay, effect) => !effect.tags.includes(tag) ? delay
    : Math.max(delay, effect.remainingDuration == null ? Infinity : effect.remainingDuration), 0);
}

export function getCombatIntentOpponents(actor, roster, nowSec = 0) {
  if (isDimensionRiftDefeated(actor)) return [];
  if (getForcedControlEffect(actor)) {
    const plan = getForcedControlMotion(actor, roster);
    const target = plan?.source;
    // Forced taunt is not an autonomous combat decision. Its own action/basic
    // clocks and the live caster's visibility/range remain scheduling guards.
    return plan?.control.mode === 'taunt' && target && !isDimensionRiftDefeated(target) && !areSameTeam(actor, target) ? [target] : [];
  }
  const intent = actor?._combatIntent;
  if (!intent || Number(actor.hp || 0) <= 0 || String(actor.zoneId) !== intent.zoneId
    || String(intent.combatSpaceId || WORLD_COMBAT_SPACE) !== getCombatSpaceId(actor) || isAiRecoveryLocked(actor, nowSec)) return [];
  // Recovery delays the actor's own decisions; it never grants incoming-hit immunity.
  return roster.filter((row) => Number(row?.hp || 0) > 0 && !isDimensionRiftDefeated(row) && !areSameTeam(actor, row)
    && shareCombatSpace(actor, row) && String(row.zoneId) === intent.zoneId && getActorTeamId(row) === intent.enemyTeamId
    && canObserveActor(actor, row, roster));
}

export function engageCombatParticipants(actor, target, roster, nowSec, { teamCombat = true } = {}) {
  if (!actor || !target || !shareCombatSpace(actor, target) || isDimensionRiftDefeated(actor) || isDimensionRiftDefeated(target)) return;
  const leaders = [actor, target];
  for (let side = 0; side < leaders.length; side++) {
    const leader = leaders[side]; const enemy = leaders[1 - side];
    for (const row of roster) {
      if (Number(row?.hp || 0) <= 0 || isDimensionRiftDefeated(row) || !shareCombatSpace(leader, row) || String(row.zoneId) !== String(leader.zoneId)
        || !areSameTeam(leader, row) || (!teamCombat && idOf(row) !== idOf(leader)) || isAiRecoveryLocked(row, nowSec)) continue;
      const zoneId = String(leader.zoneId); const enemyTeamId = getActorTeamId(enemy);
      const sameFight = row._combatIntent?.zoneId === zoneId && row._combatIntent?.enemyTeamId === enemyTeamId
        && String(row._combatIntent.combatSpaceId || WORLD_COMBAT_SPACE) === getCombatSpaceId(leader);
      if (!sameFight) row._combatInitiative = simulationRandom();
      const heldFocus = sameFight ? activeFocusId(row, nowSec) : '';
      row._combatIntent = { zoneId, combatSpaceId: getCombatSpaceId(leader), enemyTeamId, targetId: idOf(enemy),
        focusTargetId: heldFocus, ...(heldFocus && { focusExpiresAtSec: row._combatIntent.focusExpiresAtSec ?? nowSec + FOCUS_DURATION_SEC }) };
    }
  }
}

// Find a real future attack, independently of the encounter-discovery queue.
// No stored "missed turns": after stun/travel the next attack starts from now.
export function findNextCombatAction(survivorMap, nowSec, newDeadIds = [], settings = {}, wildlifeAssistIds = new Set(), observeCombatRuntime) {
  const roster = [...survivorMap.values()].filter((row) => !newDeadIds.includes(idOf(row)));
  let next = null;
  const observing = typeof observeCombatRuntime === 'function';
  const actorCandidates = observing ? [] : null;
  const healing = [];
  let actorCandidate = null;
  const priority = { status_boundary: -1, skill_release: 0, skill_expire: 0, skill_start: 1, basic: 2, approach: 3 };
  const precedes = (candidate, current) => !current || candidate.atSec < current.atSec || candidate.atSec === current.atSec && (
    priority[candidate.actionType] < priority[current.actionType]
    || priority[candidate.actionType] === priority[current.actionType] && (candidate.initiative < current.initiative
      || candidate.initiative === current.initiative && candidate.actorId.localeCompare(current.actorId) < 0));
  const consider = (candidate, actor) => {
    if (!candidate || !Number.isFinite(candidate.atSec)) return;
    candidate.combatSpaceId = getCombatSpaceId(actor);
    candidate.initiative = Number(actor._combatInitiative || 0);
    if (observing && precedes(candidate, actorCandidate)) actorCandidate = candidate;
    if (precedes(candidate, next)) next = candidate;
  };
  const patrols = [];
  const patrol = (actor) => {
    const step = planSpatialPatrol(actor, nowSec);
    if (step && settings.teamCombatEnabled !== false && !isAiRecoveryLocked(actor, nowSec)
      && Number(actor._actionReadyAtSec || 0) <= nowSec && step.atSec <= roundCombatTime(nowSec + SPATIAL_STEP_SEC)) patrols.push(actor);
    consider(step, actor);
  };
  for (const actor of roster) {
    actorCandidate = null;
    // Capture the candidates already considered by this one production pass.
    // Never run the planner again for diagnostics: it updates motion/contacts.
    const record = observing ? (branch, opponents = []) => {
      if (actorCandidates.length >= 512) return;
      const nearestTarget = opponents.reduce((nearest, target) => !nearest
        || spatialDistance(actor, target) < spatialDistance(actor, nearest) ? target : nearest, null);
      const distance = nearestTarget ? spatialDistance(actor, nearestTarget) : null;
      actorCandidates.push({ actorId: idOf(actor), branch,
        candidate: actorCandidate ? { actorId: actorCandidate.actorId, targetId: actorCandidate.targetId || '',
          actionType: actorCandidate.actionType, atSec: actorCandidate.atSec } : null,
        opponentCount: opponents.length, nearestTargetId: idOf(nearestTarget),
        nearestDistance: Number.isFinite(distance) ? distance : null,
        attackRange: getSpatialStats(actor).attackRange, motionReason: String(actor._spatialMotion?.reason || '') });
    } : null;
    if (Number(actor.hp || 0) <= 0 || isDimensionRiftDefeated(actor)) {
      actor._spatialMotion = null; record?.('dead_or_rift'); continue;
    }
    // Timed wildlife encounters have their own hostile target and scheduler.
    // They re-enter PvP scheduling after that claim is completed or released.
    if (actor._wildlifeHunt || wildlifeAssistIds.has(idOf(actor))) {
      record?.(actor._wildlifeHunt ? 'wildlife_hunt' : 'boss_assist'); continue;
    }
    const statusExpiry = getStoredActiveStatusEffects(actor).reduce((seconds, effect) =>
      effect.remainingDuration != null && Number.isFinite(effect.remainingDuration)
        ? Math.min(seconds, effect.remainingDuration) : seconds, Infinity);
    if (Number.isFinite(statusExpiry)) consider({ actorId: idOf(actor),
      atSec: roundCombatTime(nowSec + statusExpiry), actionType: 'status_boundary' }, actor);
    if (actor._armedCharacterSkill) consider({ actorId: idOf(actor), atSec: Math.max(nowSec, actor._armedCharacterSkill.expiresAtSec), actionType: 'skill_expire' }, actor);
    const forced = getForcedControlMotion(actor, roster);
    if (forced) {
      actor._spatialMotion = null;
      consider({ actorId: idOf(actor), atSec: roundCombatTime(nowSec + SPATIAL_STEP_SEC), actionType: 'approach' }, actor);
      const target = getCombatIntentOpponents(actor, roster, nowSec)[0];
      if (target && !actor._pendingCharacterCast && canBasicAttackByStatus(actor, target) && isInBasicAttackRange(actor, target, roster)) {
        consider({ actorId: idOf(actor), targetId: idOf(target), actionType: 'basic',
          atSec: roundCombatTime(Math.max(nowSec, Number(actor._actionReadyAtSec || 0), Number(actor._basicAttackReadyAtSec || 0))) }, actor);
      }
      record?.('forced_control', target ? [target] : []);
      continue;
    }
    if (actor._pendingCharacterCast) {
      if (['heal_skill', 'shield_skill'].includes(actor._pendingCharacterCast.def?.type)) healing.push(actor);
      consider({ actorId: idOf(actor), targetId: actor._pendingCharacterCast.targetId,
        atSec: Math.max(nowSec, actor._pendingCharacterCast.releaseAtSec), actionType: 'skill_release' }, actor);
      record?.('pending_cast');
      continue;
    }
    const intent = actor._combatIntent;
    if (intent && String(actor.zoneId) === intent.zoneId
      && String(intent.combatSpaceId || WORLD_COMBAT_SPACE) === getCombatSpaceId(actor) && isAiRecoveryLocked(actor, nowSec)) {
      // No opponents are queried during voluntary AI recovery. That is a
      // temporary decision lock, not evidence that a visible enemy was lost.
      // Keep the contact without refreshing unseen positions, then re-evaluate
      // live opponents/range/clocks at unlock. This boundary dispatches no action.
      // Never round a still-future floating deadline back to this same clock
      // tick: the no-op boundary would otherwise be selected without progress.
      const unlockAtSec = Math.max(roundCombatTime(nowSec + 1e-6), Math.ceil(Number(actor._recentCombatUntil) * 1e6) / 1e6);
      consider({ actorId: idOf(actor), atSec: unlockAtSec, actionType: 'status_boundary' }, actor);
      record?.('recovery_locked');
      continue;
    }
    if (!actor._combatIntent) {
      const care = findAfterBattleHeal(actor, roster, nowSec, settings);
      if (care) consider({ actorId: idOf(actor), targetId: care.targetId, atSec: nowSec,
        choice: care, actionType: 'skill_start', afterBattle: true }, actor);
      else patrol(actor);
      record?.(care ? 'after_battle_heal' : 'no_intent_patrol');
      continue;
    }
    const opponents = getCombatIntentOpponents(actor, roster, nowSec);
    if (intent.focusTargetId) {
      const mark = activeFocusId(actor, nowSec);
      if (!mark || !opponents.some(row => idOf(row) === mark)) setTeamFocus(actor, '', nowSec);
      else if (intent.focusExpiresAtSec == null) setTeamFocus(actor, mark, nowSec);
    }
    if (!opponents.length) {
      const searching = planSpatialApproach(actor, null, nowSec, roster);
      if (searching) consider(searching, actor);
      else { actor._combatIntent = null; patrol(actor); }
      record?.(searching ? 'no_opponents_last_seen' : 'no_opponents_patrol');
      continue;
    }
    const choice = findCharacterSkillChoice(actor, opponents, roster, nowSec, settings);
    if (choice) consider({ actorId: idOf(actor), targetId: choice.targetId, atSec: choice.atSec, choice, actionType: 'skill_start' }, actor);
    const actionDelay = Math.max(statusReleaseDelay(actor, 'action_block'), statusReleaseDelay(actor, 'basic_block'));
    const candidates = opponents.map((target) => ({ target, delay: statusReleaseDelay(target, 'untargetable') }))
      .sort((a, b) => a.delay - b.delay || compareTeamTargets(a.target, b.target, '', intent.targetId));
    const stats = getSpatialStats(actor);
    const reachable = candidates.filter(({ target }) => spatialDistance(actor, target) <= stats.attackRange + 1e-6);
    if (!reachable.length) {
      const evidence = {};
      const approach = chooseSquadApproach(actor, candidates, roster, stats, evidence);
      const assist = !evidence.guardId && planSquadAssist(actor, approach, roster, stats, nowSec, settings, choice?.atSec);
      if (assist) rememberSpatialContact(actor, approach, nowSec, roster);
      const movement = assist || planSpatialApproach(actor, approach, nowSec, roster);
      if (movement && evidence.squadReason && actor._spatialMotion?.reason === 'approach') {
        Object.assign(actor._spatialMotion, evidence);
      }
      if (movement && !assist && settings?.teamCombatEnabled !== false) steerSquadPursuit(actor, approach, roster, stats, nowSec);
      consider(movement, actor);
      record?.('observed_out_of_range', opponents);
      continue;
    }
    const { delay } = reachable[0];
    const atSec = roundCombatTime(Math.max(Number(nowSec) + Math.max(actionDelay, delay), Number(actor._basicAttackReadyAtSec || 0), Number(actor._actionReadyAtSec || 0)));
    const mark = activeFocusId(actor, atSec);
    let target = reachable[0].target;
    if (reachable.length > 1) {
      const available = reachable.filter(row => row.delay === delay).map(row => row.target);
      const held = mark && available.some(row => idOf(row) === mark);
      const preferred = held || settings.teamCombatEnabled === false ? '' : imminentBasicFocus(actor, available, roster, atSec,
        (source, cast) => !getCharacterCastInvalidReason(source, cast, roster, settings))
        || sharedTargetId(actor, available, roster, nowSec, atSec);
      target = chooseBasicFocus(actor, available, mark, intent.targetId, preferred).target;
    }
    rememberSpatialContact(actor, target, nowSec, roster);
    consider({ actorId: idOf(actor), targetId: idOf(target), atSec, actionType: 'basic' }, actor);
    const freeUntil = Math.min(atSec, choice?.atSec ?? Infinity);
    const assist = freeUntil > nowSec && planSquadAssist(actor, target, roster, stats, nowSec, settings, freeUntil);
    if (assist) consider(assist, actor);
    else {
      actor._spatialMotion = null;
      if (atSec > nowSec && (!choice || choice.atSec > atSec)) consider(planSquadSpacing(actor, target, roster, stats, nowSec, settings), actor);
    }
    record?.('basic_in_range', opponents);
  }
  if (patrols.length) alignSpatialPatrols(patrols, roster, nowSec, settings.guardRetreatLanding);
  for (const medic of healing) keepPendingHealInRange(medic, roster, nowSec, settings);
  if (observing) observeCombatParticipation(observeCombatRuntime, { stage: 'actor_schedule', nowSec,
    roster: [...survivorMap.values()], newDeadIds, wildlifeAssistIds, scheduled: next, actorCandidates });
  return next;
}
