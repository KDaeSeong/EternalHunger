import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { canBasicAttackByStatus, getDamageBlockReason, getForcedControlEffect, getShieldValue, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { areSameTeam, getActorTeamId } from './teamRuntime.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime.js';
import { calculateCombatDamage } from './combatDamageRuntime.js';
import { canObserveActor, isInBasicAttackRange, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';

const idOf = row => String(row?._id || row?.id || '');
export const FOCUS_DURATION_SEC = 3;
// 동료가 이미 비용을 낸 공격이 두 번의 이동 판단 안에 적중할 때만 선행 공격을 맞춘다.
const PENDING_HIT_WINDOW_SEC = 2 * SPATIAL_STEP_SEC;

export function activeFocusId(member, nowSec) {
  const intent = member?._combatIntent;
  return intent?.focusTargetId && (intent.focusExpiresAtSec == null || nowSec < intent.focusExpiresAtSec)
    ? String(intent.focusTargetId) : '';
}

export function setTeamFocus(member, targetId, nowSec) {
  member._combatIntent.focusTargetId = targetId;
  member._combatIntent.focusExpiresAtSec = targetId ? nowSec + FOCUS_DURATION_SEC : 0;
}

export function compareTeamTargets(a, b, mark = '', current = '') {
  const aId = String(a._id || a.id || '');
  const bId = String(b._id || b.id || '');
  return Number(bId === mark) - Number(aId === mark)
    || Number(a.hp) / Math.max(1, Number(a.maxHp || 100)) - Number(b.hp) / Math.max(1, Number(b.maxHp || 100))
    || Number(a.hp) - Number(b.hp) || Number(bId === current) - Number(aId === current) || aId.localeCompare(bId);
}

export function matchesLocalFight(member, target) {
  const intent = member?._combatIntent;
  return !!intent && Number(member.hp) > 0 && Number(target?.hp) > 0
    && !isDimensionRiftDefeated(member) && !isDimensionRiftDefeated(target)
    && String(member.zoneId) === intent.zoneId && String(target.zoneId) === intent.zoneId
    && String(intent.combatSpaceId || WORLD_COMBAT_SPACE) === getCombatSpaceId(member)
    && shareCombatSpace(member, target) && !areSameTeam(member, target)
    && getActorTeamId(target) === intent.enemyTeamId;
}

// 표식이 없거나 개인 사거리 밖에 있을 때 후보 중 누가 다음 이동 판단 전까지 협공을 받을 수 있는지 비교한다.
// 이미 합법적인 공격 후보만 받아 같은 적 팀 안에서 고른다. 동료의 행동이나 표식을 예약하지 않는다.
export function sharedTargetId(actor, targets, roster, nowSec, atSec, discovery = false) {
  if (targets.length < 2 || atSec > nowSec + SPATIAL_STEP_SEC || !Number.isFinite(nowSec)
    || getForcedControlEffect(actor) || isAiRecoveryLocked(actor, nowSec)) return '';
  const first = targets[0];
  if (!targets.every(row => areSameTeam(first, row)) || (!discovery && !matchesLocalFight(actor, first))) return '';
  const deadline = nowSec + SPATIAL_STEP_SEC;
  const allies = roster.filter(member => idOf(member) !== idOf(actor) && areSameTeam(actor, member)
    && member.hp > 0 && !member._wildlifeHunt && !member._pendingCharacterCast && !isDimensionRiftDefeated(member)
    && shareCombatSpace(actor, member) && String(actor.zoneId) === String(member.zoneId)
    && (discovery && !member._combatIntent || matchesLocalFight(member, first))
    && !isAiRecoveryLocked(member, nowSec) && !getForcedControlEffect(member) && canBasicAttackByStatus(member)
    && Math.max(Number(member._actionReadyAtSec || 0), Number(member._basicAttackReadyAtSec || 0)) <= deadline);
  if (!allies.length) return '';
  let most = 0, least = Infinity, best;
  for (const target of targets) {
    let count = 0;
    for (const member of allies) {
      if (!isInBasicAttackRange(member, target, roster) || getDamageBlockReason(member, target, { type: 'basic' })) continue;
      const held = activeFocusId(member, nowSec);
      if (held && held !== idOf(target)) {
        const other = roster.find(row => idOf(row) === held);
        if (matchesLocalFight(member, other) && isInBasicAttackRange(member, other, roster)
          && !getDamageBlockReason(member, other, { type: 'basic' })) continue;
      }
      if (calculateCombatDamage(member, target, { critical: false }).damage > 0) count++;
    }
    least = Math.min(least, count);
    if (count > most || (count === most && best && compareTeamTargets(target, best) < 0)) {
      most = count;
      best = target;
    }
  }
  return most > least ? idOf(best) : '';
}

// 주 대상에게 실제 피해가 들어간 공격 기술만 공유한다. 다른 교전이나 광역 피해로 표식을 덮지 않는다.
export function shareSkillFocus(actor, target, cast, survivorMap, newDeadIds, nowSec) {
  if (!actor || !target || cast?.def?.type !== 'attack_skill' || cast.decision?.supportTarget || getForcedControlEffect(actor)
    || !matchesLocalFight(actor, target) || !isTargetableByStatus(target) || newDeadIds.includes(idOf(target))) return;
  const roster = [...survivorMap.values()].filter(row => !newDeadIds.includes(idOf(row)));
  const members = roster.filter(row => !row._wildlifeHunt && areSameTeam(actor, row) && matchesLocalFight(row, target));
  if (members.length < 2 || !canObserveActor(actor, target, roster)) return;
  const nextId = idOf(target);
  // 시전 중에 동료가 새 표식을 세웠거나 한 명만 사거리 밖 대안을 친 경우에는 기존 표식을 보존한다.
  for (const member of members) {
    const held = activeFocusId(member, nowSec);
    if (!held || held === nextId) continue;
    if (held === cast.decision?.previousFocusId && ['protected_switch', 'finish_switch'].includes(cast.decision.focusReason)) continue;
    const prior = survivorMap.get(held);
    if (matchesLocalFight(member, prior) && members.some(row => isInBasicAttackRange(row, prior, roster)
      && !getDamageBlockReason(row, prior, { type: 'basic' }))) return;
  }
  for (const member of members) setTeamFocus(member, nextId, nowSec);
}

function sharesLiveAttack(actor, ally, target) {
  const cast = ally._pendingCharacterCast;
  return cast?.def?.type === 'attack_skill' && cast.decision?.expectedDamage > 0 && !ally._wildlifeHunt
    && areSameTeam(actor, ally) && matchesLocalFight(actor, target) && matchesLocalFight(ally, target)
    && !getDamageBlockReason(ally, target, { type: cast.def.damageType || 'skill' });
}

// 평타가 먼저 나갈 때 이미 시전 중인 동료의 공격을 참고한다. 실제 표식은 적중 후에만 쓴다.
export function imminentBasicFocus(actor, targets, roster, atSec, validCast) {
  let first;
  for (const ally of roster) {
    const cast = ally._pendingCharacterCast;
    if (cast?.def?.type !== 'attack_skill' || !(cast.releaseAtSec > atSec && cast.releaseAtSec <= atSec + PENDING_HIT_WINDOW_SEC)
      || !areSameTeam(actor, ally) || !validCast(ally, cast)) continue;
    const target = targets.find(row => idOf(row) === cast.targetId);
    if (!sharesLiveAttack(actor, ally, target) || cast.decision.expectedDamage >= Number(target.hp) + getShieldValue(target)) continue;
    if (!first || cast.releaseAtSec < first.releaseAtSec
      || (cast.releaseAtSec === first.releaseAtSec && cast.targetId < first.targetId)) first = cast;
  }
  return first?.targetId || '';
}

// 예약 취소, 면역, 사망 예상이면 따르지 않고, 실제 표식과 만료 시간도 쓰지 않는다.
export function pendingSkillFocus(attacker, scored, def, context) {
  if (!context?.pending?.length) return '';
  const impact = Math.round((context.atSec + def.castDelaySec) * 1e6) / 1e6;
  let first;
  for (const ally of context.pending) {
    const cast = ally._pendingCharacterCast;
    if (cast.releaseAtSec > impact + PENDING_HIT_WINDOW_SEC || !(cast.decision?.expectedDamage > 0)) continue;
    const target = scored.find(row => idOf(row.target) === cast.targetId)?.target;
    if (!sharesLiveAttack(attacker, ally, target) || cast.decision.expectedDamage >= Number(target.hp) + getShieldValue(target)) continue;
    if (!first || cast.releaseAtSec < first.releaseAtSec
      || (cast.releaseAtSec === first.releaseAtSec && cast.targetId < first.targetId)) first = cast;
  }
  return first?.targetId || '';
}

// 동시 발동은 순서를 단정할 수 없다. 더 일찍 도착하는 주 대상 피해만
// 시간순으로 합산한다. 현재 체력 비례 기술에는 앞 타격 뒤의 예상 체력을 쓴다.
export function earlierSkillDamage(actor, target, opts, impact) {
  if (!opts.pendingDamage || !opts.squadControl?.pending?.length) return 0;
  const pending = opts.squadControl.pending.filter(ally => {
    const cast = ally._pendingCharacterCast;
    return cast.targetId === idOf(target) && cast.releaseAtSec < impact && sharesLiveAttack(actor, ally, target);
  }).sort((a, b) => a._pendingCharacterCast.releaseAtSec - b._pendingCharacterCast.releaseAtSec
    || idOf(a).localeCompare(idOf(b)));
  const hp = Number(target.hp), shield = getShieldValue(target);
  let total = 0;
  for (const ally of pending) {
    const remaining = hp - Math.max(0, total - shield);
    if (remaining <= 0) break;
    total += opts.pendingDamage(ally, remaining === hp ? target : { ...target, hp: remaining }, ally._pendingCharacterCast);
  }
  return total;
}

// 먼저 발동하는 동료의 직접 공격이 이미 처치할 것으로 보이고 다른 확실한 마무리도 있을 때만 분담한다.
// 대안이 없거나 동시 발동, 광역·제어 연계 손실, 명시된 우선순위가 있으면 원래 선택을 유지한다.
export function shareFinishingBlows(actor, best, scored, def, opts, minDamage, minSplash) {
  if (!best.killable || scored.length < 2 || !opts.squadControl?.pending?.length || !opts.pendingDamage
    || def.type !== 'attack_skill' || def.targetPriority !== 'auto' || def.useCondition !== 'auto') return best;
  const impact = Math.round((opts.atSec + def.castDelaySec) * 1e6) / 1e6;
  const covered = target => earlierSkillDamage(actor, target, opts, impact) >= Number(target.hp) + getShieldValue(target);
  if (!covered(best.target)) return best;
  const other = scored.find(row => row.killable && row.target !== best.target && row.expectedDamage >= minDamage
    && row.clusterCount >= Math.max(best.clusterCount, minSplash) && (!best.followUp || row.followUp)
    && matchesLocalFight(actor, row.target) && !covered(row.target));
  if (!other) return best;
  const mark = activeFocusId(actor, opts.atSec);
  if (!mark) return other;
  return { ...other, focusReason: mark === idOf(other.target) ? 'focus_fire' : 'finish_switch', previousFocusId: mark };
}

// Targets have already passed the caller's range, sight, team and status gates.
// The preview is a non-critical basic, with no random draw or damage application.
export function chooseBasicFocus(actor, targets, mark = '', current = '', preferred = '') {
  if (!targets.length) return null;
  const marked = mark && targets.find(row => idOf(row) === mark);
  const blocked = row => getDamageBlockReason(actor, row, { type: 'basic' });
  const finish = row => calculateCombatDamage(actor, row, { critical: false }).damage >= Number(row.hp) + getShieldValue(row);
  if (!marked) {
    if (targets.length === 1) return { target: targets[0] };
    const ordered = targets.slice().sort((a, b) => compareTeamTargets(a, b, preferred, current));
    const open = ordered.filter(row => !blocked(row));
    return { target: open.find(finish) || open[0] || ordered[0] };
  }
  if (targets.length > 1) {
    const protectedMark = !!blocked(marked);
    const alternatives = targets.filter(row => row !== marked && !blocked(row))
      .sort((a, b) => compareTeamTargets(a, b, '', current));
    const finisher = alternatives.find(finish);
    if (protectedMark && alternatives.length) {
      return { target: finisher || alternatives[0], focusReason: 'protected_switch', previousFocusId: mark };
    }
    if (finisher && !finish(marked)) return { target: finisher, focusReason: 'finish_switch', previousFocusId: mark };
  }
  return { target: marked, focusReason: 'focus_fire', previousFocusId: mark };
}

// Only consult the caller's visible candidates. A teammate's remembered target
// can never reveal an opponent or grant permission to attack through terrain.
export function squadTargetPool(actor, candidates, survivorMap, nowSec = 0) {
  const visible = new Map();
  for (const candidate of candidates) {
    const row = survivorMap.get(candidate._id);
    if (Number(row?.hp) > 0 && String(row.zoneId) === String(actor.zoneId)
      && !areSameTeam(actor, row) && shareCombatSpace(actor, row)
      && !isDimensionRiftDefeated(row) && isTargetableByStatus(row)) visible.set(String(row._id), row);
  }
  if (visible.size < 2) return [...visible.values()];
  const pool = [...visible.values()];
  const supportTarget = target => {
    const roster = [...survivorMap.values()];
    const reachable = pool.filter(row => canBasicAttackByStatus(actor, row) && isInBasicAttackRange(actor, row, roster));
    const sameFight = reachable.filter(row => areSameTeam(row, target));
    if (sameFight.length) return [chooseBasicFocus(actor, sameFight, idOf(target)).target];
    return reachable.length ? reachable : [target];
  };
  const held = visible.get(activeFocusId(actor, nowSec));
  if (matchesLocalFight(actor, held)) return supportTarget(held);
  let support = null;
  for (const member of survivorMap.values()) {
    const intent = member._combatIntent;
    if (!intent || member._id === actor._id || !areSameTeam(actor, member)) continue;
    const mark = visible.get(activeFocusId(member, nowSec));
    if (matchesLocalFight(member, mark)) return supportTarget(mark);
    if (intent.focusTargetId && intent.focusTargetId === intent.targetId && !mark) continue;
    const contact = visible.get(String(intent.targetId || ''));
    if (!support && matchesLocalFight(member, contact)) support = contact;
  }
  if (pool.every(row => areSameTeam(pool[0], row)) && canBasicAttackByStatus(actor)
    && !pool.some(row => Number(row._immediateDanger || 0) > 0)) {
    const roster = [...survivorMap.values()];
    const reachable = pool.filter(row => isInBasicAttackRange(actor, row, roster)
      && !getDamageBlockReason(actor, row, { type: 'basic' }));
    const preferred = sharedTargetId(actor, reachable, roster, nowSec,
      Math.max(nowSec, Number(actor._actionReadyAtSec || 0), Number(actor._basicAttackReadyAtSec || 0)), true);
    if (preferred) return [chooseBasicFocus(actor, reachable, '', '', preferred).target];
  }
  if (support) return supportTarget(support);
  const style = squadStrategy(actor);
  if (style !== 'attack' && style !== 'ambush') return pool;
  const scores = pool.map(target => style === 'attack'
    ? -Number(target.hp) / Math.max(1, Number(target.maxHp || 100))
    : pool.filter(other => areSameTeam(other, target)).length);
  const best = Math.max(...scores);
  return pool.filter((_, i) => scores[i] === best);
}
