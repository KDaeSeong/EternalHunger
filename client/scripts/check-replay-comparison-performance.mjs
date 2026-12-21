import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { subscribeObserverWorkMeasurements } from '../src/app/simulation/_lib/observerWorkMeasurementRuntime.js';
const { captureAndCompareSimulationReplay, captureSimulationReplayResult, cloneReplayData, compareCompletedReplay, compareSimulationReplay, semanticRunEvents } = await import('../src/app/simulation/_lib/simulationReplayRuntime.js');

let checks = 0;
const check = (name, run) => { run(); checks += 1; console.log(`PASS ${name}`); };

// Frozen pre-optimization oracle. JSON normalization, timestamp exclusion and
// comparison of final state/random/ending remain part of the contract.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
function legacyCompare(expected, actual) {
  const left = semanticRunEvents(expected.events), right = semanticRunEvents(actual.events);
  let firstDifference = -1;
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    if (canonical(left[index]) !== canonical(right[index])) { firstDifference = index; break; }
  }
  const sameFinalState = canonical(expected.finalFrame) === canonical(actual.finalFrame);
  const sameRandom = canonical(expected.random) === canonical(actual.random);
  const expectedHasEnding = expected?.summary && Object.hasOwn(expected.summary, 'ending');
  const actualHasEnding = actual?.summary && Object.hasOwn(actual.summary, 'ending');
  const sameEnding = expectedHasEnding === actualHasEnding
    && (!expectedHasEnding || canonical(expected.summary.ending) === canonical(actual.summary.ending));
  return { matched: firstDifference === -1 && sameFinalState && sameRandom && sameEnding, firstDifference,
    expectedEvents: left.length, actualEvents: right.length, sameFinalState, sameRandom, sameEnding };
}
const outcome = (events) => ({ events, finalFrame: { survivors: [{ hp: 12 }], dead: [] },
  random: { draws: 3 }, summary: { ending: { atSec: 10, outcome: 'last_team' } } });
const sameAsLegacy = (left, right) => assert.deepEqual(compareSimulationReplay(left, right), legacyCompare(left, right));

check('capture preserves JSON output and synchronously detaches every owned result field', () => {
  const input = { events: [{ kind: 'action', ts: 10, payload: { hp: 5, absent: undefined, number: NaN } }],
    finalFrame: { survivors: [{ inventory: [{ itemId: 'iron' }] }] }, random: { state: 2 },
    ending: { atSec: 3, date: new Date('2026-01-01T00:00:00Z') } };
  const expected = cloneReplayData({ events: semanticRunEvents(input.events), finalFrame: input.finalFrame,
    random: input.random, summary: { ending: input.ending } });
  const actual = captureSimulationReplayResult(input);
  assert.deepEqual(actual, expected);
  assert.equal(typeof actual?.then, 'undefined', 'Capture cannot yield before owning the final journal.');
  input.events[0].payload.hp = 100;
  input.finalFrame.survivors[0].inventory.length = 0;
  input.random.state = 99; input.ending.atSec = 999;
  assert.deepEqual(actual, expected);
});

check('capture serializes the full journal only once, not again inside the result object', () => {
  const original = JSON.stringify;
  let journalSerializations = 0;
  JSON.stringify = function (value, ...args) {
    if ((Array.isArray(value) && value[0]?.kind === 'action') || Array.isArray(value?.events)) journalSerializations += 1;
    return original.call(JSON, value, ...args);
  };
  try { captureSimulationReplayResult({ events: [{ kind: 'action', payload: [1, 2] }], finalFrame: {}, random: {}, ending: {} }); }
  finally { JSON.stringify = original; }
  assert.equal(journalSerializations, 1);
});

check('event comparison ignores only the top-level timestamp and object key insertion order', () => {
  const a = outcome([{ kind: 'move', ts: 10, payload: { to: 'b', from: 'a', ts: 3 } }]);
  const b = outcome([{ payload: { ts: 3, from: 'a', to: 'b' }, ts: 99, kind: 'move' }]);
  sameAsLegacy(a, b); assert.equal(compareSimulationReplay(a, b).matched, true);
  b.events[0].payload.ts = 4;
  sameAsLegacy(a, b); assert.equal(compareSimulationReplay(a, b).firstDifference, 0);
});

