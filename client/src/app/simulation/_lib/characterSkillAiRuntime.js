import { getEffectiveStats, isTargetableByStatus, canUseSkillByStatus, getShieldValue, getDamageBlockReason,
  canActVoluntarilyByStatus, canBasicAttackByStatus } from '../../../utils/statusLogic.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import { canObserveActor, SPATIAL_STEP_SEC, isInBasicAttackRange, isInSpatialSkillRange, spatialDistance,
  getSpatialStats } from './combatSpatialRuntime.js';
import { getRetreatExit } from './retreatDecisionMemoryRuntime.js';
import { getCharacterSkillMovementEstimate } from './characterSkillMovementRuntime.js';
import { alliedControlAtImpact, getCharacterStatusSkillValue } from './characterStatusSkillRuntime.js';
import { getUniqueResourceSnapshot, normalizeSkillResourceAmount } from './uniqueResourceRuntime.js';
import { isStatusSupportSkill } from '../../../utils/characterStatusSkillDefinition.js';
import { areSameTeam } from './teamRuntime.js';
import { activeFocusId, earlierSkillDamage, matchesLocalFight, pendingSkillFocus, sharedTargetId, shareFinishingBlows } from './squadFocusRuntime.js';
import { anticipateAllyHit, pendingSupportAid, selectAllyInterception, supportUtilityAmounts } from './squadSupportRuntime.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';

function actorId(actor) {
  return String(actor?._id || actor?.id || '');
}

function cleanText(value, fallback = '') {
  const text = String(value || '').trim().toLowerCase();
  return text || fallback;
}

function readPct(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n > 1 ? n / 100 : n;
}

function hpSnapshot(actor) {
  const stats = getEffectiveStats(actor);
  const maxHp = Math.max(1, Number(actor?.maxHp || stats?.maxHp || 100));
  const hp = Math.max(0, Number(actor?.hp ?? maxHp));
  return {
    hp,
    maxHp,
    ratio: Math.max(0, Math.min(1, hp / maxHp)),
  };
}

function uniqueAliveTargets(targets) {
  const seen = new Set();
  const out = [];
  for (const target of Array.isArray(targets) ? targets : []) {
    const id = actorId(target);
    if (!id || seen.has(id) || Number(target?.hp || 0) <= 0 || isDimensionRiftDefeated(target) || !isTargetableByStatus(target)) continue;
    seen.add(id);
    out.push(target);
  }
  return out;
}

function isTargetInSkillRange(attacker, target, def, settings, opts = {}) {
  return isInSpatialSkillRange(attacker, target, def, settings, opts.visionRoster);
}

function getSkillTiming(def) {
  const castDelaySec = Math.max(0, Number(def?.castDelaySec || 0));
  const recoveryDelaySec = Math.max(0, Number(def?.recoveryDelaySec || 0));
  return {
    castDelaySec,
    recoveryDelaySec,
    actionLockSec: castDelaySec + recoveryDelaySec,
  };
}

function inferTargetPriority(def, stage) {
  const explicit = cleanText(def?.targetPriority, 'auto');
  if (explicit !== 'auto') return explicit;
  if (Number(def?.radius || 0) > 0) return 'cluster';
  const maxPct = stage === 2 ? def?.secondMaxHpPct : def?.maxHpPct;
  const curPct = stage === 2 ? def?.secondCurrentHpPct : def?.currentHpPct;
  if (Array.isArray(maxPct) && maxPct.some((n) => Number(n || 0) > 0)) return 'highest_max_hp';
  if (Array.isArray(curPct) && curPct.some((n) => Number(n || 0) > 0)) return 'lowest_hp';
  return 'damage';
}

function targetPassesHpCondition(target, def) {
  const targetHp = hpSnapshot(target);
  const minTargetHpPct = readPct(def?.minTargetHpPct, 0);
  const maxTargetHpPct = readPct(def?.maxTargetHpPct, 0);
  if (minTargetHpPct > 0 && targetHp.ratio < minTargetHpPct) return false;
  if (maxTargetHpPct > 0 && targetHp.ratio > maxTargetHpPct) return false;
  return true;
}

