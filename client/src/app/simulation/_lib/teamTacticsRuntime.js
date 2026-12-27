import { areSameTeam, getActorTeamId } from './teamRuntime';
import { orderContestZones, retreatThreshold, squadStrategy } from './squadStrategyRuntime.js';
import { estimateMovePower, isPlanningMovePowerSnapshot } from './movePowerRuntime';
import { getCombatMapId, getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { captureMovementObjective, isMovementObjectiveAvailable } from './movementObjectiveRuntime.js';
import { chooseTeamResourceMove } from './teamResourceGoalRuntime.js';
import { chooseTeamPurchaseMove } from './teamPurchaseGoalRuntime.js';
import { getRetreatAvoidZoneId, getRetreatExit } from './retreatDecisionMemoryRuntime.js';
import { preferRetreatLanding, reviewRetreatDeparture } from './squadWithdrawalRuntime.js';
import { alignOpeningRoutes, canShareOpeningSupply, distributeOpeningSupply, pickClearOpeningSource } from './squadFormationRuntime.js';
import { isOpeningFarmPhase } from './pvpPhaseRuntime.js';
import { planRallyWindow } from './teamRegroupRuntime.js';

const idOf = (actor) => String(actor?._id || actor?.id || '');
const alive = (actor) => actor && Number(actor.hp || 0) > 0 && !isDimensionRiftDefeated(actor);
const powerOf = (actor, estimatePower) => Math.max(1, Number(estimatePower(actor)) || 1);

function liveRoster(actor, roster) {
  const rows = new Map((Array.isArray(roster) ? roster : []).filter(alive).map((row) => [idOf(row), row]));
  // The active actor may have moved or healed since the phase snapshot.
  if (alive(actor)) rows.set(idOf(actor), actor);
  return [...rows.values()].filter((row) => idOf(row));
}

export function getLocalTeamCombatants(actor, roster, zoneId = actor?.zoneId) {
  const local = liveRoster(actor, roster).filter((row) => shareCombatSpace(actor, row) && String(row.zoneId || '') === String(zoneId || ''));
  const allies = local.filter((row) => areSameTeam(actor, row));
  if (alive(actor) && !allies.some((row) => idOf(row) === idOf(actor))) allies.push(actor);
  const enemies = local.filter((row) => !areSameTeam(actor, row));
  return { allies, enemies };
}

function assessLocalCombatants({ allies, enemies }, estimatePower, minRatio) {
  const allyPower = allies.reduce((sum, row) => sum + powerOf(row, estimatePower), 0);
  const enemyPower = enemies.reduce((sum, row) => sum + powerOf(row, estimatePower), 0);
  const powerRatio = enemyPower > 0 ? allyPower / Math.max(1, allyPower + enemyPower) : 1;
  const shouldAvoid = enemies.length > 0 && powerRatio < minRatio;
  return {
    allyCount: allies.length, enemyCount: enemies.length,
    allyPower: Math.round(allyPower), enemyPower: Math.round(enemyPower),
    powerRatio: Number(powerRatio.toFixed(3)), shouldAvoid,
    // Preserve the exact comparison used by the decision, before UI rounding.
    comparison: { scope: 'team', myP: allyPower, opP: enemyPower, ratio: powerRatio, minRatio },
    reason: shouldAvoid ? (enemies.length > allies.length ? 'team_outnumbered' : 'team_power_gap') : '',
  };
}

export function assessTeamCombat(actor, roster, { estimatePower = estimateMovePower, minRatio = 0.4, zoneId = actor?.zoneId } = {}) {
  return assessLocalCombatants(getLocalTeamCombatants(actor, roster, zoneId), estimatePower, minRatio);
}

// A branded power snapshot reads a stable pre-action planning roster. Keep
// these facts inside a synchronous search/recipe decision, never across an
// external callback, yield, action or frame. Preserve liveRoster's order.
function createRouteCombatAssessment(actor, roster, travelParty, estimatePower) {
  const partyIds = new Set(travelParty.map(idOf));
  const actorAlive = alive(actor);
  const rows = liveRoster(actor, roster).filter(row => shareCombatSpace(actor, row)).map(row => ({
    actor: row, zoneId: String(row.zoneId || ''), ally: areSameTeam(actor, row),
    // liveRoster overrides a projected active actor with the original one.
    arriving: row !== actor && partyIds.has(idOf(row)),
  }));
  return (zoneId) => {
    const target = String(zoneId || ''), allies = [], enemies = [];
    for (const row of rows) {
      if (!row.arriving && row.zoneId !== target) continue;
      (row.ally ? allies : enemies).push(row.actor);
    }
    if (actorAlive && !allies.some(row => idOf(row) === idOf(actor))) allies.push(actor);
    // Planning power does not depend on the projected zone. Unknown/ambiguous
    // identities still pass through the snapshot's original direct estimator.
    return assessLocalCombatants({ allies, enemies }, estimatePower, 0.4);
  };
}

// Evaluate the path, not just its endpoint. A safe destination behind a more
// dangerous enemy zone is not a valid retreat. No synthetic teleport fallback.
function collectTeamSafeRoutes(actor, roster, zoneGraph, forbiddenIds = new Set(), {
  estimatePower = estimateMovePower, maxDepth = 3, enemyFree = false, travelParty = [], allowStay = true,
  excludedZoneIds = [], blockedFirstSteps,
} = {}) {
  const from = String(actor?.zoneId || '');
  const forbidden = forbiddenIds instanceof Set ? forbiddenIds : new Set(forbiddenIds || []);
  const excluded = excludedZoneIds instanceof Set ? excludedZoneIds : new Set(excludedZoneIds || []);
  if (!from || !zoneGraph?.[from]) return null;
  const current = assessTeamCombat(actor, roster, { estimatePower });
  const routeAssessment = isPlanningMovePowerSnapshot(estimatePower)
    ? createRouteCombatAssessment(actor, roster, travelParty, estimatePower) : null;
  const pressure = (info) => info.enemyPower / Math.max(1, info.allyPower);
  const maxPressure = enemyFree ? 0 : Math.max(1, pressure(current));
  const queue = [{ zoneId: from, nextStep: from, distance: 0, assessment: current }];
  const seen = new Set([from]);
  const candidates = [];
  for (let index = 0; index < queue.length; index += 1) {
    const row = queue[index];
    if (!forbidden.has(row.zoneId) && !excluded.has(row.zoneId) && (allowStay || row.distance > 0)) candidates.push(row);
    if (row.distance >= maxDepth) continue;
    for (const value of [...(zoneGraph[row.zoneId] || [])].map(String).sort()) {
      if (!value || seen.has(value) || forbidden.has(value) || excluded.has(value)) continue;
      if (row.distance === 0 && blockedFirstSteps?.has(value)) continue;
      let assessment;
      if (routeAssessment) assessment = routeAssessment(value);
      else {
        const partyIds = new Set(travelParty.map(idOf));
        const arrivingRoster = partyIds.size ? roster.map((member) => partyIds.has(idOf(member)) ? { ...member, zoneId: value } : member) : roster;
        assessment = assessTeamCombat(actor, arrivingRoster, { estimatePower, zoneId: value });
      }
      if (pressure(assessment) > maxPressure) continue;
      seen.add(value);
      queue.push({ zoneId: value, nextStep: row.distance === 0 ? value : row.nextStep, distance: row.distance + 1, assessment });
    }
  }
  return candidates;
}

function pickSafeRouteCandidate(candidates, targetZoneId) {
  if (!candidates) return null;
  if (targetZoneId) return candidates.find((row) => row.zoneId === String(targetZoneId)) || null;
  const pressure = (info) => info.enemyPower / Math.max(1, info.allyPower);
  return [...candidates].sort((a, b) => pressure(a.assessment) - pressure(b.assessment)
    || b.assessment.allyCount - a.assessment.allyCount
    || a.distance - b.distance || a.zoneId.localeCompare(b.zoneId))[0] || null;
}

export function pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds = new Set(), {
  estimatePower = estimateMovePower, maxDepth = 3, targetZoneId = '', enemyFree = false, travelParty = [], allowStay = true,
  excludedZoneIds = [], blockedFirstSteps,
} = {}) {
  return pickSafeRouteCandidate(collectTeamSafeRoutes(actor, roster, zoneGraph, forbiddenIds,
    { estimatePower, maxDepth, enemyFree, travelParty, allowStay, excludedZoneIds, blockedFirstSteps }), targetZoneId);
}

