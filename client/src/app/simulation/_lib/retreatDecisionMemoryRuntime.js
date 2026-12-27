import { getCombatMapId, getCombatSpaceId, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';

export function getRetreatAvoidZoneId(actor) {
  const decisions = Math.max(0, Math.floor(Number(actor?._retreatAvoidDecisions || 0)));
  const zoneId = String(actor?._retreatAvoidZoneId || '');
  return decisions > 0 && zoneId ? zoneId : '';
}

export function consumeRetreatAvoidDecision(actor) {
  if (!actor || typeof actor !== 'object') return '';
  const zoneId = getRetreatAvoidZoneId(actor);
  const remaining = Math.max(0, Math.floor(Number(actor._retreatAvoidDecisions || 0)) - 1);
  actor._retreatAvoidDecisions = remaining;
  if (!remaining) actor._retreatAvoidZoneId = '';
  return zoneId;
}

export function rememberRetreatOrigin(actor, zoneId, { to = actor?.zoneId, isSoloMatch, ruleset, contested = false } = {}) {
  if (!actor || typeof actor !== 'object') return actor;
  const origin = String(zoneId || '');
  actor._retreatAvoidZoneId = origin;
  actor._retreatAvoidDecisions = origin ? 1 : 0;
  if (origin && to && origin !== String(to) && !isSoloMatch && ruleset?.pvp?.teamCombatEnabled !== false
    && getCombatSpaceId(actor) === WORLD_COMBAT_SPACE) {
    actor._retreatExit = { from: origin, zoneId: String(to), mapId: getCombatMapId(actor) };
    if (contested) actor._retreatExit.contested = true;
  } else delete actor._retreatExit;
  return actor;
}

export function clearRetreatAvoidMemory(actor) {
  if (!actor || typeof actor !== 'object') return actor;
  actor._retreatAvoidZoneId = '';
  actor._retreatAvoidDecisions = 0;
  delete actor._retreatExit;
  return actor;
}

// 한 번의 복귀 보류와 별개로 실제로 도착한 지역에 머무르는 동안만 위험을 재평가한다.
export function getRetreatExit(actor) {
  const exit = actor?._retreatExit;
  return exit?.from && exit.zoneId === String(actor.zoneId) && exit.mapId === getCombatMapId(actor)
    && getCombatSpaceId(actor) === WORLD_COMBAT_SPACE ? exit : null;
}
