import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';

const lib = '../src/app/simulation/_lib/';
const { findNextCombatAction } = await import(lib + 'combatTimingRuntime.js');
const { advanceSpatialMovement, spatialDistance } = await import(lib + 'combatSpatialRuntime.js');
const { buildGuestDefaultSkills } = await import(lib + 'guestDefaultSkills.js');
const { findCharacterSkillChoice, startCharacterCast } = await import(lib + 'characterCastRuntime.js');
const settings = { skills: { characterSkills: true } };
const unit = (id, teamId, x, reach, extra = {}) => actor(id, {
  teamId, _spatial: { zoneId: 'zone', x, y: 8 }, hp: 100, maxHp: 100,
  stats: { maxHp: 100, attackPower: 2, defense: 0, attackSpeed: 1, attackRange: reach, sightRange: 13, moveSpeed: 4 },
  _actionReadyAtSec: 200, ...extra,
});
const fixture = (x = .5, enemyX = 15) => {
  const medic = unit('medic', 'blue', 7, 4, { erRole: 'support', _actionReadyAtSec: 0,
    _combatIntent: { zoneId: 'zone', enemyTeamId: 'red', targetId: 'enemy' },
    characterSkills: { w: buildGuestDefaultSkills('support').w } });
  return [medic, unit('enemy', 'red', enemyX, 1.5), unit('ally', 'blue', x, 2, { hp: 60 })];
};
const schedule = (rows, sec = 100, rules = settings) => withSimulationRandom(() => {
  throw Error('지원 이동 판단은 난수를 소비하지 않는다.');
}, () => findNextCombatAction(new Map(rows.map(a => [a._id, a])), sec, [], rules));
const play = (rows, duration = .9) => runCombatScenario(rows, { settings, duration, seed: 'squad-support-range' });
const evidence = result => result.events.filter(e => ['skill_cast', 'skill', 'skill_cancel'].includes(e.kind))
  .map(e => [e.kind, e.who, e.targetId, e.at.sec, e.heal ?? e.reason ?? '']);

// 평타가 닿지 않는 동안 두 걸음으로 부상자에게 접근한다. 치유와 비용은 실제 시전 시점에만 반영한다.
const walk = await play(fixture());
const chaseRows = () => {
  const rows = fixture(11.5, 17);
  rows[2]._actionReadyAtSec = 0;
  return rows;
};
const chase = await play(chaseRows());
const waiting = fixture(1.5, 10);
Object.assign(waiting[0], { _basicAttackReadyAtSec: 101, _lastBasicAttackAtSec: 99 });
const late = await play(waiting, 1.1);
const pair = () => {
  const rows = fixture(3, 10);
  rows[0].characterSkills.w = skill({ type: 'heal_skill', name: '지원', heal: [50], range: 5,
    supportTargetScope: 'ally', castDelaySec: .25 });
  rows.push({ ...structuredClone(rows[0]), _id: 'second' });
  return rows;
};
const duplicate = await play(pair(), .6);
console.log(JSON.stringify({ walk: evidence(walk), chase: evidence(chase), late: evidence(late), duplicate: evidence(duplicate) }));
assert.deepEqual(evidence(walk), [['skill_cast', 'medic', 'ally', 100.5, ''], ['skill', 'medic', 'ally', 100.75, 14]]);
assert.equal(walk.survivorMap.get('ally').hp, 74);
assert.equal(walk.survivorMap.get('medic').skillState.w.cooldownUntil, 114.5);
assert.deepEqual(evidence(chase), [['skill_cast', 'medic', 'ally', 100, ''], ['skill', 'medic', 'ally', 100.25, 14]]);
assert.ok(chase.survivorMap.get('ally')._spatial.x > 12, '발동 직후 추격 재개');
assert.equal(evidence(late)[1][4], 14);
assert.deepEqual(late.times('medic'), [101]);
assert.equal(evidence(duplicate).length, 2);
assert.equal(evidence(duplicate)[1][4], 40);
assert.deepEqual(walk.events, (await play(fixture())).events);
assert.deepEqual(chase.randomState, (await play(chaseRows())).randomState);
const guest = fixture();
guest[0].characterSkills = buildGuestDefaultSkills('support');
assert.deepEqual(evidence(await play(guest)), evidence(walk));

