import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import axios from 'axios';
import { createHandlerHarness, historyStorage } from './lib/hook-handler-harness.mjs';

const lib = new URL('../src/app/simulation/_lib/', import.meta.url);
const hook = new URL('useSimulationReplay.js', lib).href;
const devHook = new URL('useSimulationDevRunGuard.js', lib).href;
const harness = new URL('./lib/hook-handler-harness.mjs', import.meta.url).href;
registerHooks({ load(url, context, nextLoad) {
  if (![hook, devHook].includes(url)) return nextLoad(url, context);
  return { format: 'module', shortCircuit: true, source: readFileSync(new URL(url), 'utf8')
    .replaceAll("from 'react'", "from '" + harness + "'")
    .replaceAll("from './simulationReplayStorage'", "from '" + harness + "'") };
} });
const { useSimulationReplay } = await import(hook);
const { useSimulationDevRunGuard } = await import(devHook);
const { finishSimulationGame } = await import(new URL('finishGameRuntime.js', lib));
const { createMarketStateRuntime } = await import(new URL('marketStateRuntime.js', lib));
const { readRestartInput, saveRestartInput, restartScope, finishRestartInput } = await import(new URL('simulationRestart.js', lib));
const { replayDatabaseName } = await import(new URL('simulationReplayStorage.js', lib));
const { createSimulationRunInput, prepareReplayPreview, prepareSimulationRunInput } = await import(new URL('simulationReplayRuntime.js', lib));
const { captureAuthSession } = await import('../src/utils/api.js');
const { createRandomIsolationInput } = await import('./lib/run-random-isolation-match.mjs');
const fixture = JSON.parse(await createRandomIsolationInput('restart-2026'));
const state = { ...fixture, activeMap: fixture.map, publicItems: fixture.items };
const input = createSimulationRunInput(state);
class Memory {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}
const storage = new Memory();
const tab = new Memory();
globalThis.window = Object.assign(new EventTarget(), {
  localStorage: storage, sessionStorage: tab, confirm: () => false,
  location: { hostname: 'localhost', origin: 'http://localhost:3107', href: 'http://localhost:3107/eternalhunger' },
});
globalThis.localStorage = storage;
globalThis.fetch = () => { throw new Error('외부 네트워크 사용 금지'); };
const account = (id) => id ? storage.setItem('user', JSON.stringify({ id, username: id, lp: 10, credits: 12 })) : storage.removeItem('user');
let requests = 0;
axios.defaults.adapter = () => { requests++; throw new Error('예상하지 않은 계정 요청'); };
let lockReads = 0;
const locked = { get current() { lockReads++; return true; } };
const market = createMarketStateRuntime({ actions: { canApply: () => !locked.current } });
assert.equal(lockReads, 0, '시장 핸들러 구성 중에는 실행 잠금을 읽지 않는다.');
assert.equal(await market.syncMyState(), false);
assert.equal(lockReads, 1, '동기화 요청 직전에만 실행 잠금을 읽는다.');
assert.equal(requests, 0);
function mount(record) {
  let api;
  const h = createHandlerHarness(() => { api = useSimulationReplay(record); return null; }, {});
  h.flush();
  return { h, get api() { h.flush(); return api; } };
}
function leaving() {
  const event = new Event('beforeunload', { cancelable: true });
  Object.defineProperty(event, 'returnValue', { writable: true, value: false });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
const actor = { _id: 'a', name: '가', hp: 100, matchTeamId: 'solo-a' };
const defeated = { _id: 'b', name: '나', hp: 0, matchTeamId: 'solo-b' };
const ending = { day: 1, atSec: 128, cause: 'combat', outcome: 'last_team' };
const events = [{ kind: 'battle' }, { kind: 'match_end', at: { day: 1, sec: 128 }, outcome: 'last_team' }];
function finish(input, flags = {}) {
  let summary;
  const task = finishSimulationGame({ finalSurvivors: [actor], latestKillCounts: { a: 1 }, latestAssistCounts: {},
    options: { finalDead: [defeated], ending }, refs: { fullLogsRef: { current: [] }, isFinishingRef: { current: false } },
    state: { runInput: input, runSeed: input.runSeed, runEvents: events, settings: { matchMode: 'solo' }, ...flags },
    actions: { setResultSummary: (next) => { summary = typeof next === 'function' ? next(summary) : next; } } });
  return { task, get summary() { return summary; } };
}

assert.equal(leaving(), false);
const run = mount();
run.api.prepareRun(state);
assert.equal(leaving(), true);
const start = readRestartInput(restartScope());
assert.deepEqual(start.input, input);
assert.equal(start.restart, true);
assert.equal(readRestartInput('anon', new Memory()), null);
const guestDb = replayDatabaseName();
account('alice');
const aliceDb = replayDatabaseName();
assert.notEqual(aliceDb, guestDb);
assert.equal(readRestartInput(restartScope()), null);
const guestFinish = finish(run.api.runInputRef.current);
await guestFinish.task;
assert.equal(guestFinish.summary.rewardStatus, 'owner_changed');
assert.equal(requests, 0);
run.h.unmount();
assert.equal(leaving(), false);
account(null);
const restart = mount(start);
restart.api.prepareRun({ ...state, runSeed: 'new-seed', activeMap: { _id: 'modified-map' } });
assert.deepEqual(restart.api.runInputRef.current, input);
restart.api.lastFrameRef.current = { survivors: [actor], dead: [defeated] };
await restart.api.completeReplay({ events, ending, random: { state: 12 } });
assert.equal(restart.api.replayStatus.kind, 'saved');
assert.equal(historyStorage.saves.length, 1);
assert.equal(readRestartInput(restartScope()), null);
assert.equal(leaving(), false);
const replayFinish = finish(start.input, { replayMode: true });
await replayFinish.task;
assert.equal(replayFinish.summary.rewardLP, 0);
assert.equal(replayFinish.summary.saveStatus.userStats, 'skipped');
assert.equal(requests, 0);
restart.h.unmount();
const preserved = saveRestartInput(input, 'anon');
assert.throws(() => saveRestartInput(input, 'anon', { setItem() { throw new DOMException('quota', 'QuotaExceededError'); } }));
assert.equal(readRestartInput('anon').id, preserved);
const newer = saveRestartInput(input, 'anon');
finishRestartInput(preserved, 'anon');
assert.equal(readRestartInput('anon').id, newer);
const [slot] = tab.values.keys();
const damaged = JSON.parse(tab.getItem(slot));
damaged.input.engineVersion = 'old';
tab.setItem(slot, JSON.stringify(damaged));
assert.throws(() => readRestartInput('anon'), /업데이트/);
tab.setItem(slot, '{broken');
assert.throws(() => readRestartInput('anon'), /손상/);
assert.equal(tab.getItem(slot), '{broken');

const before = structuredClone(input);
const live = prepareSimulationRunInput(input).state;
const itemIndex = state.publicItems.findIndex(row => row.recipe?.ingredients?.length);
assert.ok(itemIndex >= 0);
state.survivors[0].name = '수정된 참가자';
state.activeMap.zones[0].name = '수정된 구역';
const item = state.publicItems[itemIndex];
item.name = '시험 아이템';
item.recipe.ingredients[0].qty = 4;
item.recipe.creditsCost = 43;
item.baseCreditValue = 147;
state.kiosks = [{ _id: 'fixture-kiosk', catalog: [{ itemId: item._id, price: 99 }] }];
const changed = createSimulationRunInput(state);
const preview = prepareReplayPreview(changed);
assert.equal(preview.survivors[0].name, '수정된 참가자');
assert.equal(preview.activeMap.zones[0].name, '수정된 구역');
assert.equal(preview.publicItems[itemIndex].baseCreditValue, 147);
assert.equal(preview.publicItems[itemIndex].recipe.ingredients[0].qty, 4);
const nextRun = prepareSimulationRunInput(changed).state;
assert.ok(nextRun.craftables.some(row => row._id === item._id));
assert.equal(nextRun.publicItems[itemIndex].recipe.creditsCost, 43);
assert.equal(nextRun.kiosks[0].catalog[0].price, 99);
assert.deepEqual(live.publicItems[itemIndex], before.publicItems[itemIndex]);
assert.deepEqual(live.kiosks, before.kiosks);
assert.equal(live.activeMap.zones[0].name, before.map.zones[0].name);
assert.equal(live.survivors[0].name, before.initialFrame.survivors[0].name);
assert.deepEqual(input, before);
assert.deepEqual(historyStorage.saves[0].input, before);

let dev;
const guard = () => createHandlerHarness(() => { dev = useSimulationDevRunGuard(); return null; }, {});
const first = guard();
first.flush();
dev.markDevRunTainted();
first.flush();
dev.handleDevToolsToggle();
assert.equal(dev.devRunTaintedRef.current, true);
assert.equal(dev.devRunTainted, true);
first.unmount();
const next = guard();
next.flush();
assert.equal(dev.devRunTainted, false);
next.unmount();

account('alice');
const signed = mount();
signed.api.prepareRun(state);
const aliceSession = captureAuthSession();
account('bob');
assert.notEqual(replayDatabaseName(), aliceDb);
const switched = finish(signed.api.runInputRef.current);
await switched.task;
assert.equal(switched.summary.rewardStatus, 'owner_changed');
assert.equal(requests, 0);
assert.equal(JSON.parse(storage.getItem('user')).lp, 10);
account('alice');
assert.deepEqual(captureAuthSession(), aliceSession);
const payloads = [];
let resolveRetry;
axios.defaults.adapter = async (config) => {
  const body = JSON.parse(config.data);
  payloads.push(body);
  if (payloads.length === 1) throw new Error('응답 손실');
  await new Promise(resolve => { resolveRetry = resolve; });
  return { status: 200, headers: {}, config, data: { gameLogId: 'receipt', duplicate: true, clientRunId: body.clientRunId,
    user: { lp: 60, credits: 12 }, rewardStatus: 'client_reported', lpBreakdown: { base: 50 }, lpEarnedApplied: 50 } };
};
const request = finish(signed.api.runInputRef.current);
await request.task;
assert.equal(request.summary.rewardStatus, 'save_failed');
const retry = request.summary.retryAccountSave;
const repeat = Promise.all([retry(), retry()]);
await new Promise(resolve => setImmediate(resolve));
assert.equal(payloads.length, 2);
assert.deepEqual(payloads[0], payloads[1]);
assert.equal(payloads[1].expectedUserId, 'alice');
resolveRetry();
await repeat;
await retry();
assert.equal(payloads.length, 2);
assert.equal(request.summary.rewardLP, 50);
assert.equal(request.summary.receiptDuplicate, true);
assert.equal(JSON.parse(storage.getItem('user')).lp, 60);
assert.equal(request.summary.retryAccountSave, null);

const late = finish(signed.api.runInputRef.current);
await new Promise(resolve => setImmediate(resolve));
account('bob');
resolveRetry();
await late.task;
assert.equal(late.summary.rewardStatus, 'owner_changed');
assert.equal(JSON.parse(storage.getItem('user')).lp, 10);
assert.equal(late.summary.userProgress, null);
signed.h.unmount();
console.log('PASS 재시작·시작 자료 분리·수동 조작·계정 전환·늦은 영수증·응답 손실 후 중복 재시도', {
  participants: input.initialFrame.survivors.length, catalog: input.publicItems.length, inputBytes: Buffer.byteLength(JSON.stringify(input)),
});