check('JSON scalar normalization, nested arrays and missing properties retain the old equivalence', () => {
  const values = [null, false, true, 0, -0, 12, '12', '', NaN, Infinity, undefined,
    { a: undefined }, {}, [], [undefined], [null], { a: [0, { b: false }] }, new Date('2026-01-01T00:00:00Z')];
  for (const left of values) for (const right of values) {
    sameAsLegacy(outcome([{ kind: 'test', value: left }]), outcome([{ kind: 'test', value: right }]));
  }
});

check('arrays, objects, lengths and own prototype-named keys cannot alias', () => {
  const values = [[], {}, [1], { 0: 1 }, [1, 2], [2, 1], { toString: 'x' },
    JSON.parse('{"__proto__":{"hp":1},"constructor":2}'), { constructor: 2 }];
  for (const left of values) for (const right of values) sameAsLegacy(outcome([{ value: left }]), outcome([{ value: right }]));
});

check('first differences, trailing events and an empty journal retain exact indexes/counts', () => {
  const base = outcome(Array.from({ length: 40 }, (_, i) => ({ kind: 'action', value: { i } })));
  for (const index of [0, 19, 39]) {
    const changed = cloneReplayData(base); changed.events[index].value.i += 1;
    sameAsLegacy(base, changed); assert.equal(compareSimulationReplay(base, changed).firstDifference, index);
  }
  for (const events of [[], base.events.slice(0, -1), [...base.events, { kind: 'end' }]]) sameAsLegacy(base, outcome(events));
  sameAsLegacy(outcome([]), outcome([]));
});

check('final state, random and absent/explicit ending semantics remain separate from events', () => {
  const base = outcome([{ kind: 'match_end' }]);
  sameAsLegacy(base, { ...base, finalFrame: { survivors: new Array(1), dead: [] } });
  const variants = [
    { ...base, finalFrame: { survivors: [], dead: [] } }, { ...base, random: { draws: 4 } },
    { ...base, summary: {} }, { ...base, summary: { ending: undefined } }, { ...base, summary: null },
    { ...base, finalFrame: undefined }, { ...base, random: { a: undefined } },
  ];
  for (const value of variants) { sameAsLegacy(base, value); sameAsLegacy(value, value); }
});

check('invalid non-JSON and malformed event input still rejects without modifying inputs', () => {
  const circular = {}; circular.self = circular;
  for (const events of [[{ value: 1n }], [{ value: circular }], [null]]) {
    assert.throws(() => legacyCompare(outcome(events), outcome([])));
    assert.throws(() => compareSimulationReplay(outcome(events), outcome([])));
  }
  const frozen = Object.freeze({ ...outcome(Object.freeze([Object.freeze({ kind: 'match_end', hp: 3 })])) });
  sameAsLegacy(frozen, frozen);
});

check('long journals compare all events, including changes after the 5000-row UI limit', () => {
  const base = outcome(Array.from({ length: 8000 }, (_, i) => ({ kind: 'action', ts: i, payload: { i, hp: [100, 90], zone: 'a' } })));
  const changed = cloneReplayData(base); changed.events[7999].payload.hp[1] = 89;
  sameAsLegacy(base, cloneReplayData(base)); sameAsLegacy(base, changed);
  assert.equal(compareSimulationReplay(base, changed).firstDifference, 7999);
});

check('completion normalizes the owned actual journal once and the mutable expected journal once', () => {
  const events = Array.from({ length: 12000 }, (_, index) => ({ kind: 'action', ts: index, payload: { index } }));
  const input = { events, finalFrame: { survivors: [], dead: [] }, random: { state: 4 }, ending: { outcome: 'last_team' } };
  const expected = captureSimulationReplayResult(input);
  const original = JSON.stringify;
  const visits = new Uint8Array(events.length);
  JSON.stringify = function(value, ...args) {
    if (Array.isArray(value) && value[0]?.kind === 'action') {
      assert.ok(value.length <= 256, 'Completion must bound intermediate arrays.');
      for (const row of value) visits[row.payload.index]++;
    }
    return original.call(JSON, value, ...args);
  };
  let comparison;
  try {
    // The fallback preserves the pre-change product path for the red test.
    comparison = captureAndCompareSimulationReplay
      ? captureAndCompareSimulationReplay(expected, input)
      : compareSimulationReplay(expected, captureSimulationReplayResult(input));
  } finally { JSON.stringify = original; }
  assert.equal(comparison.matched, true);
  assert.equal(comparison.actualEvents, events.length);
  assert.ok(visits.every(count => count === 2), 'Normalize each event once per side, including partial batches.');
});