// A withdrawal is still one actor's decision. Prefer a clear first edge that
// the rest of a survival squad can use on its own turns. No prospective helper
// contributes power, grants escape, or moves before actually taking a turn.
export function pickTeamRetreatRoute(actor, roster, zoneGraph, forbiddenIds = new Set(), {
  isSoloMatch = false, ruleset, travelTime, approachCost = travelTime, ...options
} = {}) {
  const fallback = () => pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds, options);
  const style = squadStrategy(actor);
  if (isSoloMatch || ruleset?.pvp?.teamCombatEnabled === false
    || getCombatSpaceId(actor) !== WORLD_COMBAT_SPACE || forbiddenIds.has(String(actor.zoneId))) return fallback();
  const from = String(actor.zoneId);
  const allies = style === 'avoid' ? liveRoster(actor, roster).filter(row => idOf(row) !== idOf(actor)
    && shareCombatSpace(actor, row) && areSameTeam(actor, row) && squadStrategy(row) === 'avoid') : [];
  const local = allies.filter(row => String(row.zoneId) === from);
  const taken = new Set(allies.filter(row => getRetreatAvoidZoneId(row) === from).map(row => String(row.zoneId)));
  const blocked = new Set(local.map(getRetreatAvoidZoneId).filter(Boolean));
  // Only evaluate enemy-free routes. A clear endpoint behind an occupied
  // street is not cover. With no common exit keep the actor's own escape.
  const clear = collectTeamSafeRoutes(actor, roster, zoneGraph, forbiddenIds,
    { ...options, enemyFree: true, allowStay: false }) || [];
  // 추격자가 따라왔고 유일하게 비어 있는 출구가 원래 지역이면
  // 자발적 복귀 보류보다 실제 위협에서 벗어나는 행동이 우선한다.
  const previous = getRetreatExit(actor)?.from;
  if (!clear.length && previous && previous === getRetreatAvoidZoneId(actor)
    && getLocalTeamCombatants(actor, roster).enemies.length) {
    const emergency = pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds, {
      ...options, maxDepth: 1, targetZoneId: previous, enemyFree: true, allowStay: false,
      excludedZoneIds: [...(options.excludedZoneIds || [])].filter(zone => zone !== previous),
    });
    if (emergency) return emergency;
  }
  const common = clear.filter(row => !blocked.has(row.nextStep));
  const usable = common.length ? common : clear;
  // With no clear way out, compare the actual first contacts. Distant allies
  // cannot shield a retreat through a stronger enemy on this decision.
  if (!usable.length) return pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds,
    { ...options, maxDepth: Math.min(1, options.maxDepth ?? 1) });
  const follow = usable.find(row => row.distance === 1 && taken.has(row.nextStep));
  if (follow) return follow;
  const cover = usable.some(row => row.assessment.allyCount > 1) ? pickSafeRouteCandidate(usable) : null;
  const pick = pickSafeRouteCandidate(preferRetreatLanding(actor, roster, usable, zoneGraph, forbiddenIds,
    options.excludedZoneIds, travelTime, cover, approachCost));
  return cover && pick.nextStep !== cover.nextStep ? { ...cover, nextStep: pick.nextStep } : cover || pick;
}

// Recipe selection changes only the requested destination. Its internal
// callbacks read this fixed squad; target-independent BFS results may be
// shared here, but never passed to leader callbacks or the next squad/action.
// Generic estimators retain their original per-query invocation semantics.
function createTeamRecipeRouteQuery(actor, roster, zoneGraph, forbiddenIds, options) {
  const reuseRoutes = isPlanningMovePowerSnapshot(options.estimatePower);
  let candidates;
  return (targetZoneId) => {
    if (!reuseRoutes) return pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds, { ...options, targetZoneId });
    if (candidates === undefined) candidates = collectTeamSafeRoutes(actor, roster, zoneGraph, forbiddenIds, options);
    return pickSafeRouteCandidate(candidates, targetZoneId);
  };
}

// A known rally is a destination, not a search for a nearby retreat. Search
// the finite map for its safe route, but execute only the next adjacent step.
function regroupPathBlockReason(actor, target, zoneGraph, forbiddenIds, maxDepth = Infinity) {
  const reachable = (forbidden, depthLimit = Infinity) => {
    const queue = [String(actor.zoneId || '')], seen = new Set(queue);
    const distances = new Map([[queue[0], 0]]);
    for (let i = 0; i < queue.length; i += 1) {
      if (queue[i] === target && !forbidden.has(target)) return true;
      if (distances.get(queue[i]) >= depthLimit) continue;
      for (const next of (zoneGraph[queue[i]] || []).map(String)) {
        if (!seen.has(next) && !forbidden.has(next)) {
          seen.add(next); distances.set(next, distances.get(queue[i]) + 1); queue.push(next);
        }
      }
    }
    return false;
  };
  if (!reachable(forbiddenIds)) return reachable(new Set()) ? 'forbidden_path' : 'disconnected';
  return Number.isFinite(maxDepth) && !reachable(forbiddenIds, maxDepth) ? 'replanned' : 'enemy_path';
}

