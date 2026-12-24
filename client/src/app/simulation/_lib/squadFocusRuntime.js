import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { canBasicAttackByStatus, getDamageBlockReason, getShieldValue, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { areSameTeam, getActorTeamId } from './teamRuntime.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import { calculateCombatDamage } from './combatDamageRuntime.js';
import { isInBasicAttackRange } from './combatSpatialRuntime.js';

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
