import { getCombatMapId, getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { canObserveActor, getSpatialStats, spatialDistance, SPATIAL_REGION_SIZE, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';
import { getRetreatExit } from './retreatDecisionMemoryRuntime.js';
import { visibleThreats } from './squadBattleLinesRuntime.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import { areSameTeam, getActorTeamId } from './teamRuntime.js';

const idOf = actor => String(actor._id || actor.id || '');
const coordinate = value => Math.round(Math.max(0, Math.min(SPATIAL_REGION_SIZE, value)) * 1e6) / 1e6;
const EPS = 1e-6;
const directions = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);

// Check the entire segment against current, observed enemy positions. A step
// starting inside attack range may not move any closer to that attacker.
function safeGap(from, x, y, threats) {
  const dx = x - from.x, dy = y - from.y, length2 = dx * dx + dy * dy;
  if (!length2) return -Infinity;
  let gap = Infinity;
  for (const threat of threats) {
    const rx = threat.row._spatial.x - from.x, ry = threat.row._spatial.y - from.y;
    const at = Math.max(0, Math.min(1, (rx * dx + ry * dy) / length2));
    if (Math.hypot(rx - dx * at, ry - dy * at) + EPS < Math.min(threat.distance, threat.reach)) return -Infinity;
    gap = Math.min(gap, Math.hypot(rx - dx, ry - dy) - threat.reach);
  }
  return gap;
}

function nextPoint(actor) {
  const point = actor._spatial, motion = actor._spatialMotion;
  if (!motion || actor._pendingCharacterCast || motion.zoneId !== point.zoneId) return point;
  const dx = motion.x - point.x, dy = motion.y - point.y, distance = Math.hypot(dx, dy);
  if (!distance) return point;
  const step = Math.min(Math.max(0, distance - motion.stopRange), getSpatialStats(actor).moveSpeed * SPATIAL_STEP_SEC);
  return { x: coordinate(point.x + dx * step / distance), y: coordinate(point.y + dy * step / distance) };
}

const distanceTo = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const turns = [1, 2, 3, 4, 5].flatMap(i => [i, -i]).map(i =>
  [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)]);

// Keep both the ordinary patrol destination and the distance paid for this
// step. An ally may be stationary or partway through its own scheduled step.
// Staying no farther away at both endpoints preserves support in either case.
function guardRetreatPatrol(actor, roster) {
  if (squadStrategy(actor) !== 'avoid' || !getRetreatExit(actor)) return;
  const threats = visibleThreats(actor, roster);
  if (!threats.length) return;
  const from = actor._spatial, goal = actor._spatialMotion, normal = nextPoint(actor);
  const dx = normal.x - from.x, dy = normal.y - from.y;
  if ((!dx && !dy) || safeGap(from, normal.x, normal.y, threats) !== -Infinity) return;
  const links = [];
  for (const ally of roster) {
    if (ally === actor || !(ally.hp > 0) || !areSameTeam(actor, ally) || isDimensionRiftDefeated(ally)) continue;
    const distance = spatialDistance(actor, ally);
    if (!Number.isFinite(distance)) continue;
    for (const point of [ally._spatial, nextPoint(ally)]) {
      links.push({ point, limit: Math.min(distance, distanceTo(normal, point)) });
    }
  }
  if (!links.length) return;
  const remaining = distanceTo(goal, from);
  let best = Math.min(...threats.map(t => distanceTo(normal, t.row._spatial) - t.reach));
  for (const [cos, sin] of turns) {
    const x = from.x + cos * dx - sin * dy, y = from.y + sin * dx + cos * dy;
    if (x < 0 || y < 0 || x > SPATIAL_REGION_SIZE || y > SPATIAL_REGION_SIZE) continue;
    const step = { x: coordinate(x), y: coordinate(y) };
    if (distanceTo(step, goal) >= remaining - EPS || links.some(link => distanceTo(step, link.point) > link.limit + EPS)) continue;
    const gap = safeGap(from, step.x, step.y, threats);
    if (gap > best + EPS) {
      best = gap;
      actor._spatialMotion = { ...goal, ...step, patrol: goal.patrol || goal, squadReason: 'avoid_contact' };
    }
  }
}

