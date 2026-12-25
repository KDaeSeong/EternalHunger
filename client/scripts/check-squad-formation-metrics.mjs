import assert from 'node:assert/strict';
import { createFormationAudit } from './lib/squad-formation-metrics.mjs';

const t = { id: 'team:1', joint: 8, sameTarget: 1, split20: 5, healStops: 6, healRangeStops: 1 };
const u = { id: 'team:2', joint: 0, sameTarget: 0, split20: 0, healStops: 0, healRangeStops: 0 };
const owner = new Map([['a', t], ['b', t], ['x', u], ['y', u]]);
const audit = createFormationAudit(owner, new Map([['a', { w: { type: 'heal_skill' } }]]), {
  isInBasicAttackRange: a => a.inRange, isInSpatialSkillRange: () => false,
});
const events = [];
let sec = 0;
function frame(inRange = true) {
  const survivors = [...owner.keys()].map(_id => ({ _id, hp: 100, zoneId: 'z', _spatial: { x: sec, y: 1 }, inRange }));
  audit.frame({ day: 1, matchSec: sec, survivors }, events);
}
function hit(a, b, extra = {}) {
  events.push({ kind: 'battle', at: { sec }, a, b, zoneId: 'z', ...extra });
}
function pair(old, current, inRange = true) {
  sec += 6;
  hit('a', 'x', old);
  frame(inRange);
  sec += 1;
  hit('b', 'y', current);
  frame();
}
pair({ lethal: true });
pair({ subkind: 'character_skill_splash' });
pair({}, { lethal: true });
events.push({ who: 'b', castId: 'cast1', slot: 'q', kind: 'skill_cast', at: { sec } });
pair({}, { castId: 'cast1' });
pair({}, { subkind: 'character_skill_direct' });
pair({}, {}, false);
pair({}, {});
sec += 6;
hit('a', 'x');
hit('b', 'x', { lethal: true });
for (const reason of ['dead', 'target_dead', 'out_of_range', 'target_moved', 'status', 'untargetable']) {
  events.push({ kind: 'skill_cancel', who: 'a', targetId: 'b', slot: 'w', reason, at: { sec } });
}
for (const reason of ['growth_farm', 'escape', 'team_rotate', 'goal', 'wander']) {
  events.push({ kind: 'move', who: 'b', from: 'z', to: 'w', reason, at: { sec } });
  frame();
  audit.split(t);
}
audit.finish(events);
audit.verify();
for (const name of ['focusSecondary', 'focusUnavailable', 'focusCommitted', 'focusFinish',
  'focusReachable', 'focusUnseen', 'focusUnknown', 'focusReused', 'focusReusedFinish',
  'splitSafety', 'splitTeam', 'splitGrowth', 'splitGoal', 'splitOther',
  'healDeath', 'healVictim', 'healControl', 'healExit', 'healOther']) assert.equal(t[name], 1, name);
assert.equal(t.splitEarly, 5);
const motion = { reason: 'battle_line', squadReason: 'rear_spacing', x: 5, y: 1 };
for (const x of [4, 4.5, 4.5, 4, 5, 6]) {
  audit.frame({ matchSec: ++sec, survivors: [{ _id: 'a', zoneId: 'z', _spatial: { x, y: 1 },
    _spatialMotion: motion }] }, events);
}
assert.equal(t.lineRear, 2);
console.log('PASS switched targets, cast order, secondary hits, reunion exits and cancelled ally heals');
