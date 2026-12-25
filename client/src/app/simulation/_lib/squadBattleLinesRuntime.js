import { getCombatSpaceId } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { canActVoluntarilyByStatus } from '../../../utils/statusLogic.js';
import { ACTIVE_CHARACTER_SKILL_SLOTS, areCharacterSkillsEnabled, getCharacterSkillDef } from './characterSkillDefinitionRuntime.js';
import { canObserveActor, getSpatialPosition, getSpatialSkillRange, getSpatialStats, spatialDistance,
  SPATIAL_REGION_SIZE, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';
import { matchesLocalFight } from './squadFocusRuntime.js';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime.js';
import { areSameTeam } from './teamRuntime.js';

const EPS = 1e-6;
const idOf = row => String(row?._id || row?.id || '');

export function visibleThreats(actor, roster) {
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

// 이미 닿는 아군 치유·보호막의 사거리만 보존한다. 자기 전용 기술은 제외한다.
function supportReach(source, recipient, distance, settings) {
  let reach = Infinity;
  const keep = def => {
    const range = getSpatialSkillRange(source, def, settings);
    if (distance <= range + EPS) reach = Math.min(reach, range);
  };
  const cast = source._pendingCharacterCast;
  if (cast?.decision?.supportTarget && cast.targetId === idOf(recipient)) keep(cast.def);
  const skills = source.characterSkills || source.customSkills;
  for (const slot of ACTIVE_CHARACTER_SKILL_SLOTS) {
    const type = skills?.[slot]?.type;
    if (type !== 'heal_skill' && type !== 'shield_skill') continue;
    const def = getCharacterSkillDef(source, slot);
    if (def && def.supportTargetScope !== 'self') keep(def);
  }
  return reach;
}

// 전열은 표적과의 거리를 유지하며 후열 쪽으로 돌아선다. 한 걸음의 실제 이동량은
// 원호 양 끝의 직선 거리로 제한하며 다음 기본 공격의 사거리 안에 남는다.
function frontStep(from, enemy, ally, radius, stride) {
  const angle = Math.atan2(from.y - enemy.y, from.x - enemy.x);
  const turn = Math.atan2(ally.y - enemy.y, ally.x - enemy.x) - angle;
  const arc = Math.atan2(Math.sin(turn), Math.cos(turn));
  const delta = Math.min(Math.abs(arc), 2 * Math.asin(Math.min(1, stride / (2 * radius))));
  const next = angle + Math.sign(arc) * delta;
  return { x: enemy.x + radius * Math.cos(next), y: enemy.y + radius * Math.sin(next) };
}

// 이미 공격 중인 전열 뒤로 한 걸음씩 물러난다. 시야와 사거리, 상대가 두 이동
// 간격 동안 좁힐 수 있는 거리 중 가장 짧은 한계에서 멈춘다.
function rearStep(from, enemy, anchor, radius, stats, target) {
  const dx = from.x - enemy.x, dy = from.y - enemy.y;
  if (dx * (anchor.x - enemy.x) + dy * (anchor.y - enemy.y) <= 0) return null;
  const rival = getSpatialStats(target);
  if (rival.attackRange >= stats.attackRange) return null;
  const front = Math.hypot(anchor.x - enemy.x, anchor.y - enemy.y);
  const end = Math.min(stats.attackRange, stats.sightRange,
    Math.max(front, rival.attackRange) + 2 * SPATIAL_STEP_SEC * rival.moveSpeed);
  if (end <= radius + EPS) return null;
  return { x: enemy.x + dx * end / radius, y: enemy.y + dy * end / radius };
}

export function planSquadBattleLine(actor, target, roster, stats, nowSec, span, settings, threats) {
  if (settings?.teamCombatEnabled === false || !matchesLocalFight(actor, target)) return null;
  const radius = spatialDistance(actor, target);
  if (!(radius > EPS && radius <= Math.min(stats.attackRange, stats.sightRange) + EPS)) return null;
  const front = stats.attackRange <= 2;
  const allies = [], anchors = [];
  for (const member of roster) {
    if (idOf(member) === idOf(actor) || member.hp <= 0 || !areSameTeam(actor, member)
      || isDimensionRiftDefeated(member) || !Number.isFinite(spatialDistance(actor, member))) continue;
    allies.push(member);
    if (!matchesLocalFight(member, target) || member._wildlifeHunt || isAiRecoveryLocked(member, nowSec)
      || !canActVoluntarilyByStatus(member) || Number(member._actionReadyAtSec || 0) > nowSec) continue;
    const reach = getSpatialStats(member).attackRange;
    const distance = spatialDistance(member, target);
    if ((reach <= 2) === front || distance > reach + EPS || (front ? distance <= radius : distance >= radius)) continue;
    anchors.push({ member, distance });
  }
  const anchor = anchors.sort((a, b) => a.distance - b.distance || idOf(a.member).localeCompare(idOf(b.member)))[0]?.member;
  if (!anchor) return null;
  const from = getSpatialPosition(actor), enemy = getSpatialPosition(target), ally = getSpatialPosition(anchor);
  const stride = stats.moveSpeed * span;
  const goal = front ? frontStep(from, enemy, ally, radius, stride) : rearStep(from, enemy, ally, radius, stats, target);
  if (!goal) return null;
  const length = Math.hypot(goal.x - from.x, goal.y - from.y);
  if (length <= EPS) return null;
  const dx = (goal.x - from.x) / length, dy = (goal.y - from.y) / length;
  let travel = Math.min(stride, length);
  if (areCharacterSkillsEnabled(settings)) for (const member of allies) {
    const distance = spatialDistance(actor, member);
    const range = Math.min(supportReach(actor, member, distance, settings), supportReach(member, actor, distance, settings));
    if (!Number.isFinite(range)) continue;
    const point = getSpatialPosition(member);
    const along = (point.x - from.x) * dx + (point.y - from.y) * dy;
    travel = Math.min(travel, along + Math.sqrt(Math.max(0, along ** 2 + range ** 2 - distance ** 2)));
  }
  const x = from.x + travel * dx, y = from.y + travel * dy;
  if (!(travel > EPS) || x < 0 || x > SPATIAL_REGION_SIZE || y < 0 || y > SPATIAL_REGION_SIZE) return null;
  const endX = Math.round(x * 1e6) / 1e6, endY = Math.round(y * 1e6) / 1e6;
  if (Math.hypot(endX - enemy.x, endY - enemy.y) > Math.min(stats.attackRange, stats.sightRange) + EPS) return null;
  // 종점뿐 아니라 이동 중 다른 적의 사거리 안으로 진입하는 경로도 제외한다.
  for (const threat of threats || visibleThreats(actor, roster)) {
    // 곧 발동할 광역기에 두 대원이 함께 맞게 되는 접근도 피한다.
    const cast = threat.row._pendingCharacterCast;
    if (cast?.def?.type === 'attack_skill' && cast.def.radius > 0
      && cast.releaseAtSec > nowSec && cast.releaseAtSec <= nowSec + 2 * SPATIAL_STEP_SEC) {
      for (const member of allies) {
        if (cast.targetId !== idOf(actor) && cast.targetId !== idOf(member)) continue;
        const center = getSpatialPosition(member);
        if (spatialDistance(actor, member) > cast.def.radius + EPS
          && Math.hypot(endX - center.x, endY - center.y) <= cast.def.radius + EPS) return null;
      }
    }
    if (idOf(threat.row) === idOf(target) && threat.gap <= EPS) continue;
    const point = getSpatialPosition(threat.row);
    const along = (point.x - from.x) * dx + (point.y - from.y) * dy;
    const step = Math.max(0, Math.min(travel, along));
    if (Math.hypot(point.x - from.x - dx * step, point.y - from.y - dy * step) < Math.min(threat.reach, threat.distance) - EPS) return null;
  }
  const targetId = idOf(target);
  const squadReason = front ? 'front_cover' : actor.erRole === 'support' ? 'support_spacing' : 'rear_spacing';
  actor._spatialMotion = { x, y, zoneId: from.zoneId, combatSpaceId: getCombatSpaceId(actor), stopRange: 0,
    reason: 'battle_line', squadReason, targetId, guardId: idOf(anchor) };
  return { actorId: idOf(actor), targetId, atSec: Math.round((nowSec + span) * 1e6) / 1e6, actionType: 'approach' };
}
