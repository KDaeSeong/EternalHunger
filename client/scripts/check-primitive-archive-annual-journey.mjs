import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const nextImage = require('next/image');
globalThis.__archiveJourneyImage = nextImage.default || nextImage;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/image') return { url: 'data:text/javascript,export default globalThis.__archiveJourneyImage;', shortCircuit: true };
    if (specifier.startsWith('next/')) return { url: pathToFileURL(require.resolve(specifier)).href, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.includes('/src/') || !url.includes('/_components/') || !url.endsWith('.js')) return next(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
    }).outputText };
  },
});

const engine = await import('../src/app/games/primitive-archive/_lib/primitiveArchiveEngine.js');
const checkpoint = await import('../src/app/games/primitive-archive/_lib/primitiveArchiveCheckpoint.js');
const faith = await import('../src/app/games/primitive-archive/_lib/primitiveArchiveAncestralFaith.js');
const { default: FoundersTab } = await import('../src/app/games/primitive-archive/_components/PrimitiveArchiveFoundersTab.js');

const stamp = state => ({ runId: state.runId, day: state.day, ap: state.ap, updatedAt: state.updatedAt,
  completedYears: state.calendar?.completedYears ?? null });
const enter = state => engine.startAnnualSettlementAction(state, stamp(state));
const year = state => engine.runSettlementYearAction(state, stamp(state));
const batch = state => engine.runSettlementYearsAction(state, stamp(state));
const gameState = state => ({ ...state, updatedAt: null });

function savedRun(state) {
  const entries = new Map();
  const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  const owner = 'annual-journey';
  const written = checkpoint.writeCheckpoint(storage, owner, state, { expectedRevision: 0 });
  assert.equal(written.status, 'ready', written.error);
  const loaded = checkpoint.readCheckpoint(storage, owner);
  assert.equal(loaded.status, 'ready');
  const restored = engine.normalizeState(loaded.checkpoint.current);
  const expected = engine.normalizeState(state);
  const fields = new Set([...Object.keys(expected), ...Object.keys(restored)]);
  assert.deepEqual([...fields].filter(key => !isDeepStrictEqual(restored[key], expected[key])), [], 'restore changed state fields');
  return restored;
}

function annualFixture(runId, food, job = 'scholar') {
  const state = engine.createNewState({ difficulty: 'normal', runId, rng: () => 0.5 });
  state.research.completed = { ...state.research.completed, SETTLEMENT: true, FOOD_STORAGE: true, GATHERING: true };
  state.camp.shelterLevel = 1;
  state.tribe.population = 8;
  state.tribe.assignments = Object.fromEntries(engine.TRIBE_JOBS.map(row => [row.id, row.id === job ? 8 : 0]));
  state.inventory = { berry: food, wood: 20, fiber: 20 };
  state.projects.selectedProjectId = '';
  return enter(state);
}

function check(label, run) {
  run();
  console.log(`PASS ${label}`);
}

check('unsafe first year stays entirely unspent; a later unsafe year keeps only completed real receipts', () => {
  const source = annualFixture('batch-food', 0);
  const before = structuredClone(source);
  const unsafe = batch(source);
  const single = year(source);
  assert.equal(unsafe.state, source);
  assert.deepEqual(source, before);
  assert.deepEqual(unsafe.records, []);
  const { foodNeed, foodProvided, shortage } = single.tribe.lastProduction;
  assert.equal(engine.annualSettlementSummary(source).plan.shortage, shortage);
  assert.deepEqual(unsafe.stops, [{ kind: 'food', year: 1, foodNeed, foodProvided, shortage }]);
  assert.ok(shortage > 0);
  assert.ok(single.tribe.morale < source.tribe.morale);

  const enoughForOne = annualFixture('batch-one-safe-year', foodNeed);
  const stopped = batch(enoughForOne);
  assert.equal(stopped.records.length, 1);
  assert.equal(stopped.stops[0].kind, 'food');
  assert.equal(stopped.stops[0].year, 2);
  assert.deepEqual(gameState(stopped.state), gameState(year(enoughForOne)));
});

check('a real project food reward feeds the current year and construction stops the batch at completion', () => {
  const source = annualFixture('batch-project-food', 1, 'builder');
  source.projects.selectedProjectId = 'drying-rack';
  source.projects.resourceCommitted['drying-rack'] = true;
  source.projects.progress['drying-rack'] = 4;
  const result = batch(source);
  assert.equal(engine.annualSettlementSummary(source).plan.shortage, 0);
  assert.equal(result.state.calendar.completedYears, 1);
  assert.equal(result.state.projects.completed['drying-rack'], true);
  assert.equal(result.records[0].receipt.shortage, 0);
  assert.equal(result.records[0].receipt.foodSpent.jerky, 1);
  assert.deepEqual(result.stops, [{ kind: 'project', year: 1, projects: [{ id: 'drying-rack', name: '공동 건조대' }] }]);
  assert.deepEqual(gameState(result.state), gameState(year(source)));
});