// 위험에서 빠져나가거나 강제로 밀려나는 아군은 붙잡지 않는다. 이 경우 실제 취소를 보존한다.
for (const forced of [false, true]) {
  const exposed = chaseRows();
  exposed.push(unit('flank', 'green', 10.5, forced ? .5 : 1.5));
  if (forced) exposed[2].activeEffects = [effect('공포', .5, { sourceActorId: 'flank' })];
  const result = await play(exposed, .3);
  assert.ok(result.survivorMap.get('ally')._spatial.x > 12);
  assert.equal(evidence(result)[1][4], 'out_of_range');
}

const rows = fixture();
assert.equal(schedule(rows).atSec, 100.25);
assert.equal(rows[0]._spatialMotion.reason, 'assist_position');
assert.equal(rows[0]._spatial.x, 7);
assert.equal(rows[0]._pendingCharacterCast, undefined);
advanceSpatialMovement(rows, 100, .25);
assert.equal(rows[0]._spatial.x, 6);
assert.ok(spatialDistance(rows[0], rows[2]) > 5);
assert.equal(schedule(rows, 100.25).atSec, 100.5);
advanceSpatialMovement(rows, 100.25, .25);
assert.ok(spatialDistance(rows[0], rows[2]) <= 5);
assert.equal(schedule(rows, 100.5).actionType, 'skill_start');

// 아군이 같은 속도로 멀어져도 매 판단마다 새로 두 걸음을 부여하지 않는다.
const moving = fixture(3.5, 18);
moving[0]._spatial.x = 10;
schedule(moving);
assert.equal(moving[0]._spatialMotion.assistUntilSec, 100.5);
advanceSpatialMovement(moving, 100, .25);
moving[2]._spatial.x = 2.5;
schedule(moving, 100.25);
assert.equal(moving[0]._spatialMotion.reason, 'approach');
assert.equal(moving[0]._spatialMotion.targetId, 'enemy');

for (const change of [
  ([,, ally]) => { ally.hp = 76; },
  ([,, ally]) => { ally.hp = 0; },
  ([,, ally]) => { ally.zoneId = 'away'; },
  ([,, ally]) => { ally._combatSpaceId = 'rift'; },
  ([,, ally]) => { ally.activeEffects = [effect('대상 지정 불가', 1)]; },
  ([a]) => { a.characterSkills.w.maxTargetHpPct = .55; },
  ([a]) => { a.characterSkills.w.minTargetHpPct = .65; },
  ([a]) => { a.characterSkills.w.maxCasterHpPct = .9; },
  ([a]) => { a.characterSkills.w.supportTargetScope = 'self'; },
  ([a]) => { a.characterSkills.w.enabled = false; },
  ([a]) => { a.characterSkills.w.resourceCost = 10; },
  ([a]) => { a.skillState = { w: { cooldownUntil: 105 } }; },
  ([a]) => { a.activeEffects = [effect('속박', 2)]; },
  ([a]) => { a.activeEffects = [effect('침묵', 2)]; },
  ([a]) => { a._actionReadyAtSec = 102; },
  ([a]) => { a._recentCombatUntil = 102; },
  ([a]) => { a._spatial.x += 1; },
  rows => { rows.push(unit('flank', 'green', 5, 1.5)); },
  rows => { rows.push(unit('flank', 'green', 6.5, .5, { _spatial: { zoneId: 'zone', x: 6.5, y: 8.45 } })); },
]) {
  const trial = fixture();
  change(trial);
  schedule(trial);
  assert.notEqual(trial[0]._spatialMotion?.reason, 'assist_position', String(change));
}
const off = fixture();
schedule(off, 100, { skills: { characterSkills: false } });
assert.notEqual(off[0]._spatialMotion?.reason, 'assist_position');

const booked = pair();
const [a, enemy, ally, b] = booked;
assert.ok(startCharacterCast(b, findCharacterSkillChoice(b, [enemy], booked, 100, settings), 100, settings));
assert.equal(findCharacterSkillChoice(a, [enemy], booked, 100, settings), null);
b._pendingCharacterCast.statusInterrupt = true;
assert.equal(findCharacterSkillChoice(a, [enemy], booked, 100, settings).targetId, ally._id);
b._pendingCharacterCast.statusInterrupt = false;
ally.hp = 20;
assert.equal(findCharacterSkillChoice(a, [enemy], booked, 100, settings).targetId, ally._id);
console.log('PASS 치유 위치, 접근 중 추격, 공격 간격, 대상 조건과 중복 치유, 재현성');
