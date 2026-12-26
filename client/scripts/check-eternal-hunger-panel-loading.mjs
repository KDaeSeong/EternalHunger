import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

// Record actual Node module requests from the two entry views. Do not render
// the panel contents, open storage or start a game to test the loading gates.
const base = new URL('../src/app/simulation/_components/', import.meta.url);
const entries = ['SimulationPageView', 'SimulationPregameRosterSetup', 'SimulationPregameBrief'];
const panels = ['SimulationObserverPerformancePanel', 'SimulationMarketPanel',
  'SimulationSurvivorBoard', 'SimulationResultModal', 'SimulationLocalCharacterEditor'];
const requests = [];
const substitutes = new Map([
  ['SiteHeader', 'export default () => null'],
  ['GameBgmProvider', 'export const useGameBgm = () => ({})'],
  ['useGameSfx', 'export const useGameSfxEventHandlers = () => ({})'],
  ['GameActionIcon', 'export default () => null'],
  ['SimulationReplayHistory', 'export default () => "history"'],
  ['SimulationGameScreen', 'export default props => props.observerPerformancePanel'],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (['next/dynamic', 'next/image'].includes(specifier)) return nextResolve(`${specifier}.js`, context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const name = url.split('/').at(-1).replace(/\.js$/, '');
    const stub = source => ({ format: 'module', shortCircuit: true, source });
    if (name === 'simulationPregameBrief.css') return stub('');
    if (substitutes.has(name)) return stub(substitutes.get(name));
    if (!url.startsWith(base.href)) return nextLoad(url, context);
    if (panels.includes(name)) {
      requests.push(name);
      return stub('export default () => null');
    }
    if (!entries.includes(name)) return nextLoad(url, context);
    return stub(ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
    }).outputText);
  },
});
const { default: View } = await import(new URL('SimulationPageView.js', base));
const { default: Roster } = await import(new URL('SimulationPregameRosterSetup.js', base));
const render = async (props, expected = []) => {
  const html = renderToStaticMarkup(React.createElement(View, { day: 0, phase: 'morning', ...props }));
  assert.match(html, /history/, 'Replay and evaluation controls remain mounted');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests.splice(0), expected, JSON.stringify(props));
};
renderToStaticMarkup(React.createElement(Roster, { day: 0, matchSec: 0, survivors: [] }));
await render({});
await render({ evaluationMode: true });
await render({ day: 1, replayMode: true });
await render({ day: 5, isGameOver: true, showResultModal: false });
await render({ showMarketPanel: true }, ['SimulationMarketPanel']);
await render({ uiModal: 'chars' }, ['SimulationSurvivorBoard']);
await render({ day: 5, evaluationMode: true, isGameOver: true, showResultModal: true }, ['SimulationResultModal']);
try {
  globalThis.window = { location: { search: '?perfProbe=1' } };
  await render({ evaluationMode: true, replayMode: true }, ['SimulationObserverPerformancePanel']);
} finally {
  delete globalThis.window;
}
console.log('PASS Eternal Hunger panel loading gates (Node render and module requests, no browser or account)');
