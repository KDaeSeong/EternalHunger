// Attribute each elimination to at most one recent withdrawal and one pursuit.
// The frame-based metric intentionally keeps counting individual move windows.
export function auditDisengagement(events, owner, traceTeam) {
  const traces = [];
  const lastExit = new Map(), pursuit = new Map(), lastFight = new Map();
  for (const team of new Set(owner.values())) Object.assign(team, {
    lostAfterExit: 0, lostAtExit: 0, lostAtOrigin: 0, returnMoves: 0, hitAfterExit: 0,
    pursuits: 0, caught: 0, pursuitDeaths: 0, pursuitKills: 0, pursuitHolds: 0,
    postBattleSupplies: 0, postBattleRest: 0, afterBattleUses: 0, afterBattleHeals: 0,
    allyShieldCasts: 0, allyInterceptCasts: 0,
  });
  for (const e of events) {
    const now = e.at.sec;
    const recent = (map, id) => {
      const row = map.get(id);
      return row && row.at <= now && now <= row.at + 20 ? row : null;
    };
    const team = owner.get(e.who);
    if (team && e.kind === 'skill_cast') {
      if (e.aiReason === 'ally_shield') team.allyShieldCasts++;
      if (e.aiReason === 'ally_intercept') team.allyInterceptCasts++;
    }
    if (team && e.kind === 'move') {
      const prev = recent(lastExit, e.who);
      if (prev && !prev.departed && prev.from === e.to) team.returnMoves++;
      // A later move cannot be a direct return from this destination.
      if (prev) prev.departed = true;
      if (e.reason === 'chase') {
        team.pursuits++;
        pursuit.set(e.who, { at: now });
      }
    }
    if (team && (e.kind === 'move' || e.kind === 'retreat') && e.retreatOutcome === 'moved') {
      lastExit.set(e.who, { at: now, from: e.from, to: e.to, reason: e.reason });
    }
    if (e.kind === 'chase') {
      const chaser = owner.get(e.chaserId);
      if (chaser && e.pursuitHold) chaser.pursuitHolds++;
      const attempt = pursuit.get(e.chaserId);
      if (chaser && attempt && attempt.at === now && (e.caught || e.outcome === 'escaped_after_chase')) {
        attempt.target = e.who;
        if (e.caught) chaser.caught++;
      }
    }
    if (e.kind === 'battle' && e.damage > 0 && owner.has(e.a) && owner.has(e.b) && owner.get(e.a) !== owner.get(e.b)) {
      for (const id of [e.a, e.b]) lastFight.set(id, { at: now });
      const exit = recent(lastExit, e.b);
      if (exit && !exit.hit && !(e.zoneId === exit.from && exit.at === now)) {
        exit.hit = true;
        owner.get(e.b).hitAfterExit++;
      }
    }
    if (team && e.kind === 'use' && !e.manual && e.source === 'consumable' && e.reason === 'after_battle') {
      team.afterBattleUses++;
      if (e.heal > 0) team.afterBattleHeals++;
    }
    if (team && recent(lastFight, e.who)) {
      if (e.kind === 'use' && e.heal > 0) team.postBattleSupplies++;
      if (e.kind === 'rest') team.postBattleRest++;
    }
    if (e.kind !== 'elimination') continue;
    const victim = owner.get(e.victimId);
    const exit = recent(lastExit, e.victimId);
    if (victim && exit) {
      victim.lostAfterExit++;
      if (e.zoneId === exit.to) victim.lostAtExit++;
      if (e.zoneId === exit.from) victim.lostAtOrigin++;
      if (victim.id === traceTeam) traces.push({
        who: e.victimId, killer: e.who, from: exit.from, to: exit.to,
        exited: exit.at, died: now, zone: e.zoneId, reason: exit.reason, cause: e.reason,
      });
    }
    if (victim && recent(pursuit, e.victimId)) victim.pursuitDeaths++;
    if (team && recent(pursuit, e.who)?.target === e.victimId) team.pursuitKills++;
    for (const map of [lastExit, pursuit, lastFight]) map.delete(e.victimId);
    for (const row of pursuit.values()) if (row.target === e.victimId) delete row.target;
  }
  return traces;
}
