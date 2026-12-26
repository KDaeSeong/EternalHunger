import { getFieldResourceQty } from './fieldResourceRuntime.js';
import { getRetreatAvoidZoneId } from './retreatDecisionMemoryRuntime.js';

// 출발 지역으로 되돌아가지 않는 실제 인접 경로만 비교한다.
function distances(first, graph, blocked) {
  const result = new Map([[first, 1]]), queue = [first];
  for (const from of queue) {
    for (const value of graph[from] || []) {
      const to = String(value);
      if (blocked.has(to) || result.has(to)) continue;
      result.set(to, result.get(from) + 1);
      queue.push(to);
    }
  }
  return result;
}

// 각자의 제작법과 채집 순서를 유지한다. 바로 옆 채집처는 같은 재료를
// 충분히 얻는 곳으로, 먼 채집처는 같은 목적지까지 거리가 같은 길로만 바꾼다.
export function alignOpeningRoutes(workers, zoneGraph, forbiddenIds, occupied, fieldResources) {
  const from = String(workers[0].zoneId);
  const blocked = new Set([from, ...forbiddenIds, ...occupied]);
  const avoid = new Set(workers.map(getRetreatAvoidZoneId));
  const steps = workers.map(row => row._growthPlan.nextStep);
  const candidates = (zoneGraph[from] || []).map(String).filter(zone => !blocked.has(zone) && !avoid.has(zone));
  const count = zone => steps.filter(step => step === zone).length;
  const rank = zone => steps.includes(zone) ? steps.indexOf(zone) : steps.length;
  candidates.sort((a, b) => count(b) - count(a) || rank(a) - rank(b) || a.localeCompare(b));
  const routes = new Map();
  const remainingDistance = (via, target) => {
    if (!routes.has(via)) routes.set(via, distances(via, zoneGraph, blocked));
    return routes.get(via).get(target);
  };
  const shortest = new Map(), original = new Set([from, ...forbiddenIds]);
  for (const zone of candidates) {
    const demand = new Map(), changes = new Map();
    const compatible = workers.every(actor => {
      const plan = actor._growthPlan;
      const direct = plan.nextStep === plan.targetZoneId;
      const target = direct ? zone : plan.targetZoneId;
      const missing = plan.missing || [], items = missing.filter(row => row.zones.includes(target));
      if (!items.length || missing.some(row => row.zones.includes(plan.targetZoneId) && !row.zones.includes(target))) return false;
      if (!direct && zone !== plan.nextStep) {
        if (!shortest.has(actor)) shortest.set(actor, distances(plan.nextStep, zoneGraph, original).get(target));
        if (!shortest.get(actor) || remainingDistance(zone, target) !== shortest.get(actor)) return false;
      }
      for (const item of items) {
        if (!demand.has(target)) demand.set(target, new Map());
        const needed = demand.get(target), total = (needed.get(item.itemId) || 0) + item.need;
        if (getFieldResourceQty(fieldResources, target, item.itemId) < total) return false;
        needed.set(item.itemId, total);
      }
      if (zone !== plan.nextStep) changes.set(actor, { from, previous: plan.nextStep, targetId: plan.targetId,
        previousTarget: plan.targetZoneId, targetZoneId: target, nextStep: zone });
      return true;
    });
    if (compatible) return { zone, changes };
  }
  return null;
}

// 같은 공급지를 고른 경우에도 남은 수량은 팀 전체가 나눠 쓴다. 먼저
// 선택지가 좁은 대원을 배치하고, 개인 목표와 필요한 재료가 그대로인
// 이웃 공급지만 대안으로 쓴다. 계획은 재고나 배낭을 예약하지 않는다.
export function distributeOpeningSupply(workers, zoneGraph, forbiddenIds, occupied, fieldResources) {
  if (!fieldResources || workers.length < 2) return null;
  const from = String(workers[0].zoneId);
  const unsafe = new Set([from, ...occupied, ...forbiddenIds]);
  const adjacent = [...new Set((zoneGraph[from] || []).map(String))].filter(zone => !unsafe.has(zone));
  const demand = new Map();
  const key = (zone, row) => JSON.stringify([zone, row.itemId]);
  const inputs = [];
  let shortage = false;
  for (const actor of workers) {
    const plan = actor._growthPlan;
    const zone = plan.targetZoneId;
    if (plan.nextStep !== zone || !adjacent.includes(zone) || getRetreatAvoidZoneId(actor) === zone) return null;
    const materials = plan.missing.filter(row => row.need > 0 && row.zones.includes(zone));
    if (!materials.length) return null;
    for (const row of materials) {
      const total = (demand.get(key(zone, row)) || 0) + row.need;
      demand.set(key(zone, row), total);
      if (total > getFieldResourceQty(fieldResources, zone, row.itemId)) shortage = true;
    }
    inputs.push({ actor, plan, zone, materials });
  }
  if (!shortage) return null;
  const used = new Map();
  const fits = (zone, row) => row.zones.includes(zone) && row.need + (used.get(key(zone, row)) || 0)
    <= getFieldResourceQty(fieldResources, zone, row.itemId);
  for (const input of inputs) {
    input.options = [input.zone, ...adjacent.filter(zone => zone !== input.zone)]
      .filter(zone => zone !== getRetreatAvoidZoneId(input.actor) && input.materials.every(row => fits(zone, row)));
  }
  const changes = new Map(), assignments = new Map();
  for (const { actor, plan, zone, materials, options } of inputs.sort((a, b) => a.options.length - b.options.length)) {
    const target = options.find(option => materials.every(row => fits(option, row)));
    if (!target) return null;
    // 한쪽만 통하는 길로 흩어지면 원래 동행 경로를 회복하지 못한다.
    if (!(zoneGraph[target] || []).map(String).includes(from)) return null;
    for (const row of materials) used.set(key(target, row), (used.get(key(target, row)) || 0) + row.need);
    if (target !== zone) changes.set(actor, { from, previous: zone, targetId: plan.targetId,
      previousTarget: zone, targetZoneId: target, nextStep: target });
    assignments.set(actor, { zoneId: target, originalZoneId: zone, targetId: plan.targetId,
      materials: materials.map(row => ({ itemId: row.itemId, need: row.need,
        demand: demand.get(key(zone, row)), available: getFieldResourceQty(fieldResources, zone, row.itemId),
        atDestination: getFieldResourceQty(fieldResources, target, row.itemId) })) });
  }
  return { changes, assignments };
}

// 앞선 대원의 실제 채집으로 재고나 제작 계획이 바뀌었을 수 있다.
export function followOpeningRoute(plan, change, currentZone, fieldResources) {
  if (!change || change.from !== currentZone || plan.blocked || plan.readyCraftId || plan.targetId !== change.targetId
    || plan.nextStep !== change.previous || plan.targetZoneId !== change.previousTarget) return;
  const items = plan.missing.filter(row => row.zones.includes(plan.targetZoneId));
  if (!items.length || items.some(row => !row.zones.includes(change.targetZoneId)
    || getFieldResourceQty(fieldResources, change.targetZoneId, row.itemId) < row.need)) return;
  plan.nextStep = change.nextStep;
  plan.targetZoneId = change.targetZoneId;
}