// Enemy-free join routes can be checked with one bounded graph traversal per
// member. Do not repeatedly estimate combat power for every candidate/path.
// An unfinished farmer remains at its real recipe; this never orders it away.
function countRallyReachability(members, roster, zoneGraph, forbiddenIds, zones, stillGrowing, alternatives) {
  const counts = new Map(zones.map(zone => [zone, 0]));
  if (zones.length < 2) return counts;
  const enemies = new Set(liveRoster(members[0], roster)
    .filter(row => shareCombatSpace(members[0], row) && !areSameTeam(members[0], row))
    .map(row => String(row.zoneId || '')));
  for (const actor of members) {
    const from = String(actor.zoneId || '');
    const queue = [from], seen = new Set(queue), growing = stillGrowing(actor);
    const depths = alternatives && [0];
    if (!zoneGraph[from]) continue;
    for (let i = 0; i < queue.length; i += 1) {
      const zone = queue[i];
      if (counts.has(zone) && !forbiddenIds.has(zone)) counts.set(zone, counts.get(zone) + 1);
      if (growing) break;
      for (const next of (zoneGraph[zone] || []).map(String)) {
        if (seen.has(next) || forbiddenIds.has(next) || enemies.has(next)) continue;
        seen.add(next); queue.push(next);
        // 이미 검사하는 안전 경로에서만 빈 집결지 후보를 모은다. 출발지가
        // 서로 막혀도 다른 빈 지역에 모두 도달할 수 있는지 확인한다.
        if (alternatives) {
          const distance = depths[i] + 1;
          depths.push(distance);
          if (counts.has(next)) continue;
          const candidate = alternatives.get(next) || { zone: next, count: 0, longest: 0, total: 0 };
          candidate.count++;
          candidate.longest = Math.max(candidate.longest, distance);
          candidate.total += distance;
          alternatives.set(next, candidate);
        }
      }
    }
  }
  return counts;
}

// A ready escort must not leave B for A just as the last farmer goes A → B.
// Only change an existing safe rally if every escort can reach the new step.
function openingRendezvous({ members, farmer, roster, zoneGraph, forbiddenIds, getOpeningStep,
  estimatePower, maxDepth, ruleset, fieldResources }) {
  const plan = farmer._growthPlan;
  const from = String(farmer.zoneId);
  const workers = members.filter(row => !row._growthPlan?.openingComplete);
  if (plan.stage !== 'opening' || !plan.targetId
    || members.some(row => Number(row.hp) <= Math.max(0, Number(ruleset?.ai?.recoverHpBelow ?? 38))
      || forbiddenIds.has(String(row.zoneId)))) return null;
  // 장비를 갖춘 동료가 이동 중인 채집자와 엇갈리지 않게 다음 한 칸을 본다.
  // 채집자가 여럿이면 이미 모인 팀의 실제 성장 경로만 조율한다.
  const lastSlot = workers.length === 1 && plan.totalSlots === plan.completedSlots + 1;
  const together = members.every(row => String(row.zoneId) === from);
  if (!lastSlot && ((!together && workers.length !== 1) || ruleset?.pvp?.teamCombatEnabled === false
    || getCombatSpaceId(farmer) !== WORLD_COMBAT_SPACE)) return null;
  const step = getOpeningStep(farmer);
  if (!step?.nextStep || getLocalTeamCombatants(farmer, roster).enemies.length) return null;
  let zone = String(step.nextStep);
  if (workers.length > 1 && (zone === from || step.pending)) return null;
  if (!lastSlot && !together && !members.some(row => row !== farmer && String(row.zoneId) === zone)) return null;
  if (zone === from || (step.pending && together)) return { zone: from };
  let changes, assignments;
  if (workers.length > 1) {
    const steps = new Set([zone]);
    for (const actor of workers) {
      if (actor === farmer) continue;
      const work = actor._growthPlan;
      if (work?.stage !== 'opening' || !work.targetId || work.blocked) return null;
      const other = getOpeningStep(actor);
      if (!other?.nextStep || other.pending || other.nextStep === from || other.nextStep !== work.nextStep) return null;
      steps.add(other.nextStep);
    }
    if (zone !== plan.nextStep) return null;
    const occupied = liveRoster(farmer, roster).filter(row => shareCombatSpace(farmer, row)
      && !areSameTeam(farmer, row)).map(row => String(row.zoneId));
    if (steps.size > 1) {
      const joint = alignOpeningRoutes(workers, zoneGraph, forbiddenIds, occupied, fieldResources);
      if (joint) {
        zone = joint.zone;
        changes = joint.changes;
      }
    }
    if (!changes) {
      const supply = distributeOpeningSupply(workers, zoneGraph, forbiddenIds, occupied, fieldResources);
      if (supply) {
        ({ changes, assignments } = supply);
        zone = assignments.get(farmer).zoneId;
      } else if (steps.size > 1 || workers.length === members.length) return null;
    }
  }
  if (forbiddenIds.has(zone) || !(zoneGraph[from] || []).map(String).includes(zone)
    || getRetreatAvoidZoneId(farmer) === zone || getLocalTeamCombatants(farmer, roster, zone).enemies.length) return null;
  const routes = new Map();
  if (!step.pending) routes.set(farmer, { nextStep: zone });
  for (const actor of members) {
    if (actor === farmer) continue;
    if (!actor._growthPlan?.openingComplete) {
      const nextStep = assignments?.get(actor)?.zoneId || zone;
      if (getRetreatAvoidZoneId(actor) === nextStep) return null;
      routes.set(actor, { nextStep });
      continue;
    }
    // Preserve a split escort on both ends of the link during paid travel.
    if (step.pending && String(actor.zoneId) !== zone && String(actor.zoneId) !== from) return null;
    const route = pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds, { estimatePower, maxDepth,
      targetZoneId: zone, enemyFree: true });
    if (!route) return null;
    routes.set(actor, route);
  }
  return { zone, routes, changes, assignments, waitingAt: step.pending ? from : '' };
}