function casterPassesHpCondition(attacker, def) {
  const casterHp = hpSnapshot(attacker);
  const minCasterHpPct = readPct(def?.minCasterHpPct, 0);
  const maxCasterHpPct = readPct(def?.maxCasterHpPct, 0);
  if (minCasterHpPct > 0 && casterHp.ratio < minCasterHpPct) return false;
  if (maxCasterHpPct > 0 && casterHp.ratio > maxCasterHpPct) return false;
  return true;
}

function countClusterTargets(target, candidates, radius) {
  if (!target) return 0;
  return uniqueAliveTargets(candidates)
    .filter((candidate) => actorId(candidate) !== actorId(target) && spatialDistance(candidate, target) <= radius + 1e-6)
    .length;
}

function isSupportSkill(def) {
  if (isStatusSupportSkill(def)) return true;
  if (def.statusEffects?.length) return false;
  const hasHeal = Array.isArray(def?.heal) && def.heal.some((n) => Number(n || 0) > 0);
  const hasShield = Array.isArray(def?.shield) && def.shield.some((n) => Number(n || 0) > 0);
  const hasDamage = [
    ...(Array.isArray(def?.firstFlat) ? def.firstFlat : []),
    ...(Array.isArray(def?.flatDamage) ? def.flatDamage : []),
    ...(Array.isArray(def?.secondFlat) ? def.secondFlat : []),
    ...(Array.isArray(def?.maxHpPct) ? def.maxHpPct : []),
    ...(Array.isArray(def?.currentHpPct) ? def.currentHpPct : []),
    ...(Array.isArray(def?.secondMaxHpPct) ? def.secondMaxHpPct : []),
    ...(Array.isArray(def?.secondCurrentHpPct) ? def.secondCurrentHpPct : []),
    Number(def?.skillAmpScale || 0),
    Number(def?.firstSkillAmpScale || 0),
    Number(def?.secondSkillAmpScale || 0),
  ].some((n) => Number(n || 0) > 0);
  return (hasHeal || hasShield) && !hasDamage;
}

function getNetResourceGain(attacker, def) {
  const { resource, value } = getUniqueResourceSnapshot(attacker);
  if (!resource.enabled) return 0;
  const cost = normalizeSkillResourceAmount(def?.resourceCost);
  const gain = normalizeSkillResourceAmount(def?.resourceGain);
  if (gain <= 0 || value < cost) return 0;
  return Math.max(0, Math.min(resource.maxValue, value - cost + gain) - value);
}

function getMovementUtility(attacker, target, def, opts = {}) {
  const estimate = getCharacterSkillMovementEstimate(attacker, target, def, {
    ignoreStatus: opts.previewFuture === true,
    nowSec: opts.nowSec,
  });
  if (!estimate) return { value: 0, estimate: null };
  if (estimate.movementMode === 'toward_target') {
    const gap = Math.max(0, spatialDistance(attacker, target) - getSpatialStats(attacker).attackRange);
    const usefulDistance = Math.min(estimate.actualDistance, gap);
    return { value: usefulDistance > 0 ? usefulDistance * 24 : 0, estimate };
  }
  const hp = hpSnapshot(attacker);
  const threshold = readPct(def?.maxCasterHpPct, 0) || 0.55;
  return { value: hp.ratio <= threshold ? estimate.actualDistance * 24 + (1 - hp.ratio) * 30 : 0, estimate };
}

