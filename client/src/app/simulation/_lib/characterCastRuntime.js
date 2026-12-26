import { ACTIVE_CHARACTER_SKILL_SLOTS, PASSIVE_STAT_TYPE, areCharacterSkillsEnabled, getCharacterSkillDef,
  normalizeSkillState } from './characterSkillDefinitionRuntime.js';
import { previewCharacterSkill, applyPreparedCharacterSkill, hasSecondStagePayload } from './characterSkillRuntime.js';
import { skillDecisionEvent } from './characterSkillAiRuntime.js';
import { canUseSkillByStatus, EFFECT_STUN, getActiveStatusEffects, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { areSameTeam } from './teamRuntime.js';
import { canObserveActor, isInSpatialSkillRange, rememberSpatialContact } from './combatSpatialRuntime.js';
import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { predictCooldownReadyAt, resolveCharacterSkillCooldownSec } from './cooldownRuntime.js';
import { canPaySkillResource, spendSkillResource } from './uniqueResourceRuntime.js';
import { castPriority } from './squadStrategyRuntime.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';

const idOf = (actor) => String(actor?._id || actor?.id || '');
const roundTime = (value) => Math.round(Number(value) * 1e6) / 1e6;
const isEnhancement = (def) => ['basic_attack_enhance', 'basic_attack_recast'].includes(def?.type);
const releaseDelay = (actor, tags) => getActiveStatusEffects(actor).reduce((delay, effect) =>
  effect.tags.some((tag) => tags.includes(tag)) ? Math.max(delay, effect.remainingDuration == null ? Infinity : effect.remainingDuration) : delay, 0);
const reasons = { dead: '시전자 사망', status: '행동 제한 상태', moved: '시전자 지역 이탈', combat_space: '전장 경계 이탈',
  target_dead: '대상 사망', target_moved: '대상 지역 이탈', untargetable: '대상 지정 불가', disabled: '스킬 사용 꺼짐',
  target_team: '대상 팀 변경', out_of_sight: '대상 시야 이탈', out_of_range: '대상 사거리 이탈', expired: '강화 대기 시간 만료',
  hunt_end: '보스 공동 사냥 종료 또는 지원 중단' };

function chooseUltimateTiming(candidates) {
  const top = candidates[0];
  if (!top || top.def.slot !== 'r' || top.stage !== 1) return top || null;
  const { def, decision } = top;
  // Never replace a requested, multi-target, supportive or multi-stage R.
  if (def.type !== 'attack_skill' || def.targetPriority !== 'auto' || def.useCondition !== 'auto'
    || def.statusEffects?.length || def.includesMovement || def.resourceGain || decision.clusterCount
    || def.shield.some(Boolean) || def.heal.some(Boolean) || hasSecondStagePayload(def)) return top;
  return candidates.find(other => {
    if (other.def.slot === 'r' || other.def.type !== 'attack_skill' || other.targetId !== top.targetId
      || other.atSec !== top.atSec || other.def.castDelaySec > def.castDelaySec) return false;
    // Do not spend R if another ready cast can already finish that target,
    // or an earlier hit fits an allied control window that R will miss.
    return other.decision.reason === 'killable'
      || (other.decision.reason === 'ally_control' && decision.reason !== 'killable' && decision.reason !== 'ally_control'
        && other.decision.expectedDamage * decision.timing.actionLockSec >= decision.expectedDamage * other.decision.timing.actionLockSec);
  }) || top;
}

// 표식에 닿는 동급의 일반 공격기가 있으면 짧은 기술로 별개의 적을 치지 않는다.
// 효과·처치·연계·지정 조건을 포기하거나 발동, 행동 시간, 비용을 늘리지는 않는다.
function keepFocusAcrossSkills(chosen, candidates, actor, settings) {
  if (!chosen || candidates.length < 2 || chosen.decision.focusReason) return chosen;
  const ordinary = ({ def, stage, decision }) => stage === 1 && def.slot !== 'r' && def.type === 'attack_skill'
    && def.targetPriority === 'auto' && def.useCondition === 'auto' && !def.statusEffects?.length && !def.includesMovement
    && !def.resourceGain && !def.radius && !def.shield?.some(Boolean) && !def.heal?.some(Boolean) && !hasSecondStagePayload(def)
    && !decision.rescue && decision.reason !== 'killable' && decision.reason !== 'ally_control';
  if (!ordinary(chosen)) return chosen;
  return candidates.find(other => other.decision.focusReason === 'focus_fire' && ordinary(other)
    && other.atSec === chosen.atSec && other.def.castDelaySec <= chosen.def.castDelaySec
    && other.decision.timing.actionLockSec <= chosen.decision.timing.actionLockSec
    && other.def.resourceCost <= chosen.def.resourceCost
    && resolveCharacterSkillCooldownSec(actor, other.def, settings) <= resolveCharacterSkillCooldownSec(actor, chosen.def, settings)
    && other.decision.expectedDamage >= chosen.decision.expectedDamage) || chosen;
}

export function findCharacterSkillChoice(actor, opponents, roster, nowSec, settings = {}) {
  if (!actor || actor._pendingCharacterCast || Number(actor.hp || 0) <= 0 || !areCharacterSkillsEnabled(settings)) return null;
  const state = normalizeSkillState(actor);
  const allies = roster.filter((row) => idOf(row) !== idOf(actor) && shareCombatSpace(actor, row) && areSameTeam(actor, row) && String(row.zoneId) === String(actor.zoneId));
  const localOpponents = opponents.filter((row) => shareCombatSpace(actor, row));
  const candidates = [];
  let squadControl;
  for (const slot of ACTIVE_CHARACTER_SKILL_SLOTS) {
    // R is reserved for enemy-team combat, including support/self-cast R.
    // Filter the encounter opponents before scoring so Q/W/E remain eligible
    // and wildlife (ordinary, mutant or boss) never consumes R's cost/cooldown.
    const skillOpponents = slot === 'r' ? localOpponents.filter((row) => !row._wildlifeKind) : localOpponents;
    if (!skillOpponents.length) continue;
    const def = getCharacterSkillDef(actor, slot);
    if (!def || def.type === PASSIVE_STAT_TYPE || (isEnhancement(def) && actor._armedCharacterSkill)) continue;
    if (!canPaySkillResource(actor, def)) continue;
    const saved = state[slot];
    let recast = saved.stage === 'recast' && Number(saved.recastUntil || 0) > nowSec && hasSecondStagePayload(def);
    const tags = ['action_block', 'skill_block', ...(def.includesMovement ? ['move_block'] : [])];
    const cooldownReadyAt = recast ? nowSec : predictCooldownReadyAt(actor, saved.cooldownUntil, nowSec);
    let atSec = roundTime(Math.max(nowSec + releaseDelay(actor, tags), Number(actor._actionReadyAtSec || 0), cooldownReadyAt));
    if (!Number.isFinite(atSec)) continue;
    // If a waiting recast expires before this actor is free, use the ordinary
    // cooldown instead of granting a late second cast.
    if (recast && atSec >= Number(saved.recastUntil)) {
      recast = false; atSec = Math.max(atSec, predictCooldownReadyAt(actor, saved.cooldownUntil, nowSec));
    }
    const defender = skillOpponents.find(isTargetableByStatus) || skillOpponents[0];
    if (!defender) continue;
    if (squadControl === undefined && settings.teamCombatEnabled !== false && allies.length && def.type === 'attack_skill' && !defender._wildlifeKind) {
      const local = allies.filter(ally => ally.hp > 0 && !isDimensionRiftDefeated(ally));
      const pending = local.filter(ally => {
        const cast = ally._pendingCharacterCast;
        return cast?.def?.type === 'attack_skill' && (cast.def.statusEffects?.length || cast.decision?.expectedDamage > 0)
          && cast.releaseAtSec >= nowSec && !getCharacterCastInvalidReason(ally, cast, roster, settings);
      });
      squadControl = local.length ? { sources: new Set(local.map(idOf)), pending, nowSec } : null;
    }
    const plan = previewCharacterSkill(actor, defender, def, recast ? 2 : 1, {
      settings, splashTargets: skillOpponents.filter((row) => idOf(row) !== idOf(defender)), supportTargets: allies,
      previewFuture: true, visionRoster: roster, nowSec, atSec,
      ...((def.type === 'heal_skill' || def.type === 'shield_skill' || def.statusEffects?.some(row => row.name === EFFECT_STUN))
        && { validCast: (source, cast) => !getCharacterCastInvalidReason(source, cast, roster, settings) }),
      squadControl: squadControl && { ...squadControl, atSec },
    });
    if (plan) candidates.push({ ...plan, atSec });
  }
  candidates.sort((a, b) => a.atSec - b.atSec || Number(!!b.decision.rescue) - Number(!!a.decision.rescue)
    || castPriority(actor, b) - castPriority(actor, a)
    || ACTIVE_CHARACTER_SKILL_SLOTS.indexOf(a.def.slot) - ACTIVE_CHARACTER_SKILL_SLOTS.indexOf(b.def.slot));
  const chosen = chooseUltimateTiming(candidates);
  return squadControl ? keepFocusAcrossSkills(chosen, candidates, actor, settings) : chosen;
}

function castEvent(kind, actor, cast, nowSec, actions, extra = {}) {
  const payload = { who: idOf(actor), targetId: cast.targetId, skill: cast.def.name, slot: cast.def.slot, stage: cast.stage,
    castId: cast.castId, zoneId: cast.zoneId, startedAtSec: cast.startedAtSec, releaseAtSec: cast.releaseAtSec,
    recoveryUntilSec: cast.recoveryUntilSec, ...(kind === 'skill_cast' && skillDecisionEvent(cast.decision)), ...extra };
  if (kind === 'skill_cast') {
    // 후보 목록은 결정 기록 한 곳에만 보관한다. 후속 프레임과 발동 사건에는 복제하지 않는다.
    for (const key of ['targetOptions', 'supportOptions']) {
      if (!cast.decision[key]) continue;
      payload[key] = cast.decision[key];
      delete cast.decision[key];
    }
  }
  actions.emitRunEvent?.(kind, payload, actions.atNow?.() || { sec: nowSec });
  const text = kind === 'skill_cast' ? `시전 시작 → ${cast.releaseAtSec}초 발동 예정`
    : kind === 'skill_cancel' ? `시전 취소: ${reasons[extra.reason] || extra.reason}`
      : kind === 'skill_armed' ? '기본 공격 강화 준비 완료' : `강화 종료: ${reasons[extra.reason] || extra.reason}`;
  actions.addLog?.(`[${actor.name}] ${cast.def.name}: ${text}`, 'combat-detail');
}

export function startCharacterCast(actor, choice, nowSec, settings, actions = {}) {
  if (!choice || choice.atSec > nowSec || actor._pendingCharacterCast || actor._armedCharacterSkill && isEnhancement(choice.def)
    || actor.hp <= 0 || !canUseSkillByStatus(actor, choice.def) || Number(actor._actionReadyAtSec || 0) > nowSec
    || !areCharacterSkillsEnabled(settings)) return false;
  const state = normalizeSkillState(actor); const saved = state[choice.def.slot];
  if (choice.stage === 2 ? saved.stage !== 'recast' || Number(saved.recastUntil || 0) <= nowSec : Number(saved.cooldownUntil || 0) > nowSec) return false;
  const resourceSpend = spendSkillResource(actor, choice.def);
  if (!resourceSpend.paid) return false;
  const timing = choice.decision.timing;
  const cast = { ...structuredClone(choice), zoneId: String(actor.zoneId), combatSpaceId: getCombatSpaceId(actor), startedAtSec: nowSec,
    releaseAtSec: roundTime(nowSec + timing.castDelaySec), recoveryUntilSec: roundTime(nowSec + timing.actionLockSec),
    previousActionReadyAtSec: Number(actor._actionReadyAtSec || 0),
    castId: `${idOf(actor)}:${Number(actor._characterCastSequence || 0) + 1}` };
  actor._characterCastSequence = Number(actor._characterCastSequence || 0) + 1;
  actor._pendingCharacterCast = cast;
  actor._spatialMotion = null;
  actor._actionReadyAtSec = Math.max(cast.previousActionReadyAtSec, cast.recoveryUntilSec);
  if (choice.stage === 1) saved.cooldownUntil = roundTime(nowSec + resolveCharacterSkillCooldownSec(actor, choice.def, settings));
  saved.stage = 'casting'; saved.recastUntil = 0; saved.castId = cast.castId;
  actor.skillState = state;
  if (resourceSpend.changed) {
    actions.emitRunEvent?.('unique_resource', {
      who: idOf(actor),
      whoName: actor.name,
      skill: choice.def.name,
      slot: choice.def.slot,
      phase: 'cast_start',
      resourceName: resourceSpend.resource.name,
      delta: -resourceSpend.cost,
      before: resourceSpend.before,
      after: resourceSpend.after,
      maxValue: resourceSpend.resource.maxValue,
    }, actions.atNow?.() || { sec: nowSec });
    actions.addLog?.(`[${actor.name}] ${resourceSpend.resource.name} -${resourceSpend.cost} (${resourceSpend.after}/${resourceSpend.resource.maxValue})`, 'combat-detail');
  }
  castEvent('skill_cast', actor, cast, nowSec, actions);
  return true;
}

export function getCharacterCastInvalidReason(actor, cast, roster, settings = {}) {
  if (Number(actor?.hp || 0) <= 0) return 'dead';
  if (!areCharacterSkillsEnabled(settings)) return 'disabled';
  if (cast.statusInterrupt || !canUseSkillByStatus(actor, cast.def)) return 'status';
  if (String(actor.zoneId) !== cast.zoneId) return 'moved';
  if (String(cast.combatSpaceId || WORLD_COMBAT_SPACE) !== getCombatSpaceId(actor)) return 'combat_space';
  // A basic enhancement is cast on self. Losing the opponent does not cancel
  // the self buff; the next actual basic attack chooses its own valid target.
  if (isEnhancement(cast.def)) return '';
  const target = roster.find((row) => idOf(row) === cast.targetId);
  if (!target || Number(target.hp || 0) <= 0) return 'target_dead';
  if (String(target.zoneId) !== cast.zoneId) return 'target_moved';
  if (!shareCombatSpace(actor, target)) return 'combat_space';
  if (!isTargetableByStatus(target)) return 'untargetable';
  if (Boolean(cast.decision.supportTarget) !== areSameTeam(actor, target)) return 'target_team';
  if (idOf(actor) !== idOf(target) && !canObserveActor(actor, target, roster)) return 'out_of_sight';
  if (!isInSpatialSkillRange(actor, target, cast.def, settings, roster)) return 'out_of_range';
  return '';
}

export function cancelCharacterCast(actor, nowSec, reason, actions = {}) {
  const cast = actor?._pendingCharacterCast;
  if (!cast) return false;
  actor._pendingCharacterCast = null;
  if (actor._actionReadyAtSec === cast.recoveryUntilSec) actor._actionReadyAtSec = Math.max(nowSec, cast.previousActionReadyAtSec);
  const state = normalizeSkillState(actor); state[cast.def.slot].stage = 'cooldown'; actor.skillState = state;
  castEvent('skill_cancel', actor, cast, nowSec, actions, { reason });
  return true;
}

export function reconcileCharacterCasts(roster, nowSec, settings, actions = {}) {
  for (const actor of roster) {
    const cast = actor._pendingCharacterCast;
    const reason = cast && getCharacterCastInvalidReason(actor, cast, roster, settings);
    if (cast && !reason) {
      const target = roster.find((row) => idOf(row) === cast.targetId);
      if (target && !areSameTeam(actor, target)) rememberSpatialContact(actor, target, nowSec, roster);
    }
    if (reason) cancelCharacterCast(actor, nowSec, reason, actions);
    const armed = actor._armedCharacterSkill;
    if (armed && (actor.hp <= 0 || armed.expiresAtSec <= nowSec || !areCharacterSkillsEnabled(settings))) {
      actor._armedCharacterSkill = null;
      const state = normalizeSkillState(actor); state[armed.def.slot].stage = 'cooldown'; actor.skillState = state;
      castEvent('skill_expired', actor, armed, nowSec, actions, { reason: actor.hp <= 0 ? 'dead' : !areCharacterSkillsEnabled(settings) ? 'disabled' : 'expired' });
    }
  }
}

export function finishCharacterCast(actor, nowSec, actions = {}) {
  const cast = actor?._pendingCharacterCast;
  if (!cast || cast.releaseAtSec > nowSec) return null;
  actor._pendingCharacterCast = null;
  const state = normalizeSkillState(actor);
  state[cast.def.slot].stage = isEnhancement(cast.def) ? 'armed' : 'cooldown';
  actor.skillState = state;
  if (isEnhancement(cast.def)) {
    actor._armedCharacterSkill = { ...cast, expiresAtSec: roundTime(nowSec + Math.max(1, cast.def.durationSec || 5)) };
    castEvent('skill_armed', actor, cast, nowSec, actions);
    return null;
  }
  return cast;
}

export function consumeArmedCharacterSkill(actor, target, baseDamage, opts = {}) {
  const cast = actor?._armedCharacterSkill;
  if (!cast || cast.expiresAtSec <= opts.nowSec || !areCharacterSkillsEnabled(opts.settings)) return null;
  // Keep a PvP-prepared R enhancement for a player target without extending its
  // original expiry. The ordinary basic attack still resolves during a hunt.
  if (cast.def.slot === 'r' && target?._wildlifeKind) return null;
  actor._armedCharacterSkill = null;
  const state = normalizeSkillState(actor); const saved = state[cast.def.slot];
  const recast = cast.stage === 1 && cast.def.recastWindowSec > 0 && hasSecondStagePayload(cast.def);
  saved.stage = recast ? 'recast' : 'cooldown'; saved.recastUntil = recast ? roundTime(opts.nowSec + cast.def.recastWindowSec) : 0;
  actor.skillState = state;
  // A blind/evaded basic spends the armed attack without leaking skill damage.
  if (baseDamage <= 0) return null;
  return applyPreparedCharacterSkill(actor, target, { ...cast, decision: { ...cast.decision, supportTarget: false } }, opts);
}
