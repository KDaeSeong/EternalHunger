import { areSameTeam } from './teamRuntime.js';
import { canMoveByStatus, canUseSkillByStatus, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { ACTIVE_CHARACTER_SKILL_SLOTS, areCharacterSkillsEnabled, getCharacterSkillDef, getCharacterSkillLevel } from './characterSkillDefinitionRuntime.js';
import { canApproachForHeal } from './characterSkillAiRuntime.js';
import { getCharacterCastInvalidReason } from './characterCastRuntime.js';
import { supportUtilityAmounts } from './squadSupportRuntime.js';
import { canPaySkillResource } from './uniqueResourceRuntime.js';
import { getCombatSpaceId, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { canObserveActor, getSpatialMoveDelay, getSpatialPosition, getSpatialSkillRange, getSpatialStats,
  spatialDistance, SPATIAL_REGION_SIZE, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';

const idOf = row => String(row?._id || row?.id || '');
const localAlly = (actor, member) => idOf(actor) !== idOf(member) && Number(member.hp) > 0
  && !isDimensionRiftDefeated(member) && areSameTeam(actor, member) && Number.isFinite(spatialDistance(actor, member));

// The scheduler already filtered by sight, space and combat intent. Permit
// one extra movement tick for an ally's mark or to intercept a back-line dive.
export function chooseSquadApproach(actor, candidates, roster, stats, evidence) {
  const immediatelyAvailable = candidates.filter(row => !row.delay);
  const pool = immediatelyAvailable.length ? immediatelyAvailable : candidates;
  const ordered = pool.map(({ target }) => ({ target, distance: spatialDistance(actor, target) }))
    .sort((a, b) => a.distance - b.distance);
  const nearest = ordered[0];
  if (ordered.length === 1) return nearest.target;
  const close = ordered.filter(row => row.distance <= nearest.distance + stats.moveSpeed * SPATIAL_STEP_SEC);
  const mark = close.find(row => idOf(row.target) === actor._combatIntent?.focusTargetId);
  if (mark) {
    if (evidence) evidence.squadReason = 'close_on_mark';
    return mark.target;
  }
  if (close.length > 1) {
    const rear = roster.filter(row => localAlly(actor, row) && getSpatialStats(row).attackRange > stats.attackRange);
    for (const { target } of close) {
      const exposed = rear.find(ally => spatialDistance(ally, target) <= getSpatialStats(target).attackRange);
      if (exposed) {
        if (evidence) {
          evidence.squadReason = 'guard_rear';
          evidence.guardId = idOf(exposed);
        }
        return target;
      }
    }
  }
  return nearest.target;
}

const distanceAt = (point, row) => {
  const to = getSpatialPosition(row);
  return Math.hypot(point.x - to.x, point.y - to.y);
};

function visibleThreats(actor, roster) {
  const threats = [];
  for (const row of roster) {
    if (row.hp <= 0 || areSameTeam(actor, row) || isDimensionRiftDefeated(row)) continue;
    const distance = spatialDistance(actor, row);
    if (!Number.isFinite(distance) || !canObserveActor(actor, row, roster)) continue;
    const reach = getSpatialStats(row).attackRange;
    threats.push({ row, reach, distance, gap: distance - reach });
  }
  return threats;
}

// 시야에 있는 다른 팀의 공격 범위를 가로지르는 추격만 한 걸음 우회한다.
// 표적과 마지막 목격 위치를 보존하고 정상 이동 시간 안에 가까워지는 경로만 쓴다.
export function steerSquadPursuit(actor, target, roster, stats, nowSec) {
  const motion = actor._spatialMotion;
  if (motion?.reason !== 'approach' || motion.guardId || getCombatSpaceId(actor) !== WORLD_COMBAT_SPACE
    || !roster.some(row => row.hp > 0 && row.zoneId === actor.zoneId
      && !areSameTeam(actor, row) && !areSameTeam(target, row))
    || getSpatialMoveDelay(actor, nowSec) > 0 || !roster.some(row => localAlly(actor, row))) return;
  const from = getSpatialPosition(actor);
  const distance = spatialDistance(actor, target);
  const stride = Math.min(distance - motion.stopRange, stats.moveSpeed * SPATIAL_STEP_SEC);
  if (!from || !(stride > 1e-6)) return;
  const crossfire = visibleThreats(actor, roster).filter(t => !areSameTeam(target, t.row) && t.gap < stride);
  if (!crossfire.length) return;
  const direction = Math.atan2(motion.y - from.y, motion.x - from.x);
  const clear = (dx, dy) => crossfire.every(t => {
    const enemy = getSpatialPosition(t.row);
    const along = (enemy.x - from.x) * dx + (enemy.y - from.y) * dy;
    const step = Math.max(0, Math.min(stride, along));
    return Math.hypot(enemy.x - from.x - step * dx, enemy.y - from.y - step * dy) >= Math.min(t.reach, t.distance) - 1e-6;
  });
  if (clear(Math.cos(direction), Math.sin(direction))) return;
  for (const offset of [Math.PI / 4, -Math.PI / 4, Math.PI / 3, -Math.PI / 3]) {
    const dx = Math.cos(direction + offset), dy = Math.sin(direction + offset);
    const x = from.x + stride * dx, y = from.y + stride * dy;
    if (x < 0 || x > SPATIAL_REGION_SIZE || y < 0 || y > SPATIAL_REGION_SIZE || !clear(dx, dy)
      || Math.hypot(x - motion.x, y - motion.y) >= distance - 1e-6) continue;
    Object.assign(motion, { x, y, stopRange: 0, squadReason: 'avoid_crossfire' });
    return;
  }
}

// 적에게 접근하거나 평타를 기다리는 시간에 최대 두 걸음 내의 치유 위치를 찾는다.
// 이동은 한 걸음씩 재검토하고, 이미 닿는 공격과 즉시 쓸 수 있는 기술을 미루지 않는다.
export function planSquadAssist(actor, target, roster, stats, nowSec, settings, untilSec = Infinity) {
  const skills = actor.characterSkills || actor.customSkills;
  const prior = actor._spatialMotion?.reason === 'assist_position' ? actor._spatialMotion.assistUntilSec : undefined;
  const assistUntilSec = Math.min(prior ?? Infinity, nowSec + 2 * SPATIAL_STEP_SEC, untilSec);
  const budget = assistUntilSec - nowSec;
  if (!(budget > 1e-6) || !areCharacterSkillsEnabled(settings) || (actor.erRole !== 'support'
    && !ACTIVE_CHARACTER_SKILL_SLOTS.some(slot => skills?.[slot]?.type === 'heal_skill' && skills[slot].supportTargetScope !== 'self'))
    || !canMoveByStatus(actor) || getSpatialMoveDelay(actor, nowSec) > 0) return null;
  const wounded = roster.filter(row => localAlly(actor, row) && isTargetableByStatus(row)
    && row.hp < row.maxHp && canObserveActor(actor, row, roster))
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || idOf(a).localeCompare(idOf(b)));
  if (!wounded.length) return null;
  const from = getSpatialPosition(actor);
  const span = Math.min(SPATIAL_STEP_SEC, budget);
  const reach = spatialDistance(actor, target) <= stats.attackRange + 1e-6
    ? Math.min(stats.attackRange, stats.sightRange) : Math.max(stats.sightRange, spatialDistance(actor, target));
  const opts = { nowSec, visionRoster: roster,
    validCast: (source, cast) => !getCharacterCastInvalidReason(source, cast, roster, settings) };
  let threats;
  for (const slot of ACTIVE_CHARACTER_SKILL_SLOTS) {
    const def = getCharacterSkillDef(actor, slot);
    if (def?.type !== 'heal_skill' || def.supportTargetScope === 'self'
      || actor.skillState?.[slot]?.cooldownUntil > nowSec || !canUseSkillByStatus(actor, def)
      || !canPaySkillResource(actor, def)) continue;
    const range = getSpatialSkillRange(actor, def, settings);
    for (const ally of wounded) {
      const distance = spatialDistance(actor, ally), gap = distance - range;
      if (gap <= 1e-6 || gap > stats.moveSpeed * budget + 1e-6) continue;
      const atSec = nowSec + Math.min(budget, Math.ceil(gap / (stats.moveSpeed * SPATIAL_STEP_SEC)) * SPATIAL_STEP_SEC);
      if (!canApproachForHeal(actor, ally, def, getCharacterSkillLevel(actor, slot) - 1, { ...opts, atSec })) continue;
      const to = getSpatialPosition(ally);
      const dx = (to.x - from.x) / distance, dy = (to.y - from.y) / distance;
      const step = meters => ({ x: from.x + dx * meters, y: from.y + dy * meters });
      const end = step(gap);
      if (distanceAt(end, target) > reach + 1e-6) continue;
      threats ??= visibleThreats(actor, roster);
      // 양 끝이 안전해 보여도 도중에 적의 공격 범위를 가로지르는 경로는 제외한다.
      if (threats.some(t => {
        const enemy = getSpatialPosition(t.row);
        const along = (enemy.x - from.x) * dx + (enemy.y - from.y) * dy;
        const closest = step(Math.max(0, Math.min(gap, along)));
        return distanceAt(closest, t.row) < Math.min(t.reach, t.distance) - 1e-6;
      })) continue;
      const targetId = idOf(ally);
      actor._spatialMotion = { ...step(Math.min(gap, stats.moveSpeed * span)), targetId,
        zoneId: from.zoneId, combatSpaceId: getCombatSpaceId(actor), stopRange: 0, reason: 'assist_position', assistUntilSec };
      return { actorId: idOf(actor), targetId, atSec: Math.round((nowSec + span) * 1e6) / 1e6, actionType: 'approach' };
    }
  }
  return null;
}

// 치유 발동 직전 한 걸음에서만 자발적인 추격의 종점을 사거리 원과의 교점으로 제한한다.
// 다음 판단에서 원래 추격 경로를 다시 계산한다. 강제 이동과 위험 회피는 계속 우선한다.
export function keepPendingHealInRange(medic, roster, nowSec, settings) {
  const cast = medic._pendingCharacterCast;
  if (cast?.def?.type !== 'heal_skill' || !cast.decision?.supportTarget || cast.targetId === idOf(medic)
    || !(cast.releaseAtSec > nowSec && cast.releaseAtSec <= nowSec + SPATIAL_STEP_SEC + 1e-6)) return;
  const ally = roster.find(row => idOf(row) === cast.targetId);
  const motion = ally?._spatialMotion;
  if (motion?.reason !== 'approach' || motion.guardId || !localAlly(medic, ally) || !(ally.hp < ally.maxHp)
    || getCharacterCastInvalidReason(medic, cast, roster, settings)
    || !supportUtilityAmounts(medic, ally, cast.def, cast.level - 1).healAmount) return;
  const from = getSpatialPosition(ally), center = getSpatialPosition(medic);
  const length = distanceAt(motion, ally);
  if (length <= motion.stopRange) return;
  const dx = (motion.x - from.x) / length, dy = (motion.y - from.y) / length;
  const projection = (center.x - from.x) * dx + (center.y - from.y) * dy;
  const range = getSpatialSkillRange(medic, cast.def, settings);
  const within = Math.max(0, projection + Math.sqrt(Math.max(0, projection ** 2 + range ** 2 - spatialDistance(medic, ally) ** 2)));
  const travel = Math.min(length - motion.stopRange, getSpatialStats(ally).moveSpeed * (cast.releaseAtSec - nowSec));
  if (travel <= within + 1e-6) return;
  const end = { x: from.x + travel * dx, y: from.y + travel * dy };
  if (visibleThreats(ally, roster).some(t => t.gap <= 0 && distanceAt(end, t.row) > t.distance + 1e-6)) return;
  motion.stopRange = length - within;
}

// Only the first two movement ticks of an actual basic cooldown are usable.
// Stop before the next shot, retain sight and reach, and let the normal
// movement integrator enforce speed, crowd control and elapsed time.
export function planSquadSpacing(actor, target, roster, stats, nowSec) {
  const fired = actor._lastBasicAttackAtSec;
  if (!Number.isFinite(fired) || fired > nowSec || actor._basicAttackReadyAtSec <= nowSec
    || nowSec - fired >= 2 * SPATIAL_STEP_SEC || !canMoveByStatus(actor)
    || getSpatialMoveDelay(actor, nowSec) > 0 || !isTargetableByStatus(target)) return null;
  const span = Math.min(SPATIAL_STEP_SEC, actor._basicAttackReadyAtSec - nowSec, fired + 2 * SPATIAL_STEP_SEC - nowSec);
  if (!(span > 1e-6)) return null;
  const stride = stats.moveSpeed * span;
  if (stats.attackRange <= 2) return null;
  const from = getSpatialPosition(actor);
  const threats = visibleThreats(actor, roster);
  const danger = threats.filter(t => t.gap < stride && t.reach + .5 < stats.attackRange)
    .sort((a, b) => a.gap - b.gap || idOf(a.row).localeCompare(idOf(b.row)))[0];
  if (!danger) return null;
  const away = Math.atan2(from.y - getSpatialPosition(danger.row).y, from.x - getSpatialPosition(danger.row).x);
  for (const angle of [away, away + Math.PI / 2, away - Math.PI / 2]) {
    const point = { x: from.x + stride * Math.cos(angle), y: from.y + stride * Math.sin(angle), reason: 'keep_distance' };
    if (point.x < 0 || point.x > SPATIAL_REGION_SIZE || point.y < 0 || point.y > SPATIAL_REGION_SIZE
      || distanceAt(point, target) > Math.min(stats.attackRange, stats.sightRange)
      || distanceAt(point, danger.row) <= danger.distance + 1e-6) continue;
    if (threats.some(t => distanceAt(point, t.row) < Math.min(t.reach + stride, t.distance) - 1e-6)) continue;
    const targetId = idOf(target);
    actor._spatialMotion = { ...point, targetId, zoneId: from.zoneId, combatSpaceId: getCombatSpaceId(actor), stopRange: 0 };
    return { actorId: idOf(actor), targetId, atSec: Math.round((nowSec + span) * 1e6) / 1e6, actionType: 'approach' };
  }
  return null;
}
