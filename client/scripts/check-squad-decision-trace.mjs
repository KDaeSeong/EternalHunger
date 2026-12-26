import assert from 'node:assert/strict';
import { createReunionTrace, summarizeCastDecisions } from './lib/squad-decision-trace.mjs';

const member = (_id, zoneId, teamId = 'one', ready = 0) => ({ _id, teamId, zoneId, hp: 100, _growthReadyAtSec: ready });
const initial = [member('a', 'A'), member('b', 'B')];
const event = (sec, kind, who, fields = {}) => ({ at: { sec }, kind, who, ...fields });
function testSplit(mode) {
  const events = [], trace = createReunionTrace(initial);
  const observe = (matchSec, survivors) => trace.observe({ matchSec, survivors }, { events });
  observe(0, initial);
  observe(5, [member('a', 'A'), member('b', 'A', 'one', 12)]);
  if (mode === 'held') observe(25, [member('a', 'A'), member('b', 'A')]);
  else if (mode === 'roster_change') observe(6, [member('a', 'A')]);
  else if (mode !== 'end') {
    const reason = mode === 'personal_memory' ? 'goal:ttl' : 'growth_farm';
    events.push(event(6, 'move', 'a', { from: 'A', to: 'C', reason,
      ...(mode === 'planned_supply' && { openingSupply: { split: true } }),
      ...(mode === 'target_replanned' && { replan: { previousZoneId: 'B' } }) }));
    observe(6, [member('a', 'C'), member('b', 'A')]);
    events.push(event(7, 'field_resource', 'a'), event(8, 'craft', 'a'));
    if (mode === 'safety') events.push(event(8, 'move', 'a', { from: 'C', to: 'D', reason: 'flee:low_hp' }));
    if (mode === 'staggered') {
      events.push(event(12, 'move', 'b', { from: 'A', to: 'C', reason: 'team_regroup' }));
      observe(12, [member('a', 'C'), member('b', 'C')]);
    } else observe(25, [member('a', 'C'), member('b', 'A')]);
  }
  const before = JSON.stringify(events);
  const result = trace.finish();
  assert.equal(JSON.stringify(events), before);
  assert.deepEqual(trace.finish(), result);
  assert.equal(result.joined, result.held + result.censored + result.split);
  if (mode === 'held') assert.equal(result.held, 1);
  else if (['end', 'roster_change'].includes(mode)) assert.equal(result.censored, 1);
  else {
    assert.equal(result.reasons[mode], 1);
    assert.equal(result.subsequentActions, 1);
    assert.equal(result.examples[0].actions[2].kind, 'craft');
    if (mode === 'staggered') {
      assert.equal(result.outcomes.rejoined, 1);
      assert.equal(result.censored, 1);
    }
  }
}
for (const mode of ['held', 'end', 'roster_change', 'planned_supply', 'safety', 'staggered',
  'individual_growth', 'target_replanned', 'personal_memory']) testSplit(mode);

const roster = [...initial, member('c', 'A', 'two'), member('d', 'A', 'two')];
roster[0].characterSkills = { w: { type: 'heal_skill' } };
const hit = event(10, 'battle', 'a', { zoneId: 'A', a: 'a', b: 'c', damage: 8 });
const choice = (targetId, targetOptions) => event(11, 'skill_cast', 'b', { zoneId: 'A', targetId, targetOptions });
const prior = { who: 'c', hp: 20, shield: 5, priorDamage: 15, splash: 0 };
const next = { who: 'd', hp: 40, killable: false, splash: 0 };
for (const [expected, options] of [
  ['outside_pool', [next]], ['blocked', [next, { ...prior, blocked: true }]],
  ['other_finish', [{ ...next, killable: true }, prior]], ['prior_lethal', [next, { ...prior, priorDamage: 25 }]],
  ['alternative', [next, prior]], ['splash', [{ ...next, splash: 1 }, prior]],
]) assert.equal(summarizeCastDecisions(roster, [hit, choice('d', options)], 30).focus.outcomes[expected], 1);
assert.deepEqual(summarizeCastDecisions(roster, [hit, choice('c', [prior]), choice('d')], 30).focus,
  { compared: 1, outcomes: { same: 1 }, unrecorded: 1 });
assert.equal(summarizeCastDecisions(roster, [hit, event(11, 'death', 'c'), choice('d', [prior])], 30).focus.compared, 0);
const start = sec => event(sec, 'skill_cast', 'a', { targetId: 'b', slot: 'w', castId: 'a:' + sec });
const resolveHeal = sec => event(sec + 1, 'skill', 'a', { castId: 'a:' + sec, heal: 12, overheal: 3 });
const events = [start(10), resolveHeal(10), start(14), resolveHeal(14),
  event(16, 'elimination', 'd', { victimId: 'b' }), event(16, 'death', 'b'), event(18, 'revive', 'b'),
  start(20), resolveHeal(20), start(44), event(45, 'skill_cancel', 'a', { castId: 'a:44', reason: 'status' }),
  start(48), resolveHeal(48), start(50)];
assert.deepEqual(summarizeCastDecisions(roster, events, 50).heal, {
  started: 6, resolved: 4, effective: 4, restored: 48, overheal: 12, cancelled: { status: 1 }, pending: 1,
  lifeLostWithin20: 1, survived20: 1, censored: 1, duplicateWindows: 1,
});
console.log('PASS 재합류 뒤 연속 행동 9종, 시전 순간 표적 선택 8종, 동료 치유 중복·사망·복귀·관측 종료');
