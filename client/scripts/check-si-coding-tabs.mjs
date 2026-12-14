import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToReadableStream } from 'react-dom/server';
import ts from 'typescript';

const games = new URL('../src/app/games/', import.meta.url);
const workspace = new URL('si-coding-sim/_components/SiCodingSimFeatureTabs.js', games).href;
const shell = new URL('_components/GamePlayShell.js', games).href;
const ids = ['field', 'tasks', 'docs', 'code', 'career', 'audit', 'advanced'];
const requested = [];
const stub = source => ({ url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true });

// Run the actual tab list and selection logic. Observe imports at the panel boundary.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === workspace) {
      if (specifier === '../../_components/GamePlayShell') return { url: shell, shortCircuit: true };
      const match = specifier.match(/^\.\/SiCoding(\w+)Tab$/);
      if (match) {
        const id = match[1].toLowerCase();
        requested.push(id);
        return stub(`export default props => 'opened-${id}-' + props.state.runId;`);
      }
    }
    if (context.parentURL === shell) {
      if (['../../../components/SiteHeader', './GameActionIcon'].includes(specifier)) return stub('export default () => null;');
      if (specifier === '../_lib/useGameSfx') return stub('export const useGameSfxEventHandlers = () => ({});');
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url !== workspace && url !== shell) return next(url, context);
    const source = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
    }).outputText;
    return { format: 'module', shortCircuit: true, source };
  },
});

try {
  const { default: Tabs } = await import(workspace);
  assert.deepEqual(requested, ['field']);
  for (const [index, activeFeatureTabId] of [...ids, 'field', 'code'].entries()) {
    const stream = await renderToReadableStream(React.createElement(Tabs, {
      activeFeatureTabId, state: { runId: index, taskOutcomes: {} }, activeTasks: [],
      filteredRows: [], revealedHints: [], rows: [], submissionComparison: { deliveryScore: 5 },
      profileSummary: { career: { rankTitle: '초급' } },
    }));
    await stream.allReady;
    const html = await new Response(stream).text();
    assert.deepEqual(requested, ids.slice(0, index + 1));
    assert.equal(html.match(/role="tab"/g)?.length, ids.length);
    assert.ok(html.includes('id="game-feature-panel-' + activeFeatureTabId + '"'));
    assert.deepEqual(html.match(/opened-\w+-\d+/g), ['opened-' + activeFeatureTabId + '-' + index]);
  }
  console.log('PASS SI coding loads the field first, then only the requested tabs, with fresh props on return.');
} finally {
  hooks.deregister();
}
