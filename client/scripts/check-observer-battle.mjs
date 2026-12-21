import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

const { battleTimeline, presentBattle, liveBattle, followObserverTeam, summarizeExchange } = await import('../src/app/simulation/_components/observerBattle.js');
const { buildObserverReview, reviewAround } = await import('../src/app/simulation/_components/observerReview.js');
const { buildObserverRoster } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');
const { assignStrategies, retreatThreshold, materialRouteCost, orderContestZones, castPriority } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { objectiveContestPressure } = await import('../src/app/simulation/_lib/aiMoveTargetScoringRuntime.js');
const { chooseAiMoveTargets } = await import('../src/app/simulation/_lib/aiMoveTargetRuntime.js');
const actor = (id, team, hp = 100) => Object.freeze({ _id: id, name: id, teamId: 'team:' + team, teamName: team + '팀', zoneId: 'pond', hp, maxHp: 100 });
const living = [actor('A', 1), actor('B', 2), actor('C', 3), actor('D', 3)];
const roster = buildObserverRoster(living, [], 'team:1');
const event = (sec, kind, payload = {}) => Object.freeze({ kind, zoneId: 'pond', at: { sec }, ...payload });
const journal = Object.freeze([
  event(0, 'spawn_state'),
  event(2, 'damage', { who: 'A', targetId: 'B', hpDamage: 13, absorbed: 7, critical: true, type: 'basic', reach: 5 }),
  event(2, 'battle', { a: 'A', b: 'B', damage: 13 }),
  event(2, 'skill', { who: 'A', target: 'B', skill: '파도', splashCount: 1 }),
  event(2, 'damage', { who: 'A', targetId: 'wild', hpDamage: 1200 }),
  event(3, 'effect', { who: 'B', sourceActorId: 'A', outcome: 'applied', effect: '기절' }),
  event(3, 'damage', { who: 'C', targetId: 'B', hpDamage: 17 }),
  event(4, 'chase', { who: 'A', chaserId: 'B', escaped: true, fleeHpRatio: .12 }),
  event(5, 'elimination', { who: 'C', victimId: 'B', assistIds: ['D'] }),
  event(5, 'team_status', { status: 'eliminated', teamId: 'team:2', teamName: '2팀' }),
  event(7, 'craft', { who: 'C', tier: 4 }),
  event(9, 'elimination', { who: 'C', victimId: 'A' }),
  event(9, 'team_status', { status: 'revival_pending', teamId: 'team:1' }),
  event(11, 'revive', { who: 'A', hp: 50 }),
  event(12, 'heal', { who: 'A', heal: 10 }),
  event(25, 'elimination', { who: 'C', victimId: 'A' }),
  event(25, 'match_end', { winnerTeamId: 'team:3', atSec: 25 }),
]);
const rows = battleTimeline(journal);
const cues = rows.map(row => presentBattle(row, roster.actors, String)).filter(Boolean);
assert.ok(cues.some(cue => cue.ranged && cue.critical && cue.text.includes('흡수 7')));
assert.ok(cues.some(cue => cue.area && cue.short === '파도'));
assert.ok(cues.some(cue => cue.kind === 'effect' && cue.source.id === 'A' && cue.target.id === 'B'));
assert.ok(cues.some(cue => cue.text === '빈사 탈출'));
assert.deepEqual(cues.filter(cue => cue.kind === 'elimination').map(cue => cue.short), ['첫 처치', '2연속 처치', '처치']);
assert.ok(cues.some(cue => cue.text.includes('부활 · HP 50')));
assert.equal(liveBattle(rows, roster, 1).groups.length, 0);
assert.equal(liveBattle(rows, roster, 3).groups[0].teams.length, 3);
assert.equal(liveBattle(rows, roster, 4).flash.text, '빈사 탈출');
assert.equal(liveBattle(rows, roster, 32).groups.length, 0);
const dead = [actor('A', 1, 0), actor('B', 2, 0)];
const survivors = living.slice(2);
assert.equal(followObserverTeam(buildObserverRoster(survivors, dead, 'team:2'), rows, 6).team.id, 'team:3');
assert.equal(followObserverTeam(buildObserverRoster(survivors, dead, 'team:1'), rows, 9).team.id, 'team:1');
assert.match(summarizeExchange(rows, { lastSec: 3, zoneId: 'pond' }, roster.actors, new Set(['A'])), /1 대 1.*치명타 1회.*흡수 7.*파도/);
const review = buildObserverReview({ events: journal, survivors, dead });
assert.equal(review.teams[0].name, '3팀');
assert.equal(review.teams[0].assists, 1);
assert.equal(review.teams[0].curve.at(-1), 1);
assert.equal(review.teams.find(t => t.id === 'team:1').damage, 13);
assert.equal(review.teams.find(t => t.id === 'team:2').absorbed, 7);
for (const text of ['최종 두 팀', '세 번째 팀 교전 합류', '3팀 우승']) assert.ok(review.moments.some(cue => cue.text === text));
assert.ok(reviewAround(review, review.moments[0]).every(cue => cue.sec <= review.moments[0].sec));
const [offense, safety] = assignStrategies(living, { 1: 'attack', 2: 'avoid' });
assert.equal(assignStrategies(living, { 1: 'invalid' })[0], living[0]);
assert.ok(retreatThreshold(safety, .4) > retreatThreshold(offense, .4));
const assessment = zone => ({ enemyPower: zone === 'pond' ? 50 : 0, allyPower: 100 });
assert.deepEqual(orderContestZones(offense, ['farm', 'pond'], assessment), ['pond', 'farm']);
assert.deepEqual(orderContestZones(safety, ['pond', 'farm'], assessment), ['farm', 'pond']);
const route = { distance: 1, need: 1 };
assert.ok(materialRouteCost({ squadStrategy: 'growth' }, { distance: 2, need: 3 }, 0) < materialRouteCost({ squadStrategy: 'growth' }, route, 0));
assert.ok(materialRouteCost(safety, route, 1) > materialRouteCost(safety, { ...route, distance: 2 }, 0));
const base = { decision: { targetScore: 8, timing: { actionLockSec: .5 } }, stage: 1 };
assert.equal(castPriority(living[0], base), 8);
assert.ok(castPriority(offense, { ...base, stage: 2 }) > castPriority(offense, base));
const testMove = (actor, blocked = []) => chooseAiMoveTargets({ actor, day: 4, phase: 'night', mapObj: { zones: [] }, kiosks: [],
  forbiddenIds: new Set(blocked), spawnState: { bosses: { alpha: { alive: true, zoneId: 'port' } },
    coreNodes: [{ zoneId: 'pond', kind: 'meteor' }, { zoneId: 'tree', kind: 'life_tree' }] } });
assert.equal(testMove(offense).objectiveSubkind, 'alpha');
assert.notEqual(testMove(offense, ['port']).objectiveSubkind, 'alpha');
assert.deepEqual(testMove({ ...offense, squadStrategy: 'ambush' }).targets, ['pond']);
assert.ok(objectiveContestPressure(offense, 'boss', 'alpha') > objectiveContestPressure(safety, 'boss', 'alpha'));
console.log('PASS battle feed, camera, review, squad strategies, routes, objectives and cast ordering');