check('identical journals do not materialize either event array, changed key order still compares semantically', () => {
  const events = Array.from({ length: 2048 }, (_, index) => ({
    ts: index, kind: 'movement', payload: { hp: 12, index, ts: 11 },
  }));
  const input = { events, finalFrame: { survivors: [] }, random: { state: 4 }, ending: { outcome: 'last_team' } };
  const expected = captureSimulationReplayResult(input);
  const parse = JSON.parse;
  let reparsed = 0;
  JSON.parse = function (text, ...args) {
    const parsed = parse.call(JSON, text, ...args);
    if (Array.isArray(parsed) && parsed[0]?.kind === 'movement') reparsed += 1;
    return parsed;
  };
  try {
    const result = captureAndCompareSimulationReplay(expected, input);
    assert.equal(result.matched, true);
    assert.equal(result.expectedEvents, events.length);
    assert.equal(result.actualEvents, events.length);
    assert.equal(reparsed, 0, 'Equal serialized journals should not allocate 2 full parsed event arrays');
  } finally {
    JSON.parse = parse;
  }
  events[0] = { payload: { index: 0, ts: 11, hp: 12 }, ts: 1234, kind: 'movement' };
  assert.equal(captureAndCompareSimulationReplay(expected, input).matched, true);
  events[1023].payload.ts += 1;
  assert.equal(captureAndCompareSimulationReplay(expected, input).firstDifference, 1023);
  events[1023].payload.ts -= 1;
  events.pop();
  const shorter = captureAndCompareSimulationReplay(expected, input);
  assert.equal(shorter.firstDifference, 2047);
  assert.equal(shorter.actualEvents, 2047);
  assert.equal(shorter.expectedEvents, 2048);
});

check('private completion capture retains JSON equivalence, ownership and first differences', () => {
  const values = [null, false, 0, -0, NaN, Infinity, undefined, { missing: undefined }, {},
    [undefined], new Date('2026-01-01T00:00:00Z'), JSON.parse('{"__proto__":{"hp":1},"constructor":2}')];
  const makeInput = value => ({ events: [{ kind: 'action', ts: 5, payload: value }],
    finalFrame: { survivors: [{ hp: 5 }], dead: [] }, random: { state: 7 }, ending: { outcome: 'last_team' } });
  for (const left of values) for (const right of values) {
    const expected = captureSimulationReplayResult(makeInput(left));
    const input = makeInput(right);
    const before = cloneReplayData(input);
    assert.deepEqual(captureAndCompareSimulationReplay(expected, input),
      legacyCompare(expected, captureSimulationReplayResult(input)));
    assert.deepEqual(cloneReplayData(input), before);
  }
  const events = Array.from({ length: 8000 }, (_, index) => ({ kind: 'action', ts: index, payload: { index } }));
  const input = { ...makeInput(null), events };
  const expected = captureSimulationReplayResult(input);
  input.events[7999].payload.index = -1;
  assert.equal(captureAndCompareSimulationReplay(expected, input).firstDifference, 7999);
  assert.equal(expected.events[7999].payload.index, 7999);
  for (const field of ['finalFrame', 'random', 'ending']) {
    const changed = { ...input, [field]: { changed: true } };
    assert.deepEqual(captureAndCompareSimulationReplay(expected, changed),
      legacyCompare(expected, captureSimulationReplayResult(changed)));
  }
  for (const ending of [undefined, null, { outcome: 'last_team' }]) {
    const changed = { ...makeInput(null), ending };
    for (const summary of [undefined, {}, null, { ending: undefined }, { ending: null }]) {
      const record = { ...captureSimulationReplayResult(changed), summary };
      assert.deepEqual(captureAndCompareSimulationReplay(record, changed),
        legacyCompare(record, captureSimulationReplayResult(changed)));
    }
  }
});

