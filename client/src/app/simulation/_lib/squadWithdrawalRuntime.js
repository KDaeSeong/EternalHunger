import { canActVoluntarilyByStatus, canMoveByStatus, getDamageBlockReason } from '../../../utils/statusLogic.js';
import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { areSameTeam } from './teamRuntime.js';
import { canObserveActor, getSpatialPosition, getSpatialStats, spatialDistance, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';
import { retreatThreshold, squadStrategy } from './squadStrategyRuntime.js';
import { getRetreatExit } from './retreatDecisionMemoryRuntime.js';

const survivalHp = ruleset => Math.max(0, Number(ruleset?.ai?.recoverHpBelow ?? 38),
  Number(ruleset?.ai?.escapeHpBelow ?? 42));
const living = row => row?.hp > 0 && !isDimensionRiftDefeated(row);
const ready = (row, nowSec) => !row._wildlifeHunt && !row._pendingCharacterCast
  && !(row._actionReadyAtSec > nowSec) && !(row._recentCombatUntil > nowSec) && canActVoluntarilyByStatus(row);

// 동료가 이미 있는 안전한 지역을 먼저 고려한다. 그 밖에는 추격당해도
// 방금 떠난 전장으로 되돌아갈 필요가 없는 출구를 고른다.
export function preferRetreatLanding(actor, roster, routes, zoneGraph, forbiddenIds, excludedZoneIds = []) {
  if (routes.length < 2) return routes;
  const first = routes.filter(route => route.distance === 1);
  if (first.length < 2 || routes.some(route => route.assessment.allyCount > 1)) return routes;
  const blocked = new Set([String(actor.zoneId), ...forbiddenIds, ...excludedZoneIds]);
  for (const row of roster) {
    if (living(row) && shareCombatSpace(actor, row) && !areSameTeam(actor, row)) blocked.add(String(row.zoneId));
  }
  // 복귀할 필요 없이 한 번 더 빠질 수 있는 길을 센다. 경로 중복, 금지구역,
  // 적이 있는 출구는 제외하고 같은 수라면 기존 거리·지역 순서를 쓴다.
  const choices = new Map();
  for (const { nextStep } of first) {
    const exits = new Set((zoneGraph[nextStep] || []).filter(Boolean).map(String));
    exits.delete(nextStep);
    for (const exit of exits) if (blocked.has(exit)) exits.delete(exit);
    choices.set(nextStep, exits.size);
  }
  const best = Math.max(...choices.values());
  return best > 0 ? routes.filter(route => choices.get(route.nextStep) === best) : routes;
}

// 일회성 역주행 보류가 끝나도 현장 전력은 다시 확인한다. 시각만으로
// 지역을 차단하지 않고, 적이 떠나거나 지원 전력이 충분해지면 재개한다.
export function reviewRetreatDeparture(actor, zoneId, assessment, ruleset) {
  const exit = getRetreatExit(actor);
  if (!exit || !assessment?.enemyCount || zoneId === exit.zoneId) return null;
  const limit = retreatThreshold(actor, Number(ruleset?.ai?.fightAvoidMinRatio ?? .4));
  const ratio = assessment.comparison.ratio;
  const reason = actor.hp <= survivalHp(ruleset) && assessment.allyCount <= assessment.enemyCount ? 'injured'
    : ratio < limit ? 'power_gap'
      : assessment.enemyCount > assessment.allyCount && ratio < .5 ? 'outnumbered' : '';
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
  else if (!finish && isolated && close && style === 'balanced'
    && departed.hp / departed.maxHp >= chaser.hp / chaser.maxHp) hold = 'stay_with_team';
  return { hold, seen, targetHp: departed.hp, chaserHp: chaser.hp, finish, support,
    nearestAlly: Number.isFinite(distance) ? Number(distance.toFixed(3)) : null,
    exposed, thirdParty, enemyCount: arrival.enemyCount, powerRatio: arrival.powerRatio };
}