function scoreTarget({ target, def, priority, candidates, damageInfo, attacker, resourceValue = 0, opts = {} }) {
  const hp = hpSnapshot(target);
  const expectedDamage = Math.max(0, Number(damageInfo?.damage || 0));
  const killable = hp.hp > 0 && expectedDamage >= hp.hp && expectedDamage >= hp.hp + getShieldValue(target)
    && !getDamageBlockReason(attacker, target);
  const clusterCount = Number(def?.radius || 0) > 0 ? countClusterTargets(target, candidates, Number(def.radius)) : 0;
  const control = alliedControlAtImpact(target, def, opts.squadControl);
  const statusValue = getCharacterStatusSkillValue(attacker, target, def, control);
  const followUp = control?.confirmed && expectedDamage > 0
    && def.targetPriority === 'auto' && def.useCondition === 'auto';
  const movement = getMovementUtility(attacker, target, def, opts);
  let score = expectedDamage + statusValue + resourceValue + movement.value;
  // A tie-break worth at most one full missing-HP preference. Do not
  // change actual damage, explicit priorities, or the kill bonus.
  if (followUp) score += Math.min(20, expectedDamage);

  if (killable) score += 80;
  if (priority === 'killable') score += killable ? 120 : (1 - hp.ratio) * 30;
  else if (priority === 'lowest_hp') score += (1 - hp.ratio) * 45 + Math.max(0, 80 - hp.hp) * 0.2;
  else if (priority === 'highest_max_hp') score += hp.maxHp * 0.12 + hp.hp * 0.04;
  else if (priority === 'cluster') score += clusterCount * 30 + (killable ? 40 : 0);
  else score += (1 - hp.ratio) * 20 + clusterCount * 12;
  if (!def.targetPriority || def.targetPriority === 'auto') {
    const style = squadStrategy(attacker);
    if (style === 'attack') score += killable ? 45 : (1 - hp.ratio) * 25;
    if (style === 'ambush') score += clusterCount * 15;
  }

  return {
    clusterCount,
    followUp,
    expectedDamage,
    statusValue,
    movementValue: movement.value,
    movementMode: movement.estimate?.movementMode || '',
    ...(movement.estimate?.movementMode === 'toward_target' && { dashTo: movement.estimate.to }),
    killable,
    score,
    target,
  };
}

function hasUtilityPayload(def, idx) {
  const heal = Array.isArray(def?.heal) ? Number(def.heal[idx] || 0) : 0;
  const shield = Array.isArray(def?.shield) ? Number(def.shield[idx] || 0) : 0;
  return heal > 0 || shield > 0;
}

// A survival squad already in combat at its retreat destination can keep
// attacking. Only discard an unsupported dash into a second attacker's reach.
function guardRetreatDash(actor, def, scored, opts, settings) {
  const { nowSec, visionRoster, squadControl } = opts;
  if (!settings.guardRetreatLanding || settings.teamCombatEnabled === false || !squadControl?.sources?.size
    || !Number.isFinite(nowSec) || nowSec !== opts.atSec || squadStrategy(actor) !== 'avoid' || !getRetreatExit(actor)
    || def.type !== 'attack_skill' || def.targetPriority !== 'auto' || def.useCondition !== 'auto'
    || def.statusEffects?.length || def.radius || def.recastWindowSec || def.resourceGain
    || def.minCasterHpPct || def.maxCasterHpPct || def.minTargetHpPct || def.maxTargetHpPct
    || def.heal?.some(Boolean) || def.shield?.some(Boolean) || !canActVoluntarilyByStatus(actor)
    || !canUseSkillByStatus(actor, def)) return scored;
  // A mark still orders the remaining targets. Only an actual cast in
  // progress confirms a combination. An ally covering the primary target
  // cannot automatically answer a second enemy beside the landing point.
  const pending = pendingSkillFocus(actor, scored, def, squadControl);
  const { attackRange, moveSpeed } = getSpatialStats(actor);
  const contact = attackRange + moveSpeed * SPATIAL_STEP_SEC;
  const distance = (point, row) => Math.hypot(point.x - row._spatial.x, point.y - row._spatial.y);
  const allies = visionRoster.filter(row => squadControl.sources.has(actorId(row))
    && Number.isFinite(spatialDistance(actor, row)) && !row._wildlifeHunt && !row._pendingCharacterCast
    && !(row._actionReadyAtSec > nowSec) && !(row._recentCombatUntil > nowSec)
    && canActVoluntarilyByStatus(row));
  const covered = enemy => allies.some(ally => matchesLocalFight(ally, enemy)
    && !(ally._basicAttackReadyAtSec > nowSec) && canBasicAttackByStatus(ally, enemy)
    && isInBasicAttackRange(ally, enemy, visionRoster) && !getDamageBlockReason(ally, enemy, { type: 'basic' }));

  // Use visible positions and the runner's own one-step reach. Do not inspect
  // enemy equipment, action timers, skill availability or intended movement.
  let rivals;
  return scored.filter(({ target, killable, followUp, dashTo }) => {
    if (!dashTo || killable || followUp || target._wildlifeKind || !matchesLocalFight(actor, target)
      || actorId(target) === pending) return true;
    const nearest = Math.min(...allies.map(ally => distance(dashTo, ally)));
    const limit = Math.min(contact + 1e-6, nearest - 1e-6);
    if (distance(dashTo, target) > limit) return true;
    rivals ??= visionRoster.filter(enemy => !enemy._wildlifeKind && matchesLocalFight(actor, enemy)
      && canObserveActor(actor, enemy, visionRoster) && isTargetableByStatus(enemy) && !covered(enemy));
    return !rivals.some(enemy => {
      if (actorId(enemy) === actorId(target)) return false;
      const after = distance(dashTo, enemy);
      return after <= limit && after + 1e-6 < spatialDistance(actor, enemy);
    });
  });
}

