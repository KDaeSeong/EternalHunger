import { canSeeActor, getSpatialStats, spatialDistance } from '../_lib/combatSpatialRuntime.js';
import { estimateMovePower } from '../_lib/movePowerRuntime.js';
import { isOpeningFarmPhase } from '../_lib/pvpPhaseRuntime.js';
import { assessTeamCombat, getLocalTeamCombatants } from '../_lib/teamTacticsRuntime.js';
import { retreatThreshold } from '../_lib/squadStrategyRuntime.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';

const approaching = (actor, other) => actor._spatialMotion?.reason === 'approach'
  && actor._spatialMotion.zoneId === actor.zoneId
  && actor._spatialMotion.targetId === String(other._id || other.id)
  && shareCombatSpace(actor, other);

// An estimate for the spectator only. A targeted approach must be within
// one game second of reach. Mere line of sight does not imply an attack.
function closingSoon(actor, other) {
  if (!approaching(actor, other)) return false;
  const { attackRange, moveSpeed } = getSpatialStats(actor);
  return spatialDistance(actor, other) <= attackRange + moveSpeed;
}

// The last exchange can end in the very tick that records the first hit.
// Slow on the live map before then, even when the selected team is out.
export function finalContact(finalists, zoneEdges = [], day, phase) {
  if (finalists.length !== 2 || !day || isOpeningFarmPhase(day, phase)) return null;
  const active = actor => actor.hp > 0 && actor.zoneId && !isDimensionRiftDefeated(actor);
  const [left, right] = finalists.map(team => team.members.filter(active));
  let nearby = false;
  for (const a of left) {
    for (const b of right) {
      if (!shareCombatSpace(a, b)) continue;
      if (a.zoneId === b.zoneId) {
        if (canSeeActor(a, b) || canSeeActor(b, a)) return 'visible';
        nearby = true;
      } else if (!nearby && getCombatSpaceId(a) === WORLD_COMBAT_SPACE) {
        nearby = zoneEdges.some(([from, to]) =>
          (a.zoneId === from && b.zoneId === to) || (a.zoneId === to && b.zoneId === from));
      }
    }
  }
  return nearby ? 'nearby' : null;
}

// Compare the local forces the movement AI assesses. Never count allies in another
// zone, the world outside a rift, or an opponent who is already incapacitated.
export function observeContact({ living, survivors, day, phase, settings, ruleset, zoneName = String }) {
  if (!day || isOpeningFarmPhase(day, phase)) return null;
  const battleSettings = { ...settings, battle: { ...ruleset?.battle, ...settings?.battle } };
  const estimatePower = actor => estimateMovePower(actor, { ruleset, battleSettings });
  const seen = new Set();
  let focus = null;
  for (const member of living) {
    if (!member.zoneId || seen.has(member) || isDimensionRiftDefeated(member)) continue;
    const { allies, enemies } = getLocalTeamCombatants(member, survivors);
    allies.forEach(ally => seen.add(ally));
    if (!enemies.length) continue;
    const closing = allies.some(ally => enemies.some(enemy => approaching(ally, enemy) || approaching(enemy, ally)));
    const imminent = closing && allies.some(ally => enemies.some(enemy => closingSoon(ally, enemy) || closingSoon(enemy, ally)));
    const spotted = allies.some(ally => enemies.some(enemy => canSeeActor(ally, enemy)));
    const visible = closing || spotted || enemies.some(enemy => allies.some(ally => canSeeActor(enemy, ally)));
    const priority = imminent ? 3 : closing ? 2 : visible ? 1 : 0;
    if (focus && focus.priority > priority) continue;
    const minRatio = retreatThreshold(member, Number(ruleset?.ai?.fightAvoidMinRatio ?? 0.4));
    const { allyPower, enemyPower, comparison, shouldAvoid } =
      assessTeamCombat(member, [...allies, ...enemies], { minRatio, estimatePower });
    const ratio = comparison.ratio;
    if (focus && focus.priority === priority && focus.ratio <= ratio) continue;
    const space = getCombatSpaceId(member);
    const zone = (space === WORLD_COMBAT_SPACE ? '' : '차원의 틈 · ') + zoneName(member.zoneId);
    const risk = shouldAvoid ? '높음' : ratio > 1 - minRatio ? '낮음' : '보통';
    focus = { priority, visible, imminent, zone, ratio, risk, allyPower, enemyPower, allyCount: allies.length,
      enemyCount: enemies.length, label: closing ? '접근 중' : spotted ? '적 포착' : visible ? '적 시야에 노출' : '같은 지역' };
  }
  return focus;
}