// 첫날 보호 시간에만 적용한다. 현장에서 채집·제작하는 동료는 이번 행동을
// 그대로 실행한다. 같은 공급지가 필요한 선발자만 한 번 출발을 맞춘다.
function syncOpeningDeparture(workers, roster, getOpeningStep, getRotationHold, nowSec, graph, forbiddenIds, spawnState) {
  if (!spawnState?.fieldResources) return null;
  const pending = new Set(), local = new Set();
  for (const actor of workers) {
    const step = getOpeningStep(actor);
    const plan = actor._growthPlan;
    if (!step?.nextStep || step.nextStep !== plan.nextStep || plan.stage !== 'opening') return null;
    if (step.nextStep === String(actor.zoneId)) {
      if (step.pending || !(plan.readyCraftId || plan.currentZoneItemIds?.length)) return null;
      local.add(actor);
      continue;
    }
    if (hasOpeningStopWork(actor, spawnState) || actor._teamRegroup?.status === 'growth_wait') return null;
    if (step.pending) {
      const hold = getRotationHold(actor);
      if (hold?.reason !== 'action_wait' || !(hold.readyAtSec > nowSec && hold.readyAtSec <= nowSec + 1)) return null;
      pending.add(idOf(actor));
    }
  }
  if (pending.size + local.size === workers.length) return null;
  // 접촉 중인 다른 팀이 있어도 기존 채집 경로를 그대로 두고 시각만 맞춘다.
  // 새 경로로 바꾸거나 직전 재고를 확정된 획득으로 간주하지 않는다.
  if (local.size) {
    if (!canShareOpeningSupply(workers, local, spawnState.fieldResources)) return null;
    for (const worker of local) pending.add(idOf(worker));
    return pending;
  }
  if (!pending.size) return null;
  const occupied = liveRoster(workers[0], roster).filter(row => !areSameTeam(workers[0], row)
    && shareCombatSpace(workers[0], row)).map(row => String(row.zoneId));
  if (occupied.includes(String(workers[0].zoneId))) return null;
  return alignOpeningRoutes(workers, graph, forbiddenIds, occupied, spawnState.fieldResources) ? pending : null;
}

function hasOpeningStopWork(actor, spawnState) {
  const here = row => row && String(row.zoneId) === String(actor.zoneId);
  return actor._growthPlan?.readyCraftId || actor._growthPlan?.currentZoneItemIds?.length
    || spawnState?.coreNodes?.some(row => here(row) && !row.picked)
    || ['legendaryCrates', 'transcendCrates', 'foodCrates'].some(key => spawnState?.[key]?.some(row => here(row) && !row.opened))
    || Object.values(spawnState?.bosses || {}).some(row => here(row) && row.alive);
}

// Record only actual recipe needs on this batch's committed first edge.
// Escorts yield incidental searches, never other recipes or another team.
function sharedFieldNeeds(members, routes, recovering, recoverHpBelow) {
  const needs = new Map();
  for (const member of members) {
    const step = routes.get(member)?.nextStep;
    const growth = member._growthPlan;
    const work = member === recovering?.member ? recovering.step
      : Number(member.hp) > recoverHpBelow && growth?.targetId && !growth.blocked ? growth : null;
    for (const row of work?.missing || []) {
      if (!(Number(row.need) > 0) || !row.zones?.includes(step)) continue;
      if (!needs.has(step)) needs.set(step, new Set());
      needs.get(step).add(String(row.itemId));
    }
  }
  return needs;
}

// A leader can run out of destinations before the rest of the party. Keep
// a live equipment step if one remains. Otherwise draw one ordinary roam
// decision from legal adjacent edges instead of reviving personal targets.
function sharedRoamingMove({ leader, members, roster, zoneGraph, forbiddenIds, estimatePower, chooseRoamStep, enemyFree = false }) {
  for (const member of members) {
    const plan = member._growthPlan;
    if (plan?.stage === 'late' && plan.targetId && !plan.blocked && plan.nextStep
      && !forbiddenIds.has(String(plan.nextStep))) {
      return { targets: [plan.nextStep], reason: plan.readyCraftId ? 'growth_craft' : 'growth_farm' };
    }
  }
  const from = String(leader.zoneId);
  const edges = collectTeamSafeRoutes(leader, roster, zoneGraph, forbiddenIds,
    { estimatePower, travelParty: members, maxDepth: 1, allowStay: false, enemyFree }) || [];
  const blocked = new Set(members.map(getRetreatAvoidZoneId).filter(Boolean));
  const legal = edges.filter(route => !blocked.has(route.nextStep));
  const quiet = legal.filter(route => !route.assessment.enemyCount);
  const neighbors = (quiet.length ? quiet : legal).map(route => route.nextStep);
  // An unavoidable return uses the existing one-decision guard, including
  // its consumption on execution. No new destination is invented.
  const step = neighbors.length ? chooseRoamStep(leader, neighbors) : edges[0]?.nextStep;
  return { targets: [step || from], reason: '팀 탐색' };
}

// When the lone survivor at a clear stop cannot yet move, a ready escort
// can reach them sooner than waiting for the usual majority rally. Keep
// the party together and only consider a direct, fully paid step.
function isolatedRally(members, zones, metrics, zoneGraph, now, getHold, travelTime) {
  if (zones.length !== 2 || !travelTime || !Number.isFinite(now)
    || zones.some(zone => metrics.get(zone).threat)) return '';
  const [from, to] = zones;
  if (metrics.get(to).present !== 1 || !(zoneGraph[from] || []).map(String).includes(to)) return '';
  const patient = members.find(row => String(row.zoneId) === to);
  const hold = getHold(patient);
  if (hold?.reason !== 'action_wait' || !Number.isFinite(hold.readyAtSec)
    || members.some(row => row !== patient && (getHold(row) || getRetreatAvoidZoneId(row) === to))) return '';
  const travel = travelTime(from, to);
  return travel > 0 && now + travel < hold.readyAtSec ? to : '';
}

