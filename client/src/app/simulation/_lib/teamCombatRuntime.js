import { simulationRandom } from '../../../utils/simulationRandom.js';
import { canBasicAttackByStatus, canActVoluntarilyByStatus, isTargetableByStatus, getForcedControlEffect, getShieldValue } from '../../../utils/statusLogic';
import { calculateCombatDamage } from './combatDamageRuntime.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import { areSameTeam, getActorTeamId } from './teamRuntime';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime';
import { lockActorActionTime } from './phaseActionTimelineRuntime';
import { isBasicAttackReady } from './combatTimingRuntime.js';
import { canObserveActor, isInBasicAttackRange } from './combatSpatialRuntime.js';
import { shareCombatSpace, getCombatSpaceId } from '../../../utils/combatSpaceLogic.js';
import { observeCombatParticipation } from './combatParticipationObservationRuntime.js';
import { activeFocusId, chooseBasicFocus, matchesLocalFight, setTeamFocus, sharedTargetId } from './squadFocusRuntime.js';

const idOf = (actor) => String(actor?._id || actor?.id || '');

export function canJoinTeamCombat(actor, { nowSec = 0, zoneId = '', newDeadIds = [], scheduledBasicTargetId = '' } = {}) {
  const control = getForcedControlEffect(actor);
  const forcedBasic = control?.mode === 'taunt' && scheduledBasicTargetId
    && String(control.sourceActorId || '') === String(scheduledBasicTargetId);
  return !!idOf(actor) && Number(actor.hp || 0) > 0 && !newDeadIds.includes(idOf(actor))
    && (!zoneId || String(actor.zoneId) === String(zoneId)) && canBasicAttackByStatus(actor)
    && !actor._pendingCharacterCast && (forcedBasic || !isAiRecoveryLocked(actor, nowSec))
    && Number(actor._actionReadyAtSec || 0) <= nowSec && isBasicAttackReady(actor, nowSec);
}

function chooseTeamStrike(actor, targets, mark, preferredId, roster, nowSec) {
  const candidates = targets.filter((target) => Number(target?.hp || 0) > 0 && !areSameTeam(actor, target)
    && String(target.zoneId) === String(actor.zoneId) && canBasicAttackByStatus(actor, target)
    && isTargetableByStatus(target) && isInBasicAttackRange(actor, target, roster));
  const preferred = preferredId || sharedTargetId(actor, candidates, roster, nowSec, nowSec);
  return chooseBasicFocus(actor, candidates, mark, actor._combatIntent?.targetId, preferred);
}

export function pickTeamFocusTarget(actor, targets, preferredId = '', roster = [actor]) {
  return chooseTeamStrike(actor, targets, preferredId, preferredId, roster)?.target || null;
}

export function recordCombatContribution(victim, attacker, damage, phaseIdx, nowSec) {
  if (!victim || !attacker || !shareCombatSpace(victim, attacker) || damage <= 0 || areSameTeam(victim, attacker)) return;
  const id = idOf(attacker);
  // 판정된 대인전 체력 피해만 양측에 기록한다. 사냥과 피해 없는 조우는 제외한다.
  const pvp = !!id && !!idOf(victim) && Number.isFinite(nowSec) && nowSec >= 0 && Number.isFinite(damage)
    && !victim._wildlifeKind && !attacker._wildlifeKind;
  if (pvp) {
    for (const row of [attacker, victim]) {
      if (row._lastPvpHit?.atSec !== nowSec) row._lastPvpHit = { atSec: nowSec };
    }
  }
  const prior = victim._combatContributions || {};
  // Keep only the current/recent life history. Revival clears this ledger.
  const ledger = Object.fromEntries(Object.entries(prior).filter(([, row]) => phaseIdx - row.phaseIdx <= 4));
  ledger[id] = { damage: Number(ledger[id]?.damage || 0) + damage, phaseIdx, atSec: nowSec ?? 0, pvp };
  victim._combatContributions = ledger;
}

