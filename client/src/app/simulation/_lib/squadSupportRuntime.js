import { canBasicAttackByStatus, getDamageBlockReason, getForcedControlEffect, getShieldValue, applyHealingModifier,
  EFFECT_SHIELD, EFFECT_STUN, getActiveStatusEffects, getStatusDurationAdjustment, hasEffectImmunity, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { shareCombatSpace } from '../../../utils/combatSpaceLogic.js';
import { areSameTeam } from './teamRuntime.js';
import { canObserveActor, isInBasicAttackRange } from './combatSpatialRuntime.js';
import { calculateCombatDamage, getCombatStats } from './combatDamageRuntime.js';
import { levelValue } from './characterSkillDefinitionRuntime.js';
import { activeFocusId, chooseBasicFocus, imminentBasicFocus, matchesLocalFight, sharedTargetId } from './squadFocusRuntime.js';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime.js';
import { alliedControlAtImpact, getCharacterStatusSkillValue } from './characterStatusSkillRuntime.js';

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

function expectedSupport(actor, target, def, idx) {
  const result = supportUtilityAmounts(actor, target, def, idx);
  if (result.shieldValue && hasEffectImmunity(target, EFFECT_SHIELD, { random: () => 1 }).immune) result.shieldValue = 0;
  return result;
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
    aid.push({ atSec: cast.releaseAtSec, duration: cast.def.durationSec || 2,
      ...expectedSupport(source, target, cast.def, cast.level - 1) });
  }
  return aid;
}

function observedHit(observer, source, target, opts) {
  const { nowSec, visionRoster: roster } = opts;
  if (source._wildlifeHunt) return null;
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
    const mark = activeFocusId(source, atSec);
    const held = mark && candidates.some(row => idOf(row) === mark);
    // 구조자가 보지 못한 적의 대기 상태나 준비 중인 공격을 추측에 사용하지 않는다.
    const preferred = held || candidates.length < 2 || opts.settings?.teamCombatEnabled === false ? ''
      : imminentBasicFocus(source, candidates, roster, atSec,
        (ally, allyCast) => canObserveActor(observer, ally, roster) && opts.validCast(ally, allyCast))
        || sharedTargetId(source, candidates, roster.filter(row => areSameTeam(observer, row)
          || canObserveActor(observer, row, roster)), nowSec, atSec);
    const chosen = chooseBasicFocus(source, candidates, mark, source._combatIntent.targetId, preferred);
    if (chosen?.target !== target) return null;
  }
  const estimatedDamage = calculateCombatDamage(source, target, { critical: false }).damage;
  return { kind: 'basic', atSec, sourceId: idOf(source), estimatedDamage };
}

// 같은 공격을 두 번 세지 않고, 현재 보이는 적마다 가장 가까운 한 번만 시간 순으로 평가한다.
function incomingHits(actor, target, atSec, opts) {
  const hits = [];
  for (const source of opts.visionRoster) {
    if (source === actor || source.hp <= 0 || source._wildlifeKind || isDimensionRiftDefeated(source)
      || String(source.zoneId) !== String(actor.zoneId) || !shareCombatSpace(source, actor)
      || areSameTeam(source, actor)) continue;
    // 긴 시전도 직전 1초 안에 예고된 평타보다 늦을 수 있다. 예측 범위는
    // observedHit가 적의 실제 공격 가능 시각을 기준으로 제한한다.
    if (!source._pendingCharacterCast && opts.atSec > opts.nowSec) continue;
    if (!canObserveActor(actor, source, opts.visionRoster)) continue;
    const hit = observedHit(actor, source, target, opts);
    if (hit?.estimatedDamage > 0 && hit.atSec <= atSec + 1) hits.push(hit);
  }
  return hits.sort((a, b) => a.atSec - b.atSec || b.estimatedDamage - a.estimatedDamage || a.sourceId.localeCompare(b.sourceId));
}

// 실제 보호막과 같이 수치는 갱신하고 남은 시간은 더 긴 쪽을 쓴다. 동시 발동은 구조로 확정하지 않는다.
function predictDamage(target, hp, hits, aid, nowSec, until = Infinity) {
  let remaining = hp.hp;
  let shield = getShieldValue(target);
  const active = shield && getActiveStatusEffects(target).find(row => row.name === EFFECT_SHIELD);
  let expires = shield ? nowSec + (active?.remainingDuration ?? Infinity) : 0;
  const events = aid.length ? [...hits, ...aid].sort((a, b) => a.atSec - b.atSec
    || Number(!!b.estimatedDamage) - Number(!!a.estimatedDamage)) : hits;
  let first;
  for (const entry of events) {
    if (entry.atSec > until) break;
    if (expires <= entry.atSec) shield = 0;
    if (!entry.estimatedDamage) {
      remaining = Math.min(hp.maxHp, remaining + entry.healAmount);
      if (entry.shieldValue > 0) {
        shield = entry.shieldValue;
        expires = Math.max(expires, entry.atSec + entry.duration);
      }
      continue;
    }
    const before = remaining;
    const absorb = Math.min(shield, entry.estimatedDamage);
    shield -= absorb;
    if (!shield) expires = 0;
    remaining -= entry.estimatedDamage - absorb;
    first ??= { before, after: remaining };
    if (remaining <= 0) return { fatal: entry, first };
  }
  return { fatal: null, first, shield: expires > until ? shield : 0, expires };
}

