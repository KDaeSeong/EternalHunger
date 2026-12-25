import { canBasicAttackByStatus, getDamageBlockReason, getForcedControlEffect, getShieldValue, applyHealingModifier } from '../../../utils/statusLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { shareCombatSpace } from '../../../utils/combatSpaceLogic.js';
import { areSameTeam } from './teamRuntime.js';
import { canObserveActor, isInBasicAttackRange } from './combatSpatialRuntime.js';
import { calculateCombatDamage, getCombatStats } from './combatDamageRuntime.js';
import { levelValue } from './characterSkillDefinitionRuntime.js';
import { activeFocusId, chooseBasicFocus, matchesLocalFight } from './squadFocusRuntime.js';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime.js';

const idOf = actor => String(actor?._id || actor?.id || '');

// One calculation for the preview and the actual release. The HP cap is
// applied by the caller at impact, after any intervening damage or healing.
export function supportUtilityAmounts(actor, target, def, idx) {
  const scale = Number(def?.skillAmpScale ?? def?.firstSkillAmpScale ?? 0);
  const amp = Number.isFinite(scale) && scale > 0 ? Math.max(0, Math.round(Number(getCombatStats(actor).skillAmp || 0) * scale)) : 0;
  const rawHeal = Math.max(0, Math.round(levelValue(def.heal, idx, 0))) + (def.type === 'heal_skill' ? amp : 0);
  const shieldValue = Math.max(0, Math.round(levelValue(def.shield, idx, 0))) + (def.type === 'shield_skill' ? amp : 0);
  return { healAmount: rawHeal > 0 ? applyHealingModifier(target, rawHeal) : 0, shieldValue };
}

// 같은 대상에게 이미 시전한 기술만 예약으로 센다. 취소되거나 사거리를 벗어나면 즉시 다시 판단한다.
export function pendingSupportAid(actor, target, opts) {
  const aid = [];
  if (!opts.validCast) return aid;
  for (const source of opts.visionRoster) {
    const cast = source._pendingCharacterCast;
    if (!cast?.decision?.supportTarget || cast.targetId !== idOf(target) || !(cast.releaseAtSec >= opts.nowSec)
      || idOf(source) === idOf(actor) || source.hp <= 0 || isDimensionRiftDefeated(source)
      || !areSameTeam(source, actor) || !shareCombatSpace(source, actor) || String(source.zoneId) !== String(actor.zoneId)
      || !opts.validCast(source, cast)) continue;
    aid.push({ atSec: cast.releaseAtSec, ...supportUtilityAmounts(source, target, cast.def, cast.level - 1) });
  }
  return aid;
}

function observedHit(source, target, opts) {
  const { nowSec, visionRoster: roster } = opts;
  const cast = source._pendingCharacterCast;
  if (cast) {
    if (cast.def?.type !== 'attack_skill' || cast.targetId !== idOf(target) || !(cast.releaseAtSec >= nowSec)
      || !opts.validCast(source, cast) || getDamageBlockReason(source, target)) return null;
    const estimatedDamage = opts.pendingDamage(source, target, cast);
    return { kind: 'skill', atSec: cast.releaseAtSec, sourceId: idOf(source), estimatedDamage };
  }
  const forced = getForcedControlEffect(source);
  if (!forced && (!matchesLocalFight(source, target) || isAiRecoveryLocked(source, nowSec))) return null;
  if (!canBasicAttackByStatus(source, target) || !isInBasicAttackRange(source, target, roster)) return null;
  const atSec = Math.max(nowSec, Number(source._actionReadyAtSec || 0), Number(source._basicAttackReadyAtSec || 0));
  // A basic is a forecast, not a reserved strike. Only trust the next second
  // of the live encounter, using the same legal target pool as the scheduler.
  if (!(atSec <= nowSec + 1)) return null;
  if (!forced) {
    const candidates = roster.filter(row => matchesLocalFight(source, row) && isInBasicAttackRange(source, row, roster));
    const chosen = chooseBasicFocus(source, candidates, activeFocusId(source, atSec), source._combatIntent.targetId);
    if (chosen?.target !== target) return null;
  }
  const estimatedDamage = calculateCombatDamage(source, target, { critical: false }).damage;
  return { kind: 'basic', atSec, sourceId: idOf(source), estimatedDamage };
}

export function anticipateAllyHit(actor, target, def, idx, hp, opts) {
  if (!opts.validCast || def.type !== 'heal_skill' || def.useCondition !== 'auto' || def.targetPriority !== 'auto'
    || idOf(actor) === idOf(target) || hp.hp >= hp.maxHp || !shareCombatSpace(actor, target)) return null;
  const healAtSec = Math.round((opts.atSec + def.castDelaySec) * 1e6) / 1e6;
  const { healAmount, shieldValue } = supportUtilityAmounts(actor, target, def, idx);
  if (!healAmount) return null;
  let incoming;
  for (const source of opts.visionRoster) {
    if (source === actor || source.hp <= 0 || source._wildlifeKind || isDimensionRiftDefeated(source)
      || String(source.zoneId) !== String(actor.zoneId) || !shareCombatSpace(source, actor)
      || areSameTeam(source, actor)) continue;
    if (!source._pendingCharacterCast && healAtSec >= opts.nowSec + 1) continue;
    if (!canObserveActor(actor, source, opts.visionRoster)) continue;
    const hit = observedHit(source, target, opts);
    if (hit?.estimatedDamage > 0 && (!incoming || hit.atSec < incoming.atSec
      || (hit.atSec === incoming.atSec && hit.estimatedDamage > incoming.estimatedDamage))) incoming = hit;
  }
  // Do not assume favorable ordering on a tie, or spend a heal for a distant
  // hit. Existing threshold-based healing remains available independently.
  if (!incoming || incoming.atSec <= healAtSec || incoming.atSec > healAtSec + 1) return null;
  let projected = hp.hp;
  const shieldBefore = getShieldValue(target);
  let shield = shieldBefore;
  for (const pending of opts.aid ?? pendingSupportAid(actor, target, opts)) if (pending.atSec < incoming.atSec) {
    projected = Math.min(hp.maxHp, projected + pending.healAmount);
    shield += pending.shieldValue;
  }
  const hpAfter = projected - Math.max(0, incoming.estimatedDamage - shield);
  const useful = Math.min(healAmount, hp.maxHp - projected);
  const rescue = hpAfter <= 0 && hpAfter + useful + shieldValue > 0;
  // Use a partial heal early only if it saves the ally or prevents a fall
  // through the regular healing threshold with at least half the heal usable.
  if (!useful || (!rescue && (hp.ratio <= .75 || hpAfter <= 0 || hpAfter > hp.maxHp * .75 || useful * 2 < healAmount))) return null;
  return { rescue, supportThreat: { ...incoming, healAtSec, hpBefore: hp.hp, shieldBefore } };
}