// One local round, not a power multiplier on a remote teammate. Every eligible
// member spends its own action; deaths, movement and control effects invalidate
// later turns. Sides alternate, with an unbiased starting side each round.
export function runTeamCombatRound({ actor, target, survivorMap, newDeadIds = [], nowSec = 0,
  resolveStrike, emitRunEvent = () => {}, addLog = () => {}, at = null,
  random = simulationRandom, todaysSurvivors = [], estimatePower = () => 0, onlyActorId = '', observeCombatRuntime } = {}) {
  const zoneId = String(actor?.zoneId || '');
  if (!actor || !target || !shareCombatSpace(actor, target) || !zoneId || zoneId !== String(target.zoneId) || areSameTeam(actor, target)) return { handled: false };
  // Recovering members remain vulnerable; canJoinTeamCombat still gates their own turns.
  const live = [...survivorMap.values()].filter((row) => Number(row?.hp || 0) > 0 && !newDeadIds.includes(idOf(row))
    && shareCombatSpace(actor, row) && String(row.zoneId) === zoneId);
  const sides = [actor, target].map((leader) => live.filter((row) => areSameTeam(leader, row)));
  const observeGate = reason => {
    if (typeof observeCombatRuntime !== 'function') return;
    observeCombatParticipation(observeCombatRuntime, { stage: 'encounter_gate', nowSec,
      roster: [...survivorMap.values()], newDeadIds, actor, target, onlyActorId, sides,
      encounterGate: { source: 'team', reason, actionType: onlyActorId ? 'basic' : 'exchange',
        scheduledActorId: idOf(actor), scheduledTargetId: idOf(target),
        teamCombatEnabled: true, sideSizes: sides.map(side => side.length) } });
  };
  if (sides.every((side) => side.length <= 1)) {
    observeGate('solo_pair_fallback');
    return { handled: false };
  }
  const canTakeTurn = (row) => canJoinTeamCombat(row, { nowSec, zoneId, newDeadIds,
    scheduledBasicTargetId: onlyActorId && idOf(row) === onlyActorId ? idOf(target) : '' });
  const eligible = sides.map((side) => side.filter((row) => (!onlyActorId || idOf(row) === onlyActorId) && canTakeTurn(row))
    .sort((a, b) => Number(estimatePower(b)) - Number(estimatePower(a)) || idOf(a).localeCompare(idOf(b))));
  const participants = eligible.flat();
  observeGate('team_queue_reached');
  if (typeof observeCombatRuntime === 'function') observeCombatParticipation(observeCombatRuntime, {
    stage: 'team_queue', nowSec, roster: [...survivorMap.values()], newDeadIds, actor, target, onlyActorId, sides, participants });
  if (!participants.length) return { handled: true, participants: [], strikes: [] };
  const committed = new Set(participants.map(idOf));
  for (let i = todaysSurvivors.length - 1; i >= 0; i--) if (committed.has(idOf(todaysSurvivors[i]))) todaysSurvivors.splice(i, 1);
  const first = random() < 0.5 ? 0 : 1;
  const queue = [];
  for (let n = 0; n < Math.max(...eligible.map((side) => side.length)); n++) {
    for (const side of [first, 1 - first]) if (eligible[side][n]) queue.push({ side, id: idOf(eligible[side][n]) });
  }
  const focus = sides.map((side, index) => {
    const member = side.find(row => {
      const mark = survivorMap.get(activeFocusId(row, nowSec));
      return mark && sides[1 - index].includes(mark) && matchesLocalFight(row, mark) && isTargetableByStatus(mark);
    });
    return member?._combatIntent.focusTargetId || '';
  });
  const strikes = [];
  const encounterId = `${nowSec}:${zoneId}:${getCombatSpaceId(actor)}:${[getActorTeamId(actor), getActorTeamId(target)].sort().join(':')}`;
  const observeResolution = (strikerId, victimId, outcome, hpBefore = null, hpAfter = null, hpDamage = null) => {
    if (typeof observeCombatRuntime !== 'function') return;
    observeCombatParticipation(observeCombatRuntime, { stage: 'team_execution', nowSec,
      roster: [...survivorMap.values()], newDeadIds, actor, target, onlyActorId, sides, participants,
      resolution: { actorId: strikerId, targetId: victimId, encounterId, outcome, hpBefore, hpAfter, hpDamage } });
  };
  emitRunEvent('team_engagement', { encounterId, zoneId, combatSpaceId: getCombatSpaceId(actor), teams: sides.map((side) => side.map(idOf)),
    participants: participants.map(idOf), atSec: nowSec }, at);
  addLog(`🤝 팀 교전: ${actor.teamName || actor.name} ${sides[0].length}명 ↔ ${target.teamName || target.name} ${sides[1].length}명`, 'combat-detail');
  for (const turn of queue) {
    const striker = survivorMap.get(turn.id);
    // Earlier hits can kill, move or control a queued participant.
    if (!striker || !shareCombatSpace(actor, striker) || Number(striker.hp || 0) <= 0 || newDeadIds.includes(turn.id) || String(striker.zoneId) !== zoneId
      || !canTakeTurn(striker)) {
      observeResolution(turn.id, '', 'invalidated_before_strike');
      continue;
    }
    const opponents = sides[1 - turn.side].map((row) => survivorMap.get(idOf(row))).filter((row) => row
      && !newDeadIds.includes(idOf(row)));
    const roster = [...survivorMap.values()];
    const forced = !!getForcedControlEffect(striker);
    const preferred = onlyActorId ? idOf(target) : focus[turn.side];
    const previous = !forced && focus[turn.side] && opponents.find(row => idOf(row) === focus[turn.side]);
    const mark = previous && Number(previous.hp) > 0 && String(previous.zoneId) === zoneId
      && isTargetableByStatus(previous) && canObserveActor(striker, previous, roster) ? idOf(previous) : '';
    const selection = chooseTeamStrike(striker, opponents, mark, preferred, roster, nowSec);
    const victim = selection?.target;
    if (!victim) {
      observeResolution(turn.id, '', 'no_valid_target');
      continue;
    }
    const heldFocus = selection.focusReason === 'focus_fire';
    const beforeHp = Number(victim.hp);
    const result = resolveStrike(striker, victim);
    if (result?.performed === false) {
      observeResolution(turn.id, idOf(victim), 'not_performed');
      continue;
    }
    const after = survivorMap.get(idOf(victim)) || victim;
    const netHpDamage = Math.max(0, beforeHp - Number(after.hp));
    // Level growth and pursuit can change HP after the directional hit.
    // Only that hit's committed damage belongs to this team engagement.
    const committedDamage = Number.isFinite(result?.damageDealt) && result.damageDealt >= 0
      ? result.damageDealt : netHpDamage;
    // Publish only committed strikes. A personal fallback must not pull other
    // members off a live mark still in their range.
    // Legacy resolvers only acknowledge a performed strike. An explicit zero
    // from the combat damage resolver is a blocked hit, not a renewed mark.
    if (!forced && result?.damageDealt !== 0) {
      const oldMark = survivorMap.get(focus[turn.side]);
      const keep = !selection.focusReason && oldMark && !newDeadIds.includes(idOf(oldMark))
        && sides[turn.side].some(row => {
          const member = survivorMap.get(idOf(row));
          return matchesLocalFight(member, oldMark) && !newDeadIds.includes(idOf(member))
            && isInBasicAttackRange(member, oldMark, roster);
        });
      if (!keep) {
        const active = Number(after.hp) > 0 && !newDeadIds.includes(idOf(after))
          && String(after.zoneId) === zoneId && shareCombatSpace(striker, after) && isTargetableByStatus(after);
        focus[turn.side] = active ? idOf(after) : '';
        for (const row of sides[turn.side]) {
          const member = survivorMap.get(idOf(row));
          if (matchesLocalFight(member, after) && !newDeadIds.includes(idOf(member))) {
            setTeamFocus(member, focus[turn.side], nowSec);
          } else if (member?._combatIntent?.focusTargetId === idOf(after) || (mark && member?._combatIntent?.focusTargetId === mark)) {
            setTeamFocus(member, '', nowSec);
          }
        }
      }
    }
    const hit = { who: turn.id, targetId: idOf(victim), teamId: getActorTeamId(striker), encounterId,
      ...(mark && { focusReason: selection.focusReason || 'range_fallback', previousFocusId: mark }),
      damage: committedDamage, reason: forced ? 'taunted_target' : heldFocus ? 'focus_fire' : 'vulnerable_target', zoneId };
    strikes.push(hit);
    emitRunEvent('team_strike', hit, at);
    observeResolution(turn.id, idOf(victim), netHpDamage > 0 ? 'hp_hit' : 'performed_no_hp', beforeHp, Number(after.hp), netHpDamage);
  }
  return { handled: true, participants: participants.map(idOf), strikes, encounterId };
}