export function buildTeamCoordination(options = {}) {
  const steps = buildTeamCoordinationSteps(options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// A squad shares a planning snapshot and remains one atomic decision. Yield
// between squads so a large roster cannot monopolize the browser task. The
// synchronous entry point drains these identical decisions in the same order.
export function* buildTeamCoordinationSteps({
  roster = [], zoneGraph = {}, forbiddenIds = new Set(), day = 1, phase = 'morning',
  estimatePower = estimateMovePower, chooseLeaderMove = () => null, maxDepth = 3, isSoloMatch = false,
  spawnState, ruleset, publicItems = [], getRotationHold = null, getOpeningStep = null, chooseRoamStep = null,
  getRecoveryStep = null,
  mapObj, kiosks = [], nowSec, actionIntervalSec, travelTime,
} = {}) {
  const plans = new Map();
  const regroupDecisions = new Map();
  const result = { movementPlans: plans, regroupDecisions };
  if (isSoloMatch) return result;
  const groups = new Map();
  for (const actor of roster.filter(alive)) {
    const teamId = JSON.stringify([getCombatMapId(actor), getCombatSpaceId(actor), getActorTeamId(actor)]);
    if (!groups.has(teamId)) groups.set(teamId, []);
    groups.get(teamId).push(actor);
  }
  const destinationDepth = Math.max(1, Object.keys(zoneGraph).length);
  for (const members of groups.values()) {
    yield;
    if (members.length < 2) continue;
    const managedGrowth = members.some((row) => row._growthPlan);
    const stillGrowing = (row) => row._growthPlan && !row._growthPlan.openingComplete && !row._growthPlan.blocked;
    // Managed actors use actual equipment readiness, not a day/index deadline.
    if (!managedGrowth && (Number(day) <= 1 || Number(day) === 2 && phase === 'morning' && members.some((row) =>
      Number(row.routePlanIndex || 0) < (row.routePlanZoneIds || []).length))) {
      for (const actor of members) regroupDecisions.set(idOf(actor), { version: 1, teamId: getActorTeamId(actor),
        memberCount: members.length, targetZoneId: '', atTargetCount: 0, nextStep: '', distance: null, stage: 'opening', blocked: '' });
      continue;
    }
    const ordered = [...members].sort((a, b) => Number(a.teamSlot || 99) - Number(b.teamSlot || 99) || idOf(a).localeCompare(idOf(b)));
    const safeMembers = ordered.filter((row) => !forbiddenIds.has(String(row.zoneId || '')));
    if (!safeMembers.length) continue;
    const zones = [...new Set(safeMembers.map((row) => String(row.zoneId)))];
    const metrics = new Map((zones.length > 1 ? zones : []).map(zone => [zone, {
      threat: assessTeamCombat(safeMembers[0], roster, { estimatePower, zoneId: zone }).enemyPower,
      farming: safeMembers.some(row => String(row.zoneId) === zone && stillGrowing(row)) ? 1 : 0,
      present: safeMembers.filter(row => String(row.zoneId) === zone).length,
      order: ordered.findIndex(row => String(row.zoneId) === zone),
    }]));
    const compare = (a, b, reachable, farmingRanks) => {
      const left = metrics.get(a), right = metrics.get(b);
      return left.threat - right.threat
        || (farmingRanks?.get(b) ?? right.farming) - (farmingRanks?.get(a) ?? left.farming)
        || (reachable?.get(b) || 0) - (reachable?.get(a) || 0)
        || right.present - left.present || left.order - right.order;
    };
    zones.sort((a, b) => compare(a, b));
    const previousRally = zones[0];
    const recoverHpBelow = Math.max(0, Number(ruleset?.ai?.recoverHpBelow ?? 38));
    const healthy = members.every((row) => Number(row.hp) > recoverHpBelow);
    const canReroute = zones.length > 1 && safeMembers.length === members.length && healthy && getRotationHold
      && !spawnState?.endgame && ruleset?.pvp?.teamCombatEnabled !== false
      && getCombatSpaceId(ordered[0]) === WORLD_COMBAT_SPACE && !members.some(stillGrowing);
    const survival = canReroute && !isOpeningFarmPhase(day, phase)
      && members.every(row => squadStrategy(row) === 'avoid');
    // If a pursuit has filled every occupied rally, asking the isolated
    // runner to stay there leaves their escorts without an enemy-free path.
    const contested = survival && zones.every(zone => metrics.get(zone).threat)
      && members.some(row => getRetreatExit(row) && metrics.get(String(row.zoneId)).present === 1);
    const alternatives = canReroute && (contested || (members.every(row => !getRetreatAvoidZoneId(row) && !getRetreatExit(row))
      && (isOpeningFarmPhase(day, phase) || zones.every(zone => !metrics.get(zone).threat)))) ? new Map() : null;
    const reachable = countRallyReachability(members, roster, zoneGraph, forbiddenIds, zones, stillGrowing, alternatives);
    // Keep escorting an unfinished farmer whenever a teammate can safely
    // join it. An unreachable lone farmer must not prevent ready allies
    // from gathering elsewhere; its own real recipe is still left alone.
    // Compute ranks before sorting so the comparator never reads a changing array.
    const farmingRanks = zones.length > 1 ? new Map(zones.map(zone => [zone, metrics.get(zone).farming
      && ((reachable.get(zone) || 0) > 1 || !zones.some(candidate =>
        metrics.get(candidate).threat <= metrics.get(zone).threat && (reachable.get(candidate) || 0) > 1)) ? 1 : 0])) : null;
    zones.sort((a, b) => compare(a, b, reachable, farmingRanks));
    // The survivor already across a safe edge should not be called back into
    // the group's former fight by a majority at the origin. Use only fresh
    // one-decision retreat memory and an actual occupied, reachable exit.
    const escape = zones.length > 1 && !spawnState?.endgame && ruleset?.pvp?.teamCombatEnabled !== false
      && !members.some(stillGrowing) && getCombatSpaceId(ordered[0]) === WORLD_COMBAT_SPACE
      && safeMembers.find(row => {
        const from = getRetreatAvoidZoneId(row), zone = String(row.zoneId);
        return from && squadStrategy(row) === 'avoid' && metrics.get(zone).threat === 0
          && reachable.get(zone) === members.length
          && safeMembers.some(other => String(other.zoneId) === from && squadStrategy(other) === 'avoid')
          && (zoneGraph[from] || []).map(String).includes(zone);
      });
    const isolated = survival && !escape && isolatedRally(ordered, zones, metrics, zoneGraph, nowSec, getRotationHold, travelTime);
    let rallyZone = escape ? String(escape.zoneId) : isolated || zones[0];
    let rallySelection = escape ? { reason: 'retreat_rendezvous', who: idOf(escape), from: getRetreatAvoidZoneId(escape) }
      : !isolated && rallyZone !== previousRally ? { reason: 'reachable_rendezvous',
      previousZoneId: previousRally, previousReachableCount: reachable.get(previousRally),
      reachableCount: reachable.get(rallyZone) } : null;
    const leader = safeMembers.find((row) => String(row.zoneId) === rallyZone);
    if (alternatives && reachable.get(rallyZone) < members.length) {
      const options = [...alternatives.values()].filter(row => row.count === members.length
        && (!contested || (row.longest === 1 && !members.some(actor => getRetreatAvoidZoneId(actor) === row.zone))));
      if (contested && travelTime) for (const row of options) {
        row.longest = Math.max(...zones.map(from => travelTime(from, row.zone)));
      }
      const common = options.sort((a, b) => a.longest - b.longest || a.total - b.total || a.zone.localeCompare(b.zone))[0];
      if (common) {
        rallySelection = { reason: 'reachable_rendezvous', previousZoneId: rallyZone,
          previousReachableCount: reachable.get(rallyZone), reachableCount: common.count };
        rallyZone = common.zone;
      }
    }
    const farmer = getOpeningStep && !rallySelection && !spawnState?.endgame
      && safeMembers.find(row => stillGrowing(row) && String(row.zoneId) === rallyZone);
    const opening = farmer && openingRendezvous({ members: ordered, farmer, roster, zoneGraph, forbiddenIds,
      getOpeningStep, estimatePower, maxDepth: destinationDepth, ruleset, fieldResources: spawnState?.fieldResources });
    const syncOpening = farmer && !opening && healthy && getRotationHold && isOpeningFarmPhase(day, phase)
      && !spawnState?.endgame && ruleset?.pvp?.teamCombatEnabled !== false && zones.length === 1
      && getCombatSpaceId(leader) === WORLD_COMBAT_SPACE && ordered.every(row => String(row.zoneId) === rallyZone
        && (stillGrowing(row) || row._growthPlan?.openingComplete) && !getRetreatAvoidZoneId(row))
      && syncOpeningDeparture(ordered.filter(stillGrowing), roster, getOpeningStep, getRotationHold, nowSec, zoneGraph, forbiddenIds, spawnState);
    const occupied = !opening && healthy && managedGrowth && getOpeningStep && isOpeningFarmPhase(day, phase)
      && !spawnState?.endgame && ruleset?.pvp?.teamCombatEnabled !== false && zones.length > 1
      && getCombatSpaceId(leader) === WORLD_COMBAT_SPACE && members.some(stillGrowing)
      ? new Set(liveRoster(leader, roster).filter(row => shareCombatSpace(leader, row)).map(row => String(row.zoneId))) : null;
    const supplyRoutes = occupied && new Map();
    if (occupied) for (const worker of ordered.filter(stillGrowing)) {
      const route = pickClearOpeningSource(worker, ordered, zoneGraph, forbiddenIds, occupied, spawnState?.fieldResources, travelTime);
      if (route) {
        supplyRoutes.set(worker, route);
        occupied.add(route.nextStep);
      }
    }
    if (opening) rallyZone = opening.zone;
    const separated = members.some((row) => String(row.zoneId) !== rallyZone);
    const grouped = !members.some(stillGrowing) && members.every((row) => String(row.zoneId) === rallyZone);
    // Synchronize only an already gathered, healthy squad in a safe region.
    // Opening farming, regrouping, danger/recovery and final-zone escape keep
    // their existing priorities; nobody is teleported or given a free action.
    const checkReadiness = grouped && getRotationHold && !spawnState?.endgame;
    // Waiting needs presence, not power. Keep the full assessment after the
    // hold callbacks so recipe planning reads their latest roster state.
    const atContact = checkReadiness && !(Number(day) === 1 && phase === 'morning')
      && getLocalTeamCombatants(leader, roster).enemies.length > 0;
    const canWaitForRotation = checkReadiness && healthy && !atContact;
    // Arriving together does not mean everyone is ready to fight again.
    // Only defer a voluntary rotation at a shared, currently clear landing.
    // As soon as contact resumes, run the normal escape and combat decisions.
    const reviewExit = canWaitForRotation && ruleset?.pvp?.teamCombatEnabled !== false
      && !isOpeningFarmPhase(day, phase) && getCombatSpaceId(leader) === WORLD_COMBAT_SPACE;
    const from = reviewExit && getRetreatExit(leader)?.from;
    const landedTogether = from && ordered.every(row => getRetreatExit(row)?.from === from);
    const waitingFor = canWaitForRotation ? ordered.flatMap((row) => {
      // Do not immediately replay a declined pursuit as a gathering order.
      // A one-second field step already covers a lock ending by the next tick.
      const locked = reviewExit && Number.isFinite(row._recentCombatUntil) && row._recentCombatUntil > nowSec + 1;
      const lostTrack = locked && row._recentCombatReason === 'lost_track' && row._recentCombatWith;
      const recovering = locked && landedTogether
        && ['avoid_power', 'escape', 'critical_flee', 'tac_blink_escape'].includes(row._recentCombatReason);
      const hold = getRotationHold(row) || ((lostTrack || recovering) && {
        reason: lostTrack ? 'lost_track' : 'retreat_recovery', readyAtSec: row._recentCombatUntil,
      });
      return hold ? [{ who: idOf(row), name: String(row.name || idOf(row)), ...hold }] : [];
    }) : [];
    const rotationWaiting = waitingFor.length > 0;
    // During contact never suppress the actor's turn. A partial squad may
    // fight, flee or recover, but cannot start an optional rotation alone.
    const coverContact = atContact && (!healthy || ordered.some(row => getRotationHold(row)));
    // Follow a real recovery action. No-source regrouping alone must not pin
    // the whole party indefinitely in a region without healing supplies.
    let recovering = null;
    if (checkReadiness && !healthy && !atContact && getRecoveryStep) {
      const injured = ordered.filter(row => Number(row.hp) <= recoverHpBelow).sort((a, b) => Number(a.hp) - Number(b.hp));
      for (const member of injured) {
        const step = getRecoveryStep(member);
        if (step) {
          recovering = { member, step };
          break;
        }
      }
    }
    const canPlanRecipe = grouped && !rotationWaiting && !coverContact && !spawnState?.endgame && healthy
      && !assessTeamCombat(leader, roster, { estimatePower, minRatio: retreatThreshold(leader, Number(ruleset?.ai?.fightAvoidMinRatio ?? 0.4)) }).shouldAvoid;
    const recipeRoute = createTeamRecipeRouteQuery(leader, roster, zoneGraph, forbiddenIds,
      { estimatePower, maxDepth: destinationDepth, travelParty: members });
    const teamResource = canPlanRecipe
      ? chooseTeamResourceMove({ members: ordered, spawnState, ruleset, publicItems,
        routeForZone: recipeRoute }) : null;
    const teamPurchase = canPlanRecipe && !teamResource
      ? chooseTeamPurchaseMove({ members: ordered, publicItems, ruleset, mapObj, kiosks, day, phase,
        forbiddenIds, routeForZone: createTeamRecipeRouteQuery(leader, roster, zoneGraph, forbiddenIds,
          { estimatePower, maxDepth: destinationDepth, travelParty: members }) }) : null;
    // 회복 수단이 없어 동료에게 합류하려는 경우에만 건강한 동료의 다음 한 칸을
    // 공유한다. 실제 회복 작업과 교전, 각 대원의 이동 가능 시각은 우선한다.
    const worldSquad = grouped && getRotationHold && ruleset?.pvp?.teamCombatEnabled !== false
      && getCombatSpaceId(leader) === WORLD_COMBAT_SPACE;
    const escort = worldSquad && getRecoveryStep && !healthy && !recovering && !spawnState?.endgame
      && !getLocalTeamCombatants(leader, roster).enemies.length && !ordered.some(row => getRotationHold(row))
      && ordered.find(row => Number(row.hp) > recoverHpBelow);
    const guide = escort || leader;
    let proposed = coverContact ? { targets: [rallyZone], reason: '교전 중인 동료와 동행' }
      : recovering ? { targets: [recovering.step.nextStep], reason: '회복 중인 동료와 동행' }
      : grouped && !rotationWaiting ? teamResource || teamPurchase || chooseLeaderMove(guide) : null;
    if ((canPlanRecipe || escort) && !proposed?.targets?.length && chooseRoamStep) {
      proposed = sharedRoamingMove({ leader: guide, members: ordered, roster, zoneGraph, forbiddenIds,
        estimatePower, chooseRoamStep, enemyFree: !!escort });
    }
    // 최종 구역 예고 중에도 공동 목표가 비었다고 개인 목표를 되살리지 않는다.
    // 실제 폐쇄에 따른 강제 이동은 각 대원의 이동 단계에서 별도로 처리한다.
    const finalZone = spawnState?.endgame?.finalZoneId;
    if (worldSquad && healthy && !proposed?.targets?.length && spawnState?.endgame?.stage === 'approach'
      && finalZone && !forbiddenIds.has(finalZone) && !getLocalTeamCombatants(leader, roster).enemies.length) {
      proposed = { targets: [finalZone], reason: '최종 안전구역 동행' };
    }
    let target = grouped && !rotationWaiting ? '' : rallyZone;
    let objective = null, sharedRoutes = null, sharedTargetBlocked = '', heldExit = '', retreatReview = null;
    if (grouped && !rotationWaiting) {
      const candidates = [...new Set((proposed?.targets || []).map(zone => String(zone || '')).filter(Boolean))];
      const requiresSource = !!spawnState && ['natural_core', 'boss', 'legendary_crate', 'transcend_crate', 'dimension_rift']
        .includes(String(proposed?.objectiveType || ''));
      const queriesByActor = new Map();
      const blockedFirstSteps = new Set(members.map(getRetreatAvoidZoneId).filter(Boolean));
      // 먼저 떠난 한 대원의 위험 판단으로 팀 전체가 갈라지지 않도록
      // 함께 도착할 전력을 반영하고, 기존의 공동 우회로 탐색을 재사용한다.
      const exits = !spawnState?.endgame && healthy && !coverContact ? ordered.filter(row => getRetreatExit(row)) : [];
      const reviews = new Map();
      if (exits.length) {
        const arrival = createRouteCombatAssessment(leader, roster, members, estimatePower);
        for (const step of (zoneGraph[rallyZone] || []).map(String)) {
          if (blockedFirstSteps.has(step) || forbiddenIds.has(step)) continue;
          const assessment = arrival(step);
          if (!assessment.enemyCount) continue;
          for (const member of exits) {
            const review = reviewRetreatDeparture(member, step, assessment, ruleset, nowSec);
            if (!review) continue;
            reviews.set(step, review);
            blockedFirstSteps.add(step);
            break;
          }
        }
      }
      let rejectedReason = '';
      // Keep the leader's order, but a rejected first destination must not
      // discard its safe alternatives or restore individual unsafe targets.
      const orderedZones = requiresSource && !teamResource && !teamPurchase
        ? orderContestZones(leader, candidates, zoneId => recipeRoute(zoneId)?.assessment
          ?? { enemyPower: Infinity, allyPower: 1 })
        : candidates;
      for (const candidate of orderedZones) {
        if (forbiddenIds.has(candidate)) { rejectedReason ||= 'forbidden_path'; continue; }
        const captured = captureMovementObjective(proposed, candidate, { spawnState, ruleset, publicItems });
        if ((requiresSource && !captured) || (captured && !members.every(actor =>
          isMovementObjectiveAvailable(captured, { spawnState, forbiddenIds, actor, roster, publicItems, nowSec,
            teamId: getActorTeamId(actor) })))) {
          rejectedReason ||= 'replanned'; continue;
        }
        // A captured world source is a known finite-map destination, like a
        // recipe or rally. Generic nearby roaming keeps its configured depth.
        const depth = captured || teamResource || teamPurchase ? destinationDepth : maxDepth;
        const routes = new Map();
        for (const actor of members) {
          if (!queriesByActor.has(actor)) queriesByActor.set(actor, new Map());
          const queries = queriesByActor.get(actor);
          if (!queries.has(depth)) queries.set(depth, createTeamRecipeRouteQuery(actor, roster,
            zoneGraph, forbiddenIds, { estimatePower, maxDepth: depth, travelParty: members, enemyFree: !!escort }));
          const route = queries.get(depth)(candidate);
          if (!route) break;
          routes.set(actor, route);
        }
        if (routes.size !== members.length) {
          rejectedReason ||= regroupPathBlockReason(leader, candidate, zoneGraph, forbiddenIds, depth); continue;
        }
        // One member's immediate return guard must not split a healthy rotation.
        // Keep the destination if the whole party can use another first edge.
        const blocked = blockedFirstSteps.size && [...routes.values()].find(route =>
          route.distance > 0 && blockedFirstSteps.has(route.nextStep));
        if (blocked) {
          for (const actor of members) {
            const detour = pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds, {
              estimatePower, maxDepth: depth, targetZoneId: candidate, travelParty: members, blockedFirstSteps, enemyFree: !!escort,
            });
            if (!detour) { routes.clear(); break; }
            routes.set(actor, detour);
          }
          if (!routes.size) { heldExit ||= blocked.nextStep; continue; }
        }
        target = candidate; objective = captured; sharedRoutes = routes; break;
      }
      if (!target && candidates.length) {
        target = candidates[0]; sharedTargetBlocked = heldExit ? 'reentry' : rejectedReason || 'replanned';
        retreatReview = reviews.get(heldExit);
      }
    }
    if (!target) continue;
    const fieldNeeds = opening?.routes && !opening.waitingAt
      ? sharedFieldNeeds(ordered, opening.routes, null, recoverHpBelow)
      : sharedRoutes && checkReadiness && !coverContact
        ? sharedFieldNeeds(ordered, sharedRoutes, recovering, recoverHpBelow) : null;
    // Sharing a region does not mean the squad has selected a common goal.
    // Keep the active farmer and its ready companions' real wait distinct.
    const growthWaitingFor = (!separated || opening?.waitingAt) && !grouped ? ordered.filter(stillGrowing).map(row => ({
      who: idOf(row), name: String(row.name || idOf(row)),
      targetName: String(row._growthPlan.targetName || ''),
      completedSlots: Number(row._growthPlan.completedSlots) || 0,
      totalSlots: Number(row._growthPlan.totalSlots) || 0,
    })) : [];
    for (const actor of members) {
      const decision = { version: 1, teamId: getActorTeamId(actor), memberCount: members.length,
        targetZoneId: sharedTargetBlocked ? target : rallyZone,
        atTargetCount: members.filter((row) => String(row.zoneId) === (sharedTargetBlocked ? target : rallyZone)).length,
        nextStep: '', distance: null, stage: sharedTargetBlocked ? 'path_blocked' : rotationWaiting ? 'rotation_wait' : separated ? 'joining'
          : growthWaitingFor.length ? 'growth_wait' : 'together', blocked: sharedTargetBlocked,
        ...(rotationWaiting ? { waitingFor: waitingFor.map((row) => ({ ...row })) } : {}),
        ...(growthWaitingFor.length && (!separated || opening?.waitingAt === String(actor.zoneId))
          ? { waitingFor: growthWaitingFor.map(row => ({ ...row })) } : {}),
        ...(rallySelection ? { rallySelection: { ...rallySelection } } : {}) };
      // An unfinished farmer keeps its real recipe. Ready allies can join it;
      // the observer must be told why this actor is not following a rally yet.
      if (stillGrowing(actor)) {
        if (syncOpening && !syncOpening.has(idOf(actor))) {
          decision.stage = 'growth_wait';
          decision.waitForOpening = true;
          decision.waitingFor = decision.waitingFor.filter(row => syncOpening.has(row.who));
        } else decision.stage = 'growing';
        if (opening?.changes?.has(actor)) decision.openingRoute = opening.changes.get(actor);
        if (supplyRoutes?.has(actor)) decision.openingRoute = supplyRoutes.get(actor);
        if (opening?.assignments?.has(actor)) {
          decision.openingSupply = { ...opening.assignments.get(actor), rallyZoneId: rallyZone,
            split: [...opening.assignments.values()].some(row => row.zoneId !== rallyZone) };
        }
        regroupDecisions.set(idOf(actor), decision);
        continue;
      }
      if (rotationWaiting) {
        regroupDecisions.set(idOf(actor), decision);
        continue;
      }
      if (sharedTargetBlocked) {
        if (heldExit) decision.heldExit = heldExit;
        if (retreatReview) decision.retreatReview = retreatReview;
        // The movement phase already implements an explicit path-blocked hold.
        // Publish that contract instead of allowing an individual fallback.
        regroupDecisions.set(idOf(actor), decision);
        continue;
      }
      // Recovery/forbidden-area escape are higher priorities at execution time.
      let route = opening?.routes?.get(actor) || sharedRoutes?.get(actor) || pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds, {
        // A concrete spawned recipe source, like a rally, is a known destination.
        // Nearby retreat/wandering searches retain their configured depth.
        estimatePower, maxDepth: !grouped || teamResource || teamPurchase ? destinationDepth : maxDepth,
        targetZoneId: target, enemyFree: !grouped, travelParty: grouped ? members : [],
      });
      if (separated) {
        // If no safe alternative exists, movement enforces the usual one-decision hold.
        const avoid = getRetreatAvoidZoneId(actor);
        if (avoid && route?.distance > 0 && route.nextStep === avoid) {
          route = pickTeamSafeZone(actor, roster, zoneGraph, forbiddenIds, {
            estimatePower, maxDepth: destinationDepth, targetZoneId: target, enemyFree: true, excludedZoneIds: [avoid],
          }) || route;
        }
        decision.stage = route ? (String(actor.zoneId) === rallyZone ? 'waiting' : 'joining') : 'path_blocked';
        decision.nextStep = route?.nextStep || '';
        decision.distance = route?.distance ?? null;
        if (!route) decision.blocked = regroupPathBlockReason(actor, rallyZone, zoneGraph, forbiddenIds);
      }
      if (route && opening?.waitingAt === String(actor.zoneId)) {
        route = { ...route, nextStep: opening.waitingAt, distance: 0 };
        decision.stage = 'growth_wait';
        decision.nextStep = route.nextStep;
      }
      if ((opening || syncOpening) && route?.distance === 0 && !hasOpeningStopWork(actor, spawnState)) decision.waitForOpening = true;
      if (recovering?.step.pending && route?.distance === 0 && Number(actor.hp) > recoverHpBelow
        && !hasOpeningStopWork(actor, spawnState)) decision.waitForRecovery = true;
      regroupDecisions.set(idOf(actor), decision);
      if (!route) continue;
      const demand = fieldNeeds?.get(route.nextStep);
      plans.set(idOf(actor), {
        mode: grouped ? 'team_rotate' : 'team_regroup', leaderId: idOf(opening?.routes ? farmer : guide),
        ...(escort && Number(actor.hp) <= recoverHpBelow ? { followForRecovery: true } : {}),
        targetZoneId: String(target), nextStep: route.nextStep, memberCount: members.length,
        ...(demand?.size && !actor._growthPlan?.targetId && Number(actor.hp) > recoverHpBelow
          ? { deferredFieldItemIds: [...demand] } : {}),
        objectiveType: String(proposed?.objectiveType || ''),
        objectiveSubkind: String(proposed?.objectiveSubkind || ''),
        // Keep the leader's actual choice separate from the coordination mode.
        // This is presentation metadata, not an objective/action score flag.
        sourceReason: String(proposed?.reason || ''),
        objective,
        contestPressure: Math.max(0, Number(proposed?.contestPressure || 0)),
      });
    }
    if (separated && healthy && !opening && !spawnState?.endgame && ruleset?.pvp?.teamCombatEnabled !== false
      && safeMembers.length === members.length && !members.some(stillGrowing)
      && getCombatSpaceId(leader) === WORLD_COMBAT_SPACE && !getLocalTeamCombatants(leader, roster).enemies.length) {
      planRallyWindow({ members: ordered, decisions: regroupDecisions, leader, zone: rallyZone, now: nowSec,
        interval: actionIntervalSec, getHold: getRotationHold, travelTime,
        hasWork: actor => hasOpeningStopWork(actor, spawnState) || actor._growthPlan?.targetId });
    }
  }
  return result;
}

// Preserve the movement-only API for callers that do not publish observation.
export function buildTeamMovementPlans(options) {
  return buildTeamCoordination(options).movementPlans;
}