check('five quiet annual settlements equal five single actions and a stale stamp cannot run a second batch', () => {
  const source = annualFixture('batch-quiet', 100);
  assert.notEqual(source.civics.completed.STATE_WORKFORCE, true);
  assert.ok(engine.tribeSummary(source).workPolicy.options.find(row => row.id === 'research').canSelect);
  const result = batch(source);
  const count = engine.ANNUAL_OPERATION_LIMIT;
  let singles = source;
  for (let i = 0; i < count; i++) singles = year(singles);
  assert.equal(result.records.length, count);
  assert.deepEqual(result.stops, [{ kind: 'limit', year: count }]);
  assert.deepEqual(gameState(result.state), gameState(singles));
  const duplicate = engine.runSettlementYearsAction(result.state, stamp(source));
  assert.deepEqual(duplicate, { state: result.state, records: [], stops: [] });
  assert.equal(savedRun(result.state).calendar.completedYears, count);
});

check('historical receipts restore without inferred comparisons and malformed comparison data is rejected', () => {
  const source = year(annualFixture('batch-policy-receipt', 100));
  const old = structuredClone(source);
  delete old.tribe.lastProduction.policyComparison;
  assert.equal(Object.hasOwn(savedRun(old).tribe.lastProduction, 'policyComparison'), false);
  const invalid = structuredClone(source);
  invalid.tribe.lastProduction.policyComparison.balanced.foodStock = -1;
  assert.equal(checkpoint.isValidRunState(invalid), false);
  assert.throws(() => engine.normalizeState(invalid), RangeError);
  const misplaced = structuredClone(source);
  misplaced.tribe.lastProduction.day -= 1;
  assert.equal(checkpoint.isValidRunState(misplaced), false);
});

function freshToSettlement(initialSeed) {
  let seed = initialSeed;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  let state = engine.createNewState({ difficulty: 'normal', rng, runId: `annual-journey-${initialSeed}` });
  const founders = state.party.map(actor => actor.id);
  for (let step = 0; step < 120 && !state.ended && !engine.annualSettlementSummary(state).canStart; step++) {
    state = engine.runAutoDayAction(state, { rng });
  }
  assert.ok(!state.ended && state.day > 3 && engine.annualSettlementSummary(state).canStart);
  assert.deepEqual(state.party.filter(actor => actor.hp > 0).map(actor => actor.id), founders);
  return enter(savedRun(state));
}

function firstPolicyResult(source, selectedPolicy) {
  assert.equal(source.calendar.completedYears, 0);
  const before = structuredClone(source);
  const comparison = engine.annualWorkPolicyComparison(source);
  const expected = comparison.policies.find(row => row.id === selectedPolicy);
  const balancedForecast = comparison.policies.find(row => row.id === 'balanced');
  const balancedRun = year(source);
  const chosenRun = year(engine.changeTribeWorkPolicyAction(source, selectedPolicy));
  const actual = chosenRun.tribe.lastProduction;
  assert.equal(actual.workPolicy, selectedPolicy);
  const counterfactual = actual.policyComparison.balanced;
  assert.deepEqual(counterfactual, balancedRun.tribe.lastProduction.policyComparison.balanced);
  assert.deepEqual(counterfactual.gains, balancedRun.tribe.lastProduction.gains);
  assert.equal(counterfactual.projectWork, balancedForecast.receipt.projectWork);
  assert.equal(counterfactual.researchPoints, balancedForecast.receipt.researchPoints);
  assert.equal(actual.projectWork, expected.receipt.projectWork);
  assert.equal(actual.researchPoints, expected.receipt.researchPoints);
  assert.notDeepEqual([actual.projectWork, actual.researchPoints], [counterfactual.projectWork, counterfactual.researchPoints]);
  assert.deepEqual(source, before);
  return savedRun(chosenRun);
}

