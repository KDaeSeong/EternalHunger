import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
const { chooseObserverPace, orderObserverCues } = await import('../src/app/simulation/_components/observerPace.js');
const { describeObserverGoal } = await import('../src/app/simulation/_components/observerBrief.js');
const { observeContact } = await import('../src/app/simulation/_components/observerContact.js');
const { describeLastClash } = await import('../src/app/simulation/_components/observerClash.js');
const { createTeamObserverEventProjection } = await import('../src/app/simulation/_components/teamObserverEventProjection.js');
const { buildObserverRoster } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');

const actor = (id, teamId = 'a', zoneId = '숲') => ({
  _id: id, name: id, teamId, zoneId, hp: 100, maxHp: 100,
  _spatial: { zoneId, x: 5, y: 5 },
});
const lead = actor('A');
const ally = actor('B');
const other = actor('C', 'c');
const event = (kind, sec, data = {}) => ({ kind, at: { sec }, zoneId: '숲', who: 'A', ...data });
const project = (events, ids = ['A', 'B']) => orderObserverCues(createTeamObserverEventProjection(ids).project(events));
const pace = (events, matchSec = 5, options = {}) =>
  chooseObserverPace({ rows: project(events), matchSec, living: [lead], ...options }).speed;
const clash = event('battle', 4, { a: 'A', b: 'C',
  health: { version: 1, target: { id: 'C', before: { hp: 78 }, after: { hp: 33 } } } });
const kill = event('elimination', 5, { victimId: 'C', assistIds: ['B'] });
const loot = event('gain', 5, { itemId: 'CREDITS', from: 'C', source: 'pvp', qty: 34 });