export function anticipateAllyHit(actor, target, def, idx, hp, opts) {
  const heal = def.type === 'heal_skill';
  const self = idOf(actor) === idOf(target);
  if (!opts.validCast || (!heal && def.type !== 'shield_skill') || def.useCondition !== 'auto' || def.targetPriority !== 'auto'
    || (self && (!heal || def.supportTargetScope !== 'team' || opts.settings?.teamCombatEnabled === false
      || !opts.visionRoster.some(row => idOf(row) !== idOf(actor) && row.hp > 0 && !isDimensionRiftDefeated(row)
        && row.zoneId === actor.zoneId && shareCombatSpace(actor, row) && areSameTeam(actor, row))))
    || (heal && hp.hp >= hp.maxHp) || !shareCombatSpace(actor, target)) return null;
  const atSec = Math.round((opts.atSec + def.castDelaySec) * 1e6) / 1e6;
  const { healAmount, shieldValue } = expectedSupport(actor, target, def, idx);
  const shieldOnly = !heal && !healAmount && !def.statusEffects?.length && !def.resourceGain;
  if (shieldOnly && !shieldValue) return { skipShield: true };
  if (heal ? !healAmount : !shieldValue) return null;
  const hits = incomingHits(actor, target, atSec, opts);
  const aid = opts.aid ?? pendingSupportAid(actor, target, opts);
  // 기존 보호막을 더 작은 수치로 덮어 아군을 오히려 위험에 빠뜨리지 않는다.
  if (shieldOnly && (getShieldValue(target) || aid.some(entry => entry.shieldValue))) {
    const prior = predictDamage(target, hp, hits, aid, opts.nowSec, atSec);
    if (prior.shield > shieldValue || (prior.shield === shieldValue && prior.expires >= atSec + (def.durationSec || 2))) {
      return { skipShield: true };
    }
  }
  if (!hits.length) return null;
  const { fatal, first } = predictDamage(target, hp, hits, aid, opts.nowSec);
  // 치유가 도착하기 전에 쓰러질 동료는 다른 유효한 부상자가 있을 때만 후순위로 보낸다.
  // 동시 발동이나 단독 후보인 경우에는 원래의 시전 기회를 보존한다.
  if ((heal || shieldOnly) && !self && fatal && fatal.atSec < atSec && opts.atSec === opts.nowSec
    && opts.settings?.teamCombatEnabled !== false) return { lateAid: true };
  if (!hits.some(hit => hit.atSec > atSec)) return null;
  if (fatal) {
    const withSupport = [...aid, { atSec, healAmount, shieldValue, duration: def.durationSec || 2 }];
    if (fatal.atSec <= atSec || predictDamage(target, hp, hits, withSupport, opts.nowSec).fatal) return null;
  } else {
    const useful = Math.min(healAmount, hp.maxHp - first.before);
    if (self || !heal || hits[0].atSec <= atSec || hp.ratio <= .75 || first.after > hp.maxHp * .75 || useful * 2 < healAmount) return null;
  }
  return { rescue: !!fatal, supportThreat: { ...(fatal || hits[0]), ...(heal ? { healAtSec: atSec } : { shieldAtSec: atSec }),
    hpBefore: hp.hp, shieldBefore: getShieldValue(target) } };
}

// 기절은 이미 시전 중인 공격은 중단시키고, 평타는 예정 시각까지 지속할 때만 늦출 수 있다.
export function selectAllyInterception(actor, allies, scored, def, minSplash, opts) {
  const stun = def.statusEffects?.find(entry => entry.name === EFFECT_STUN && entry.target !== 'self');
  if (!stun || !opts.validCast || def.type !== 'attack_skill' || def.includesMovement
    || def.targetPriority !== 'auto' || def.useCondition !== 'auto' || scored.some(row => row.killable)) return null;
  const atSec = Math.round((opts.atSec + def.castDelaySec) * 1e6) / 1e6;
  let best;
  for (const ally of allies) {
    if (ally.hp <= 0 || isDimensionRiftDefeated(ally) || !areSameTeam(actor, ally) || !shareCombatSpace(actor, ally)
      || String(actor.zoneId) !== String(ally.zoneId) || !isTargetableByStatus(ally) || !canObserveActor(actor, ally, opts.visionRoster)) continue;
    const hits = incomingHits(actor, ally, atSec, opts);
    if (!hits.some(hit => hit.atSec > atSec)) continue;
    const aid = pendingSupportAid(actor, ally, opts);
    const { fatal } = predictDamage(ally, ally, hits, aid, opts.nowSec);
    if (!fatal || fatal.atSec <= atSec || (best && best.supportThreat.atSec <= fatal.atSec)) continue;
    const row = scored.find(entry => idOf(entry.target) === fatal.sourceId);
    if (!row || row.clusterCount < minSplash || !matchesLocalFight(actor, row.target)
      || predictDamage(ally, ally, hits.filter(hit => hit !== fatal), aid, opts.nowSec).fatal) continue;
    const control = alliedControlAtImpact(row.target, def, opts.squadControl);
    if (!getCharacterStatusSkillValue(actor, row.target, { ...def, statusEffects: [stun] }, control)) continue;
    const duration = getStatusDurationAdjustment(row.target, { ...stun, remainingDuration: stun.durationSec })?.appliedSec ?? stun.durationSec;
    if (fatal.kind === 'basic' && atSec + duration <= fatal.atSec) continue;
    best = { ...row, rescue: true, supportThreat: { ...fatal, allyId: idOf(ally), interruptAtSec: atSec } };
  }
  return best;
}
