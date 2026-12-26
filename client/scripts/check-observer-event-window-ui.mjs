import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createHandlerHarness, useMemo, useRef, useState } from './lib/hook-handler-harness.mjs';

const mainStageUrl = new URL('../src/app/simulation/_components/SimulationMainStage.js', import.meta.url).href;
const sourceRootUrl = new URL('../src/', import.meta.url).href;
const harnessUrl = new URL('./lib/hook-handler-harness.mjs', import.meta.url).href;
const childNames = ['SimulationTeamObserverPanel', 'SimulationObserverBrief', 'SimulationPhaseHighlights', 'SimulationControlPanel',
  'SimulationLogPanel', 'SimulationMatchStatusPanel', 'SimulationMinimapPanel', 'SimulationPregameRosterSetup',
  'SimulationPregameBrief', 'SimulationPregameMapRulesSetup', 'SimulationWorldSpawnToolbar'];
const childUrls = new Map(childNames.map((name) => [new URL(`../src/app/simulation/_components/${name}.js`, import.meta.url).href, name]));
const measurements = { 'observer.eventWindow': 0, 'observer.teamModel': 0 };
globalThis.__observerWindowBuilds = 0;
globalThis.__observerModelBuilds = 0;
globalThis.__observerPanelProps = null;

registerHooks({ load(url, context, nextLoad) {
  if (childUrls.has(url)) {
    const name = childUrls.get(url);
    const capture = name === 'SimulationTeamObserverPanel'
      ? 'globalThis.__observerPanelProps = props;'
      : name === 'SimulationObserverBrief' ? 'globalThis.__observerBriefProps = props;' : '';
    return { format: 'module', shortCircuit: true,
      source: `export default function ${name}(props) { ${capture} return null; }` };
  }
  // Node parses every imported child, including JSX behind inactive UI branches.
  // Compile the real local import graph while keeping hook instrumentation local to MainStage.
  if (!url.startsWith(sourceRootUrl) || !/\.jsx?$/.test(url)) return nextLoad(url, context);
  let source = readFileSync(new URL(url), 'utf8');
  if (url === mainStageUrl) {
    source = source.replace("import { useEffect, useId, useMemo, useRef, useState } from 'react';",
      `import { useEffect, useMemo, useRef, useState } from '${harnessUrl}';\nconst useId = () => 'observer-window-test';`);
    source = source.replace("import { buildTeamObserverEventWindow, buildTeamObserverModel } from '../_lib/teamObserverRuntime';",
      `import { buildTeamObserverEventWindow as actualBuildTeamObserverEventWindow, buildTeamObserverModel as actualBuildTeamObserverModel } from '../_lib/teamObserverRuntime';\n` +
      `const buildTeamObserverEventWindow = (...args) => { globalThis.__observerWindowBuilds++; return actualBuildTeamObserverEventWindow(...args); };\n` +
      `const buildTeamObserverModel = (...args) => { globalThis.__observerModelBuilds++; return actualBuildTeamObserverModel(...args); };`);
    source = `const React = { Fragment: Symbol.for('observer-test.fragment'), createElement(type, props, ...children) {\n` +
      `  const nextProps = { ...(props || {}), children: children.length === 1 ? children[0] : children };\n` +
      `  return typeof type === 'function' ? type(nextProps) : { type, props: nextProps };\n} };\n` + source;
  }
  const transpiled = ts.transpileModule(source, { compilerOptions: {
    jsx: url === mainStageUrl ? ts.JsxEmit.React : ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  return { format: 'module', shortCircuit: true, source: transpiled };
} });

const { default: SimulationMainStage } = await import(mainStageUrl);
const { appendVisibleRunEvents, RUN_EVENT_VIEW_LIMIT } = await import('../src/app/simulation/_lib/logActionRuntime.js');
const { buildTeamObserverModel } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');
const { subscribeObserverWorkMeasurements } = await import('../src/app/simulation/_lib/observerWorkMeasurementRuntime.js');
const actor = (id, teamId, hp = 100) => ({ _id: id, name: id, teamId, hp, maxHp: 100, zoneId: 'a', inventory: [], equipped: {} });
const event = (kind, sec, who, itemName) => ({ kind, at: { sec, day: 1, phase: 'morning' }, who, itemName });
const runEvents = [event('craft', 1, 'a', '이전 경기 제작'), event('craft', 2, 'c', '팀원 제작')];
const props = {
  observedTeamId: 'team:1',
  setObservedTeamId(id) {
    props.observedTeamId = id;
    harness.dirty = true;
  },
  day: 1, phase: 'morning', matchSec: 2, survivors: [actor('a', 'team:1'), actor('c', 'team:1'), actor('b', 'team:2')], dead: [],
  runEvents, settings: {}, publicItems: [], killCounts: {}, assistCounts: {}, isGameOver: false, getZoneName: (id) => String(id),
  spawnState: { coreNodes: [] }, forbiddenNow: new Set(), zones: [], zoneEdges: [], zonePos: {}, activeMap: null,
  activeMapId: '', maps: [], logs: [], recentMoveTrails: [], recentPings: [], hyperloopDestIds: [],
  setAutoPlay() {}, setWinnerPredictionId() {}, handleMatchModeChange() {}, handleCharacterSkillsToggle() {},
  proceedPhaseGuarded() {}, updateAutoSpeed() {}, setUiModal() {}, setHyperloopDestId() {}, closeUiModal() {},
  selectLocalMap() {}, removeLocalMap() {}, saveLocalMap() {}, onLocalRulesChanged() {}, onToggleDevTools() {},
  getTeamStateForActor() { return null; }, doHyperloopJump() {},
};
const harness = createHandlerHarness(SimulationMainStage, props);
const stopProbe = subscribeObserverWorkMeasurements(() => 1, ({ name }) => {
  if (Object.hasOwn(measurements, name)) measurements[name]++;
});
const beforeBuilds = () => ({ window: globalThis.__observerWindowBuilds, model: globalThis.__observerModelBuilds });
const counts = () => ({ ...measurements });
const walk = (node, predicate, found = []) => {
  if (!node || typeof node !== 'object') return found;
  if (Array.isArray(node)) { node.forEach((item) => walk(item, predicate, found)); return found; }
  if (predicate(node)) found.push(node);
  walk(node.props?.children, predicate, found);
  return found;
};
const clickTab = (label) => {
  const tab = walk(harness.tree, (node) => node.type === 'button' && node.props?.role === 'tab'
    && node.props.children === label)[0];
  assert.ok(tab, `${label} observer tab exists in the real component tree`);
  tab.props.onClick();
  harness.flush();
};

try {
  harness.flush();
  assert.deepEqual(beforeBuilds(), { window: 1, model: 1 });
  assert.deepEqual(counts(), { 'observer.eventWindow': 1, 'observer.teamModel': 1 });
  assert.ok(globalThis.__observerPanelProps?.model?.recent.some((row) => /이전 경기 제작/.test(row.text)));

  for (let frame = 1; frame <= 20; frame++) {
    props.matchSec = 2 + frame;
    props.survivors = props.survivors.map((row) => ({ ...row, hp: Math.max(1, 100 - frame) }));
    harness.dirty = true;
    harness.flush();
  }
  assert.deepEqual(beforeBuilds(), { window: 1, model: 21 }, 'same event-array identity reuses one window while every frame rebuilds the live model');
  assert.equal(counts()['observer.eventWindow'], 1);
  assert.equal(counts()['observer.teamModel'], 21);
  assert.equal(globalThis.__observerPanelProps.model.members.find((row) => row.id === 'a').hp, 80);

  props.runEvents = [...props.runEvents, event('craft', 22, 'a', '교체 기록')];
  harness.dirty = true; harness.flush();
  assert.deepEqual(beforeBuilds(), { window: 2, model: 22 }, 'replacing the source array creates a fresh event window');
  assert.ok(globalThis.__observerPanelProps.model.recent.some((row) => /교체 기록/.test(row.text)));

  globalThis.__observerBriefProps.onTeamChange('team:2');
  harness.flush();
  assert.deepEqual(beforeBuilds(), { window: 3, model: 23 }, 'changing watched membership creates a fresh member-scoped window');
  assert.deepEqual(globalThis.__observerPanelProps.model.trackedActorIds, ['b']);

  const beforeHide = beforeBuilds();
  const beforeHideMeasures = counts();
  clickTab('경기 현황');
  assert.deepEqual(beforeBuilds(), beforeHide, 'non-team tabs do not construct the window or team model');
  assert.deepEqual(counts(), beforeHideMeasures, 'inactive tab memo branches skip both measured helpers');
  clickTab('전체 로그');
  assert.deepEqual(beforeBuilds(), beforeHide, 'logs tab also leaves both expensive builders unused');
  assert.deepEqual(counts(), beforeHideMeasures);
  clickTab('팀 관전');
  assert.deepEqual(beforeBuilds(), { window: 4, model: 24 }, 'returning to team observation builds a fresh window/model');
  assert.equal(counts()['observer.eventWindow'], beforeHideMeasures['observer.eventWindow'] + 1);
  assert.equal(counts()['observer.teamModel'], beforeHideMeasures['observer.teamModel'] + 1);

  props.runEvents = [event('craft', 1, 'b', '새 경기 기록')];
  props.matchSec = 1;
  harness.dirty = true; harness.flush();
  assert.deepEqual(beforeBuilds(), { window: 5, model: 25 }, 'new-match source replacement resets the indexed window');
  assert.ok(globalThis.__observerPanelProps.model.recent.some((row) => /새 경기 기록/.test(row.text)));
  assert.ok(globalThis.__observerPanelProps.model.recent.every((row) => !/이전 경기 제작|교체 기록/.test(row.text)));

  const otherTeamEvent = event('craft', 3, 'a', '다른 팀 기록');
  let membershipReads = 0;
  Object.defineProperty(otherTeamEvent, 'who', { get() { membershipReads++; return 'a'; } });
  const filler = Array.from({ length: RUN_EVENT_VIEW_LIMIT - 3 }, () => event('craft', 4, 'c', '다른 팀 작업'));
  props.runEvents = [event('craft', 1, 'b', '잘려 나가는 기록'), ...filler, otherTeamEvent,
    event('craft', 9, 'b', '최근 기록')];
  props.matchSec = 10;
  harness.dirty = true; harness.flush();
  assert.equal(membershipReads, 1);
  assert.equal(globalThis.__observerPanelProps.model.recent.length, 2);

  const late = { ...event('craft', 8, 'a', '늦게 들어온 지원'), helpers: ['b'] };
  props.runEvents = appendVisibleRunEvents(props.runEvents, [late, late]);
  assert.equal(props.runEvents.length, RUN_EVENT_VIEW_LIMIT);
  harness.dirty = true; harness.flush();
  assert.equal(membershipReads, 1, 'an unchanged event is classified once across publications');
  const baseline = buildTeamObserverModel({ ...props, events: props.runEvents, teamId: 'team:2', zoneName: props.getZoneName });
  assert.deepEqual(globalThis.__observerPanelProps.model, baseline, 'rollover and late same-time rows retain their full model and original indices');
  assert.deepEqual(baseline.recent.map(row => row.key), ['9:4997', '8:4999', '8:4998']);

  globalThis.__observerBriefProps.onTeamChange('team:1');
  harness.flush();
  assert.deepEqual(globalThis.__observerPanelProps.model,
    buildTeamObserverModel({ ...props, events: props.runEvents, teamId: 'team:1', zoneName: props.getZoneName }),
    'changing teams reclassifies retained snapshots');
  console.log(JSON.stringify({ scope: 'synthetic MainStage hook lifecycle', builderCalls: beforeBuilds(), measuredCallbacks: counts(), frames: 20 }));
  console.log('OBSERVER_EVENT_WINDOW_UI 8/8');
} finally {
  stopProbe();
  harness.unmount();
  delete globalThis.__observerPanelProps;
  delete globalThis.__observerBriefProps;
}