check('completion remains synchronous, preserves diagnostic spans and rejects invalid journals', () => {
  const names = []; let now = 0;
  const unsubscribe = subscribeObserverWorkMeasurements(() => ++now, entry => names.push(entry.name));
  const input = { events: Object.freeze([Object.freeze({ kind: 'action', hp: 5 })]),
    finalFrame: Object.freeze({ hp: 5 }), random: Object.freeze({ state: 8 }), ending: Object.freeze({ outcome: 'last_team' }) };
  try {
    const result = captureAndCompareSimulationReplay(captureSimulationReplayResult(input), Object.freeze(input));
    assert.equal(result.matched, true); assert.equal(typeof result.then, 'undefined');
    assert.deepEqual(names, ['replay.captureResult', 'replay.compareResult']);
  } finally { unsubscribe(); }
  const circular = {}; circular.self = circular;
  for (const events of [[null], [{ value: 1n }], [{ value: circular }]]) {
    assert.throws(() => captureAndCompareSimulationReplay(outcome([]), { ...input, events }));
  }
});

{
  const events = Array.from({ length: 4101 }, (_, i) => Object.freeze({ kind: 'action', i, ts: i }));
  const input = { events, finalFrame: { survivors: [{ hp: 7 }] }, random: { draws: 8 }, ending: { atSec: 10 } };
  const expected = captureSimulationReplayResult(input);
  const rerun = cloneReplayData(input);
  let yields = 0;
  const waiting = compareCompletedReplay(expected, rerun, async () => { yields++; });
  rerun.events.length = 0;
  rerun.finalFrame.survivors[0].hp = 0;
  rerun.random.draws++;
  rerun.ending.atSec++;
  assert.deepEqual(await waiting, legacyCompare(expected, expected));
  assert.ok(yields >= 5, 'large journals must return control between slices');
  for (const index of [0, 127, 128, 1024, 4100]) {
    const edited = cloneReplayData(input);
    edited.events[2] = { i: 2, kind: 'action', ts: 77 };
    edited.events[index].i++;
    assert.deepEqual(await compareCompletedReplay(expected, edited),
      legacyCompare(expected, captureSimulationReplayResult(edited)));
  }
  for (const change of [{ events: events.slice(0, 1024) }, { finalFrame: {} }, { random: {} }, { ending: undefined }]) {
    const changed = { ...input, ...change };
    assert.deepEqual(await compareCompletedReplay(expected, changed),
      legacyCompare(expected, captureSimulationReplayResult(changed)));
  }
  const invalid = cloneReplayData(input);
  invalid.events[0].i = -1;
  invalid.events.at(-1).bad = 1n;
  await assert.rejects(compareCompletedReplay(expected, invalid), TypeError);
  checks++;
  console.log('PASS cooperative comparison owns the lists, yields and validates late events after a difference');
}

check('the product keeps storage synchronous and awaits all replay slices before reporting results', () => {
  const source = readFileSync(new URL('../src/app/simulation/_lib/useSimulationReplay.js', import.meta.url), 'utf8');
  const runtime = readFileSync(new URL('../src/app/simulation/_lib/simulationReplayRuntime.js', import.meta.url), 'utf8');
  assert.match(source, /measureObserverWork\('replay\.captureResult', \(\) => captureSimulationReplayResult/);
  assert.match(source, /await compareCompletedReplay\(replayRecord, resultInput\)/);
  assert.match(runtime, /measureObserverWork\('replay\.compareResult', \(\) => finishComparison/);
  assert.match(runtime, /measureObserverWork\('replay\.captureResult', \(\) => \(\{\s*events: input\.events, \.\.\.captureReplayState\(input\)/);
  assert.match(runtime, /firstJournalDifference\(expected\.events, actual\.events\)/);
  assert.match(runtime, /measureObserverWork\('replay\.compareResult', \(\) => compareNormalizedReplayResults/);
  assert.doesNotMatch(source, /events:\s*semanticRunEvents\(events\)/);
});

console.log(`REPLAY_COMPARISON_CHECKS ${checks}/${checks} (semantic/ownership checks; not browser performance)`);