// A patient still locked after retreat or revival cannot follow a departing patrol.
// Stay on the near side of the patient until movement unlocks. Never turn
// back through a visible attack or interrupt an evasive step to do this.
function coverRecoveringAlly(actor, patients, roster) {
  const motion = actor._spatialMotion;
  if (motion.squadReason === 'avoid_contact' || getCombatSpaceId(actor) !== WORLD_COMBAT_SPACE) return;
  const ally = patients.find(row => row !== actor && row.zoneId === actor.zoneId
    && areSameTeam(actor, row) && canObserveActor(actor, row, roster));
  if (!ally) return;
  const normal = nextPoint(actor), distance = spatialDistance(actor, ally), patient = ally._spatial;
  if (!(distance > 0) || !Number.isFinite(distance) || distanceTo(normal, patient) <= Math.max(3, distance) + EPS) return;
  const from = actor._spatial;
  const step = Math.min(distance - 2.1, distanceTo(from, normal));
  if (!(step > 0)) return;
  const x = coordinate(from.x + (patient.x - from.x) * step / distance);
  const y = coordinate(from.y + (patient.y - from.y) * step / distance);
  const threats = visibleThreats(actor, roster);
  if (threats.some(t => t.gap <= 0) || safeGap(from, x, y, threats) === -Infinity) return;
  actor._spatialMotion = { ...motion, x, y, patrol: motion.patrol || motion, escortId: idOf(ally) };
}

// A separated scout may skirt a visible group. Do not turn a search into
// an escape when the last survivor has no living team to rejoin.
function skirtThreats(actor, roster) {
  if (getCombatSpaceId(actor) !== WORLD_COMBAT_SPACE) return;
  let separated = false;
  for (const member of roster) {
    if (member === actor || !(member.hp > 0) || !areSameTeam(actor, member)
      || !shareCombatSpace(actor, member) || isDimensionRiftDefeated(member)) continue;
    if (String(member.zoneId) === String(actor.zoneId)) return guardRetreatPatrol(actor, roster);
    separated = true;
  }
  if (!separated) return;
  const threats = visibleThreats(actor, roster);
  if (!threats.length || (threats.length === 1 && !getRetreatExit(actor) && squadStrategy(actor) !== 'avoid')) return;
  const nearest = Math.min(...threats.map(t => t.gap));
  const stride = getSpatialStats(actor).moveSpeed * SPATIAL_STEP_SEC;
  if (nearest > stride * 2) return;
  const from = actor._spatial, patrol = actor._spatialMotion;
  let best = nearest;
  // Take one paid step. Do not cross another enemy's reach to avoid the first.
  for (const [ux, uy] of directions) {
    const x = coordinate(from.x + ux * stride), y = coordinate(from.y + uy * stride);
    const gap = safeGap(from, x, y, threats);
    if (gap > best + 1e-6) {
      best = gap;
      actor._spatialMotion = { ...patrol, x, y, patrol, squadReason: 'avoid_contact' };
    }
  }
}

