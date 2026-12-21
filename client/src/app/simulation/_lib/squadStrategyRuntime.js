// A preset only changes the order of already legal choices. It never grants
// damage, resources, cooldown reductions or permission to cross a closed zone.
export const SQUAD_STRATEGIES = Object.freeze({
  balanced: '균형', attack: '공세', growth: '장비 성장', ambush: '매복', avoid: '생존',
});

export function squadStrategy(actor) {
  const key = actor?.squadStrategy;
  return Object.hasOwn(SQUAD_STRATEGIES, key) ? key : 'balanced';
}

export function assignStrategies(actors, strategies) {
  return actors.map(actor => {
    const team = String(actor.teamId || '').replace(/^team:/, '');
    const key = strategies?.[team];
    if (!Object.hasOwn(SQUAD_STRATEGIES, key) || key === 'balanced') {
      if (!actor.squadStrategy) return actor;
      const copy = { ...actor };
      delete copy.squadStrategy;
      return copy;
    }
    return { ...actor, squadStrategy: key };
  });
}

export function retreatThreshold(actor, base) {
  const style = squadStrategy(actor);
  if (style === 'balanced') return base;
  const offset = style === 'avoid' ? .12 : style === 'growth' ? .06 : style === 'ambush' ? .03 : -.05;
  return Math.min(1, Math.max(0, base + offset));
}

export function materialRouteCost(actor, route, pressure) {
  switch (squadStrategy(actor)) {
    case 'growth': return route.distance - Math.min(3, route.need) * .6;
    case 'avoid': return route.distance + 2 * pressure;
    default: return route.distance;
  }
}

// Keep planned recipe targets and survival decisions ahead of optional fights.
export function orderContestZones(leader, candidates, assessment) {
  const style = squadStrategy(leader);
  if (style === 'balanced' || candidates.length < 2) return candidates;
  const rank = candidates.map(zone => {
    const info = assessment(zone);
    const pressure = info.enemyPower / Math.max(1, info.allyPower);
    const here = String(leader.zoneId) === zone;
    const score = style === 'ambush' && here ? -3
      : style === 'attack' && pressure > 0 && pressure <= 1 ? -2
        : pressure + (here ? -.2 : 0);
    return { zone, score };
  });
  return rank.sort((a, b) => a.score - b.score).map(row => row.zone);
}

export function castPriority(actor, cast) {
  const style = squadStrategy(actor);
  const { decision, stage } = cast;
  const score = Number(decision.targetScore || 0);
  if (style === 'balanced') return score;
  const lock = Math.max(0, Number(decision.timing?.actionLockSec) || 0);
  const finish = decision.reason === 'killable';
  const defensive = decision.supportTarget || decision.movementMode === 'away_from_target';
  const chain = stage === 2 && !finish ? 22 : 0;
  const bonus = finish ? 65 : style === 'avoid' && defensive ? 45
    : style === 'ambush' ? Math.min(3, decision.clusterCount || 0) * 14
      : style === 'attack' && decision.movementMode === 'toward_target' ? 15 : 0;
  return score + chain + bonus - Math.min(lock, 3) * (style === 'avoid' ? 14 : 7);
}