function utilityIsWorthUsing(target, def, idx, attacker = target, healValue = null) {
  if (getCharacterStatusSkillValue(attacker, target, def) > 0) return true;
  if (getNetResourceGain(attacker, def) > 0) return true;
  if (!hasUtilityPayload(def, idx)) return false;
  const targetHp = hpSnapshot(target);
  const heal = healValue ?? (Array.isArray(def?.heal) ? Number(def.heal[idx] || 0) : 0);
  const shield = Array.isArray(def?.shield) ? Number(def.shield[idx] || 0) : 0;
  const maxTargetHpPct = readPct(def?.maxTargetHpPct, 0);
  const maxCasterHpPct = readPct(def?.maxCasterHpPct, 0);
  const defaultThreshold = maxTargetHpPct > 0 ? maxTargetHpPct : maxCasterHpPct > 0 ? maxCasterHpPct : 0.75;
  const canHeal = heal > 0 && targetHp.hp < targetHp.maxHp && targetHp.ratio <= defaultThreshold;
  return canHeal || shield > 0;
}

function usefulHealing(attacker, target, def, idx, hp, opts, aid) {
  if (def.type !== 'heal_skill') return Math.min(Math.max(0, Number(def.heal?.[idx] || 0)), Math.max(0, hp.maxHp - hp.hp));
  const at = Math.round(((opts.atSec ?? opts.nowSec ?? 0) + Number(def.castDelaySec || 0)) * 1e6) / 1e6;
  const reserved = aid.reduce((sum, pending) => pending.atSec <= at ? sum + pending.healAmount : sum, 0);
  const missing = Math.max(0, hp.maxHp - hp.hp - reserved);
  return missing ? Math.min(supportUtilityAmounts(attacker, target, def, idx).healAmount, missing) : 0;
}

// 접근만으로 시전을 예약하지 않는다. 사거리 외의 체력 조건과 유효 회복량은 시전 판단과 공유한다.
export function canApproachForHeal(attacker, target, def, idx, opts) {
  if (def.type !== 'heal_skill' || def.supportTargetScope === 'self'
    || !casterPassesHpCondition(attacker, def) || !targetPassesHpCondition(target, def)) return false;
  const amount = usefulHealing(attacker, target, def, idx, hpSnapshot(target), opts, pendingSupportAid(attacker, target, opts));
  return amount > 0 && utilityIsWorthUsing(target, def, idx, attacker, amount);
}

