import { EFFECT_ROOT, EFFECT_STUN, getActiveStatusEffects, getStoredActiveStatusEffects, getStatusProtectionReason, getStatusDurationAdjustment,
  hasEffectImmunity, isHarmfulStatusEffect, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { normalizeCharacterStatusEffects } from '../../../utils/characterStatusSkillDefinition.js';
import { areSameTeam } from './teamRuntime.js';
import { applyStatusEffect } from './runtimeStatusApplication.js';
import { emitEffectRunEvents } from './runEventRuntime.js';
import { shareCombatSpace } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';

const idOf = (actor) => String(actor?._id || actor?.id || '');
const sameSide = (a, b) => idOf(a) === idOf(b) || areSameTeam(a, b);
function runtimeEffect(entry, caster, payload = {}) {
  const { target: _target, durationSec, ...fields } = entry;
  return { ...fields, remainingDuration: durationSec, durationUnit: 'sec',
    sourceId: payload.sourceId || '', sourceActorId: idOf(caster), tags: ['character_skill'] };
}
function validRecipient(caster, target, entry) {
  return target && target.hp > 0 && shareCombatSpace(caster, target) && isTargetableByStatus(target)
    && (isHarmfulStatusEffect(entry) ? !sameSide(caster, target) : sameSide(caster, target));
}

// Project allied control to this candidate's actual release, including its
// ready time. Pending casts can reserve control but never guarantee a hit.
export function alliedControlAtImpact(target, def, context) {
  if (!context || target._wildlifeKind || def.type !== 'attack_skill') return null;
  const { sources, pending, nowSec, atSec } = context;
  const impact = Math.round((atSec + def.castDelaySec) * 1e6) / 1e6;
  const covered = { [EFFECT_ROOT]: 0, [EFFECT_STUN]: 0 };
  const active = new Set();
  const reserve = (name, duration) => {
    covered[name] = Math.max(covered[name], duration);
    // Stun already prevents walking. A root does not block attacks.
    if (name === EFFECT_STUN) covered[EFFECT_ROOT] = Math.max(covered[EFFECT_ROOT], duration);
  };
  for (const effect of getActiveStatusEffects(target)) {
    if (!Object.hasOwn(covered, effect.name) || !sources.has(String(effect.sourceActorId || ''))) continue;
    active.add(effect.name);
    reserve(effect.name, (effect.remainingDuration ?? Infinity) - (impact - nowSec));
  }
  const confirmed = covered[EFFECT_ROOT] > 1e-6;
  if (def.statusEffects?.length) for (const ally of pending) {
    const cast = ally._pendingCharacterCast;
    if (cast.targetId !== idOf(target) || cast.releaseAtSec > impact) continue;
    for (const entry of cast.def.statusEffects || []) {
      if (entry.target === 'self' || !Object.hasOwn(covered, entry.name)) continue;
      const effect = runtimeEffect(entry, ally);
      if (hasEffectImmunity(target, effect, { random: () => 1 }).immune) continue;
      const duration = getStatusDurationAdjustment(target, effect)?.appliedSec ?? entry.durationSec;
      reserve(entry.name, cast.releaseAtSec + duration - impact);
    }
  }
  return { active, covered, confirmed };
}

// Pure AI estimate: probabilistic resistance is resolved only at actual release.
// Project policy: refresh a state only after at least half its new duration has
// elapsed. A cleanse has value only when a stored harmful effect can be removed.
export function getCharacterStatusSkillValue(caster, skillTarget, def, allied = null) {
  let value = 0;
  for (const entry of def?.statusEffects || []) {
    const target = entry.target === 'self' ? caster : skillTarget;
    if (!validRecipient(caster, target, entry)) continue;
    const stored = getStoredActiveStatusEffects(target);
    if (entry.name === '해로운 효과 제거') {
      value += stored.filter(isHarmfulStatusEffect).length * 30;
      continue;
    }
    const effect = runtimeEffect(entry, caster);
    if (getStatusProtectionReason(target, effect) || hasEffectImmunity(target, effect, { random: () => 1 }).immune) continue;
    const duration = getStatusDurationAdjustment(target, effect)?.appliedSec ?? entry.durationSec;
    if (duration <= 0) continue;
    const current = stored.find((row) => row.name === entry.name);
    if (target === skillTarget && allied?.covered[entry.name] > duration / 2) continue;
    if (current && !allied?.active.has(entry.name)
      && (current.remainingDuration == null || current.remainingDuration > duration / 2)) continue;
    value += 20 + Math.min(5, duration) * 10;
  }
  return value;
}

export function makeCharacterStatusPayload(def, prepared) {
  const effects = normalizeCharacterStatusEffects(def, def.slot);
  if (!effects.length) return null;
  return { effects, skill: def.name, sourceId: def.id, slot: def.slot, castId: prepared?.castId || '' };
}

// Called after this hit's complete damage/weapon batch, never during previews
// or at cast start. A shield/invulnerability blocks damage, not targetable CC.
export function applyCharacterSkillStatusEffects(caster, skillTarget, payload, opts = {}) {
  if (!payload || caster?.hp <= 0 || isDimensionRiftDefeated(caster)) return [];
  const results = [];
  for (const entry of payload.effects) {
    const self = entry.target === 'self';
    if (self ? opts.onlyTarget : opts.allowTarget === false) continue;
    const target = self ? caster : skillTarget;
    if (!validRecipient(caster, target, entry)) continue;
    const result = applyStatusEffect(target, runtimeEffect(entry, caster, payload),
      { sourceActor: caster, nowSec: opts.at?.sec, at: opts.at, emitRunEvent: opts.emitRunEvent, addLog: opts.addLog });
    results.push({ targetId: idOf(target), ...result });
    emitEffectRunEvents((kind, data, at) => opts.emitRunEvent?.(kind, { ...data, castId: payload.castId, slot: payload.slot }, at),
      target, [result], { source: 'character_skill', skill: payload.skill, reason: 'skill_impact' }, opts.at);
    const outcome = result.reason === 'cleansed' ? `정화: ${(result.removed || []).map((row) => row.name).join(', ') || '제거할 상태 없음'}`
      : result.applied ? `${entry.name} ${result.effect.remainingDuration}초${result.suppressedBy ? ` (${result.suppressedBy}로 일시 무시)` : ''}`
        : `${entry.name} 적용 실패: ${result.immunityType || result.reason}`;
    opts.addLog?.(`[${caster.name}] ${payload.skill} → [${target.name}] ${outcome}`, 'combat-detail');
  }
  return results;
}
