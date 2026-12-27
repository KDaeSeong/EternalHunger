import { canActVoluntarilyByStatus, canMoveByStatus, getDamageBlockReason } from '../../../utils/statusLogic.js';
import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { areSameTeam, getActorTeamId } from './teamRuntime.js';
import { createSeedRng } from './randomSeedRuntime.js';
import { canObserveActor, getSpatialPosition, getSpatialStats, spatialDistance, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';
import { retreatThreshold, squadStrategy } from './squadStrategyRuntime.js';
import { getRetreatExit } from './retreatDecisionMemoryRuntime.js';

const survivalHp = ruleset => Math.max(0, Number(ruleset?.ai?.recoverHpBelow ?? 38),
  Number(ruleset?.ai?.escapeHpBelow ?? 42));
const living = row => row?.hp > 0 && !isDimensionRiftDefeated(row);
const ready = (row, nowSec) => !row._wildlifeHunt && !row._pendingCharacterCast
  && !(row._actionReadyAtSec > nowSec) && !(row._recentCombatUntil > nowSec) && canActVoluntarilyByStatus(row);

// 직전 상대가 실제 도착지에서 먼저 행동할 수 있고 시야에도 남아 있을 때만
// 사냥·채집 목표를 중단한다. 상대의 다음 이동 계획은 조회하지 않는다.
export function getVisibleRetreatPursuer(actor, localEnemies, nowSec) {
  if (!actor._recentCombatWith || !(actor._recentCombatUntil > nowSec) || !getRetreatExit(actor)) return null;
  const enemy = localEnemies.find(row => String(row._id) === actor._recentCombatWith);
  return enemy && ready(enemy, nowSec) && canObserveActor(actor, enemy) ? enemy : null;
}

// A breadth-first search keeps only the first parent of each reachable zone.
// Recover all equally short paths to real cover using only the search's clear
// layers. A one-way edge must lead to the next layer, never the reverse.
function routesToCover(routes, cover, from, zoneGraph, travelTime) {
  let costs = new Map([[cover.zoneId, 0]]);
  for (let depth = cover.distance - 1; depth >= 1; depth--) {
    const previous = new Map();
    for (const { distance, zoneId } of routes) {
      if (distance !== depth) continue;
      let best = Infinity;
      for (const next of zoneGraph[zoneId] || []) {
        const rest = costs.get(String(next));
        if (rest !== undefined) best = Math.min(best, (travelTime ? travelTime(zoneId, next) : 1) + rest);
      }
      if (Number.isFinite(best)) previous.set(zoneId, best);
    }
    costs = previous;
  }
  let fastest = Infinity;
  for (const [step, rest] of costs) {
    const total = (travelTime ? travelTime(from, step) : 1) + rest;
    costs.set(step, total);
    fastest = Math.min(fastest, total);
  }
  return routes.filter(row => row.distance === 1 && costs.get(row.zoneId) === fastest);
}

// 동료가 실제로 있는 곳까지 같은 시간에 갈 수 있다면, 첫 도착지에서
// 추격자를 피하기 쉬운 길을 고른다. 도착하지 않은 동료는 전력에 넣지 않는다.
export function preferRetreatLanding(actor, roster, routes, zoneGraph, forbiddenIds, excludedZoneIds = [], travelTime, cover, approachCost) {
  if (cover) {
    if (cover.distance <= 1) return [cover];
    routes = routesToCover(routes, cover, actor.zoneId, zoneGraph, travelTime);
    if (routes.length === 0) return [cover];
  }
  if (routes.length < 2) return routes;
  const first = routes.filter(route => route.distance === 1);
  if (first.length < 2) return routes;
  const blocked = new Set([String(actor.zoneId), ...forbiddenIds, ...excludedZoneIds]);
  const occupied = new Map();
  for (const row of roster) {
    if (!living(row) || !shareCombatSpace(actor, row) || areSameTeam(actor, row)) continue;
    const zone = String(row.zoneId);
    blocked.add(zone);
    if (zone !== String(actor.zoneId)) occupied.set(zone, (occupied.get(zone) || 0) + 1);
  }
  // 생존 전술은 다음 행동에 바로 쓸 수 있는 빠른 탈출로를 비교한다.
  // 하이퍼루프의 긴 이동을 모두 동등한 별개의 근접 퇴로로 세지 않는다.
  // 이동 시간이 없는 전투 도주는 기존 출구 수를 비교한다.
  const choices = new Map();
  const timed = travelTime && (cover || squadStrategy(actor) === 'avoid');
  let quickest = Infinity;
  for (const { nextStep } of first) {
    const exits = new Set((zoneGraph[nextStep] || []).filter(Boolean).map(String));
    exits.delete(nextStep);
    for (const exit of exits) if (blocked.has(exit)) exits.delete(exit);
    if (!timed || !exits.size) {
      choices.set(nextStep, exits.size);
      continue;
    }
    const costs = [...exits].map(exit => travelTime(nextStep, exit));
    const fastest = Math.min(...costs);
    const total = travelTime(actor.zoneId, nextStep) + fastest;
    if (total < quickest) {
      choices.clear();
      quickest = total;
    }
    if (total === quickest) choices.set(nextStep, costs.filter(cost => cost === fastest).length);
  }
  const best = Math.max(...choices.values());
  if (travelTime) {
    let shortest = Infinity;
    for (const [step, count] of choices) {
      if (count !== best) { choices.delete(step); continue; }
      const seconds = travelTime(actor.zoneId, step);
      choices.set(step, seconds);
      shortest = Math.min(shortest, seconds);
    }
    return lessExposed(routes.filter(route => choices.get(route.nextStep) === shortest), occupied, zoneGraph, actor, roster, approachCost);
  }
  return lessExposed(best > 0 ? routes.filter(route => choices.get(route.nextStep) === best) : routes, occupied, zoneGraph, actor, roster, approachCost);
}

// 같은 조건의 퇴로끼리 비교한다. 지금 다른 적이 있는 지역에서 한 번에
// 진입할 수 있는 길만 센다. 일방통행과 하이퍼루프 때문에 방향이 중요하다.
// 같은 출발지의 추격자와 미래의 이동 계획은 비교 대상이 아니다.
function lessExposed(routes, occupied, zoneGraph, actor, roster, approachCost) {
  if (!occupied.size || routes.length < 2) return routes;
  const approaches = new Map(routes.map(route => [route.nextStep, { zones: 0, total: 0, delay: Infinity, count: 0 }]));
  if (approaches.size < 2) return routes;
  for (const [from, count] of occupied) {
    for (const to of new Set(zoneGraph[from] || [])) {
      const step = String(to), risk = approaches.get(step);
      if (!risk) continue;
      risk.zones++;
      risk.total += count;
      if (!approachCost) continue;
      // 이동은 즉시 반영된다. 비용은 진입 뒤 행동을 다시 할 때까지의 대기 시간이다.
      const delay = approachCost(from, step);
      if (delay < risk.delay) {
        risk.delay = delay;
        risk.count = count;
      } else if (delay === risk.delay) risk.count += count;
    }
  }
  // 적은 진입한 순간부터 그 지역에 있다. 진입 뒤 잠깐 행동이 늦다는 이유로
  // 더 많은 적에게 노출될 수 있는 출구를 택하지 않는다.
  const compare = (a, b) => a.total - b.total || a.zones - b.zones
    || (a.delay === b.delay ? a.count - b.count : b.delay - a.delay);
  const best = [...approaches.values()].reduce((a, b) => compare(a, b) <= 0 ? a : b);
  const ties = [...approaches].filter(([, r]) => compare(r, best) === 0).map(([step]) => step).sort();
  // 같은 출구에 여러 팀이 동시에 몰리지 않게 팀과 출발지에 따라
  // 동률을 푼다. 시점과 명단 순서에 무관하며 경기 난수를 소비하지 않는다.
  let index = 0;
  if (ties.length > 1 && roster.some(row => living(row) && row._id !== actor._id
    && row.zoneId === actor.zoneId && shareCombatSpace(actor, row) && areSameTeam(actor, row))) {
    const order = createSeedRng(JSON.stringify([getActorTeamId(actor), actor.zoneId]));
    index = Math.floor(order() * ties.length);
  }
  return routes.filter(route => route.nextStep === ties[index]);
}

// 일회성 역주행 보류가 끝나도 현장 전력은 다시 확인한다. 시각만으로
// 지역을 차단하지 않고, 적이 떠나거나 지원 전력이 충분해지면 재개한다.
export function reviewRetreatDeparture(actor, zoneId, assessment, ruleset, nowSec) {
  const exit = getRetreatExit(actor);
  if (!exit || !assessment?.enemyCount || zoneId === exit.zoneId) return null;
  const limit = retreatThreshold(actor, Number(ruleset?.ai?.fightAvoidMinRatio ?? .4));
  const ratio = assessment.comparison.ratio;
  const reason = actor.hp <= survivalHp(ruleset) && assessment.allyCount <= assessment.enemyCount ? 'injured'
    : ratio < limit ? 'power_gap'
      : assessment.enemyCount > assessment.allyCount && ratio < .5 ? 'outnumbered'
        : zoneId === exit.from && actor._recentCombatUntil > nowSec
          && assessment.enemyCount >= assessment.allyCount ? 'recovery' : '';
  return reason ? { reason, from: exit.from, zoneId, hp: actor.hp, allies: assessment.allyCount,
    enemies: assessment.enemyCount, ratio: assessment.powerRatio, minRatio: limit } : null;
}

// 도주자가 이동하기 전에 보였던 지점만 사용한다. 도착 예정 동료나
// 사망·시전·회복 중인 대원을 즉시 지원할 전력으로 계산하지 않는다.
export function reviewPursuit(chaser, departed, roster, { zoneId, nowSec, ruleset, forbiddenIds,
  assessArrival, catchDamage }) {
  if (getCombatSpaceId(chaser) !== WORLD_COMBAT_SPACE) return null;
  const others = roster.filter(row => row._id !== chaser._id && row._id !== departed._id
    && living(row) && shareCombatSpace(chaser, row));
  const here = others.filter(row => String(row.zoneId) === String(chaser.zoneId));
  const available = here.filter(row => areSameTeam(chaser, row) && ready(row, nowSec));
  const distance = Math.min(...available.map(row => spatialDistance(chaser, row)));
  const seen = getSpatialPosition(chaser) && getSpatialPosition(departed)
    ? canObserveActor(chaser, departed, here) : null;
  if (forbiddenIds.has(zoneId)) return { hold: 'forbidden', seen };
  if (seen === false) return { hold: 'lost_sight', seen };
  const close = available.some(row => {
    const stats = getSpatialStats(row);
    return spatialDistance(chaser, row) <= stats.attackRange + stats.moveSpeed * SPATIAL_STEP_SEC;
  });
  const exposed = here.some(row => !areSameTeam(chaser, row) && canObserveActor(chaser, row, here)
    && available.some(ally => spatialDistance(ally, row) <= getSpatialStats(row).attackRange));
  const landing = others.filter(row => String(row.zoneId) === zoneId);
  const supporters = landing.filter(row => areSameTeam(chaser, row) && ready(row, nowSec)
    && row.hp > survivalHp(ruleset));
  const support = supporters.length;
  const arrival = assessArrival(roster.filter(row => !areSameTeam(chaser, row) || supporters.includes(row)));
  const thirdParty = landing.filter(row => !areSameTeam(chaser, row) && !areSameTeam(departed, row)).length;
  const finish = catchDamage >= departed.hp && !getDamageBlockReason(chaser, departed, { type: 'basic' });
  const isolated = !support && !forbiddenIds.has(String(chaser.zoneId));
  const style = squadStrategy(chaser);
  let hold = '';
  if (!canMoveByStatus(chaser) || !canActVoluntarilyByStatus(chaser)) hold = 'status';
  else if (arrival.enemyCount > arrival.allyCount && arrival.shouldAvoid) hold = 'team_outnumbered';
  else if (thirdParty && arrival.enemyCount > support + 1) hold = 'third_party';
  else if (isolated && style === 'avoid' && here.some(row => areSameTeam(chaser, row))) hold = 'stay_with_team';
  else if (exposed && isolated) hold = 'ally_exposed';
  else if (!finish && chaser.hp <= survivalHp(ruleset)) hold = 'injured';
  else if (!finish && arrival.shouldAvoid) hold = 'power_gap';
  // 단독 추격 직후 수와 전력 모두 밀리는 경우, 실제로 대응 가능한
  // 호위가 있는지 확인한다. 마무리 가능한 대상은 기존 판단을 유지한다.
  else if (!finish && isolated && arrival.enemyCount > arrival.allyCount && arrival.comparison.ratio < .5
    && landing.some(row => areSameTeam(departed, row) && ready(row, nowSec)
      && row.hp > survivalHp(ruleset))) hold = 'power_gap';
  else if (!finish && isolated && close && style === 'balanced'
    && departed.hp / departed.maxHp >= chaser.hp / chaser.maxHp) hold = 'stay_with_team';
  return { hold, seen, targetHp: departed.hp, chaserHp: chaser.hp, finish, support,
    nearestAlly: Number.isFinite(distance) ? Number(distance.toFixed(3)) : null,
    exposed, thirdParty, enemyCount: arrival.enemyCount, powerRatio: arrival.powerRatio };
}