function scoreSupportTarget({ target, def, idx, attacker, opts }) {
  const hp = hpSnapshot(target);
  const aid = def.type === 'heal_skill' || def.type === 'shield_skill' ? pendingSupportAid(attacker, target, opts) : [];
  const shield = Array.isArray(def?.shield) ? Math.max(0, Number(def.shield[idx] || 0)) : 0;
  const forecast = anticipateAllyHit(attacker, target, def, idx, hp, { ...opts, aid });
  const healValue = forecast?.projectedHeal ?? usefulHealing(attacker, target, def, idx, hp, opts, aid);
  const shieldValue = shield > 0 ? shield * (1.1 + Math.max(0, 1 - hp.ratio)) : 0;
  return {
    ...forecast,
    aid,
    healValue,
    clusterCount: 0,
    expectedDamage: 0,
    killable: false,
    score: healValue * 2 + shieldValue + (1 - (forecast?.triageRatio ?? hp.ratio)) * 80 + (actorId(target) ? 1 : 0)
      + getCharacterStatusSkillValue(attacker, target, def) + getNetResourceGain(attacker, def),
    target,
  };
}

function supportCandidatePool(attacker, supportTargets, def) {
  const scope = String(def?.supportTargetScope || 'auto');
  if (scope === 'self') return [attacker];
  if (scope === 'ally') return Array.isArray(supportTargets) ? supportTargets : [];
  return [attacker, ...(Array.isArray(supportTargets) ? supportTargets : [])];
}

function selectSupportTarget({
  attacker,
  def,
  idx,
  settings,
  supportTargets,
  opts,
}) {
  const supportCandidates = uniqueAliveTargets(supportCandidatePool(attacker, supportTargets, def))
    .filter((target) => actorId(target) === actorId(attacker) || areSameTeam(attacker, target))
    .filter((target) => actorId(target) === actorId(attacker) || isTargetInSkillRange(attacker, target, def, settings, opts))
    .filter((target) => targetPassesHpCondition(target, def))
    .map((target) => scoreSupportTarget({ target, def, idx, attacker, opts }))
    .sort((a, b) => Number(!!b.rescue) - Number(!!a.rescue) || b.score - a.score);
  const useful = supportCandidates.filter((entry) => !entry.skipShield && (entry.supportThreat || entry.recentWound
    || utilityIsWorthUsing(entry.target, def, idx, attacker, entry.healValue)));
  return {
    scored: supportCandidates,
    best: useful.find(entry => !entry.lateAid) || useful[0] || null,
  };
}

function isBasicAttackEnhanceSkill(def) {
  const type = String(def?.type || '');
  return type === 'basic_attack_enhance' || type === 'basic_attack_recast';
}

// The input is the legal, already scored cast pool. Do not trade a confirmed
// control combination, extra splash hits or an explicit instruction for a mark.
function selectFocusedSkill(attacker, def, scored, opts, minDamage, minSplash) {
  if (def.type !== 'attack_skill' || def.targetPriority !== 'auto' || def.useCondition !== 'auto') return null;
  const viable = row => row.expectedDamage > 0 && row.expectedDamage >= minDamage && row.clusterCount >= minSplash
    && !getDamageBlockReason(attacker, row.target);
  const active = activeFocusId(attacker, opts.atSec ?? opts.nowSec ?? 0);
  const held = active && scored.some(row => actorId(row.target) === active);
  const mark = held ? active : pendingSkillFocus(attacker, scored, def, opts.squadControl)
    || (opts.squadControl && scored.length > 1 && !def.includesMovement && !scored[0].killable
      && sharedTargetId(attacker, scored.filter(viable).map(row => row.target), opts.visionRoster, opts.nowSec, opts.atSec));
  if (!mark) return null;
  const marked = scored.find(row => actorId(row.target) === mark);
  if (!marked || !matchesLocalFight(attacker, marked.target)) return null;
  const chosen = (row, focusReason) => held ? { ...row, focusReason, previousFocusId: mark } : row;
  if (getDamageBlockReason(attacker, marked.target)) {
    const open = scored.find(viable);
    return open ? chosen(open, 'protected_switch') : null;
  }
  if (!viable(marked)) return null;
  if (!marked.killable) {
    const finisher = scored.find(row => row.killable && viable(row));
    if (finisher) return chosen(finisher, 'finish_switch');
    if (scored[0].clusterCount > marked.clusterCount || (scored[0].followUp && !marked.followUp)) return null;
  }
  return chosen(marked, 'focus_fire');
}

