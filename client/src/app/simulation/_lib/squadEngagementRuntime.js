import { canActVoluntarilyByStatus, canMoveByStatus, getDamageBlockReason, getShieldValue,
  isTargetableByStatus } from '../../../utils/statusLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { calculateCombatDamage } from './combatDamageRuntime.js';
import { filterObservableActors, getSpatialStats, spatialDistance, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';
import { getBasicAttackIntervalSec } from './combatTimingRuntime.js';
import { matchesLocalFight } from './squadFocusRuntime.js';
import { retreatThreshold, squadStrategy } from './squadStrategyRuntime.js';
import { canJoinTeamCombat } from './teamCombatRuntime.js';
import { areSameTeam } from './teamRuntime.js';
import { getLocalTeamCombatants } from './teamTacticsRuntime.js';

// 같은 지역의 적이라도 아군 누구의 시야에도 없으면 진입·후퇴 판단에 쓰지 않는다.
export function getAssaultContact(actor, roster, newDeadIds = []) {
  const local = getLocalTeamCombatants(actor, roster.filter(row => !newDeadIds.includes(row._id)));
  const visible = filterObservableActors(actor, local.enemies, local.allies);
  return { allies: local.allies, enemies: visible.filter(isTargetableByStatus), visible };
}

// 생존 전술의 추가 회피 여유 때문에 이미 싸우는 동료를 남겨 두지 않는다.
// 지원을 예약하거나 동료의 시전, 이동 대기, 행동 비용을 바꾸지는 않는다.
export function shouldStayWithCommittedAlly(actor, info, contact, { nowSec, ruleset, forbiddenIds }) {
  if (squadStrategy(actor) !== 'avoid' || !info.shouldAvoid || info.allyCount < 2
    || info.enemyCount > info.allyCount || info.comparison.ratio < Math.max(.5, Number(ruleset.ai?.fightAvoidMinRatio ?? .4))
    || actor.hp <= Math.max(Number(ruleset.ai?.escapeHpBelow ?? 42), Number(ruleset.ai?.recoverHpBelow ?? 38))
    || forbiddenIds.has(String(actor.zoneId))) return false;
  return contact.allies.some(ally => ally._id !== actor._id
    && (ally._pendingCharacterCast || ally._actionReadyAtSec > nowSec || !canMoveByStatus(ally) || !canActVoluntarilyByStatus(ally))
    && contact.enemies.some(enemy => matchesLocalFight(ally, enemy)
      || (enemy._combatIntent?.targetId === ally._id && matchesLocalFight(enemy, ally))));
}

// 이미 각자의 행동과 기본 공격을 쓸 수 있는 대원끼리만 첫 타격 시점을 비교한다.
// 실제 이동·공격 예약은 기존 전투 일정에서 처리한다.
export function getBasicApproachTime(member, target, nowSec, minHp) {
  if (member.hp <= minHp || member._wildlifeHunt || !canActVoluntarilyByStatus(member)
    || !canJoinTeamCombat(member, { nowSec }) || getDamageBlockReason(member, target, { type: 'basic' })) return Infinity;
  const { attackRange, moveSpeed } = getSpatialStats(member);
  const gap = spatialDistance(member, target) - attackRange;
  if (gap <= 1e-6) return 0;
  if (!canMoveByStatus(member)) return Infinity;
  return Math.ceil((gap - 1e-6) / (moveSpeed * SPATIAL_STEP_SEC)) * SPATIAL_STEP_SEC;
}

// 선공을 보류해도 상대의 차례나 기존 교전은 소모하지 않는다.
export function shouldHoldAssaultEntry(actor, target, roster, { allies, enemies }, {
  nowSec, ruleset, estimatePower, forbiddenIds, newDeadIds,
}) {
  if (!enemies.some(row => row._id === target._id)) return true;
  const escapeHp = Number(ruleset.ai?.escapeHpBelow ?? 42);
  if (matchesLocalFight(actor, target) || (actor.hp <= escapeHp && canMoveByStatus(actor))) return false;
  if (forbiddenIds.has(String(actor.zoneId))) return true;
  // 새 상대를 발견했다고 진행 중인 아군의 전투 대상을 전부 바꾸지 않는다.
  if (enemies.some(row => !areSameTeam(row, target) && allies.some(ally => matchesLocalFight(ally, row)))) return true;

  const minHp = Math.max(escapeHp, Number(ruleset.ai?.recoverHpBelow ?? 38));
  const leadTime = getBasicApproachTime(actor, target, nowSec, minHp);
  if (!Number.isFinite(leadTime)) return true;
  // 먼저 도달한 동료도 함께 센다. 다만 여러 적 앞에서 그 대원이 두 번째 공격까지
  // 홀로 받게 될 거리라면 뒤처진 대원을 전력에 넣지 않는다.
  const arrivals = allies.map(member => ({ member, delay: member._id === actor._id ? leadTime
    : getBasicApproachTime(member, target, nowSec, minHp) }));
  let deadline = leadTime + SPATIAL_STEP_SEC;
  if (enemies.length > 1) {
    const first = Math.min(...arrivals.map(row => row.delay));
    deadline = Math.min(deadline, first + Math.min(...enemies.map(getBasicAttackIntervalSec)));
  }
  const ready = arrivals.filter(row => row.delay <= deadline).map(row => row.member);
  if (ready.length < enemies.length) return true;

  const power = rows => rows.reduce((sum, row) => sum + Math.max(1, estimatePower(row)), 0);
  const ours = power(ready), theirs = power(enemies);
  if (ours / (ours + theirs) < retreatThreshold(actor, Number(ruleset.ai?.fightAvoidMinRatio ?? .4))) return true;
  if (ready.length > 1) return false;

  // 마지막 생존자는 합류를 기다릴 필요가 없다. 고립 중에는 단독 추격을 삼가되,
  // 사거리 안에서 체력과 전력이 밀리지 않는 결투·우세·마무리 기회는 살린다.
  const hasTeammate = roster.some(row => row._id !== actor._id && areSameTeam(actor, row)
    && row.hp > 0 && !isDimensionRiftDefeated(row) && !newDeadIds.includes(row._id));
  if (!hasTeammate) return false;
  if (leadTime > 0) return true;
  if (ours >= theirs && actor.hp / actor.maxHp >= target.hp / target.maxHp) return false;
  if (ours - theirs >= Number(ruleset.ai?.fightAvoidAbsDelta ?? 10)) return false;
  return calculateCombatDamage(actor, target, { critical: false }).damage < Number(target.hp) + getShieldValue(target);
}
