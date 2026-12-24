import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
const { describeObserverEvent, projectTeamEvents } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');
const { orderSquadDecisions, describeSquadDecision } = await import('../src/app/simulation/_components/observerSquadDecision.js');
const brief = new URL('../src/app/simulation/_components/SimulationObserverBrief.js', import.meta.url);
registerHooks({ load(url, ctx, next) {
  if (url !== brief.href) return next(url, ctx);
  return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(brief, 'utf8'), {
    fileName: 'SimulationObserverBrief.jsx', compilerOptions: { jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText };
} });
const { default: Brief } = await import(brief.href);
const make = (_id, name, teamId) => ({ _id, name, hp: 80, zoneId: 'forest', teamId });
const a = make('a','가람','blue'), b = make('b','나래','blue'), c = make('c','다온','red'), d = make('d','아라','red');
const actors = new Map([a,b,c,d].map(x => [x._id, x]));
const members = new Set(['a','b']);
const read = (events, matchSec = 12, isGameOver = false) => describeSquadDecision({
  actors, living: [a,b], matchSec, isGameOver,
  rows: orderSquadDecisions(projectTeamEvents(events, members).rows, members),
});
const cast = { kind: 'skill_cast', who: 'a', targetId: 'b', at: { sec: 12 }, startedAtSec: 12, releaseAtSec: 12.25,
  castId: 'a:2', skill: '응급 처치', aiReason: 'preemptive_heal', supportThreat: { estimatedDamage: 90 } };
const completed = { ...cast, kind: 'skill', at: { sec: 12.25 }, heal: 18 };
const cancelled = { ...cast, kind: 'skill_cancel', at: { sec: 12.1 }, reason: 'target_dead' };
const hit = { kind: 'team_strike', who: 'a', targetId: 'c', reason: 'focus_fire', damage: 9, at: { sec: 8 } };
const swapped = { ...hit, reason: 'vulnerable_target', focusReason: 'finish_switch', previousFocusId: 'd' };
assert.equal(read([hit]).label, '집중 공격');
assert.match(read([swapped]).text, /가람 → 다온 · 이전 표적 아라 · HP 감소 9/);
assert.match(describeObserverEvent(swapped), /마무리로 전환/);
assert.equal(read([{ ...hit, reason: 'taunted_target', focusReason: 'focus_fire' }]), null);
assert.equal(read([{ ...hit, who: 'd', targetId: 'a' }]), null);
assert.equal(read([hit], 7), null);
assert.equal(read([hit], 14), null);
assert.equal(read([hit], 9, true), null);
assert.equal(read([hit, completed, cast]).label, '선제 치유');
assert.match(read([completed, cast]).text, /시전 중 · 예상 피해 90/);
assert.match(describeObserverEvent(cast), /선제 치유 · 예상 피해 90/);
assert.match(read([cast, completed], 12.25).text, /실제 회복 18/);
assert.equal(read([cast], 12.25), null);
assert.equal(read([cast, cancelled], 12.1).label, '시전 취소');
assert.match(read([cancelled, cast], 12.1).text, /대상 사망/);
assert.equal(read([{ ...cast, aiReason: 'ally_control', targetId: 'c' }]).label, '아군 제어기 연계');
assert.equal(read([{ ...hit, kind: 'team_cover', helpers: ['b'] }]).label, '퇴로 엄호');
const motion = { zoneId: 'forest', combatSpaceId: 'world', reason: 'approach', squadReason: 'guard_rear', guardId: 'b', targetId: 'c' };
a._spatialMotion = motion;
assert.equal(read([]).label, '후열 보호');
assert.match(read([]).text, /나래.*다온/);
a._spatialMotion = { ...motion, combatSpaceId: 'rift:2' };
assert.equal(read([]), null);
a._spatialMotion = { ...motion, zoneId: 'beach' };
assert.equal(read([]), null);
a._spatialMotion = { ...motion, reason: 'last_seen' };
assert.equal(read([]), null);
a._spatialMotion = { ...motion, squadReason: 'close_on_mark', guardId: '' };
assert.equal(read([]).label, '집중 표적에 접근');
a._spatialMotion = { zoneId: 'forest', combatSpaceId: 'world', reason: 'keep_distance', targetId: 'c' };
assert.equal(read([]).label, '공격 후 거리 확보');
a._spatialMotion = { zoneId: 'forest', combatSpaceId: 'world', reason: 'assist_position', targetId: 'b' };
assert.equal(read([]).label, '치유 사거리로 접근');
a._spatialMotion = null;
const team = { id: 'blue', name: '1팀', alive: 2, members: [a,b] };
const markup = events => renderToStaticMarkup(React.createElement(Brief, {
  model: { team, teams: [team] }, onTeamChange() {}, decision: read(events),
}));
assert.match(markup([cast]), /aria-label="전투 판단".*선제 치유.*가람 → 나래.*예상 피해 90/);
assert.doesNotMatch(markup([]), /observer-decision/);
console.log('PASS observer squad decisions, selected team, timing, movement, outcomes and rendered markup');