export function skillDecisionEvent(decision) {
  return {
    aiReason: decision?.reason || '',
    ...(decision?.supportThreat && { supportThreat: { ...decision.supportThreat } }),
    ...(decision?.focusReason && { focusReason: decision.focusReason, previousFocusId: decision.previousFocusId }),
  };
}

export function selectCharacterSkillAiDecision({
  attacker,
  defender,
  def,
  idx = 0,
  stage = 1,
  settings = {},
  splashTargets = [],
  supportTargets = [],
  estimateDamage = () => ({ damage: 0 }),
  opts = {},
} = {}) {
  if (!attacker || !defender || !def) {
    return { shouldUse: false, reason: 'missing_context', timing: getSkillTiming(def) };
  }

  const timing = getSkillTiming(def);
  opts = { ...opts, visionRoster: opts.visionRoster || [attacker, defender, ...splashTargets, ...supportTargets] };
  if (!opts.previewFuture && !canUseSkillByStatus(attacker, def)) return { shouldUse: false, reason: 'status_restriction', timing };
  if (!casterPassesHpCondition(attacker, def)) {
    return { shouldUse: false, reason: 'caster_hp_condition', timing };
  }

  if (isSupportSkill(def)) {
    const { scored, best } = selectSupportTarget({
      attacker,
      def,
      idx,
      settings,
      supportTargets,
      opts,
    });
    if (!best) return { shouldUse: false, reason: 'no_support_value', scored, timing };

    const useCondition = cleanText(def?.useCondition, 'auto');
    const casterHp = hpSnapshot(attacker);
    if (useCondition === 'defensive' && casterHp.ratio > 0.55 && actorId(best.target) === actorId(attacker)) {
      return { shouldUse: false, reason: 'defensive_condition_not_met', scored, timing };
    }

    return {
      shouldUse: true,
      reason: best.recentWound ? 'recent_wound' : best.supportThreat ? (def.type === 'shield_skill' ? 'ally_shield' : 'preemptive_heal') : useCondition !== 'auto' ? useCondition
        : def.statusEffects?.length ? 'support_status' : 'support_low_hp',
      ...(best.supportThreat && { supportThreat: best.supportThreat, rescue: best.rescue }),
      ...(def.type === 'heal_skill' && (best.lateAid || best.tiedHeal)
        && { healAtRisk: best.lateAid ? 'late' : 'simultaneous' }),
      ...(scored.length > 1 && opts.atSec === opts.nowSec && { supportOptions: scored.map(row => ({
        who: actorId(row.target), hp: row.target.hp, heal: row.healValue, late: !!row.lateAid,
        shieldHeld: !!row.skipShield, rescue: !!row.rescue, ...(row.aid.length && { priorAid: row.aid }),
      })) }),
      target: best.target,
      targetPriority: 'support_low_hp',
      targetScore: best.score,
      expectedDamage: 0,
      clusterCount: 0,
      lockToAttackTarget: false,
      supportTarget: true,
      timing,
    };
  }

  const lockToAttackTarget = def?.lockToAttackTarget !== false && isBasicAttackEnhanceSkill(def);
  const allCandidates = uniqueAliveTargets([defender, ...splashTargets])
    .filter((target) => actorId(target) !== actorId(attacker))
    .filter((target) => !areSameTeam(attacker, target))
    .filter((target) => isTargetInSkillRange(attacker, target, def, settings, opts))
    .filter((target) => targetPassesHpCondition(target, def));
  const candidates = lockToAttackTarget
    ? allCandidates.filter((target) => actorId(target) === actorId(defender))
    : allCandidates;

  if (!candidates.length) return { shouldUse: false, reason: 'no_target_in_range', timing };

  const priority = inferTargetPriority(def, stage);
  const useCondition = cleanText(def?.useCondition, 'auto');
  const resourceValue = getNetResourceGain(attacker, def);
  let scored = candidates
    .map((target) => scoreTarget({
      target,
      attacker,
      def,
      priority,
      candidates: allCandidates,
      damageInfo: estimateDamage(target),
      resourceValue,
      opts,
    }))
    .sort((a, b) => b.score - a.score);
  if (stage === 1 && def.includesMovement && def.movementMode === 'toward_target') {
    scored = guardRetreatDash(attacker, def, scored, opts, settings);
    if (!scored.length) return { shouldUse: false, reason: 'exposed_dash', timing };
  }
  const minExpectedDamage = useCondition === 'harass' ? 0 : Math.max(0, Number(def?.minExpectedDamage ?? 1));
  const minSplashTargets = Math.max(0, Math.floor(Number(def?.minSplashTargets || 0)));
  const selected = selectAllyInterception(attacker, supportTargets, scored, def, minSplashTargets, opts)
    || selectFocusedSkill(attacker, def, scored, opts, minExpectedDamage, minSplashTargets) || scored[0];
  const best = shareFinishingBlows(attacker, selected, scored, def, opts, minExpectedDamage, minSplashTargets);
  const utilityUseful = utilityIsWorthUsing(attacker, def, idx) || best.statusValue > 0 || resourceValue > 0 || best.movementValue > 0;
  const recastPressure = stage === 2 && Number(def?.recastWindowSec || 0) > 0;
  const casterHp = hpSnapshot(attacker);

  if (minSplashTargets > 0 && best.clusterCount < minSplashTargets) {
    return { shouldUse: false, reason: 'not_enough_splash_targets', scored, timing };
  }
  if (useCondition === 'finish' && !best.killable) {
    return { shouldUse: false, reason: 'finish_condition_not_met', scored, timing };
  }
  if (useCondition === 'defensive' && !utilityUseful && casterHp.ratio > 0.55) {
    return { shouldUse: false, reason: 'defensive_condition_not_met', scored, timing };
  }
  if (!utilityUseful && !recastPressure && best.expectedDamage < minExpectedDamage) {
    return { shouldUse: false, reason: 'low_expected_value', scored, timing };
  }

  return {
    shouldUse: true,
    reason: best.rescue ? 'ally_intercept' : best.killable ? 'killable' : useCondition !== 'auto' ? useCondition
      : best.followUp ? 'ally_control'
      : resourceValue > 0 && best.expectedDamage <= 0 ? 'resource_gain'
        : best.movementValue > 0 && best.expectedDamage <= 0 ? `movement_${best.movementMode}` : priority,
    target: best.target,
    targetPriority: priority,
    // 대상 지정·체력 조건·시야·사거리 검사를 이미 통과한 주 대상만 담는다.
    // 후속 광역 피해와 발동 시점의 다른 후보를 섞지 않는다.
    ...(opts.squadControl && opts.atSec === opts.nowSec && def.type === 'attack_skill'
      && (scored.length > 1 || opts.squadControl.pending.length) && {
      targetOptions: scored.map(row => ({
        who: actorId(row.target), hp: row.target.hp, shield: getShieldValue(row.target),
        damage: row.expectedDamage, killable: row.killable, splash: row.clusterCount,
        blocked: !!getDamageBlockReason(attacker, row.target, { type: def.damageType || 'skill' }),
        priorDamage: earlierSkillDamage(attacker, row.target, opts,
          Math.round((opts.atSec + timing.castDelaySec) * 1e6) / 1e6),
      })),
    }),
    ...(best.rescue && { supportThreat: best.supportThreat, rescue: true }),
    ...(best.focusReason && { focusReason: best.focusReason, previousFocusId: best.previousFocusId }),
    targetScore: best.score,
    expectedDamage: best.expectedDamage,
    clusterCount: best.clusterCount,
    movementValue: best.movementValue,
    movementMode: best.movementMode,
    lockToAttackTarget,
    timing,
  };
}
