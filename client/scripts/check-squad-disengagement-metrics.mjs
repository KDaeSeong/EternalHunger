import assert from 'node:assert/strict';
import { auditDisengagement } from './lib/squad-disengagement-metrics.mjs';

const runners = { id: 'run' }, hunters = { id: 'hunt' };
const owner = new Map([['a', runners], ['b', runners], ['x', hunters], ['y', hunters]]);
const move = (sec, who, from, to) => ({ at: { sec }, who, kind: 'move', from, to, retreatOutcome: 'moved' });
const death = (sec, victimId, who, zoneId) => ({ at: { sec }, victimId, who, zoneId, kind: 'elimination' });
const chase = (sec, chaserId, who, caught) => [
  { at: { sec }, kind: 'move', reason: 'chase', who: chaserId },
  { at: { sec }, kind: 'chase', who, chaserId, caught, outcome: caught ? 'caught' : 'escaped_after_chase' },
];
const potion = (sec, heal) => ({ at: { sec }, kind: 'use', who: 'b', source: 'consumable', reason: 'after_battle', heal });
const losses = auditDisengagement([
  move(2, 'a', 'A', 'B'), move(4, 'a', 'B', 'A'), ...chase(4, 'x', 'a', true),
  { kind: 'battle', a: 'x', b: 'a', at: { sec: 4 }, damage: 7, zoneId: 'B' },
  { kind: 'battle', a: 'x', b: 'a', at: { sec: 6 }, damage: 9, zoneId: 'A' },
  { kind: 'battle', a: 'x', b: 'a', at: { sec: 7 }, damage: 8, zoneId: 'A' },
  death(8, 'a', 'x', 'A'), death(10, 'a', 'x', 'A'),
  move(11, 'b', 'A', 'B'), ...chase(11, 'y', 'b', false),
  { kind: 'battle', a: 'y', b: 'b', at: { sec: 11 }, damage: 6, zoneId: 'A' },
  { kind: 'battle', a: 'x', b: 'b', at: { sec: 12 }, damage: 0, zoneId: 'B' },
  potion(13, 15), potion(14, 0), { ...potion(15, 0), manual: true },
  { kind: 'rest', at: { sec: 16 }, who: 'b' },
  { kind: 'move', at: { sec: 17 }, who: 'b', from: 'B', to: 'C' },
  { kind: 'move', at: { sec: 18 }, who: 'b', from: 'C', to: 'A' },
  { kind: 'chase', at: { sec: 19 }, who: 'x', chaserId: 'b', pursuitHold: 'recovery' },
  death(31, 'y', 'b', 'B'), death(31, 'b', 'x', 'A'),
  move(40, 'b', 'B', 'C'), ...chase(40, 'y', 'b', true), death(60.01, 'b', 'y', 'C'),
], owner, 'run');
assert.deepEqual(losses.map(l => [l.who, l.exited, l.died]), [['a', 4, 8], ['b', 11, 31]]);
assert.equal(runners.returnMoves, 1);
assert.equal(runners.hitAfterExit, 1);
assert.equal(runners.lostAfterExit, 2);
assert.equal(runners.lostAtExit, 1);
assert.equal(runners.lostAtOrigin, 1);
assert.equal(runners.afterBattleUses, 2);
assert.equal(runners.afterBattleHeals, 1);
assert.equal(runners.postBattleSupplies, 1);
assert.equal(runners.postBattleRest, 1);
assert.equal(hunters.pursuits, 3);
assert.equal(hunters.caught, 2);
assert.equal(hunters.pursuitDeaths, 1);
assert.equal(hunters.pursuitKills, 1);
assert.equal(runners.pursuitHolds, 1);
assert.equal(runners.pursuits, 0);
assert.deepEqual(auditDisengagement([], owner), []);
assert.equal(runners.lostAfterExit, 0);
console.log('PASS withdrawal windows, unique losses, returns, pursuit ownership and post-combat recovery');
