import { areSameTeam } from './teamRuntime.js';
import { canMoveByStatus, canUseSkillByStatus, isTargetableByStatus } from '../../../utils/statusLogic.js';
import { ACTIVE_CHARACTER_SKILL_SLOTS, areCharacterSkillsEnabled, getCharacterSkillDef } from './characterSkillDefinitionRuntime.js';
import { canPaySkillResource } from './uniqueResourceRuntime.js';
import { getCombatSpaceId } from '../../../utils/combatSpaceLogic.js';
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

// A short step may bring a wounded ally within healing range. The ordinary
// skill scheduler still decides whether to cast and pays the entire cost.
function assistStep(actor, roster, settings, nowSec, stride) {
  if (!areCharacterSkillsEnabled(settings) || (actor.erRole !== 'support'
    && !ACTIVE_CHARACTER_SKILL_SLOTS.some(slot => actor.characterSkills?.[slot]?.supportTargetScope === 'ally'))) return null;
  const wounded = roster.filter(row => localAlly(actor, row) && isTargetableByStatus(row)
    && row.hp < row.maxHp && canObserveActor(actor, row, roster))
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || idOf(a).localeCompare(idOf(b)));
  if (!wounded.length) return null;
  for (const slot of ACTIVE_CHARACTER_SKILL_SLOTS) {
    const def = getCharacterSkillDef(actor, slot);
    if (!def || def.supportTargetScope === 'self' || !def.heal?.some(v => v > 0)
      || actor.skillState?.[slot]?.cooldownUntil > nowSec || !canUseSkillByStatus(actor, def)
      || !canPaySkillResource(actor, def)) continue;
    const range = getSpatialSkillRange(actor, def, settings);
    const ally = wounded.find(row => spatialDistance(actor, row) <= range + stride);
    if (!ally) continue;
    const distance = spatialDistance(actor, ally);
    if (distance <= range + 1e-6) return null;
    const from = getSpatialPosition(actor), to = getSpatialPosition(ally);
    const t = (distance - range) / distance;
    return { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y),
      reason: 'assist_position', targetId: idOf(ally) };
  }
  return null;
}

// Only the first two movement ticks of an actual basic cooldown are usable.
// Stop before the next shot, retain sight and reach, and let the normal
// movement integrator enforce speed, crowd control and elapsed time.
export function planSquadSpacing(actor, target, roster, stats, nowSec, settings) {
  const fired = actor._lastBasicAttackAtSec;
  if (!Number.isFinite(fired) || fired > nowSec || actor._basicAttackReadyAtSec <= nowSec
    || nowSec - fired >= 2 * SPATIAL_STEP_SEC || !canMoveByStatus(actor)
    || getSpatialMoveDelay(actor, nowSec) > 0 || !isTargetableByStatus(target)) return null;
  const span = Math.min(SPATIAL_STEP_SEC, actor._basicAttackReadyAtSec - nowSec, fired + 2 * SPATIAL_STEP_SEC - nowSec);
  if (!(span > 1e-6)) return null;
  const stride = stats.moveSpeed * span;
  const assist = assistStep(actor, roster, settings, nowSec, stride);
  if (!assist && stats.attackRange <= 2) return null;
  const from = getSpatialPosition(actor);
  const threats = [];
  for (const row of roster) {
    if (row.hp <= 0 || areSameTeam(actor, row) || isDimensionRiftDefeated(row)) continue;
    const distance = spatialDistance(actor, row);
    if (!Number.isFinite(distance) || !canObserveActor(actor, row, roster)) continue;
    const reach = getSpatialStats(row).attackRange;
    threats.push({ row, reach, distance, gap: distance - reach });
  }
  const danger = threats.filter(t => t.gap < stride && t.reach + .5 < stats.attackRange)
    .sort((a, b) => a.gap - b.gap || idOf(a.row).localeCompare(idOf(b.row)))[0];
  if (!assist && !danger) return null;
  const candidates = assist ? [assist] : [];
  if (danger) {
    const point = getSpatialPosition(danger.row);
    const away = Math.atan2(from.y - point.y, from.x - point.x);
    for (const angle of [away, away + Math.PI / 2, away - Math.PI / 2]) {
      candidates.push({ x: from.x + stride * Math.cos(angle), y: from.y + stride * Math.sin(angle), reason: 'keep_distance' });
    }
  }
  const distanceAt = (point, row) => {
    const to = getSpatialPosition(row);
    return Math.hypot(point.x - to.x, point.y - to.y);
  };
  for (const point of candidates) {
    if (point.x < 0 || point.x > SPATIAL_REGION_SIZE || point.y < 0 || point.y > SPATIAL_REGION_SIZE
      || distanceAt(point, target) > Math.min(stats.attackRange, stats.sightRange)
      || danger && distanceAt(point, danger.row) <= danger.distance + 1e-6) continue;
    if (threats.some(t => distanceAt(point, t.row) < Math.min(t.reach + stride, t.distance) - 1e-6)) continue;
    const targetId = point.targetId || idOf(target);
    actor._spatialMotion = { ...point, targetId, zoneId: from.zoneId, combatSpaceId: getCombatSpaceId(actor), stopRange: 0 };
    return { actorId: idOf(actor), targetId, atSec: Math.round((nowSec + span) * 1e6) / 1e6, actionType: 'approach' };
  }
  return null;
}
