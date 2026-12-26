import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const pageUrl = new URL('../src/app/simulation/page.js', import.meta.url).href;
const hookUrl = new URL('../src/hooks/useGameplayPerks.js', import.meta.url).href;
const moduleUrl = source => ({ shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) });
const account = moduleUrl(`
  export const AUTH_SYNC_EVENT = 'fixture-auth-change';
  export const getUser = () => { globalThis.__perkProbe.reads++; return { id: 'fixture' }; };
  export const getToken = () => { globalThis.__perkProbe.reads++; return 'fixture'; };
  export const captureAuthSession = () => { globalThis.__perkProbe.reads++; return { scope: 'fixture' }; };
  export const isCurrentAuthSession = () => { globalThis.__perkProbe.reads++; return true; };
  export const apiGet = () => { globalThis.__perkProbe.requests++; throw Error('unexpected network'); };
`);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === hookUrl && specifier === '../utils/api') return account;
    if (context.parentURL === pageUrl) {
      if (specifier === './_lib/useSimulationPageController') return moduleUrl(
        'export const useSimulationPageController = props => globalThis.__perkProbe.useController(props);');
      if (specifier === './_components/useObserverMemoryLifetime') return moduleUrl('export const useObserverMemoryLifetime = () => {};');
      if (specifier.startsWith('./_components/') || specifier.endsWith('.css')) return moduleUrl('export default () => null;');
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url !== pageUrl) return nextLoad(url, context);
    // The page's session cell survives repeated static renders. Its actual
    // onReplay/onVariant callbacks choose the mode and record. React renders
    // the production provider and resolves the production hook's useContext.
    const source = readFileSync(new URL(url), 'utf8').replace("import { useState } from 'react';",
      'const useState = initial => [globalThis.__perkProbe.session ||= initial, update => { globalThis.__perkProbe.session = update(globalThis.__perkProbe.session); }];');
    return { shortCircuit: true, format: 'module', source: ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
    }).outputText };
  },
});
const { default: useGameplayPerks } = await import(hookUrl);
const { default: Page } = await import(pageUrl);
const record = { id: 'fixture', input: { sponsorPerkSnapshot: { teamId: 'team:4', codes: ['PLAY_EH_START_SPONSOR'] } } };
const original = structuredClone(record);
let observed;
const probe = { reads: 0, requests: 0, session: null, useController(props) {
  observed = { props, snapshot: useGameplayPerks('eternal-hunger') };
  return { hasHydrated: true, pageViewProps: {} };
} };
globalThis.__perkProbe = probe;
try {
  for (const evaluationMode of [false, true]) {
    probe.session = null;
    for (const mode of ['new', 'replay', 'variant']) {
      if (mode === 'replay') observed.props.onReplay(record);
      if (mode === 'variant') observed.props.onVariant(record);
      probe.reads = 0;
      renderToStaticMarkup(createElement(Page, { evaluationMode }));
      assert.equal(probe.session.mode, mode);
      assert.equal(observed.props.replayRecord, mode === 'replay' ? record : null);
      assert.equal(observed.props.draftRecord, mode === 'variant' ? record : null);
      if (evaluationMode || mode === 'replay') {
        assert.equal(observed.snapshot.status, 'guest');
        assert.deepEqual(await observed.snapshot.captureForNewRun(), []);
        assert.deepEqual((await observed.snapshot.refresh()).equippedCodes, []);
        assert.equal(probe.reads, 0);
      } else {
        assert.equal(observed.snapshot.status, 'loading');
        assert.ok(probe.reads > 0);
      }
      assert.deepEqual(record, original);
      assert.equal(probe.requests, 0);
      console.log('PASS', evaluationMode ? 'evaluation' : 'ordinary', mode, observed.snapshot.status);
    }
  }
} finally { delete globalThis.__perkProbe; }
