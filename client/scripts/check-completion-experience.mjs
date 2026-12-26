import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
const { buildObserverRoster } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');
const { watchedOutcome } = await import('../src/app/simulation/_components/watchedOutcome.js');
const { describeObserverGoal } = await import('../src/app/simulation/_components/observerBrief.js');
const { chooseObserverPace, stabilizeObserverPace } = await import('../src/app/simulation/_components/observerPace.js');
const { battleTimeline, otherTeamMoments, summarizeExchange, liveBattle } = await import('../src/app/simulation/_components/observerBattle.js');
const { buildObserverReview, reviewAround } = await import('../src/app/simulation/_components/observerReview.js');

const actor = (_id, teamId, hp = 100) => ({ _id, name: _id, teamId, teamName: teamId, hp, maxHp: 100, zoneId: 'pond' });
const event = (sec, kind, payload = {}) => ({ at: { sec }, kind, zoneId: 'pond', ...payload });
const one = 'team:1', two = 'team:2', three = 'team:3';
const survivors = [actor('A', one), actor('B', one), actor('C', two), actor('D', three)];
const roster = buildObserverRoster(survivors, [], one);
const at = (sec, teamId, status = 'eliminated') => event(sec, 'team_status', { status, teamId, teamName: teamId });
const events = [
  event(0, 'spawn_state'),
  event(3, 'team_engagement', { teams: [['B', 'A'], ['C', 'D']] }),
  event(4, 'damage', { who: 'A', targetId: 'C', hpDamage: 50, hpBefore: 12, absorbed: 6 }),
  event(4, 'damage', { who: 'A', targetId: 'animal', hpDamage: 1000 }),
  event(4, 'damage', { who: 'C', targetId: 'A', hpDamage: 4 }),
  event(5, 'objective', { who: 'C', objective: 'boss', success: true }),
  event(5, 'objective', { who: 'C', objective: 'boss', success: true }),
  event(5, 'objective', { who: 'A', objective: 'natural_core', success: true }),
  event(5, 'objective', { who: 'D', objective: 'legendary_crate', success: false }),
  at(6, two, 'revival_pending'), at(9, three),
  event(12, 'elimination', { who: 'A', victimId: 'C', assistIds: ['B', 'B'] }),
  at(12, two), event(12, 'match_end', { winnerTeamId: one })
];
const rows = battleTimeline(events);
assert.equal(liveBattle(rows, roster, 2).groups.length, 0);
assert.equal(liveBattle(rows, roster, 5).lines.some(cue => cue.kind === 'elimination'), false);
assert.match(summarizeExchange(rows, { zoneId: 'pond', lastSec: 5 }, roster.actors, new Set(['A','B'])),
  /교전 관여 1 대 1 · 준 피해 12 · 받은 피해 4 · 보호막 흡수 6/);
assert.equal(summarizeExchange(rows, { zoneId: 'pond', lastSec: 3 }, roster.actors, new Set(['A','B'])), null);
const news = otherTeamMoments(rows, roster, 6);
assert.deepEqual(news.map(cue => cue.text), ['보스 처치']);
assert.equal(otherTeamMoments(rows, roster, 50).length, 0);
const review = buildObserverReview({ events, survivors, dead: [] });
assert.equal(review.moments.filter(cue => cue.kind === 'finalists')[0].sec, 9);
assert.equal(reviewAround(review, news[0]).some(cue => cue.index >= news[0].index), false);
for (const team of review.teams) {
  for (const key of ['kills', 'assists', 'damage', 'absorbed', 'objectives', 'crafts']) {
    assert.equal(team[key], review.members.reduce((sum, p) => sum + (p.teamId === team.id ? p[key] : 0), 0));
  }
}
assert.deepEqual(review.members.map(p => [p.name, p.damage, p.kills, p.assists, p.absorbed]),
  [['A',12,1,0,0],['B',0,0,1,0],['C',4,0,0,6],['D',0,0,0,0]]);
console.log('PASS team and individual totals, overkill, shield, hunt isolation, pending aid, no future cues, context');

const rallyWindow = { targetZoneId: 'school', issuedAtSec: 4, expectedAtSec: 9, deadlineSec: 12, arrivals: [{ who: 'A' }] };
const goalAt = (matchSec, props = {}) => describeObserverGoal({ roster, matchSec, rows: [],
  living: [{ ...survivors[0], _teamRegroup: { rallyWindow } }], ...props });