// A close formation can step away from a visible group together at the
// slowest member's pace. Leave an active fight and an incomplete group alone.
function coverLanding(group, roster) {
  if (!group.every(row => getRetreatExit(row) && !row._combatIntent)
    || !group.some(row => squadStrategy(row) === 'avoid' || row.hp < row.maxHp)) return false;
  const [leader] = group;
  if (roster.some(other => other.hp > 0 && other.zoneId === leader.zoneId && !isDimensionRiftDefeated(other)
    && shareCombatSpace(other, leader) && areSameTeam(other, leader) && !group.includes(other))) return false;
  const threats = visibleThreats(leader, roster);
  if (threats.length < group.length) return false;
  const stride = Math.min(...group.map(row => getSpatialStats(row).moveSpeed)) * SPATIAL_STEP_SEC;
  const exposed = group.map(row => {
    const from = row._spatial;
    return { from, threats: threats.map(t => ({ ...t, distance: distanceTo(from, t.row._spatial) })) };
  });
  let best = Math.min(...exposed.flatMap(member => member.threats.map(t => t.distance - t.reach)));
  if (best > 2 * stride) return false;
  // After a simultaneous arrival, a straggler may be out of healing range.
  // Close the gap only when every step is safe and nobody loses support.
  const points = exposed.map(member => member.from);
  const spread = Math.max(...points.flatMap(a => points.map(b => distanceTo(a, b))));
  if (spread > 5) {
    const moves = exposed.map(({ from, threats: nearby }) => {
      const gap = Math.min(...nearby.map(t => t.distance - t.reach));
      let far = Math.max(...points.map(b => distanceTo(from, b)));
      let goal = from;
      for (const [ux, uy] of directions) {
        const p = { x: coordinate(from.x + ux * stride), y: coordinate(from.y + uy * stride) };
        const next = Math.max(...points.map(b => distanceTo(p, b)));
        if (next + EPS >= far || safeGap(from, p.x, p.y, nearby) < Math.min(gap, stride)) continue;
        far = next;
        goal = p;
      }
      return goal;
    });
    if (moves.every((p, i) => moves.every((q, j) => i === j || (distanceTo(p, q) > 2
      && distanceTo(p, q) <= Math.max(5, distanceTo(points[i], points[j])) && distanceTo(p, q) < spread - EPS)))) {
      for (const [i, row] of group.entries()) {
        const patrol = row._spatialMotion;
        row._spatialMotion = { ...patrol, patrol, squadReason: 'avoid_contact', x: moves[i].x, y: moves[i].y };
      }
      return true;
    }
    return false;
  }
  let step;
  for (const [ux, uy] of directions) {
    const dx = ux * stride, dy = uy * stride;
    let gap = Infinity;
    for (const member of exposed) {
      const { x, y } = member.from;
      if (x + dx < 0 || x + dx > SPATIAL_REGION_SIZE || y + dy < 0 || y + dy > SPATIAL_REGION_SIZE) {
        gap = -Infinity;
        break;
      }
      gap = Math.min(gap, safeGap(member.from, x + dx, y + dy, member.threats));
    }
    if (gap > best + EPS) {
      best = gap;
      step = { dx, dy };
    }
  }
  if (!step) return false;
  for (const row of group) {
    const patrol = row._spatialMotion;
    row._spatialMotion = { ...patrol, patrol, squadReason: 'avoid_contact',
      x: coordinate(row._spatial.x + step.dx), y: coordinate(row._spatial.y + step.dy) };
  }
  return true;
}

// Only actors already scheduled for voluntary exploration can form a patrol.
// Keep the short-range fighter in front. The others follow on opposite flanks
// using the leader's next step, never an unseen opponent's position.
export function alignSpatialPatrols(patrols, roster, nowSec, reviewLanding = false) {
  const groups = new Map();
  for (const actor of patrols) {
    const team = getActorTeamId(actor);
    if (!team) continue;
    const key = JSON.stringify([team, getCombatMapId(actor), actor._spatial.zoneId, getCombatSpaceId(actor)]);
    const group = groups.get(key);
    if (group) group.push(actor);
    else groups.set(key, [actor]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) {
      skirtThreats(group[0], roster);
      continue;
    }
    if (reviewLanding && coverLanding(group, roster)) continue;
    const squad = group.map(actor => ({ actor, ...getSpatialStats(actor) }))
      .sort((a, b) => a.attackRange - b.attackRange || idOf(a.actor).localeCompare(idOf(b.actor)));
    const { actor: lead, moveSpeed } = squad[0];
    const from = lead._spatial;
    const dx = lead._spatialMotion.x - from.x, dy = lead._spatialMotion.y - from.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.01) continue;
    const ux = dx / distance, uy = dy / distance;
    const advance = Math.min(distance, moveSpeed * SPATIAL_STEP_SEC);
    for (let i = 1; i < squad.length; i++) {
      const { actor, attackRange } = squad[i];
      // Keep the flanks outside the common 2 m splash radius but still
      // within 5 m of each other for a normal supporting cast.
      const lateral = (i % 2 ? 1 : -1) * 2.1 * Math.ceil(i / 2);
      const along = advance - Math.min(1.5, attackRange / 3);
      const patrol = actor._spatialMotion;
      actor._spatialMotion = { ...patrol, escortId: idOf(lead), patrol,
        x: coordinate(from.x + ux * along - uy * lateral),
        y: coordinate(from.y + uy * along + ux * lateral) };
    }
    for (const { actor } of squad) guardRetreatPatrol(actor, roster);
  }
  const patients = roster.filter(row => row._recentCombatUntil > nowSec && row.hp > 0 && row.hp < row.maxHp
    && !isDimensionRiftDefeated(row) && (getRetreatExit(row) || (reviewLanding && row._recentCombatReason === 'revive')));
  if (patients.length) for (const actor of patrols) coverRecoveringAlly(actor, patients, roster);
}
