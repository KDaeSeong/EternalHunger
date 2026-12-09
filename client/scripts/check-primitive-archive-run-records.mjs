import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import './lib/register-simulation-modules.mjs';
globalThis.__primitiveArchiveReact = React;
const engine = await import('../src/app/games/primitive-archive/_lib/primitiveArchiveEngine.js');
const { archiveAccountRewardPreview } = await import('../src/app/games/primitive-archive/_lib/primitiveArchiveAccountRewards.js');

const persistenceUrl = new URL('../src/app/games/primitive-archive/_hooks/usePrimitiveArchivePersistence.js', import.meta.url).href;
const reactStub = `
  export function useState(initial) {
    const harness = globalThis.__primitiveArchivePersistenceHarness;
    harness.stateInitials.push(initial);
    return [initial, (value) => harness.stateWrites.push(value)];
  }
  export function useRef(initial) {
    const ref = { current: initial };
    globalThis.__primitiveArchivePersistenceHarness.refs.push(ref);
    return ref;
  }
`;
const apiStub = `
  async function call(method, path, payload, options) {
    const harness = globalThis.__primitiveArchivePersistenceHarness;
    const request = { method, path, payload, options };
    harness.apiCalls.push(request);
    const handler = harness.handlers[method];
    return handler ? handler(request) : undefined;
  }
  export const apiGet = (path, options) => call('GET', path, undefined, options);
  export const apiPost = (path, payload, options) => call('POST', path, payload, options);
  export const apiPut = (path, payload, options) => call('PUT', path, payload, options);
  export const clearApiGetCache = (path) => globalThis.__primitiveArchivePersistenceHarness.cacheClears.push(path);
  export const updateStoredUser = (patch, options) => globalThis.__primitiveArchivePersistenceHarness.userUpdates.push({ patch, options });
  export const captureAuthSession = () => ({ ...globalThis.__primitiveArchivePersistenceHarness.authSession });
  export const isCurrentAuthSession = (session) => {
    const current = globalThis.__primitiveArchivePersistenceHarness.authSession;
    return session?.scope === current.scope
      && session?.revision === current.revision
      && session?.csrfToken === current.csrfToken;
  };
`;
const asDataModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === persistenceUrl && specifier === 'react') {
      return { url: asDataModule(reactStub), shortCircuit: true };
    }
    if (context.parentURL === persistenceUrl && specifier === '../../../../utils/api') {
      return { url: asDataModule(apiStub), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { default: invokePersistenceHook } = await import(persistenceUrl);

const runTabUrl = new URL('../src/app/games/primitive-archive/_components/PrimitiveArchiveRunTab.js', import.meta.url).href;
const portraitUrl = new URL('../src/app/games/primitive-archive/_components/PrimitiveArchivePortrait.js', import.meta.url).href;
const runTabModules = new Map([
  ['next/link', `const jsx = (...args) => globalThis.__primitiveArchiveReact.createElement(...args); export default function Link(props) { return jsx('a', props); }`],
  ['../../_components/GamePlayPrimitives', `
    const jsx = (...args) => globalThis.__primitiveArchiveReact.createElement(...args);
    export function ActionButton(props) { return jsx('button', { type: 'button', 'data-action': props.action, disabled: props.disabled, title: props.title, children: props.children }); }
    export function GameControlButton(props) { return jsx('button', { type: 'button', 'data-action': props.action, disabled: props.disabled, title: props.title, children: props.children }); }
  `],
  ['../_lib/primitiveArchivePageRuntime', `
    export const FALLBACK_DIFFICULTY_TAGS = {};
    export const multiplierText = (value) => String(value);
    export const startInventoryText = () => '기본 보급';
  `],
  ['./PrimitiveArchiveVisuals', `
    const jsx = (...args) => globalThis.__primitiveArchiveReact.createElement(...args);
    export function PrimitiveArchivePanelTitle(props) { return jsx('header', { children: props.children }); }
  `],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === portraitUrl && specifier === 'next/image') {
      return { url: asDataModule(`export default function Image(props) { return globalThis.__primitiveArchiveReact.createElement('img', props); }`), shortCircuit: true };
    }
    if (context.parentURL === runTabUrl && runTabModules.has(specifier)) {
      return { url: asDataModule(runTabModules.get(specifier)), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url !== runTabUrl && url !== portraitUrl) return nextLoad(url, context);
    const source = readFileSync(new URL(url), 'utf8');
    return {
      format: 'module',
      shortCircuit: true,
      source: ts.transpileModule(source, {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
      }).outputText,
    };
  },
});
const { default: PrimitiveArchiveRunTab } = await import(runTabUrl);

function fixture(overrides = {}) {
  const base = engine.createNewState({
    rng: () => 0.5,
    runId: overrides.runId ?? 'run-record-check',
    now: '2026-10-20T00:00:00.000Z',
  });
  return engine.normalizeState({
    ...base,
    day: 4,
    ap: 2,
    party: base.party.map((member) => ({ ...member, hp: 80, hunger: 15, stamina: 90, bodyTemp: 37 })),
    ...overrides,
  });
}

function goalReadyFixture(overrides = {}) {
  const base = fixture();
  return engine.normalizeState({
    ...base,
    day: 12,
    camp: { ...base.camp, archiveRoomLevel: 1, scribeDeskLevel: 1, libraryShelfLevel: 1 },
    inventory: { ...base.inventory, book_craft_guide: 1, book_camp_manual: 1 },
    research: {
      ...base.research,
      completed: Object.fromEntries(engine.TECH_TREE.map((tech) => [tech.id, true])),
    },
    civics: {
      ...base.civics,
      completed: Object.fromEntries(engine.CIVIC_TREE.map((civic) => [civic.id, true])),
    },
    ...overrides,
  });
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  Object.values(value).forEach(deepFreeze);
  return value;
}

const checks = [];
const failures = [];
function check(name, run) {
  try {
    run();
    checks.push(name);
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

function expectStatus(state, expected) {
  const status = engine.runRecordStatus(state);
  for (const [key, value] of Object.entries(expected)) assert.equal(status[key], value, `${key} classification`);
  return status;
}

check('reward preview separates basic and all-advancement totals and excludes developer adjustments', () => {
  const base = fixture();
  const basic = goalReadyFixture({
    research: { ...base.research, completed: Object.fromEntries(engine.TECHNOLOGY_TREE.filter((row) => row.archiveRequired).map((row) => [row.id, true])) },
    civics: { ...base.civics, completed: Object.fromEntries(engine.CIVIC_TREE.filter((row) => row.archiveRequired).map((row) => [row.id, true])) },
  });
  assert.equal(engine.archiveVictorySummary(basic).canComplete, true);
  assert.equal(archiveAccountRewardPreview(basic).tier, 'basic');
  assert.equal(archiveAccountRewardPreview(basic).lp, 500);
  assert.equal(archiveAccountRewardPreview(basic).credits, 1000);
  const full = goalReadyFixture();
  const preview = archiveAccountRewardPreview(full);
  assert.equal(preview.tier, 'full');
  assert.equal(preview.lp, 1500);
  assert.equal(preview.credits, 3000);
  assert.equal(preview.completed, preview.total);
  const excluded = archiveAccountRewardPreview({ ...full, devTools: { used: true } });
  assert.equal(excluded.lp, 0);
  assert.equal(excluded.credits, 0);
});

check('separate runs started in the same millisecond have distinct identities without extra gameplay RNG draws', () => {
  const originalNow = Date.now;
  let generatedDraws = 0;
  let explicitDraws = 0;
  try {
    Date.now = () => 1792540800000;
    const options = { now: '2026-10-21T00:00:00.000Z' };
    const first = engine.createNewState({ ...options, rng: () => { generatedDraws += 1; return 0.5; } });
    const second = engine.createNewState({ ...options, rng: () => { generatedDraws += 1; return 0.5; } });
    const explicit = engine.createNewState({ ...options, runId: 'legacy-preserved-run', rng: () => { explicitDraws += 1; return 0.5; } });
    assert.notEqual(first.runId, second.runId);
    assert.equal(generatedDraws, explicitDraws * 2);
    assert.equal(first.founderHistory.runId, first.runId);
    assert.equal(explicit.founderHistory.runId, explicit.runId);
    assert.equal(first.projectTradition.runId, first.runId);
    assert.equal(explicit.projectTradition.runId, explicit.runId);
    assert.deepEqual({ ...first, runId: explicit.runId,
      founderHistory: { ...first.founderHistory, runId: explicit.runId },
      lineage: { ...first.lineage, runId: explicit.runId },
      ancestralFaith: { ...first.ancestralFaith, runId: explicit.runId },
      projectTradition: { ...first.projectTradition, runId: explicit.runId } }, explicit);
    assert.equal(engine.normalizeState(explicit).runId, explicit.runId);
  } finally {
    Date.now = originalNow;
  }
});

check('a crypto-less runtime still separates same-millisecond runs without consuming gameplay RNG', () => {
  const originalNow = Date.now;
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  let draws = 0;
  try {
    Date.now = () => 1792540800000;
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    const options = { now: '2026-10-21T00:00:00.000Z', rng: () => { draws += 1; return 0.5; } };
    const first = engine.createNewState(options);
    const firstDraws = draws;
    const second = engine.createNewState(options);
    assert.notEqual(first.runId, second.runId);
    assert.equal(draws, firstDraws * 2);
    assert.equal(first.founderHistory.runId, first.runId);
    assert.equal(second.founderHistory.runId, second.runId);
    assert.equal(first.projectTradition.runId, first.runId);
    assert.equal(second.projectTradition.runId, second.runId);
    assert.deepEqual({ ...first, runId: second.runId,
      founderHistory: { ...first.founderHistory, runId: second.runId },
      lineage: { ...first.lineage, runId: second.runId },
      ancestralFaith: { ...first.ancestralFaith, runId: second.runId },
      projectTradition: { ...first.projectTradition, runId: second.runId } }, second);
  } finally {
    Date.now = originalNow;
    if (cryptoDescriptor) Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
    else delete globalThis.crypto;
  }
});

function persistenceHarness(state, options = {}) {
  const harness = {
    apiCalls: [],
    authSession: { scope: 'fixture', revision: 0, csrfToken: '' },
    cacheClears: [],
    userUpdates: [],
    handlers: options.handlers || {},
    refs: [],
    stateInitials: [],
    stateWrites: [],
  };
  globalThis.__primitiveArchivePersistenceHarness = harness;
  const writes = { actionResults: [], difficulties: [], states: [], toasts: [] };
  const controls = invokePersistenceHook({
    latestStateRef: options.latestStateRef || { current: state },
    replaceRun: options.replaceRun,
    setActionResult: (value) => writes.actionResults.push(value),
    setNewRunDifficulty: (value) => writes.difficulties.push(value),
    setState: (value) => writes.states.push(value),
    showToast: (value) => writes.toasts.push(value),
    state,
    token: options.token ?? 'test-token',
  });
  return { controls, harness, writes };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function checkAsync(name, run) {
  try {
    await run();
    checks.push(name);
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

check('an active run directs the player to archive completion when every real objective is ready', () => {
  const state = goalReadyFixture();
  assert.equal(engine.archiveVictorySummary(state).canComplete, true);
  const status = expectStatus(state, { canRecord: false, result: 'none', label: '진행 중' });
  assert.match(status.reason, /아카이브 완성/);
});

check('an active run with unfinished objectives directs the player to settle the run', () => {
  const status = expectStatus(fixture(), { canRecord: false, result: 'none', label: '진행 중' });
  assert.match(status.reason, /런 정산/);
});

check('an ended victorious run is recordable as a clear', () => {
  const state = goalReadyFixture({ ended: true, victory: true });
  expectStatus(state, { canRecord: true, result: 'clear', label: '아카이브 완성' });
});

check('an ended run with every companion dead is recordable as a failure', () => {
  const state = fixture({ ended: true, lineage: undefined, ancestralFaith: undefined, projectTradition: undefined,
    party: fixture().party.map((member) => ({ ...member, hp: 0 })) });
  expectStatus(state, { canRecord: true, result: 'fail', label: '실패' });
});

check('an ended unfinished run with survivors is recordable as an uncompleted settlement', () => {
  const state = fixture({ ended: true });
  expectStatus(state, { canRecord: true, result: 'none', label: '미완성 정산' });
});

check('a stale active flag cannot hide a total party loss', () => {
  const state = fixture({ ended: false, lineage: undefined, ancestralFaith: undefined, projectTradition: undefined,
    party: fixture().party.map((member) => ({ ...member, hp: 0 })) });
  expectStatus(state, { canRecord: true, result: 'fail', label: '실패' });
});

check('one or more living companions prevent an active run from being classified as failure', () => {
  // HP-only legacy result: do not invent a lifecycle death to classify it.
  const state = fixture({ lineage: undefined, ancestralFaith: undefined, projectTradition: undefined });
  state.party[0].hp = 0;
  expectStatus(state, { canRecord: false, result: 'none', label: '진행 중' });
});

check('classification reads frozen state without mutating the caller input', () => {
  const state = deepFreeze(fixture());
  const before = structuredClone(state);
  engine.runRecordStatus(state);
  assert.deepEqual(state, before);
});

check('archive completion records rewards once and remains classified as a clear', () => {
  const state = goalReadyFixture();
  const original = structuredClone(state);
  const completed = engine.completeArchiveAction(state);
  assert.equal(completed.ended, true);
  assert.equal(completed.victory, true);
  assert.equal(completed.meta.runsCompleted, original.meta.runsCompleted + 1);
  expectStatus(completed, { canRecord: true, result: 'clear' });

  const repeated = engine.completeArchiveAction(completed);
  assert.equal(repeated.meta.runsCompleted, completed.meta.runsCompleted);
  assert.equal(repeated.meta.perkPoints, completed.meta.perkPoints);
  assert.equal(repeated.meta.lifetimeScore, completed.meta.lifetimeScore);
  expectStatus(repeated, { canRecord: true, result: 'clear' });
  assert.deepEqual(state, original, 'Completion must not mutate the pre-completion state.');
});

check('ordinary settlement records a living unfinished run once and remains uncompleted', () => {
  const state = fixture();
  const original = structuredClone(state);
  const settled = engine.settleRunAction(state);
  assert.equal(settled.ended, true);
  assert.equal(settled.victory, false);
  assert.equal(settled.meta.runsCompleted, original.meta.runsCompleted + 1);
  expectStatus(settled, { canRecord: true, result: 'none', label: '미완성 정산' });

  const repeated = engine.settleRunAction(settled);
  assert.equal(repeated.meta.runsCompleted, settled.meta.runsCompleted);
  assert.equal(repeated.meta.perkPoints, settled.meta.perkPoints);
  assert.equal(repeated.meta.lifetimeScore, settled.meta.lifetimeScore);
  expectStatus(repeated, { canRecord: true, result: 'none' });
  assert.deepEqual(state, original, 'Settlement must not mutate the pre-settlement state.');
});

check('failure reward settlement is explicit, one-time and keeps the run classified as a failure', () => {
  const state = fixture({ ended: true, lineage: undefined, ancestralFaith: undefined, projectTradition: undefined,
    party: fixture().party.map((member) => ({ ...member, hp: 0 })) });
  const original = structuredClone(state);
  expectStatus(state, { canRecord: true, result: 'fail' });

  const settled = engine.settleRunAction(state);
  const award = Math.max(1, Math.floor(engine.scoreState(state) / 850));
  assert.equal(settled.ended, true);
  assert.equal(settled.victory, false);
  assert.equal(settled.meta.lastSettledRunId, state.runId);
  assert.equal(settled.meta.lastAward, award);
  assert.equal(settled.meta.perkPoints, state.meta.perkPoints + award);
  assert.equal(settled.meta.runsCompleted, state.meta.runsCompleted + 1);
  expectStatus(settled, { canRecord: true, result: 'fail', label: '실패' });

  const repeated = engine.settleRunAction(settled);
  assert.equal(repeated.meta.perkPoints, settled.meta.perkPoints);
  assert.equal(repeated.meta.runsCompleted, settled.meta.runsCompleted);
  assert.equal(repeated.meta.lifetimeScore, settled.meta.lifetimeScore);
  expectStatus(repeated, { canRecord: true, result: 'fail' });
  assert.deepEqual(state, original, 'Reward settlement must not mutate the unrecorded failed run.');
});

function renderRunTab(state, overrides = {}) {
  const difficulty = engine.difficultyRows().find((row) => row.key === state.difficulty) || engine.difficultyRows()[0];
  return renderToStaticMarkup(React.createElement(PrimitiveArchiveRunTab, {
    applyAction() {},
    completeRun() {},
    archiveVictory: engine.archiveVictorySummary(state),
    busy: '',
    currentDifficulty: difficulty,
    hydrated: true,
    newRunDifficulty: state.difficulty,
    recordRun() {},
    selectedDifficulty: difficulty,
    setNewRunDifficulty() {},
    startNewRun() {},
    state,
    token: 'fixture-token',
    ...overrides,
  }));
}

function actionButton(html, action) {
  return html.match(new RegExp(`<button[^>]*data-action="${action}"[^>]*>`))?.[0] || '';
}

check('the actual run-management panel disables recording until completion or settlement and enables terminal records', () => {
  const active = renderRunTab(fixture());
  assert.match(actionButton(active, 'archive'), /disabled/);
  assert.match(actionButton(active, 'archive'), /런 정산/);
  assert.doesNotMatch(actionButton(active, 'settle'), /disabled/);

  const ready = renderRunTab(goalReadyFixture());
  assert.match(actionButton(ready, 'archive'), /disabled/);
  assert.match(actionButton(ready, 'archive'), /아카이브 완성/);
  assert.doesNotMatch(actionButton(ready, 'complete'), /disabled/);
  assert.match(ready, /아카이브 완성/);

  const clear = renderRunTab(engine.completeArchiveAction(goalReadyFixture()));
  assert.doesNotMatch(actionButton(clear, 'archive'), /disabled/);
  assert.match(actionButton(clear, 'complete'), /disabled/);
  assert.match(actionButton(clear, 'settle'), /disabled/);

  const failed = fixture({ ended: true, lineage: undefined, ancestralFaith: undefined, projectTradition: undefined,
    party: fixture().party.map((member) => ({ ...member, hp: 0 })) });
  const failureHtml = renderRunTab(failed);
  assert.doesNotMatch(actionButton(failureHtml, 'archive'), /disabled/);
});

check('the records page describes the explicit Archive record action shown in the run panel', () => {
  const recordsPage = readFileSync(new URL('../src/app/games/records/page.js', import.meta.url), 'utf8');
  const notice = recordsPage.match(/className="game-records-note">([^<]+)</)?.[1] || '';
  assert.match(notice, /문명 아카이브는 런 종료 후 ‘런 기록·보상 받기’를 눌러 저장/);
  const clear = renderRunTab(engine.completeArchiveAction(goalReadyFixture()));
  assert.match(clear, />런 기록·보상 받기</);
  assert.match(clear, /비율은 연간 전환 이전의 일간 운영을 기준으로 합니다/);
});

check('the actual run-management panel locks new, record, completion and settlement controls during every persistence operation', () => {
  const activeReady = goalReadyFixture();
  const terminal = engine.completeArchiveAction(activeReady);
  for (const busy of ['save', 'load', 'record']) {
    const activeHtml = renderRunTab(activeReady, { busy });
    assert.match(actionButton(activeHtml, 'new'), /disabled/);
    assert.match(actionButton(activeHtml, 'archive'), /disabled/);
    assert.match(actionButton(activeHtml, 'complete'), /disabled/);
    assert.match(actionButton(activeHtml, 'settle'), /disabled/);

    const terminalHtml = renderRunTab(terminal, { busy });
    assert.match(actionButton(terminalHtml, 'new'), /disabled/);
    assert.match(actionButton(terminalHtml, 'archive'), /disabled/);
    assert.match(actionButton(terminalHtml, 'complete'), /disabled/);
    assert.match(actionButton(terminalHtml, 'settle'), /disabled/);
  }
});

check('the actual run-management panel keeps record disabled until hydration and authentication are both present', () => {
  const terminal = engine.completeArchiveAction(goalReadyFixture());
  assert.match(actionButton(renderRunTab(terminal, { hydrated: false }), 'archive'), /disabled/);
  assert.match(actionButton(renderRunTab(terminal, { token: '' }), 'archive'), /disabled/);
  assert.doesNotMatch(actionButton(renderRunTab(terminal, { hydrated: true, token: 'fixture-token' }), 'archive'), /disabled/);
});

check('the actual run-management panel offers explicit reward settlement after failure until that run has been settled', () => {
  const failed = fixture({ ended: true, lineage: undefined, ancestralFaith: undefined, projectTradition: undefined,
    party: fixture().party.map((member) => ({ ...member, hp: 0 })) });
  const failedHtml = renderRunTab(failed);
  assert.doesNotMatch(actionButton(failedHtml, 'settle'), /disabled/);
  assert.match(failedHtml, /런 보상 정산/);
  assert.doesNotMatch(actionButton(failedHtml, 'archive'), /disabled/);

  const settledFailure = engine.settleRunAction(failed);
  const settledHtml = renderRunTab(settledFailure);
  assert.match(actionButton(settledHtml, 'settle'), /disabled/);
  assert.doesNotMatch(actionButton(settledHtml, 'archive'), /disabled/);
  assert.equal(engine.runRecordStatus(settledFailure).result, 'fail');
});

await checkAsync('the real persistence hook blocks both active-run record paths without API or state writes', async () => {
  for (const [state, reason] of [
    [fixture(), /런 정산/],
    [goalReadyFixture(), /아카이브 완성/],
  ]) {
    const original = structuredClone(state);
    const { controls, harness, writes } = persistenceHarness(state);
    await controls.recordRun();
    assert.equal(harness.apiCalls.length, 0);
    assert.equal(writes.states.length, 0);
    assert.equal(writes.actionResults.length, 1);
    assert.match(writes.actionResults[0], reason);
    assert.deepEqual(state, original);
  }
});

await checkAsync('the real persistence hook sends the actual clear, failure and unfinished results with engine scores', async () => {
  const cases = [
    ['clear', engine.completeArchiveAction(goalReadyFixture())],
    ['fail', fixture({ ended: true, lineage: undefined, ancestralFaith: undefined, projectTradition: undefined,
    party: fixture().party.map((member) => ({ ...member, hp: 0 })) })],
    ['none', fixture({ ended: true })],
  ];
  for (const [result, state] of cases) {
    const original = structuredClone(state);
    const { controls, harness, writes } = persistenceHarness(state);
    await controls.recordRun();
    assert.equal(harness.apiCalls.length, 1);
    const [request] = harness.apiCalls;
    assert.equal(request.method, 'POST');
    assert.equal(request.path, '/game-records/primitive-archive');
    assert.equal(request.payload.result, result);
    assert.equal(request.payload.title, `문명 아카이브 · ${state.day}일 · ${engine.runRecordStatus(state).label}`);
    assert.equal(request.payload.mode, 'survival-loop');
    assert.equal(request.payload.score, engine.scoreState(state));
    assert.deepEqual(request.payload.payload.state, engine.normalizeState(state));
    assert.equal(harness.cacheClears[0], '/game-records');
    assert.equal(writes.states.length, 0);
    assert.deepEqual(state, original);
  }
});

await checkAsync('a rejected record leaves the run untouched and the same hook can retry successfully', async () => {
  let attempts = 0;
  const state = fixture({ ended: true });
  const original = structuredClone(state);
  const { controls, harness, writes } = persistenceHarness(state, {
    handlers: { POST: () => { attempts += 1; if (attempts === 1) throw new Error('offline fixture'); } },
  });
  await controls.recordRun();
  assert.equal(harness.apiCalls.length, 1);
  assert.match(writes.toasts.at(-1).message, /offline fixture/);
  assert.deepEqual(state, original);
  assert.equal(writes.states.length, 0);

  await controls.recordRun();
  assert.equal(harness.apiCalls.length, 2);
  assert.equal(attempts, 2);
  assert.equal(harness.cacheClears.at(-1), '/game-records');
  assert.deepEqual(state, original);
  assert.equal(writes.states.length, 0);
});

await checkAsync('a replayed server record reports the existing result without changing the run or inventing a second success', async () => {
  const state = fixture({ ended: true });
  const original = structuredClone(state);
  const { controls, harness, writes } = persistenceHarness(state, {
    handlers: { POST: () => ({ replayed: true, record: { id: 'existing-record' } }) },
  });
  await controls.recordRun();
  assert.equal(harness.apiCalls.length, 1);
  assert.equal(harness.apiCalls[0].payload.payload.state.runId, state.runId);
  assert.equal(harness.cacheClears.at(-1), '/game-records');
  assert.match(writes.actionResults.at(-1), /이미 저장/);
  assert.match(writes.toasts.at(-1).message, /중복 기록을 추가하지 않았/);
  assert.equal(writes.toasts.at(-1).tone, 'success');
  assert.equal(writes.states.length, 0);
  assert.deepEqual(state, original);
});

await checkAsync('server reward receipts update exact account balances and show the granted currencies without changing local perks', async () => {
  const state = engine.completeArchiveAction(goalReadyFixture());
  const before = structuredClone(state);
  const { controls, harness, writes } = persistenceHarness(state, {
    handlers: { POST: () => ({ rewards: { status: 'awarded', lp: 500, credits: 1000 }, userProgress: { lp: 517, credits: 1023 } }) },
  });
  await controls.recordRun();
  assert.deepEqual(harness.userUpdates, [{ patch: { lp: 517, credits: 1023 }, options: { session: harness.authSession } }]);
  assert.match(writes.actionResults.at(-1), /500 LP · 1,000 크레딧을 받았습니다/);
  assert.deepEqual(state, before);
  assert.ok(harness.cacheClears.includes('/perks'));
  assert.ok(harness.cacheClears.includes('/credits'));
  assert.ok(harness.cacheClears.includes('/public/users'));
  assert.match(writes.actionResults.at(-1), /현재 계정 잔액: 517 LP · 1,023 크레딧/);
});

await checkAsync('a repeated reward receipt uses the current consumed balance and does not claim another award', async () => {
  const { controls, harness, writes } = persistenceHarness(fixture({ ended: true }), {
    handlers: { POST: () => ({ replayed: true, rewards: { status: 'already_awarded', lp: 1500, credits: 3000 }, userProgress: { lp: 100, credits: 40 } }) },
  });
  await controls.recordRun();
  assert.deepEqual(harness.userUpdates[0].patch, { lp: 100, credits: 40 });
  assert.match(writes.actionResults.at(-1), /이미 지급/);
  assert.match(writes.actionResults.at(-1), /1,500 LP · 3,000 크레딧 보상/);
  assert.match(writes.actionResults.at(-1), /현재 계정 잔액: 100 LP · 40 크레딧/);
  assert.doesNotMatch(writes.actionResults.at(-1), /크레딧을 받았습니다/);
});

await checkAsync('daily-limit and excluded receipts explain the outcome without inventing a currency grant', async () => {
  for (const [status, pattern] of [['daily_limit', /내일 같은 런/], ['ineligible', /보상 대상이 아닙니다/]]) {
    const { controls, harness, writes } = persistenceHarness(fixture({ ended: true }), {
      handlers: { POST: () => ({ rewards: { status, lp: 0, credits: 0 } }) },
    });
    await controls.recordRun();
    assert.match(writes.actionResults.at(-1), pattern);
    assert.doesNotMatch(writes.actionResults.at(-1), /크레딧을 받았습니다/);
    assert.deepEqual(harness.userUpdates, []);
  }
});

await checkAsync('an old account reward response cannot change the new account balance or display its award', async () => {
  const request = deferred();
  const { controls, harness, writes } = persistenceHarness(fixture({ ended: true }), { handlers: { POST: () => request.promise } });
  const inFlight = controls.recordRun();
  harness.authSession = { scope: 'another-account', revision: 1, csrfToken: 'other' };
  request.resolve({ rewards: { status: 'awarded', lp: 1500, credits: 3000 }, userProgress: { lp: 1500, credits: 3000 } });
  await inFlight;
  assert.deepEqual(harness.userUpdates, []);
  assert.deepEqual(harness.cacheClears, []);
  assert.deepEqual(writes.toasts, []);
});

await checkAsync('a successful server save writes the captured run snapshot to the quick-save slot and reports success', async () => {
  const state = fixture({ runId: 'server-save-snapshot' });
  const original = structuredClone(state);
  const { controls, harness, writes } = persistenceHarness(state);
  await controls.saveRun();
  assert.equal(harness.apiCalls.length, 1);
  const [request] = harness.apiCalls;
  assert.equal(request.method, 'PUT');
  assert.equal(request.path, `/game-saves/${engine.GAME_SLUG}/${engine.QUICK_SAVE_SLOT}`);
  assert.equal(request.payload.version, engine.SAVE_VERSION);
  assert.equal(request.payload.saveName, `Civilization Archive Day ${state.day}`);
  assert.deepEqual(request.payload.summary, engine.summaryForState(state));
  assert.deepEqual(request.payload.payload.state, engine.normalizeState(state));
  assert.equal(typeof request.payload.lastPlayedAt, 'string');
  assert.ok(harness.stateWrites.includes('런을 저장했습니다.'));
  assert.equal(writes.actionResults.at(-1), '런을 서버 저장 슬롯에 저장했습니다.');
  assert.equal(writes.toasts.at(-1).tone, 'success');
  assert.match(writes.toasts.at(-1).message, /런을 저장했습니다/);
  assert.deepEqual(harness.cacheClears, ['/game-saves']);
  assert.deepEqual(state, original);
});

await checkAsync('a successful server load resolves the quick-save list entry and detail before replacing the run', async () => {
  const current = fixture({ runId: 'before-server-load' });
  const saved = fixture({ runId: 'saved-server-run', day: 7, ap: 1 });
  const replaced = [];
  const { controls, harness, writes } = persistenceHarness(current, {
    handlers: {
      GET: ({ path }) => path === `/game-saves?gameSlug=${engine.GAME_SLUG}`
        ? { saves: [{ id: 'quick-save-detail', slotKey: engine.QUICK_SAVE_SLOT }] }
        : { save: { version: engine.SAVE_VERSION, payload: { state: saved } } },
    },
    replaceRun: (nextState) => {
      replaced.push(nextState);
      return { ok: true };
    },
  });
  await controls.loadRun();
  assert.deepEqual(harness.apiCalls.map(({ method, path }) => [method, path]), [
    ['GET', `/game-saves?gameSlug=${engine.GAME_SLUG}`],
    ['GET', '/game-saves/quick-save-detail'],
  ]);
  assert.equal(replaced.length, 1);
  assert.deepEqual(replaced[0], engine.normalizeState(saved));
  assert.equal(writes.states.length, 0);
  assert.deepEqual(writes.difficulties, [saved.difficulty]);
  assert.equal(writes.actionResults.at(-1), saved.log?.[0] || '');
  assert.ok(harness.stateWrites.includes('저장된 런을 불러왔습니다.'));
  assert.equal(writes.toasts.at(-1).tone, 'success');
  assert.match(writes.toasts.at(-1).message, /불러왔습니다/);
});

await checkAsync('a delayed server-save response from a retired auth session is not applied to the current UI', async () => {
  const request = deferred();
  const state = fixture({ runId: 'auth-session-save' });
  const { controls, harness, writes } = persistenceHarness(state, {
    handlers: { PUT: () => request.promise },
  });
  const saving = controls.saveRun();
  assert.equal(harness.apiCalls.length, 1);
  harness.authSession = { scope: 'new-fixture-session', revision: 1, csrfToken: 'rotated' };
  request.resolve({ ok: true });
  await saving;
  assert.equal(writes.actionResults.length, 0);
  assert.equal(writes.toasts.length, 0);
  assert.deepEqual(harness.cacheClears, []);
});

await checkAsync('same-tick record calls and save/load attempts share the pending-operation lock', async () => {
  const request = deferred();
  const { controls, harness, writes } = persistenceHarness(fixture({ ended: true }), {
    handlers: { POST: () => request.promise },
  });
  const firstRecord = controls.recordRun();
  const duplicateRecord = controls.recordRun();
  await Promise.all([controls.saveRun(), controls.loadRun(), duplicateRecord]);
  assert.equal(harness.apiCalls.length, 1);
  assert.equal(harness.apiCalls[0].method, 'POST');
  assert.equal(writes.states.length, 0);
  request.resolve({ ok: true });
  await firstRecord;
  assert.equal(writes.states.length, 0);
});

await checkAsync('a delayed record of the previous run cannot settle or overwrite a newly started run', async () => {
  const request = deferred();
  const oldRun = fixture({ ended: true });
  const newRun = fixture({ runId: 'new-run-after-record-start', day: 1, ended: false, victory: false });
  const latestStateRef = { current: oldRun };
  let currentRun = newRun;
  const { controls, harness, writes } = persistenceHarness(oldRun, {
    handlers: { POST: () => request.promise },
    latestStateRef,
  });
  const recordInFlight = controls.recordRun();
  assert.equal(harness.apiCalls[0].payload.payload.state.runId, oldRun.runId);
  currentRun = newRun;
  latestStateRef.current = newRun;
  request.resolve({ ok: true });
  await recordInFlight;
  assert.equal(currentRun, newRun);
  assert.equal(currentRun.ended, false);
  assert.equal(currentRun.victory, false);
  assert.equal(writes.states.length, 0);
  assert.equal(writes.difficulties.length, 0);
  assert.equal(writes.actionResults.length, 0);
  assert.equal(writes.toasts.length, 0);
  assert.deepEqual(harness.cacheClears, []);
  assert.ok(!harness.stateWrites.includes(`${engine.runRecordStatus(oldRun).label} 결과를 전적에 기록했습니다.`));
  assert.deepEqual(oldRun, fixture({ ended: true }));
});

check('developer-adjusted runs earn no perks, add no lifetime score, cannot be recorded, and the flag survives switching the tools off', () => {
  const adjusted = engine.updateDeveloperToolsAction(fixture(), { enabled: true, guaranteedSuccess: true });
  assert.equal(adjusted.devTools.used, true, 'Turning on an adjustment must mark the run.');
  const switchedOff = engine.updateDeveloperToolsAction(adjusted, { enabled: false, guaranteedSuccess: false });
  assert.equal(switchedOff.devTools.used, true, 'Switching the tools off before settling must not clear the mark.');
  assert.equal(engine.resetDeveloperToolsAction(switchedOff).devTools.used, true, 'Resetting sliders must not clear the mark.');
  assert.equal(engine.normalizeState(JSON.parse(JSON.stringify(switchedOff))).devTools.used, true, 'The mark must survive a save round-trip.');

  const settled = engine.settleRunAction(switchedOff);
  assert.equal(settled.meta.perkPoints, switchedOff.meta.perkPoints);
  assert.equal(settled.meta.lifetimeScore, switchedOff.meta.lifetimeScore);
  assert.equal(settled.meta.lastAward, 0);
  expectStatus(settled, { canRecord: false, result: 'none', label: '기록 제외' });

  const completed = engine.completeArchiveAction(engine.updateDeveloperToolsAction(goalReadyFixture(), { enabled: true, actionBonuses: { gather: 0.2 } }));
  assert.equal(completed.victory, true);
  assert.equal(completed.meta.lastAward, 0);
  expectStatus(completed, { canRecord: false, result: 'clear', label: '기록 제외' });

  const next = engine.startNewRunFromMeta(switchedOff, { difficulty: 'normal' });
  assert.equal(next.devTools.used, false, 'A new run starts with a clean record mark.');
  assert.equal(next.devTools.enabled, false, 'A new run starts with the tools off.');

  const untouched = engine.updateDeveloperToolsAction(fixture(), { enabled: true });
  assert.equal(untouched.devTools.used, false, 'Opening the tools without any adjustment does not mark the run.');
});

console.log(JSON.stringify({ pass: failures.length === 0, checks: checks.length, failures }, null, 2));
if (failures.length) process.exitCode = 1;
