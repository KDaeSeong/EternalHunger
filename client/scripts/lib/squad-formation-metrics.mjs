import assert from 'node:assert/strict';

// Observe only published state and committed events. Never inject a reason into a match.
export function createFormationAudit(owner, kits, { isInBasicAttackRange, isInSpatialSkillRange, settings }) {
  const attacks = new Map(), moves = new Map(), casts = new Map(), unavailable = new Map();
  const teams = new Set(owner.values());
  const counts = [
    'lostFocus', 'focusUnavailable', 'focusSecondary', 'focusCommitted', 'focusFinish',
    'focusUnseen', 'focusReachable', 'focusUnknown', 'focusReused', 'focusReusedFinish',
    'splitSafety', 'splitTeam', 'splitGrowth', 'splitGoal', 'splitOther', 'splitEarly',
    'healDeath', 'healVictim', 'healControl', 'healExit', 'healOther', 'healZero',
    'lineFront', 'lineRear', 'lineSupport',
  ];
  for (const t of teams) for (const k of counts) t[k] = 0;
  let cursor = 0, previous;
  function observe(e, index) {
    const team = owner.get(e.who);
    if (team && e.kind === 'move' && e.from !== e.to) {
      if (!moves.has(team)) moves.set(team, e);
      unavailable.set(e.who, index);
    }
    if (e.kind === 'elimination') unavailable.set(e.victimId, index);
    if (team && e.kind === 'skill_cast') casts.set(e.castId, { index, slot: e.slot });
    if (team && team === owner.get(e.targetId) && e.who !== e.targetId && kits.get(e.who)?.[e.slot]?.type === 'heal_skill') {
      if (e.kind === 'skill_cancel') {
        if (e.reason === 'dead') team.healDeath++;
        else if (e.reason === 'target_dead') team.healVictim++;
        else if (e.reason === 'status') team.healControl++;
        else if (['moved', 'target_moved', 'combat_space', 'out_of_sight'].includes(e.reason)) team.healExit++;
        else if (e.reason !== 'out_of_range') team.healOther++;
      }
      if (e.kind === 'skill' && !e.heal) team.healZero++;
    }
    if (e.kind !== 'battle') return;
    const a = owner.get(e.a), b = owner.get(e.b);
    if (!a || !b || a === b) return;
    const key = JSON.stringify([a.id, b.id, e.zoneId]);
    const last = attacks.get(key);
    attacks.set(key, { event: e, index });
    if (!last || e.at.sec - last.event.at.sec > 4 || last.event.a === e.a) return;
    const old = last.event.b;
    if (old === e.b) {
      if (!secondary(e) && !secondary(last.event)) {
        a.focusReused++;
        if (e.lethal) a.focusReusedFinish++;
      }
      return;
    }
    // Mutually exclusive, in this order. A hit on a different target can be correct.
    a.lostFocus++;
    if (secondary(e) || secondary(last.event)) { a.focusSecondary++; return; }
    if (last.event.lethal || unavailable.get(old) > last.index) { a.focusUnavailable++; return; }
    const cast = casts.get(e.castId);
    if (cast && cast.index < last.index) { a.focusCommitted++; return; }
    if (e.lethal) { a.focusFinish++; return; }
    // A prior frame can indicate a plausible alternative, not that it was legal at impact.
    const actor = previous?.survivors.find(row => row._id === e.a);
    const target = previous?.survivors.find(row => row._id === old);
    const def = cast && kits.get(e.a)?.[cast.slot];
    if (!actor || !target || !actor._spatial || !target._spatial || actor.zoneId !== e.zoneId
      || target.zoneId !== e.zoneId || !(actor.hp > 0 && target.hp > 0) || (e.subkind && !def)
      || previous.matchSec < last.event.at.sec || previous.matchSec > e.at.sec) {
      a.focusUnknown++;
      return;
    }
    const inRange = def ? isInSpatialSkillRange(actor, target, def, settings, previous.survivors)
      : isInBasicAttackRange(actor, target, previous.survivors);
    if (inRange) a.focusReachable++;
    else a.focusUnseen++;
  }
  function secondary(e) { return ['character_skill_splash', 'equipment_effect'].includes(e.subkind); }
  function consume(events) {
    for (; cursor < events.length; cursor++) observe(events[cursor], cursor);
  }
  function frame(next, events) {
    moves.clear();
    consume(events);
    for (const member of previous?.survivors || []) {
      const motion = member._spatialMotion;
      if (motion?.reason !== 'battle_line') continue;
      const row = next.survivors.find(r => r._id === member._id);
      if (!row?._spatial || !member._spatial || row.zoneId !== member.zoneId || next.matchSec <= previous.matchSec
        || (row._spatial.x === member._spatial.x && row._spatial.y === member._spatial.y)) continue;
      const distance = p => Math.hypot(p.x - motion.x, p.y - motion.y);
      if (!(distance(row._spatial) < distance(member._spatial))) continue;
      const t = owner.get(row._id);
      if (motion.squadReason === 'front_cover') t.lineFront++;
      if (motion.squadReason === 'rear_spacing') t.lineRear++;
      if (motion.squadReason === 'support_spacing') t.lineSupport++;
    }
    previous = next;
  }
  function split(t) {
    const e = moves.get(t);
    if (previous.day === 1) t.splitEarly++;
    const why = e?.reason || '';
    if (e?.retreatOutcome === 'moved' || /^(escape|flee|recover|critical_flee|tac_blink_escape|endgame_rotate)/.test(why)) t.splitSafety++;
    else if (why.startsWith('team_')) t.splitTeam++;
    else if (why.startsWith('growth_')) t.splitGrowth++;
    else if (why === 'goal' || e?.objectiveType) t.splitGoal++;
    else t.splitOther++;
  }
  function verify() {
    for (const t of teams) {
      assert.equal(t.lostFocus, t.joint - t.sameTarget);
      assert.equal(t.lostFocus, t.focusSecondary + t.focusUnavailable + t.focusCommitted + t.focusFinish
        + t.focusReachable + t.focusUnseen + t.focusUnknown);
      assert.equal(t.split20, t.splitSafety + t.splitTeam + t.splitGrowth + t.splitGoal + t.splitOther);
      assert.equal(t.healStops, t.healDeath + t.healVictim + t.healControl + t.healRangeStops + t.healExit + t.healOther);
    }
  }
  return { frame, split, finish: consume, verify };
}