const tests = [
  ['normal play, crafting, approach, combat, regrouping and idle', () => {
    assert.equal(pace([]), 8);
    assert.equal(pace([event('craft', 4)]), 4);
    assert.equal(pace([], 5, { contact: { visible: true } }), 2);
    assert.equal(pace([clash]), 2);
    assert.equal(pace([clash], 9), 4);
    assert.equal(pace([], 20), 16);
  }],
  ['turning points take priority and expire on the game clock', () => {
    for (const kind of ['death', 'revive', 'elimination', 'team_status', 'dimension_rift_defeat']) {
      assert.equal(pace([event(kind, 5), clash]), 1);
      assert.equal(pace([event(kind, 5)], 8), 8);
    }
    assert.equal(pace([], 15, { endgame: { stage: 'approach' } }), 2);
    assert.equal(pace([], 15, { endgame: { stage: 'final' } }), 1);
    assert.equal(pace([], 15, { endgame: { stage: 'closed' } }), 1);
  }],
  ['timeline ignores future, unrelated and malformed events', () => {
    const events = [kill, event('death', 3, { who: 'C' }), event('revive', null), event('craft', 3)];
    assert.equal(pace(events, 4), 4);
    assert.equal(pace(events, 5), 1);
    assert.equal(pace(events, 2), 8);
  }],
  ['shared objectives outrank individual ones and movement remains time-stamped', () => {
    const roster = buildObserverRoster([lead, ally], [], 'a');
    const move = event('move', 2, { from: '호텔', to: '숲', reason: 'flee:low_hp' });
    const input = { rows: project([move]), matchSec: 4, living: [lead, ally], roster,
      objectives: [{ members: ['B'], zone: '호텔', label: '보급' }, { members: ['A', 'B'], zone: '성당', label: '운석' }] };
    const goal = describeObserverGoal(input);
    assert.match(goal.title, /2명 공동.*운석.*성당/);
    assert.match(goal.reason, /00:02.*호텔 → 숲.*체력이 낮아 후퇴/);
    assert.doesNotMatch(describeObserverGoal({ ...input, matchSec: 1 }).reason, /호텔/);
    assert.doesNotMatch(describeObserverGoal({ ...input, matchSec: 21 }).reason, /호텔/);
    assert.equal(describeObserverGoal({ ...input, isGameOver: true }).title, '경기 종료');
  }],
  ['fallen members, revived teams and final elimination stay distinct', () => {
    const dead = [{ ...lead, hp: 0, deadAtPhaseIdx: 1 }];
    const state = { roster: buildObserverRoster([], dead, 'a'), living: [], dead, survivors: [],
      settings: { matchMode: 'squad' }, day: 1, phase: 'night', matchSec: 165, rows: [] };
    assert.match(describeObserverGoal(state).title, /부활 대기/);
    assert.match(describeObserverGoal({ ...state, day: 9 }).title, /최종 탈락/);
  }],
  ['power includes only local living combatants, regardless of identical display names', () => {
    const input = { living: [lead], day: 2, phase: 'morning', survivors: [lead, { ...other, name: 'A' },
      { ...ally, hp: 0 }, actor('D', 'a', '호텔'), { ...actor('E', 'e'), mapId: 'elsewhere' },
      { ...actor('F', 'f'), _combatSpaceId: 'dimension_rift:r' }] };
    const snapshot = structuredClone(input);
    const focus = observeContact(input);
    assert.equal(focus.visible, true);
    assert.equal(focus.allyCount, 1);
    assert.equal(focus.enemyCount, 1);
    assert.ok(focus.allyPower > 0 && focus.allyPower === focus.enemyPower);
    assert.equal(observeContact({ ...input, day: 1 }), null);
    assert.equal(observeContact({ ...input, survivors: [lead, ally] }), null);
    const risk = observeContact({ ...input, survivors: [...input.survivors, actor('G', 'c'), actor('H', 'c')] });
    assert.equal(risk.risk, '높음');
    assert.deepEqual(input, snapshot);
  }],
  ['no retrospective result during a live exchange or before its start', () => {
    const rows = project([kill, clash, event('death', 5, { who: 'C', by: 'A' })]);
    const describe = (matchSec, isGameOver) => describeLastClash({ rows, members: new Set(['A']), matchSec, isGameOver });
    assert.equal(describe(2), null);
    assert.equal(describe(10), null);
    assert.equal(describe(11).score, '1처치 · 0사망');
    assert.equal(describe(11).outcome, '처치 우세');
    assert.equal(describe(5, true).score, '1처치 · 0사망');
    assert.equal(describe(54), null);
  }],
  ['only verified transfers to the selected team count, and HP loss is signed by team', () => {
    const rows = project([clash, kill, loot, { ...loot, itemId: 'item', qty: 2 }, { ...loot, from: 'other' },
      { ...loot, who: 'B' }, { ...loot, source: 'hunt' }, { ...loot, at: { sec: 7 } },
      event('elimination', 4, { who: 'C', victimId: 'A', zoneId: '호텔' })]);
    const recap = describeLastClash({ rows, members: new Set(['A', 'B']), matchSec: 12 });
    assert.equal(recap.gains, '전리품 +34 Cr · 아이템 2개');
    assert.equal(recap.score, '1처치 · 0사망');
    assert.match(recap.evidence.join(' '), /아군 협공.*적군 45/);
    const reversed = describeLastClash({ rows, members: new Set(['C']), matchSec: 12 });
    assert.equal(reversed.score, '0처치 · 1사망');
    assert.match(reversed.evidence.join(' '), /적군 협공.*아군 45/);
    assert.equal(reversed.gains, '전리품 기록 없음');
  }],
  ['rift defeat is not credited as a kill and a later fight resets the old result', () => {
    const rows = project([kill, loot, event('dimension_rift_defeat', 16, { by: 'A', who: 'C' })]);
    const recap = describeLastClash({ rows, members: new Set(['A']), matchSec: 22 });
    assert.equal(recap.score, '0처치 · 0사망');
    assert.equal(recap.gains, '전리품 기록 없음');
    assert.match(recap.evidence.join(' '), /전투 불능.*적군 1명/);
  }],
];
for (const [name, check] of tests) {
  check();
  console.log('PASS ' + name);
}
console.log('OBSERVER_DIRECTOR ' + tests.length + '/' + tests.length);
