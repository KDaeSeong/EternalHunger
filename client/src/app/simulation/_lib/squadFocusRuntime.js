import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { canBasicAttackByStatus, getDamageBlockReason, getForcedControlEffect, getShieldValue, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { areSameTeam, getActorTeamId } from './teamRuntime.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import { calculateCombatDamage } from './combatDamageRuntime.js';
import { canObserveActor, isInBasicAttackRange } from './combatSpatialRuntime.js';

const idOf = row => String(row?._id || row?.id || '');
export const FOCUS_DURATION_SEC = 3;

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

// 아직 피해가 확정되지 않은 동료의 공격은 같은 시점의 자동 기술 선택에만 참고한다.
// 예약 취소, 면역, 사망 예상이면 따르지 않고, 실제 표식과 만료 시간도 쓰지 않는다.
export function pendingSkillFocus(attacker, scored, def, context) {
  if (!context?.pending?.length) return '';
  const impact = Math.round((context.atSec + def.castDelaySec) * 1e6) / 1e6;
  let first;
  for (const ally of context.pending) {
    const cast = ally._pendingCharacterCast;
    if (cast.releaseAtSec > impact || !(cast.decision?.expectedDamage > 0)) continue;
    const target = scored.find(row => idOf(row.target) === cast.targetId)?.target;
    if (!matchesLocalFight(attacker, target) || !matchesLocalFight(ally, target)
      || getDamageBlockReason(ally, target) || cast.decision.expectedDamage >= Number(target.hp) + getShieldValue(target)) continue;
    if (!first || cast.releaseAtSec < first.releaseAtSec
      || (cast.releaseAtSec === first.releaseAtSec && cast.targetId < first.targetId)) first = cast;
  }
  return first?.targetId || '';
}

// Targets have already passed the caller's range, sight, team and status gates.
// The preview is a non-critical basic, with no random draw or damage application.
export function chooseBasicFocus(actor, targets, mark = '', current = '', preferred = '') {
  if (!targets.length) return null;
  const marked = mark && targets.find(row => idOf(row) === mark);
  if (!marked) {
    return { target: targets.slice().sort((a, b) => compareTeamTargets(a, b, preferred, current))[0] };
  }
  if (targets.length > 1) {
    const blocked = row => getDamageBlockReason(actor, row, { type: 'basic' });
    const finish = row => calculateCombatDamage(actor, row, { critical: false }).damage >= Number(row.hp) + getShieldValue(row);
    const protectedMark = !!blocked(marked);
    const alternatives = targets.filter(row => row !== marked && !blocked(row))
      .sort((a, b) => compareTeamTargets(a, b, '', current));
    if (protectedMark && alternatives.length) {
      return { target: alternatives[0], focusReason: 'protected_switch', previousFocusId: mark };
    }
    const finisher = alternatives.find(finish);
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
  if (support) return supportTarget(support);
  const style = squadStrategy(actor);
  if (style !== 'attack' && style !== 'ambush') return pool;
  const scores = pool.map(target => style === 'attack'
    ? -Number(target.hp) / Math.max(1, Number(target.maxHp || 100))
    : pool.filter(other => areSameTeam(other, target)).length);
  const best = Math.max(...scores);
  return pool.filter((_, i) => scores[i] === best);
}