function advanceToFirstHandover(source, founderId) {
  let state = engine.changeTribeWorkPolicyAction(source, 'balanced');
  let prepared = false;
  let pausedAt = 0;
  for (let attempt = 0; attempt < 24 && state.calendar.completedYears < 25; attempt++) {
    const result = batch(state);
    assert.ok(result.records.length <= engine.ANNUAL_OPERATION_LIMIT);
    assert.ok(result.stops.every(stop => stop.kind !== 'food'), 'these managed campaign fixtures have enough food');
    state = result.state;
    if (!prepared && result.stops.some(stop => stop.kind === 'succession')) {
      pausedAt = state.calendar.completedYears;
      assert.equal(pausedAt, 20);
      state = savedRun(state);
      state = engine.prepareSuccessorAction(state, founderId);
      prepared = state.lineage.prepared.some(row => row.mentorId === founderId);
      assert.ok(prepared);
    }
    if (!result.records.length) {
      assert.ok(result.stops.some(stop => stop.kind === 'succession'));
      state = year(state);
    }
    if (result.stops.some(stop => stop.kind === 'handover')) {
      assert.equal(state.calendar.completedYears, 25);
      assert.equal(pausedAt, 20);
      const handover = engine.annualSettlementSummary(state).handovers.find(row => row.actorId === founderId);
      assert.equal(handover.year, 25);
      return savedRun(state);
    }
  }
  assert.fail('the natural campaign must stop at the first actual handover');
}

function applyRetiredFounderTeaching(state, founderId) {
  const founder = state.lineage.members.find(row => row.actorId === founderId);
  const heirId = founder.successorId;
  assert.equal(founder.stage, 'retired');
  assert.ok(state.party.some(actor => actor.id === heirId));
  const card = engine.ancestralFaithRows(state, heirId).find(row => row.founderId === founderId);
  assert.equal(card.status, 'retired');
  assert.equal(card.ready, true);
  assert.equal(Number(state.inventory.berry || 0), 0, 'campaign uses actual other stored food');
  const unheated = { ...state, camp: { ...state.camp, fuel: 0 } };
  assert.equal(faith.runAncestralRite(unheated, { actorId: heirId, founderId, domain: 'craft' }).ok, true);
  assert.equal(faith.runAncestralRite(state, { actorId: heirId, founderId, domain: 'gather' }).ok, false);

  const job = Object.keys(state.tribe.assignments).find(id => id !== 'artisan' && state.tribe.assignments[id] > 0);
  state = engine.transferTribeWorkerAction(state, job, 'artisan');
  state = engine.configureTribeProcessAction(state, { actionId: 'annual_twine', targetStock: (state.inventory.twine || 0) + 4 });
  const paid = faith.runAncestralRite(state, { actorId: heirId, founderId, domain: 'craft' });
  assert.ok(paid.ok);
  assert.notEqual(paid.cost.itemId, 'berry');
  assert.equal(paid.state.inventory[paid.cost.itemId], state.inventory[paid.cost.itemId] - 1);
  state = engine.ancestralRiteAction(state, heirId, founderId, 'craft');
  assert.deepEqual(state.inventory, paid.state.inventory);
  assert.equal(engine.processingTraditionSummary(state, heirId).canReserve, true);
  const settled = savedRun(year(savedRun(engine.reserveProcessingTraditionAction(state, heirId))));
  assert.equal(settled.calendar.completedYears, 26);
  assert.equal(settled.tribe.lastProduction.processing.bonusBatches, 1);
  assert.equal(settled.tribe.lastProduction.processing.spent.fiber, 4);
  assert.ok(settled.projectTradition.processingRecords.some(row => row.founderId === founderId && row.appliedBatches === 1));
  assert.ok(settled.projectTradition.processingRecords.every(row => row.founderId !== heirId));
  const html = renderToStaticMarkup(React.createElement(FoundersTab, { state: settled,
    annual: engine.annualSettlementSummary(settled), lineage: engine.lineageSummary(settled), foundersRows: engine.founderHistoryRows(settled) }));
  const recordId = `id="primitive-archive-person-${encodeURIComponent(founderId)}"`;
  const recordStart = html.indexOf(recordId);
  assert.ok(recordStart >= 0);
  const founderRecord = html.slice(recordStart, html.indexOf('</details>', recordStart));
  assert.match(founderRecord, /노아의 실제 전승 기여/);
  assert.match(founderRecord, /실제 전승 추가 1묶음/);
  assert.equal([...html.matchAll(/실제 전승 추가 1묶음/g)].length, 1);
}

const originalRandom = Math.random;
Math.random = () => { throw new Error('annual journey requested ambient randomness'); };
try {
  for (const [seed, selectedPolicy] of [[7, 'research'], [17, 'research'], [29, 'construction']]) {
    const settled = freshToSettlement(seed);
    const first = firstPolicyResult(settled, selectedPolicy);
    const retired = advanceToFirstHandover(first, 'noa');
    applyRetiredFounderTeaching(retired, 'noa');
    const { projectWork, researchPoints, policyComparison } = first.tribe.lastProduction;
    console.log(JSON.stringify({ seed, settlementDay: settled.day, firstPolicy: selectedPolicy, projectWork, researchPoints,
      balancedWork: policyComparison.balanced.projectWork, balancedResearch: policyComparison.balanced.researchPoints,
      handoverYear: 25, attributedProcessingYear: 26 }));
  }
} finally {
  Math.random = originalRandom;
}
