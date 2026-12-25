import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 동일한 통제 전투를 원본 실행 코드에서도 읽기 전용으로 재현한다.
const baseline = process.argv[2] === '--baseline';
const root = baseline ? pathToFileURL(resolve(process.argv[3]) + '/') : new URL('../', import.meta.url);
const load = path => import(new URL(path, root));
await load('scripts/lib/register-simulation-modules.mjs');
const { actor, effect, runCombatScenario, skill } = await load('scripts/lib/run-combat-scenario.mjs');
const { withSimulationRandom } = await load('src/utils/simulationRandom.js');
const lib = 'src/app/simulation/_lib/';
const { findNextCombatAction } = await load(lib + 'combatTimingRuntime.js');
const { findCharacterSkillChoice } = await load(lib + 'characterCastRuntime.js');
const { pickPvpTarget } = await load(lib + 'pvpPhaseRuntime.js');
const { runTeamCombatRound } = await load(lib + 'teamCombatRuntime.js');
const { SQUAD_STRATEGIES } = await load(lib + 'squadStrategyRuntime.js');
const settings = { skills: { characterSkills: true } };
const intent = () => ({ zoneId: 'zone', enemyTeamId: 'red', targetId: 'near' });
const unit = (id, teamId, x, attackRange, attackPower, extra = {}) => actor(id, {
  teamId, hp: 100, maxHp: 100, _spatial: { zoneId: 'zone', x, y: 9 }, _actionReadyAtSec: 200,
  stats: { maxHp: 100, attackPower, defense: 0, attackSpeed: 1, attackRange, sightRange: 10, moveSpeed: 4 },
  ...extra,
});
const shot = (range, delay = .15, extra = {}) => skill({ name: '연계 사격', flatDamage: [25], range, castDelaySec: delay, ...extra });
const fixture = (squadStrategy = 'balanced') => [
  unit('lead', 'blue', 5, 4, 25, { squadStrategy, _actionReadyAtSec: 0, _combatIntent: intent() }),
  unit('near', 'red', 3.5, 1, 1, { hp: 60 }),
  unit('shared', 'red', 8, 1, 1, { hp: 95 }),
  unit('ally', 'blue', 9, 1.5, 70, { squadStrategy, _actionReadyAtSec: 100.2, _combatIntent: intent() }),
];
function scenario(kind, style) {
  const rows = fixture(style);
  const [lead,,, ally] = rows;
  if (kind === 'skill') lead.characterSkills = { q: shot(4) };
  if (kind === 'overtake') {
    lead._actionReadyAtSec = 100.1;
    lead.characterSkills = { q: shot(4, .1) };
    ally._actionReadyAtSec = 0;
    ally.characterSkills = { q: shot(2, .35, { flatDamage: [70] }) };
  }
  if (kind === 'longBasic' || kind === 'longSkill') {
    lead._actionReadyAtSec = 100.1;
    if (kind === 'longSkill') lead.characterSkills = { q: shot(4, .05) };
    if (kind === 'longSkill') lead._basicAttackReadyAtSec = 101;
    ally._actionReadyAtSec = 0;
    ally.characterSkills = { r: shot(2, .45, { flatDamage: [70] }) };
  }
  if (kind === 'after') {
    lead._actionReadyAtSec = 100.1;
    lead.characterSkills = { q: shot(2), w: shot(4) };
    ally._actionReadyAtSec = 0;
    ally.stats.attackPower = 25;
  }
  if (kind === 'lost') {
    rows.push(unit('gone', 'red', 13, 1, 1));
    for (const member of [lead, ally]) Object.assign(member._combatIntent, { focusTargetId: 'gone', focusExpiresAtSec: 101 });
  }
  return rows;
}
const mapOf = rows => new Map(rows.map(row => [row._id, row]));
const play = rows => runCombatScenario(rows, { duration: rows[3].characterSkills?.r ? .49 : .39, seed: 'shared-target', settings, engage: false });
const hits = run => run.events.filter(e => e.kind === 'battle').map(e => [e.a, e.b, e.at.sec, e.damage]);
const choose = (rows, rules = settings) => withSimulationRandom(() => { throw Error('표적 판단에서 난수를 소비했다.'); },
  () => findNextCombatAction(mapOf(rows), 100, [], rules));
const cast = rows => withSimulationRandom(() => { throw Error('시전 판단에서 난수를 소비했다.'); },
  () => findCharacterSkillChoice(rows[0], rows.slice(1, 3), rows, 100.1, settings));
const expected = {
  basic: [['lead', 100, 25], ['ally', 100.2, 70]],
  skill: [['lead', 100.15, 25], ['ally', 100.2, 70]],
  overtake: [['lead', 100.2, 25], ['ally', 100.35, 70]],
  longBasic: [['lead', 100.1, 25], ['ally', 100.45, 70]],
  longSkill: [['lead', 100.15, 25], ['ally', 100.45, 70]],
  after: [['ally', 100, 25], ['lead', 100.25, 25]],
  lost: [['lead', 100, 25], ['ally', 100.2, 70]],
};
const summary = {};
for (const kind of Object.keys(expected)) {
  const run = await play(scenario(kind));
  summary[kind] = hits(run);
}
console.log(JSON.stringify({ baseline, summary }));
const exchange = fixture();
exchange[3]._actionReadyAtSec = 100;
const round = runTeamCombatRound({ actor: exchange[0], target: exchange[1], survivorMap: mapOf(exchange),
  nowSec: 100, random: () => 0, estimatePower: row => row._id === 'lead' ? 2 : 1,
  resolveStrike: (actor, victim) => {
    const damageDealt = Math.min(actor.stats.attackPower, victim.hp);
    victim.hp -= damageDealt;
    return { performed: true, damageDealt };
  } });
