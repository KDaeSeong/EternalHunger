import { getCombatSpaceId, shareCombatSpace, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { isTargetableByStatus } from '../../../utils/statusLogic.js';
import { areSameTeam, getActorTeamId } from './teamRuntime.js';
import { squadStrategy } from './squadStrategyRuntime.js';

export function compareTeamTargets(a, b, mark = '', current = '') {
  const aId = String(a._id || a.id || '');
  const bId = String(b._id || b.id || '');
  return Number(bId === mark) - Number(aId === mark)
    || Number(a.hp) / Math.max(1, Number(a.maxHp || 100)) - Number(b.hp) / Math.max(1, Number(b.maxHp || 100))
    || Number(a.hp) - Number(b.hp) || Number(bId === current) - Number(aId === current) || aId.localeCompare(bId);
}

export function matchesLocalFight(member, target) {
  const intent = member?._combatIntent;
  return !!intent && Number(member.hp) > 0 && Number(target?.hp) > 0
    && !isDimensionRiftDefeated(member) && !isDimensionRiftDefeated(target)
    && String(member.zoneId) === intent.zoneId && String(target.zoneId) === intent.zoneId
    && String(intent.combatSpaceId || WORLD_COMBAT_SPACE) === getCombatSpaceId(member)
    && shareCombatSpace(member, target) && !areSameTeam(member, target)
    && getActorTeamId(target) === intent.enemyTeamId;
}

// Only consult the caller's visible candidates. A teammate's remembered target
// can never reveal an opponent or grant permission to attack through terrain.
export function squadTargetPool(actor, candidates, survivorMap) {
  const visible = new Map();
  for (const candidate of candidates) {
    const row = survivorMap.get(candidate._id);
    if (Number(row?.hp) > 0 && String(row.zoneId) === String(actor.zoneId)
      && !areSameTeam(actor, row) && shareCombatSpace(actor, row)
      && !isDimensionRiftDefeated(row) && isTargetableByStatus(row)) visible.set(String(row._id), row);
  }
  if (visible.size < 2) return [...visible.values()];
  const held = visible.get(String(actor._combatIntent?.focusTargetId || ''));
  if (matchesLocalFight(actor, held)) return [held];
  let support = null;
  for (const member of survivorMap.values()) {
    const intent = member._combatIntent;
    if (!intent || member._id === actor._id || !areSameTeam(actor, member)) continue;
    const mark = visible.get(String(intent.focusTargetId || ''));
    if (matchesLocalFight(member, mark)) return [mark];
    const contact = visible.get(String(intent.targetId || ''));
    if (!support && matchesLocalFight(member, contact)) support = contact;
  }
  if (support) return [support];
  const pool = [...visible.values()];
  const style = squadStrategy(actor);
  if (style !== 'attack' && style !== 'ambush') return pool;
  const scores = pool.map(target => style === 'attack'
    ? -Number(target.hp) / Math.max(1, Number(target.maxHp || 100))
    : pool.filter(other => areSameTeam(other, target)).length);
  const best = Math.max(...scores);
  return pool.filter((_, i) => scores[i] === best);
}