export function commitRetreatCover(flee, chaser, roster, { nowSec = 0, newDeadIds = [], estimatePower = () => 1, roundSec = 8 } = {}) {
  if (!shareCombatSpace(flee, chaser)) return { helpers: [], bonus: 0 };
  const byId = new Map(roster.map((actor) => [idOf(actor), actor]));
  const helpers = [...byId.values()].filter((actor) => idOf(actor) !== idOf(flee) && shareCombatSpace(actor, flee) && areSameTeam(actor, flee)
    && canActVoluntarilyByStatus(actor)
    && canJoinTeamCombat(actor, { nowSec, zoneId: flee.zoneId, newDeadIds })
    && isInBasicAttackRange(actor, chaser, roster)
    && Number(actor.hp) / Math.max(1, Number(actor.maxHp || 100)) >= 0.4)
    .sort((a, b) => estimatePower(b) - estimatePower(a) || idOf(a).localeCompare(idOf(b))).slice(0, 2);
  if (!helpers.length) return { helpers: [], bonus: 0 };
  // Do not volunteer the last available survival escort for a full round
  // when an already targeted, visible basic strike can kill them now.
  if (helpers.length === 1 && squadStrategy(helpers[0]) === 'avoid') {
    const last = helpers[0];
    const local = [...byId.values()].filter(row => row.zoneId === last.zoneId && shareCombatSpace(last, row)
      && canJoinTeamCombat(row, { nowSec, newDeadIds }) && canActVoluntarilyByStatus(row));
    const supported = local.some(row => idOf(row) !== idOf(last) && idOf(row) !== idOf(flee) && areSameTeam(row, last));
    if (!supported && local.some(enemy => enemy._combatIntent?.targetId === idOf(last)
      && matchesLocalFight(enemy, last) && canObserveActor(last, enemy)
      && isInBasicAttackRange(enemy, last, roster)
      && calculateCombatDamage(enemy, last, { critical: false }).damage >= last.hp + getShieldValue(last))) {
      return { helpers: [], bonus: 0 };
    }
  }
  const coverPower = helpers.reduce((sum, actor) => sum + Math.max(0, estimatePower(actor)), 0);
  const bonus = Math.min(0.24, 0.12 * coverPower / Math.max(1, estimatePower(chaser)));
  if (bonus <= 0) return { helpers: [], bonus: 0 };
  lockActorActionTime(helpers, nowSec, roundSec);
  return { helpers: helpers.map(idOf), bonus };
}