assert.deepEqual(round.strikes.map(row => row.targetId), [baseline ? 'near' : 'shared', 'shared']);
for (const style of Object.keys(SQUAD_STRATEGIES)) {
  for (const [kind, order] of Object.entries(expected)) {
    const run = await play(scenario(kind, style));
    const result = hits(run);
    assert.deepEqual(result.map(([id,, sec, damage]) => [id, sec, damage]), order, style + ' / ' + kind);
    assert.deepEqual(result.map(row => row[1]), order.map(([id]) => baseline && id === 'lead' ? 'near' : 'shared'));
    assert.equal(run.survivorMap.get('shared').hp, kind === 'after' ? (baseline ? 70 : 45) : (baseline ? 25 : 0));
    if (kind === 'after') {
      const start = run.events.find(e => e.kind === 'skill_cast');
      assert.equal(start.slot, baseline ? 'q' : 'w');
      assert.equal(start.focusReason, baseline ? undefined : 'focus_fire');
    }
    if (kind === 'basic') {
      assert.equal(run.events.find(e => e.kind === 'team_strike').focusReason, undefined);
      assert.equal(run.survivorMap.get('lead')._basicAttackReadyAtSec, 101);
      assert.equal(run.survivorMap.get('ally')._basicAttackReadyAtSec, 101.2);
    }
  }
}
if (!baseline) {
  for (const change of [
    ([,,, ally]) => { ally.hp = 0; },
    ([,,, ally]) => { ally._combatSpaceId = 'rift'; },
    ([,,, ally]) => { ally.zoneId = 'other'; },
    ([,,, ally]) => { ally._combatIntent.enemyTeamId = 'third'; },
    ([,,, ally]) => { ally._combatIntent = null; },
    ([,,, ally]) => { ally._actionReadyAtSec = 105; },
    ([,,, ally]) => { ally._basicAttackReadyAtSec = 105; },
    ([,,, ally]) => { ally._recentCombatUntil = 105; },
    ([,,, ally]) => { ally._wildlifeHunt = { id: 'wolf' }; },
    ([,,, ally]) => { ally.activeEffects = [effect('기절', 1)]; },
    ([,,, ally]) => { ally.activeEffects = [effect('도발', 1, { sourceActorId: 'shared' })]; },
    ([,,, ally]) => { ally._spatial.x = 15; },
    ([lead,,, ally]) => { lead.stats.sightRange = 2; ally.stats.sightRange = 1; ally._spatial.x = 9.5; },
    ([,, target]) => { target.activeEffects = [effect('무적', 2)]; },
    ([,, target]) => { target.activeEffects = [effect('대상 지정 불가', 2)]; },
    ([,, target]) => { target._combatSpaceId = 'rift'; },
    ([,, target]) => { target.teamId = 'third'; },
    ([,near]) => { near.hp = 20; },
    ([lead]) => { Object.assign(lead._combatIntent, { focusTargetId: 'near', focusExpiresAtSec: 101 }); },
    ([lead]) => { lead.activeEffects = [effect('도발', 1, { sourceActorId: 'near' })]; },
  ]) {
    const rows = fixture();
    change(rows);
    assert.equal(choose(rows).targetId, 'near', String(change));
  }
  const automatic = scenario('skill');
  assert.equal(cast(automatic).targetId, 'shared');
  automatic[0].characterSkills.q.targetPriority = 'lowest_hp';
  assert.equal(cast(automatic).targetId, 'near');
  assert.equal(choose(fixture(), { teamCombatEnabled: false }).targetId, 'near');
  const disabled = await runCombatScenario(scenario('skill'), { engage: false, duration: .39, seed: 'disabled',
    settings: { skills: { characterSkills: true }, teamCombatEnabled: false } });
  assert.equal(hits(disabled)[0][1], 'near');
  const discover = fixture();
  delete discover[0]._combatIntent;
  delete discover[3]._combatIntent;
  const pick = () => pickPvpTarget(discover.slice(1, 3), mapOf(discover), 1, () => 0, discover[0], 100);
  assert.equal(pick()._id, 'shared');
  discover[3]._actionReadyAtSec = 101;
  assert.equal(pick()._id, 'near');
  for (const change of [
    ([lead]) => { lead.characterSkills.q.targetPriority = 'lowest_hp'; },
    ([lead]) => { lead.characterSkills.q.flatDamage = [35]; },
    ([lead]) => { lead.characterSkills.q.statusEffects = [{ name: '기절', durationSec: 1 }]; },
    ([lead]) => { lead.characterSkills.w.castDelaySec = .4; },
    ([lead]) => { lead.characterSkills.w.recoveryDelaySec = .6; },
    ([lead]) => { lead.characterSkills.w.cooldownSec = 15; },
    ([lead]) => { lead.characterSkills.w.resourceCost = 20; },
    ([,near]) => { near.hp = 20; },
  ]) {
    const rows = scenario('after');
    Object.assign(rows[0]._combatIntent, { focusTargetId: 'shared', focusExpiresAtSec: 101 });
    change(rows);
    assert.equal(cast(rows).def.slot, 'q', String(change));
  }
  const replay = await play(fixture());
  const again = await play(fixture());
  assert.deepEqual(again.events, replay.events);
  assert.deepEqual(again.randomState, replay.randomState);
  assert.deepEqual(hits(await play(fixture().reverse())), hits(replay));
}
console.log('PASS 다섯 전술의 첫 타격·기술 협공, 선행 시전 연계, 표식 유지와 대체 표적, 실제 HP·시각 및 예외');
