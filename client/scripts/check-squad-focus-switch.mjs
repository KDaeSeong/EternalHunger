import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { actor, effect, runCombatScenario, skill } from './lib/run-combat-scenario.mjs';
import { withSimulationRandom } from '../src/utils/simulationRandom.js';
const lib = '../src/app/simulation/_lib/';
const { findCharacterSkillChoice } = await import(lib + 'characterCastRuntime.js');
const { engageCombatParticipants, findNextCombatAction } = await import(lib + 'combatTimingRuntime.js');
const { runTeamCombatRound } = await import(lib + 'teamCombatRuntime.js');
const { pickPvpTarget } = await import(lib + 'pvpPhaseRuntime.js');

const mapOf = rows => new Map(rows.map(row => [row._id, row]));
const fixture = (hp = 185) => {
  const intent = () => ({ zoneId: 'zone', enemyTeamId: 'red', combatSpaceId: 'world',
    targetId: 'first', focusTargetId: 'mark', focusExpiresAtSec: 101 });
  const striker = actor('lead', { teamId: 'blue', stats: { attackPower: 40, attackRange: 2, attackSpeed: 1 },
    _combatIntent: intent() });
  const other = actor('first', { teamId: 'red', hp });
  const mark = actor('mark', { teamId: 'red', hp: 400 });
  const ally = actor('ally', { teamId: 'blue', _actionReadyAtSec: 120, _combatIntent: intent() });
  return [striker, other, mark, ally];
};
const schedule = (rows, sec = 100) => withSimulationRandom(() => { throw Error('Unexpected random draw'); },
  () => findNextCombatAction(mapOf(rows), sec));
const selectSkill = (rows, extra = {}) => {
  rows[0].characterSkills = { q: skill({ castDelaySec: .25, ...extra }) };
  return findCharacterSkillChoice(rows[0], rows.slice(1, 3), rows, 100);
};
const replay = async (hp, useSkill = false, immune = false) => {
  const rows = fixture(hp);
  if (useSkill) rows[0].characterSkills = { q: skill({ castDelaySec: .25 }) };
  if (immune) rows[2].activeEffects = [effect('무적', 2)];
  return runCombatScenario(rows, { duration: .4, settings: { skills: { characterSkills: true } },
    seed: 'squad-focus-switch', engage: false });
};
const firstStrike = result => result.events.find(e => e.kind === 'team_strike' && e.who === 'lead');
const finish = await replay(20), hold = await replay(185), shield = await replay(185, false, true);
const auto = await replay(185, true), finishCast = await replay(20, true);
console.log(JSON.stringify({ replay: 'local mark', finish: firstStrike(finish)?.targetId, hold: firstStrike(hold)?.targetId,
  protected: firstStrike(shield)?.targetId, skill: auto.events.find(e => e.kind === 'skill')?.targetId }));
for (const [result, expected, reason] of [[finish, 'first', 'finish_switch'], [hold, 'mark', 'focus_fire'],
  [shield, 'first', 'protected_switch']]) {
  const hit = firstStrike(result);
  assert.equal(hit.targetId, expected);
  assert.equal(hit.focusReason, reason);
  assert.equal(hit.previousFocusId, 'mark');
  assert.ok(hit.damage > 0);
}
for (const [result, expected, reason] of [[auto, 'mark', 'focus_fire'], [finishCast, 'first', 'finish_switch']]) {
  for (const kind of ['skill_cast', 'skill']) {
    const hit = result.events.find(e => e.kind === kind && e.who === 'lead');
    assert.equal(hit.targetId, expected);
    assert.equal(hit.focusReason, reason);
    assert.equal(hit.previousFocusId, 'mark');
  }
}
assert.equal(finish.survivorMap.get('first').hp, 0);
assert.deepEqual(hold.events, (await replay(185)).events);
assert.equal(schedule(fixture(20)).targetId, 'first');
assert.equal(schedule(fixture()).targetId, 'mark');
assert.equal(schedule(fixture(), 101).targetId, 'first');
assert.equal(selectSkill(fixture(), { targetPriority: 'lowest_hp' }).targetId, 'first');
assert.equal(selectSkill(fixture(), { minTargetHpPct: .3 }).targetId, 'mark');
assert.equal(selectSkill(fixture(), { maxTargetHpPct: .3 }).targetId, 'first');
const blocked = fixture();
blocked[2].activeEffects = [effect('무적', 2)];
assert.equal(selectSkill(blocked).decision.focusReason, 'protected_switch');
const held = fixture(20);
held[1].activeEffects = [effect('보호막', 2, { shieldValue: 100 })];
assert.equal(schedule(held).targetId, 'mark');
assert.equal(selectSkill(held).targetId, 'mark');
const taunted = fixture();
taunted[0].activeEffects = [effect('도발', 2, { sourceActorId: 'first' })];
assert.equal(schedule(taunted).targetId, 'first');
const focus = rows => pickPvpTarget(rows.slice(1, 3), mapOf(rows), 1, () => 0, rows[0], 100);
const distant = fixture();
distant[2]._spatial.x = 10;
assert.equal(focus(distant)._id, 'first');
assert.equal(schedule(distant).targetId, 'first');
assert.equal(focus(fixture(20))._id, 'first');
for (const change of [row => { row.hp = 0; }, row => { row.zoneId = 'away'; },
  row => { row._combatSpaceId = 'rift'; }, row => { row._spatial.x = 95; }]) {
  const rows = fixture();
  change(rows[2]);
  assert.equal(schedule(rows).targetId, 'first');
  assert.equal(rows[0]._combatIntent.focusTargetId, '');
}
const rows = fixture();
const [lead, other, mark, ally] = rows;
for (const row of [lead, ally]) row._combatIntent.focusTargetId = '';
runTeamCombatRound({ actor: lead, target: other, survivorMap: mapOf(rows), onlyActorId: 'lead', nowSec: 100,
  random: () => 0, resolveStrike: () => ({ performed: true, damageDealt: 0 }) });
assert.equal(ally._combatIntent.focusTargetId, '', 'a blocked strike cannot mint a team focus');
runTeamCombatRound({ actor: lead, target: other, survivorMap: mapOf(rows), onlyActorId: 'lead', nowSec: 100,
  random: () => 0, resolveStrike: () => ({ performed: true, damageDealt: 20 }) });
assert.equal(ally._combatIntent.focusTargetId, 'first');
assert.equal(ally._combatIntent.focusExpiresAtSec, 103);
engageCombatParticipants(lead, mark, rows, 102);
assert.equal(ally._combatIntent.focusExpiresAtSec, 103);
engageCombatParticipants(lead, mark, rows, 103);
assert.equal(ally._combatIntent.focusTargetId, '');
console.log('PASS basic and skill focus, live switching, protections, visibility, personal priority, taunt and expiry');