assert.match(goalAt(4).reason, /합류 예상.*school/);
for (const goal of [goalAt(3), goalAt(9), goalAt(7, { forbiddenIds: ['school'] }), goalAt(7, { contact: { imminent: true } }),
  goalAt(6, { endgame: { stage: 'final', finalZoneId: 'pond' } })]) assert.doesNotMatch(goal.reason, /합류 예상/);
const pace = (proximity, props = {}) => chooseObserverPace({ finalProximity: proximity, matchSec: 35, living: survivors, rows: [], ...props });
assert.equal(pace('nearby').standoff, true);
const start = stabilizeObserverPace(null, 2, 20, one, 'AB');
const quiet = stabilizeObserverPace(start, 2, 28, one, 'AB');
assert.equal(stabilizeObserverPace(start, 2, 27.9, one, 'AB').speed, 2);
assert.equal(quiet.speed, 8);
assert.equal(stabilizeObserverPace(quiet, 2, 28, one, 'AB').speed, 8);
for (const next of [stabilizeObserverPace(quiet, 2, 29, one, 'AC'), stabilizeObserverPace(quiet, 2, 29, two, 'AB'),
  stabilizeObserverPace(quiet, 2, 17, one, 'AB')]) assert.equal(next.speed, 2);
for (const fastCut of [pace('visible'), pace('nearby', { endgame: { stage: 'closed' } }),
  pace('nearby', { rows: [{ sec: 34, event: at(34, two) }] })]) {
  assert.equal(stabilizeObserverPace(quiet, fastCut.speed, 35, one).speed, 1);
}
assert.equal(pace('nearby', { contact: { imminent: true } }).reason, '교전 임박');
assert.equal(stabilizeObserverPace(quiet, null, 35, one), null);
console.log('PASS active rendezvous only, long quiet standoff, pause, switch, sighting, elimination and manual override');

const dead = [actor('C', two, 0), actor('D', three, 0)];
const result = (id, journal = events) => watchedOutcome({ events: journal, observedTeamId: id, survivors: survivors.slice(0, 2), dead });
assert.match(result(one).title, /우승/);
assert.match(result(two).title, /2위/);
assert.match(result(three).title, /3위/);
assert.equal(result(one, events.slice(0, -1)), null);
assert.match(result(two, events.filter(e => e.teamId !== three)).title, /최종 탈락/);
assert.match(result(two, events.map(e => e.teamId === three ? at(12, three) : e)).title, /공동 2위/);
assert.match(result(two).detail, /A → C/);
const solo = watchedOutcome({ events: [event(1, 'death', { who: 'X' }), event(3, 'revive', { who: 'X' }),
  event(4, 'death', { who: 'Z' }), event(6, 'death', { who: 'X' }), event(8, 'match_end', { winnerId: 'Y' })],
  survivors: [actor('Y')], dead: [actor('X', '', 0), actor('Z', '', 0)], observedTeamId: 'solo:X' });
assert.match(solo.title, /X · 2위/);
const spent = watchedOutcome({ survivors: [{ ...survivors[0], goalLoadouts: { hero: { headKey: 'missing-key' } }, simCredits: 9 },
  survivors[1]], dead, events: [
  event(1, 'craft', { who: 'A', qty: 1, receiptVersion: 1, receivedQty: 1, paidCost: 7 }),
  event(2, 'craft', { who: 'A', qty: 1, receiptVersion: 1, receivedQty: 0, paidCost: 11 }),
  event(3, 'procurement', { who: 'B', outcome: 'completed', paidCost: 16, gainedCredits: 4 }),
  event(3, 'procurement', { who: 'A', outcome: 'cancelled', paidCost: 29 }),
  event(4, 'revive', { who: 'A', paid: true, payments: [{ who: 'A', amount: 2 }, { who: 'B', amount: 3 }] }),
  event(5, 'revive', { who: 'C', paid: true, payments: [{ who: 'D', amount: 25 }] }),
  events.at(-1)
] });
assert.match(spent.equipment[0].rows.find(r => r.slot === 'head').text, /목록에서 찾을 수 없음/);
const { crafts, orders, sales, revives, remaining } = spent.credits;
assert.deepEqual([crafts, orders, sales, revives, remaining], [7,16,4,5,9]);
console.log('PASS squad and solo ranking, ties, incomplete journal, revival, loadout issues and actual team payments');
