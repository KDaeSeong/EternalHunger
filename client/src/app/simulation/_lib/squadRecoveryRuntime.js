import { canActVoluntarilyByStatus, canMoveByStatus, getShieldValue } from '../../../utils/statusLogic.js';
import { findCharacterSkillChoice } from './characterCastRuntime.js';
import { calculateCombatDamage } from './combatDamageRuntime.js';
import { getSpatialStats, spatialDistance, SPATIAL_STEP_SEC } from './combatSpatialRuntime.js';
import { getAssaultContact, getBasicApproachTime } from './squadEngagementRuntime.js';
import { matchesLocalFight } from './squadFocusRuntime.js';
import { isAiRecoveryLocked } from './survivorLifecycleRuntime.js';
import { areSameTeam } from './teamRuntime.js';
import { advanceUniqueResource, canPaySkillResource } from './uniqueResourceRuntime.js';

// 마지막 대인전 실피해로부터 8초까지만 직전 교전으로 간주한다. 행동 잠금은 만들지 않는다.
const RECENT_HIT_SEC = 8;

export function hasRecentPvpHit(actor, nowSec) {
  const at = actor?._lastPvpHit?.atSec;
  return Number.isFinite(at) && at >= 0 && at <= nowSec && nowSec - at < RECENT_HIT_SEC;
}

function needsImmediateResponse(actor, { allies, visible }) {
  return visible.some(enemy => {
    if (allies.some(member => matchesLocalFight(member, enemy))) return true;
    if (enemy._pendingCharacterCast?.targetId === actor._id) return true;
    const { attackRange, moveSpeed } = getSpatialStats(enemy);
    return spatialDistance(enemy, actor) <= attackRange + moveSpeed * SPATIAL_STEP_SEC + 1e-6;
  });
}

// 같은 시각의 공격·처치·강제 이동이 모두 끝난 뒤 한 번만 시도한다.
// 실제 회복량, 상태 제한, 보유 수량과 시간대별 한도는 기존 소비 처리에 맡긴다.
export function trySquadRecovery(survivorMap, nowSec, {
  consCfg, newDeadIds, forbiddenIds, assistOwners, tryUseConsumable,
}) {
  const threshold = Number(consCfg.afterBattleHpBelow ?? 50);
  let roster;
  for (const member of survivorMap.values()) {
    if (!member._lastPvpHit) continue;
    if (!hasRecentPvpHit(member, nowSec)) {
      delete member._lastPvpHit;
      continue;
    }
    if (consCfg.enabled === false || member._lastPvpHit.atSec === nowSec || member._lastPvpHit.checked
      || !(member.hp > 0 && member.hp < threshold && member.hp < member.maxHp) || !member.inventory?.length
      || member._pendingCharacterCast || member._wildlifeHunt || assistOwners.has(member._id)
      || newDeadIds.includes(member._id) || forbiddenIds.has(String(member.zoneId))
      || Number(member._actionReadyAtSec || 0) > nowSec || isAiRecoveryLocked(member, nowSec)
      || !canActVoluntarilyByStatus(member)) continue;
    roster ??= [...survivorMap.values()];
    if (needsImmediateResponse(member, getAssaultContact(member, roster, newDeadIds))) continue;
    member._lastPvpHit = { ...member._lastPvpHit, checked: true };
    tryUseConsumable(member, 'after_battle');
  }
}

// 실제 시전 후보를 조회한다. 고유 자원만 부족하면 남은 시간에 자연 회복 가능한
// 잔액을 복사본에서 계산한다. 비용·재사용 시간·발동 조건은 원본에서 바꾸지 않는다.
function shouldWaitForSkill(actor, target, contact, nowSec, battleSettings) {
  const until = actor._lastPvpHit.atSec + RECENT_HIT_SEC;
  const opponents = contact.enemies.filter(enemy => areSameTeam(enemy, target));
  const roster = [...contact.allies, ...contact.visible];
  const choice = findCharacterSkillChoice(actor, opponents, roster, nowSec, battleSettings);
  if (choice && choice.atSec <= until) return choice.atSec > nowSec;
  if (!actor.uniqueResource?.enabled || !(actor.uniqueResource.regenPerSec > 0)) return false;
  const projected = { ...actor };
  if (!advanceUniqueResource(projected, until - nowSec).changed) return false;
  const restored = findCharacterSkillChoice(projected, opponents, roster, nowSec, battleSettings);
  return !!restored && restored.atSec <= until && !canPaySkillResource(actor, restored.def);
}

// 새 선공에만 적용한다. 기존 교전·아군 구조와 긴급 도주, 상대의 선공은 원래대로 처리한다.
export function shouldRegroupAfterCombat(actor, target, contact, { nowSec, ruleset, battleSettings, forbiddenIds }) {
  if (!hasRecentPvpHit(actor, nowSec) || needsImmediateResponse(actor, contact)) return false;
  const escapeHp = Number(ruleset.ai?.escapeHpBelow ?? 42);
  if (actor.hp <= escapeHp && canMoveByStatus(actor)) return false;
  if (forbiddenIds.has(String(actor.zoneId))) return true;
  const restHp = Math.max(escapeHp, Number(ruleset.ai?.recoverHpBelow ?? 38), Number(ruleset.pvp?.postBattleRestHpBelow ?? 45));
  const approach = getBasicApproachTime(actor, target, nowSec, 0);
  if (approach === 0 && calculateCombatDamage(actor, target, { critical: false }).damage >= Number(target.hp) + getShieldValue(target)) return false;
  if (actor.hp <= restHp) return true;
  const deadline = (Number.isFinite(approach) ? approach : 0) + SPATIAL_STEP_SEC;
  const support = contact.allies.filter(member => member._id !== actor._id
    && getBasicApproachTime(member, target, nowSec, restHp) <= deadline);
  if (support.length + 1 < contact.enemies.length) return true;
  return !support.length && shouldWaitForSkill(actor, target, contact, nowSec, battleSettings);
}
