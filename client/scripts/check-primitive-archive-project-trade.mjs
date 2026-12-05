import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const nextImage = require('next/image');
globalThis.__projectTradeTestImage = nextImage.default || nextImage;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/image') return { url: 'data:text/javascript,export default globalThis.__projectTradeTestImage;', shortCircuit: true };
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

const base = new URL('../src/app/games/primitive-archive/', import.meta.url);
const engine = await import(new URL('_lib/primitiveArchiveEngine.js', base));
const data = await import(new URL('_lib/primitiveArchiveData.js', base));
const checkpoint = await import(new URL('_lib/primitiveArchiveCheckpoint.js', base));
const { ANNUAL_GRAIN_TRADE_OFFER } = await import(new URL('_lib/primitiveArchiveTradeRoute.js', base));
const { OUTPOST_CONSTRUCTION_COST } = await import(new URL('_lib/primitiveArchiveOutpost.js', base));
const { default: TradeRoute } = await import(new URL('_components/PrimitiveArchiveTradeRoute.js', base));
const { default: TribeTab } = await import(new URL('_components/PrimitiveArchiveTribeTab.js', base));
const { default: MonumentControl } = await import(new URL('_components/PrimitiveArchiveMonumentControl.js', base));
const { default: AnnualOperations } = await import(new URL('_components/PrimitiveArchiveAnnualOperations.js', base));
const { default: WorkerComparison } = await import(new URL('_components/PrimitiveArchiveWorkerComparison.js', base));
const { default: WorldMap } = await import(new URL('_components/PrimitiveArchiveWorldMap.js', base));

const ROUTE = 'early-modern-trade-route';
const WORKS = data.IRRIGATION_PROJECT_ID;
const MONUMENT = data.STONE_MONUMENT_PROJECT_ID;
const SUPPLIER = 'river-clay';
const CIVIC_IDS = new Set(data.CIVIC_TREE.map(row => row.id));
const TECHNOLOGIES = new Map(data.TECH_TREE.map(row => [row.id, row]));
const stamp = state => ({ runId: state.runId, day: state.day, ap: state.ap, updatedAt: state.updatedAt,
  completedYears: state.calendar?.completedYears ?? null });
const year = state => engine.runSettlementYearAction(state, stamp(state));
const completedResearch = (state, id) => Boolean(state.research.completed[id] || state.civics.completed[id]);
const withTrade = (state, fromJobId) => engine.configureAnnualTradeRouteAction(state, { rivalId: SUPPLIER, fromJobId });

function findPrerequisite(state, target) {
  if (completedResearch(state, target)) return '';
  for (const prerequisite of TECHNOLOGIES.get(target).prereqs || []) {
    const pending = findPrerequisite(state, prerequisite);
    if (pending) return pending;
  }
  return target;
}

function checkpointRoundTrip(state) {
  const storageMap = new Map();
  const storage = { getItem: key => storageMap.get(key) ?? null, setItem: (key, value) => storageMap.set(key, value) };
  const written = checkpoint.writeCheckpoint(storage, 'project-trade-test', state, { expectedRevision: 0 });
  assert.equal(written.status, 'ready', written.error);
  const loaded = checkpoint.readCheckpoint(storage, 'project-trade-test');
  assert.equal(loaded.status, 'ready');
  const restored = engine.normalizeState(loaded.checkpoint.current);
  assert.deepEqual(restored, engine.normalizeState(state));
  return restored;
}

function startNaturalCampaign() {
  let seed = 7;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  let state = engine.createNewState({ difficulty: 'normal', rng, runId: 'project-trade-seed-7' });
  for (let step = 0; step < 120 && !state.ended && !engine.annualSettlementSummary(state).canStart; step++) {
    state = engine.runAutoDayAction(state, { rng });
  }
  assert.ok(engine.annualSettlementSummary(state).canStart);
  const settlementDay = state.day;
  state = engine.startAnnualSettlementAction(state, stamp(state));
  state = engine.changeTribeWorkPolicyAction(state, 'research');
  let handoverYear = null;
  for (let turn = 0; turn < 75 && !state.ended && !state.projects.completed[ROUTE]; turn++) {
    const elapsed = state.calendar.completedYears;
    if (elapsed === 20) {
      state = engine.prepareSuccessorAction(state, 'noa');
      assert.ok(state.lineage.prepared.some(row => row.mentorId === 'noa'));
    }
    if (elapsed === 25) {
      const handover = engine.annualSettlementSummary(state).handovers.find(row => row.actorId === 'noa');
      assert.equal(handover?.year, 25);
      handoverYear = handover.year;
      state = checkpointRoundTrip(state);
    }
    if (elapsed >= 25 && completedResearch(state, 'OCEANIC_CARTOGRAPHY')) {
      if (state.projects.selectedProjectId !== ROUTE) {
        state = engine.selectProjectAction(state, ROUTE);
        state = engine.changeTribeWorkPolicyAction(state, 'construction');
      }
    } else {
      const actor = state.party.find(row => row.hp > 0 && row.role === '제작') || state.party.find(row => row.hp > 0);
      while (state.ap > 0) {
        const id = findPrerequisite(state, 'OCEANIC_CARTOGRAPHY');
        if (!id) break;
        const previousAp = state.ap;
        if (CIVIC_IDS.has(id)) {
          if (state.civics.selectedCivicId !== id) state = engine.selectCivicAction(state, id);
          state = engine.runCivicAction(state, actor.id, { rng });
        } else {
          if (state.research.selectedTechId !== id) state = engine.selectTechAction(state, id);
          state = engine.runResearchAction(state, actor.id, { rng });
        }
        assert.ok(state.ap < previousAp, `${id} must use the real available research action`);
      }
    }
    state = year(state);
  }
  assert.equal(handoverYear, 25);
  assert.equal(state.projects.completed[ROUTE], true);
  assert.equal(state.projects.resourceCommitted[ROUTE], true);
  assert.ok(state.calendar.completedYears > handoverYear);
  assert.equal(state.diplomacy.contacts[SUPPLIER].known, false);
  const unknown = engine.annualTradeRouteSummary(state);
  assert.ok(unknown.rivals.every(row => row.id !== SUPPLIER));

  state = engine.selectRegionAction(state, 'river-ford');
  const successor = state.lineage.members.find(row => row.actorId === 'noa').successorId;
  for (let step = 0; step < 4 && !state.diplomacy.contacts[SUPPLIER].known && state.ap > 0; step++) {
    state = engine.runUtilityAction(state, successor, 'survey', { rng });
  }
  assert.equal(state.diplomacy.contacts[SUPPLIER].known, true);
  assert.equal(state.exploration.revealed['clay-bank'], true);
  state = engine.selectProjectAction(state, WORKS);
  for (const [from, to] of [['builder', 'scholar'], ['hunter', 'builder'], ['forager', 'scholar']]) {
    state = engine.transferTribeWorkerAction(state, from, to);
  }
  assert.equal(state.tribe.assignments.builder, 3);
  assert.equal(state.tribe.assignments.scholar, 2);
  return { state: checkpointRoundTrip(state), settlementDay, handoverYear };
}

function verifyAnnualOutposts(source) {
  const projectId = 'palisade';
  const start = checkpointRoundTrip(engine.selectProjectAction(source, projectId));
  const project = engine.projectRows(start).find(row => row.id === projectId);
  assert.equal(start.civics.completed.IMPERIAL_ADMINISTRATION, true);
  assert.equal(start.inventory.stone, 1);
  assert.equal(project.committed, false);
  assert.ok(start.inventory.stone < project.cost.stone);
  const original = structuredClone(start);
  const model = engine.annualOutpostSummary(start);
  assert.deepEqual(start, original);
  assert.equal(model.unlocked, true);
  assert.equal(model.sites.length, 2);
  const baseline = year(start).tribe.lastProduction;
  assert.equal(baseline.projectStarted, false);

  const firstRequest = { regionId: 'river-ford', fromJobId: 'builder' };
  const locked = structuredClone(start);
  delete locked.civics.completed.IMPERIAL_ADMINISTRATION;
  delete locked.research.completed.IMPERIAL_ADMINISTRATION;
  assert.equal(engine.annualOutpostSummary(locked).unlocked, false);
  assert.equal(engine.configureAnnualOutpostAction(locked, firstRequest), locked);
  const poor = { ...start, inventory: { ...start.inventory, fiber: 0 } };
  assert.equal(engine.configureAnnualOutpostAction(poor, firstRequest), poor);
  assert.equal(engine.configureAnnualOutpostAction(start, { ...firstRequest, regionId: 'camp-heart' }), start);
  assert.equal(engine.configureAnnualOutpostAction(start, { ...firstRequest, fromJobId: 'farmer' }), start);

  const outcomes = model.sites.map(site => {
    const { regionId } = site;
    const result = site.operations.map(option => {
      const request = { regionId, fromJobId: option.fromJobId };
      const built = checkpointRoundTrip(engine.configureAnnualOutpostAction(start, request));
      assert.deepEqual(built.annualOutpost.paid, OUTPOST_CONSTRUCTION_COST);
      assert.equal(built.calendar.completedYears, start.calendar.completedYears);
      assert.equal(built.ap, start.ap);
      assert.deepEqual(built.projects, start.projects);
      assert.deepEqual(built.tribe.assignments, start.tribe.assignments);
      assert.deepEqual(built.inventory, engine.spendResources(start.inventory, OUTPOST_CONSTRUCTION_COST));
      assert.equal(engine.configureAnnualOutpostAction(built, request), built);

      const settled = checkpointRoundTrip(year(built));
      const ledger = settled.tribe.lastProduction;
      assert.deepEqual(ledger.outpost, option.receipt);
      assert.equal(ledger.outpost.workers, 1);
      assert.equal(ledger.outpost.year, start.calendar.completedYears + 1);
      assert.equal(ledger.assignments[option.fromJobId], option.availableWorkers);
      assert.equal(option.availableWorkers, option.previousWorkers - 1);
      assert.deepEqual(option.projectWork, [baseline.projectWork, ledger.projectWork]);
      assert.deepEqual(option.researchPoints, [baseline.researchPoints, ledger.researchPoints]);
      if (option.fromJobId === 'scholar') assert.equal(ledger.researchPoints, baseline.researchPoints - 1);
      assert.equal(settled.tribe.assignments[option.fromJobId], option.previousWorkers);
      assert.equal(engine.runSettlementYearAction(settled, stamp(built)), settled);
      assert.equal(engine.configureAnnualOutpostAction(settled, request), settled);
      assert.equal(engine.configureAnnualOutpostAction(settled, { ...request, regionId: 'camp-heart' }), settled);
      const otherRegion = regionId === 'river-ford' ? 'whisper-woods' : 'river-ford';
      assert.equal(engine.configureAnnualOutpostAction(settled, { ...request, regionId: otherRegion }), settled);

      const forged = structuredClone(settled);
      forged.tribe.lastProduction.outpost.workers = 2;
      assert.equal(checkpoint.isValidRunState(forged), false);
      assert.throws(() => engine.normalizeState(forged), RangeError);
      const missing = structuredClone(settled);
      delete missing.tribe.lastProduction.outpost;
      assert.equal(checkpoint.isValidRunState(missing), false);

      const fromRiver = regionId === 'river-ford';
      assert.deepEqual(ledger.outpost.received, fromRiver ? { stone: 2, clay: 1 } : { wood: 3, resin: 1 });
      assert.equal(ledger.projectStarted, fromRiver);
      assert.equal(settled.projects.resourceCommitted[projectId], fromRiver);
      assert.equal(settled.inventory.stone, built.inventory.stone + (ledger.gains.stone || 0)
        + (ledger.outpost.received.stone || 0) - (fromRiver ? project.cost.stone : 0));
      if (!fromRiver) assert.equal(settled.inventory.resin, built.inventory.resin + (ledger.gains.resin || 0) + 1);
      return settled;
    });
    const settled = result[0];
    const settledModel = engine.annualOutpostSummary(settled);
    const html = renderToStaticMarkup(React.createElement(WorldMap, { annualMode: true,
      regions: engine.regionRows(settled), outpost: settledModel }));
    assert.match(html, /is-outpost/);
    assert.match(html, /거점 운영 쉬기/);
    assert.ok(html.includes(site.name));
    assert.ok(html.includes(settledModel.receiptText));
    assert.match(html, new RegExp(`정착 ${settled.calendar.completedYears}년 정산`));
    const paused = checkpointRoundTrip(engine.configureAnnualOutpostAction(settled, { regionId, fromJobId: '' }));
    assert.deepEqual(paused.inventory, settled.inventory);
    assert.deepEqual(paused.annualOutpost.paid, settled.annualOutpost.paid);
    const next = checkpointRoundTrip(year(paused));
    assert.equal(next.tribe.lastProduction.outpost.status, 'paused');
    assert.equal(next.tribe.lastProduction.outpost.year, settled.calendar.completedYears + 1);
    assert.deepEqual(next.tribe.lastProduction.outpost.received, {});
    const restarted = checkpointRoundTrip(engine.configureAnnualOutpostAction(next, { regionId, fromJobId: 'builder' }));
    assert.deepEqual(restarted.inventory, next.inventory);
    const continued = checkpointRoundTrip(year(restarted));
    assert.deepEqual(continued.tribe.lastProduction.outpost.received, settled.tribe.lastProduction.outpost.received);
    assert.equal(continued.log.filter(line => line.includes('지방 거점을 건설했습니다.')).length, 1);
    const { outpost, projectStarted, projectWork } = settled.tribe.lastProduction;
    return { site: site.name, year: outpost.year, received: outpost.received, projectStarted, projectWork };
  });

  const html = renderToStaticMarkup(React.createElement(WorldMap, { annualMode: true,
    regions: engine.regionRows(start), outpost: model, outpostSiteId: 'river-ford' }));
  assert.match(html, /속삭임 숲/);
  assert.match(html, /aria-pressed="true"[^>]*title="얕은 여울/);
  assert.match(html, /돌 \+2, 점토 \+1/);
  assert.match(html, /건설대 3명 → 2명/);
  assert.match(html, /공공사업 0 → 2 작업/);

  const trading = withTrade(engine.transferTribeWorkerAction(start, 'scholar', 'builder'), 'scholar');
  const contested = engine.configureAnnualOutpostAction(trading, { regionId: 'river-ford', fromJobId: 'scholar' });
  const forecast = engine.annualOutpostSummary(contested).sites[0].operations.find(option => option.fromJobId === 'scholar');
  const competing = checkpointRoundTrip(year(contested));
  assert.equal(competing.tribe.lastProduction.tradeRoute.workers, 1);
  assert.deepEqual(competing.tribe.lastProduction.outpost, forecast.receipt);
  assert.equal(competing.tribe.lastProduction.outpost.status, 'no-worker');
  assert.deepEqual(competing.tribe.lastProduction.outpost.received, {});
  assert.equal(competing.tribe.assignments.scholar, 1);
  console.log('PASS two outposts branch from the same restored normal run; diverted crew, deliveries, project payment and future receipts match');
  return { floor: start.calendar.completedYears, works: project.name, outcomes };
}

function compareActualRun(start, comparison, fromJobId) {
  const planned = comparison.options.find(row => row.jobId === fromJobId);
  let state = withTrade(checkpointRoundTrip(start), fromJobId);
  let researchPoints = 0;
  let completedYear = null;
  let beforeCompletion = null;
  for (let step = 0; step < comparison.years; step++) {
    const prior = state;
    state = year(state);
    const receipt = state.tribe.lastProduction;
    assert.equal(receipt.tradeRoute.status, 'applied');
    assert.equal(receipt.tradeRoute.fromJobId, fromJobId);
    assert.deepEqual(receipt.tradeRoute.spent, { wood: 2, fiber: 1 });
    assert.deepEqual(receipt.tradeRoute.received, { clay: 3, stone: 2 });
    if (step === 0) assert.equal(receipt.projectWork, planned.firstReceipt.projectWork);
    researchPoints += receipt.researchPoints;
    if (!prior.projects.resourceCommitted[WORKS] && state.projects.resourceCommitted[WORKS]) {
      const funding = state.projects.tradeFunding[WORKS];
      assert.equal(funding.completedYear, null);
      assert.deepEqual(funding.paid, { wood: 4, stone: 4, clay: 2 });
      assert.deepEqual(funding.supplied, { stone: 1 });
      assert.equal(state.inventory.stone, prior.inventory.stone + receipt.tradeRoute.received.stone - funding.paid.stone);
      state = checkpointRoundTrip(state);
    }
    if (!completedYear && state.projects.completed[WORKS]) {
      completedYear = state.calendar.completedYears;
      beforeCompletion = prior;
    }
  }
  assert.equal(completedYear, planned.completedYear);
  assert.equal(researchPoints, planned.researchPoints);
  assert.deepEqual(state.projects.tradeFunding[WORKS], planned.funding);
  state = checkpointRoundTrip(engine.configureAnnualTradeRouteAction(state, { rivalId: '' }));
  assert.equal(state.projects.completed[WORKS], true);
  assert.equal(state.projects.tradeFunding[WORKS].completedYear, completedYear);
  return { state, completedYear, researchPoints, beforeCompletion };
}

function verifyAnnualIrrigation(beforeCompletion) {
  const projectId = 'palisade';
  const choice = { fromJobId: 'farmer', toJobId: 'builder' };
  const withFarmer = engine.transferTribeWorkerAction(checkpointRoundTrip(beforeCompletion), 'forager', 'farmer');
  const completed = checkpointRoundTrip(year(withFarmer));
  const closing = completed.tribe.lastProduction;
  assert.equal(completed.projects.completed[WORKS], true);
  assert.ok(completed.projects.tradeFunding[WORKS].supplied.stone > 0);
  assert.equal(closing.assignments.farmer, 1);
  assert.equal(closing.gains.grain, 1);
  assert.equal(Object.hasOwn(closing, 'irrigationGrain'), false);

  let start = engine.configureAnnualTradeRouteAction(completed, { rivalId: '' });
  start = engine.selectProjectAction(start, projectId);
  for (let index = 0; index < 2; index++) start = engine.transferTribeWorkerAction(start, 'builder', 'farmer');
  assert.equal(start.projects.selectedProjectId, projectId);
  assert.equal(start.tribe.assignments.farmer, 3);
  const unchanged = structuredClone(start);
  const comparison = engine.workerAllocationComparison(start, choice);
  assert.equal(comparison.available, true);
  assert.deepEqual(start, unchanged);
  assert.deepEqual(comparison.rows.slice(0, 5).map(row => row.id),
    ['production:grain', 'irrigationGrain', 'foodStock', 'shortage', 'projectWork']);
  const settle = (input, forecast) => {
    const plan = engine.annualSettlementSummary(input).plan;
    const result = checkpointRoundTrip(year(input));
    const receipt = result.tribe.lastProduction;
    const food = data.TRIBE_FOOD_VALUES.reduce((sum, [id, value]) => sum + (result.inventory[id] || 0) * value, 0);
    assert.deepEqual(plan.irrigation, { grain: receipt.gains.grain, extraGrain: receipt.irrigationGrain });
    assert.equal(food, plan.remainingFood);
    assert.equal(food, receipt.policyComparison.foodStock);
    assert.equal(food, forecast.foodStock);
    assert.equal(receipt.shortage, forecast.receipt.shortage);
    assert.equal(receipt.projectWork, forecast.receipt.projectWork);
    assert.equal(result.projects.progress[projectId], forecast.projectProgress[projectId]);
    assert.equal(receipt.gains.grain, forecast.receipt.gains.grain);
    assert.equal(receipt.irrigationGrain, forecast.receipt.irrigationGrain);
    return { state: result, outcome: { grain: receipt.gains.grain, extraGrain: receipt.irrigationGrain,
      food, shortage: receipt.shortage, work: receipt.projectWork } };
  };
  const { state: keptState, outcome: kept } = settle(checkpointRoundTrip(start), comparison.before);
  const { outcome: moved } = settle(engine.transferTribeWorkerAction(checkpointRoundTrip(start), 'farmer', 'builder'), comparison.after);
  assert.deepEqual([kept.grain, moved.grain], [5, 3]);
  assert.deepEqual([kept.extraGrain, moved.extraGrain], [2, 1]);
  assert.ok(kept.food > moved.food);
  assert.ok(moved.work > kept.work);
  assert.equal(keptState.calendar.completedYears, completed.calendar.completedYears + 1);

  const olderSave = structuredClone(keptState);
  delete olderSave.tribe.lastProduction.irrigationGrain;
  assert.equal(checkpointRoundTrip(olderSave).tribe.lastProduction.irrigationGrain, undefined);
  const invalid = structuredClone(keptState);
  invalid.tribe.lastProduction.irrigationGrain++;
  assert.equal(checkpoint.isValidRunState(invalid), false);
  assert.throws(() => engine.normalizeState(invalid), RangeError);

  const tight = structuredClone(start);
  for (const [id] of data.TRIBE_FOOD_VALUES) tight.inventory[id] = 0;
  for (const job of engine.TRIBE_JOBS) {
    tight.tribe.assignments[job.id] = 0;
    tight.tribe.autoAssignments[job.id] = 0;
  }
  tight.tribe.assignments.farmer = 3;
  tight.tribe.assignments.builder = tight.tribe.population - 3;
  const tightComparison = engine.workerAllocationComparison(tight, choice);
  assert.equal(tightComparison.before.receipt.shortage, 0);
  assert.ok(tightComparison.after.receipt.shortage > 0);
  assert.ok(tightComparison.warnings.length > 0);
  settle(engine.transferTribeWorkerAction(tight, 'farmer', 'builder'), tightComparison.after);

  const overview = annual => renderToStaticMarkup(React.createElement(AnnualOperations, { annual, onNavigate() {} }));
  assert.match(overview(engine.annualSettlementSummary(start)), /관개로 늘어나는 곡물 \+2개/);
  assert.match(overview(engine.annualSettlementSummary(keptState)), /관개로 늘어난 곡물 \+2개/);
  const panel = renderToStaticMarkup(React.createElement(WorkerComparison, { comparison, choice, onChooseIrrigation() {} }));
  assert.match(panel, /농경대 1명 → 건설대 비교/);
  assert.match(panel, /관개로 늘어난 곡물/);
  assert.match(panel, /정산 후 식량 비축/);
  assert.match(panel, /사업 실제 작업/);
  console.log('PASS paid irrigation starts the year after trade-funded construction and both restored workforce choices match crops, rations and the next project');
  return { state: keptState, beforeNextProject: completed, result: { projectId, year: keptState.calendar.completedYears, kept, moved } };
}

function verifyMonumentReceipt(state, request, deed, expectedYear) {
  const receipt = state.monumentLegacy;
  assert.deepEqual(receipt.deed, deed.deed);
  assert.equal(receipt.founderId, deed.founderId);
  assert.equal(receipt.successorId, request.successorId);
  assert.equal(receipt.targetId, request.targetId);
  assert.equal(receipt.completedYear, expectedYear);
  assert.equal(engine.assignMonumentLegacyAction(state, request), state);
  assert.equal(engine.runMonumentResearchAction(state), state);
  const restored = checkpointRoundTrip(year(checkpointRoundTrip(state)));
  assert.deepEqual(restored.monumentLegacy, receipt);
  assert.equal(restored.log.filter(line => line.includes('석조 기념물 전승 과제 완수:')).length, 1);

  const model = engine.monumentLegacySummary(restored);
  const html = renderToStaticMarkup(React.createElement(TribeTab, {
    state: restored, annual: engine.annualSettlementSummary(restored), tribe: engine.tribeSummary(restored),
    projects: engine.projectRows(restored), monumentLegacyControl: React.createElement(MonumentControl, { model }),
  }));
  assert.match(html, /새긴 업적/);
  assert.ok(html.includes(deed.label));
  assert.ok(html.includes(model.record.successorName));
  assert.match(html, new RegExp(`정착 ${expectedYear}년`));
  assert.match(html, /실제 달성/);
  assert.doesNotMatch(html, /업적을 새기고 과제 맡기기|담당 후계자가 직접 연구 · 1 AP/);
  return { founder: model.record.founderName, deed: deed.label, successor: model.record.successorName,
    target: model.record.targetName, assignedYear: receipt.assignedYear, completedYear: receipt.completedYear };
}

function verifyMonumentResearch(source) {
  const available = engine.monumentLegacySummary(source);
  const deed = available.deeds.find(row => row.founderId === 'noa' && row.deed.target === 'WINDMILL');
  const heirId = source.lineage.members.find(row => row.actorId === 'noa').successorId;
  const request = { deedId: deed.id, successorId: heirId, targetId: 'OPTICAL_INSTRUMENTS' };
  assert.equal(engine.assignMonumentLegacyAction(source, { ...request, successorId: 'noa' }), source);
  assert.equal(engine.assignMonumentLegacyAction(source, { ...request, targetId: 'WINDMILL' }), source);
  const assigned = checkpointRoundTrip(engine.assignMonumentLegacyAction(source, request));
  assert.equal(assigned.research.selectedTechId, request.targetId);
  assert.equal(assigned.ap, source.ap);
  assert.deepEqual(assigned.inventory, source.inventory);
  assert.equal(assigned.monumentLegacy.completedYear, null);
  assert.equal(checkpoint.isValidRunState({ ...assigned,
    monumentLegacy: { ...assigned.monumentLegacy, completedYear: source.calendar.completedYears } }), false);

  let passive = assigned;
  for (let step = 0; step < 5 && !passive.research.completed[request.targetId]; step++) passive = year(passive);
  assert.equal(passive.research.completed[request.targetId], true);
  assert.equal(passive.monumentLegacy.directResearchPoints, 0);
  assert.equal(passive.monumentLegacy.completedYear, null);
  passive = checkpointRoundTrip(passive);
  assert.equal(engine.monumentLegacySummary(passive).canRetask, true);
  const retasked = checkpointRoundTrip(engine.assignMonumentLegacyAction(passive, { ...request, targetId: 'CHAINMAIL' }));
  assert.deepEqual(retasked.monumentLegacy.deed, deed.deed);
  assert.equal(retasked.monumentLegacy.targetId, 'CHAINMAIL');
  assert.equal(retasked.monumentLegacy.completedYear, null);

  let state = engine.selectTechAction(assigned, 'CHAINMAIL');
  const previousPoints = state.research.progress[request.targetId];
  while (state.ap > 0 && !state.research.completed[request.targetId]) {
    const { ap } = state;
    state = checkpointRoundTrip(engine.runMonumentResearchAction(state, { rng: () => 0.5 }));
    assert.equal(state.ap, ap - 1);
  }
  assert.equal(state.research.completed[request.targetId], true);
  assert.equal(state.monumentLegacy.directResearchPoints, TECHNOLOGIES.get(request.targetId).cost - previousPoints);
  const record = verifyMonumentReceipt(state, request, deed, source.calendar.completedYears);
  console.log('PASS a recorded founder study becomes one successor task; real direct RP earns it and passive research only permits retasking');

  const importedProgress = structuredClone(assigned);
  importedProgress.research.progress[request.targetId] = TECHNOLOGIES.get(request.targetId).cost - 0.5;
  const fractional = checkpointRoundTrip(engine.runMonumentResearchAction(checkpointRoundTrip(importedProgress), { rng: () => 0.5 }));
  assert.equal(fractional.monumentLegacy.directResearchPoints, 0.5);
  verifyMonumentReceipt(fractional, request, deed, source.calendar.completedYears);
  console.log('PASS restored fractional research progress preserves the actual half-point contribution and completion');
  return { ...record, directResearchPoints: state.monumentLegacy.directResearchPoints };
}

function verifyMonumentConstruction(source) {
  let state = year(engine.selectProjectAction(source, MONUMENT));
  const rng = () => 0.2;
  const oldBenchLevel = state.camp.workbenchLevel;
  state = engine.runCampAction(state, 'shiroko', 'workbench', { rng });
  assert.equal(state.camp.workbenchLevel, oldBenchLevel + 1);
  state = engine.selectRegionAction(state, 'clay-bank');
  for (let step = 0; step < 5 && !state.exploration.revealed['north-ridge']; step++) {
    state = state.ap ? engine.runUtilityAction(state, 'shiroko', 'survey', { rng }) : year(state);
  }
  assert.equal(state.exploration.revealed['north-ridge'], true);
  state = engine.configureAnnualTradeRouteAction(state, { rivalId: SUPPLIER, fromJobId: 'scholar', offerId: ANNUAL_GRAIN_TRADE_OFFER.id });
  for (let step = 0; step < 12 && !state.projects.completed[MONUMENT]; step++) state = year(state);
  assert.equal(state.projects.completed[MONUMENT], true);
  state = engine.configureAnnualTradeRouteAction(state, { rivalId: '' });
  const { deeds, successors, targets } = engine.monumentLegacySummary(state);
  const deed = deeds.find(row => row.founderId === 'shiroko' && row.deed.kind === 'camp' && row.deed.target === 'workbench');
  const project = engine.projectRows(state).find(row => row.id === 'palisade');
  assert.equal(project.committed, false);
  assert.ok(targets.project.some(row => row.id === project.id));
  const request = { deedId: deed.id, successorId: successors[0].id, targetId: project.id };
  const assigned = checkpointRoundTrip(engine.assignMonumentLegacyAction(state, request));
  assert.deepEqual(assigned.inventory, state.inventory);
  assert.equal(assigned.projects.resourceCommitted[project.id], false);
  let paid = checkpointRoundTrip(year(assigned));
  assert.equal(paid.projects.resourceCommitted[project.id], true);
  assert.equal(paid.inventory.stone, assigned.inventory.stone + Number(paid.tribe.lastProduction.gains.stone || 0) - project.cost.stone);
  assert.equal(paid.monumentLegacy.completedYear, null);
  for (let step = 0; step < 5 && !paid.projects.completed[project.id]; step++) paid = checkpointRoundTrip(year(paid));
  assert.equal(paid.projects.completed[project.id], true);
  assert.equal(paid.projects.progress[project.id], project.work);
  assert.equal(paid.tribe.lastProduction.projectName, project.name);
  assert.ok(paid.tribe.lastProduction.projectWork > 0);
  console.log('PASS a recorded founder construction deed leads to new materials being paid and actual public works being completed once');
  return { ...verifyMonumentReceipt(paid, request, deed, paid.calendar.completedYears), paid: project.cost, work: project.work };
}

function verifyHarvestResponses(source, grainRoute) {
  const projectId = MONUMENT;
  const state = engine.configureAnnualTradeRouteAction(checkpointRoundTrip(source), grainRoute);
  assert.equal(state.annualHarvestFailure, undefined);
  const firstBatch = engine.runSettlementYearsAction(state, stamp(state));
  assert.equal(firstBatch.records.length, 1);
  const announced = checkpointRoundTrip(firstBatch.state);
  const harvestYear = announced.annualHarvestFailure.year;
  assert.equal(harvestYear, announced.calendar.completedYears + 2);
  assert.ok(firstBatch.stops.some(stop => stop.kind === 'harvest-warning' && stop.year === harvestYear));
  const warningPlan = engine.annualSettlementSummary(announced).plan.harvest;
  assert.equal(warningPlan.thisYear, false);
  assert.equal(warningPlan.outlook.loss, 2);
  const warningComparison = engine.annualHarvestResponseComparison(announced);
  assert.ok(warningComparison.options.every(option => option.completedYear !== null));

  const preparation = engine.runSettlementYearsAction(announced, stamp(announced));
  assert.equal(preparation.records.length, 1);
  const awaiting = checkpointRoundTrip(preparation.state);
  const halt = engine.runSettlementYearsAction(awaiting, stamp(awaiting));
  assert.equal(halt.state, awaiting);
  assert.deepEqual(halt.records, []);
  assert.deepEqual(halt.stops, [{ kind: 'harvest', year: harvestYear }]);
  const frozen = structuredClone(awaiting);
  const comparison = engine.annualHarvestResponseComparison(awaiting);
  assert.equal(comparison.years, 5);
  assert.equal(comparison.stop, null);
  assert.deepEqual(awaiting, frozen);

  let monumentSource;
  const outcomes = comparison.options.map(option => {
    const withChoice = checkpointRoundTrip(engine.setAnnualHarvestTradePauseAction(awaiting, option.id === 'pause'));
    assert.deepEqual(withChoice.calendar, awaiting.calendar);
    assert.deepEqual(withChoice.inventory, awaiting.inventory);
    assert.deepEqual(withChoice.annualTradeRoute, awaiting.annualTradeRoute);
    const forecast = engine.annualSettlementSummary(withChoice).plan.harvest;
    assert.equal(forecast.thisYear, true);
    assert.deepEqual(forecast.outlook, option.harvest);
    const after = checkpointRoundTrip(year(withChoice));
    assert.equal(after.calendar.completedYears, harvestYear);
    assert.equal(data.tribeFoodStock(after.inventory), forecast.outlook.foodStock);
    assert.deepEqual(after.tribe.lastProduction.tradeRoute, forecast.outlook.trade);
    assert.equal(after.tribe.lastProduction.harvestGrainLoss, forecast.outlook.loss);
    assert.equal(after.tribe.lastProduction.gains.grain, forecast.outlook.grain);
    assert.equal(after.tribe.lastProduction.shortage, forecast.outlook.shortage);
    assert.equal(after.tribe.lastProduction.projectWork, forecast.outlook.projectWork);
    assert.equal(after.tribe.lastProduction.tradeRoute.workers, option.id === 'pause' ? 0 : 1);
    assert.equal(engine.runSettlementYearAction(after, stamp(withChoice)), after);
    assert.equal(engine.setAnnualHarvestTradePauseAction(after, !withChoice.annualHarvestFailure.pauseGrainTrade), after);

    const invalid = structuredClone(after);
    invalid.annualHarvestFailure.year--;
    assert.equal(checkpoint.isValidRunState(invalid), false);
    assert.throws(() => engine.normalizeState(invalid), RangeError);
    const impossibleLoss = structuredClone(after);
    impossibleLoss.tribe.lastProduction.harvestGrainLoss = 99;
    assert.equal(checkpoint.isValidRunState(impossibleLoss), false);
    const recovered = checkpointRoundTrip(year(after));
    assert.equal(recovered.tribe.lastProduction.harvestGrainLoss, undefined);
    assert.equal(recovered.tribe.lastProduction.gains.grain, forecast.outlook.grain + forecast.outlook.loss);
    assert.equal(recovered.tribe.lastProduction.tradeRoute.status, 'applied');
    assert.deepEqual(recovered.annualHarvestFailure, after.annualHarvestFailure);
    let startedYear = after.projects.resourceCommitted[projectId] ? harvestYear : null;
    let completedYear = null;
    let continuation = recovered;
    for (let step = 1; step < comparison.years; step++) {
      if (continuation.projects.resourceCommitted[projectId]) startedYear ??= continuation.calendar.completedYears;
      if (continuation.projects.completed[projectId]) completedYear ??= continuation.calendar.completedYears;
      if (step + 1 < comparison.years) continuation = year(continuation);
    }
    assert.equal(startedYear, option.startedYear);
    assert.equal(completedYear, option.completedYear);
    if (option.id === 'pause') monumentSource = continuation;
    return { id: option.id, food: forecast.outlook.foodStock, grain: after.tribe.lastProduction.gains.grain,
      recoveredGrain: recovered.tribe.lastProduction.gains.grain, start: startedYear, complete: completedYear };
  });
  const [paused, traded] = outcomes;
  assert.ok(paused.food > traded.food && traded.start < paused.start && traded.complete < paused.complete);

  const lean = structuredClone(awaiting);
  for (const [id] of data.TRIBE_FOOD_VALUES) lean.inventory[id] = 0;
  lean.inventory.grain = 3;
  const protectedSettlement = year(lean).tribe.lastProduction.tradeRoute;
  assert.match(protectedSettlement.reason, /공동 배식 2년분/);
  assert.equal(protectedSettlement.workers, 0);

  const html = renderToStaticMarkup(React.createElement(AnnualOperations, {
    annual: engine.annualSettlementSummary(announced), harvestControls: { comparison: warningComparison, onChoose() {}, onCompare() {} },
    batchReport: firstBatch,
  }));
  assert.match(html, /흉작 예고/);
  assert.match(html, /5개 → 3개/);
  assert.match(html, /흉작 해 교역 쉬기/);
  assert.match(html, new RegExp(`정착 ${paused.complete}년`));
  assert.match(html, new RegExp(`정착 ${traded.complete}년`));
  const dueHtml = renderToStaticMarkup(React.createElement(AnnualOperations, {
    annual: engine.annualSettlementSummary(awaiting), yearControl: React.createElement('button', null, '흉작 해 1년 운영'),
    harvestControls: { comparison, onChoose() {}, onCompare() {} }, batchReport: halt,
  }));
  assert.equal(dueHtml.match(/흉작 해 1년 운영/g)?.length, 1);
  assert.ok(dueHtml.indexOf('흉작 해 1년 운영') < dueHtml.indexOf('흉작 대응 전망'));
  assert.match(dueHtml, /흉작 정산 직전에 멈췄습니다/);
  console.log('PASS a real grain sale warns a whole year ahead; both restored harvest responses match final works and recover once');
  return { notice: announced.calendar.completedYears, year: harvestYear, paused, traded, monument: verifyMonumentResearch(monumentSource) };
}

function verifyGrainTradeAfterIrrigation(irrigated) {
  const projectId = MONUMENT;
  const grainRoute = { rivalId: SUPPLIER, fromJobId: 'scholar', offerId: ANNUAL_GRAIN_TRADE_OFFER.id };
  let state = engine.selectRegionAction(checkpointRoundTrip(irrigated), 'clay-bank');
  let seed = 9;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const scout = state.party.find(row => row.hp > 0 && row.role === '정찰');
  for (let step = 0; step < 4 && state.ap > 0 && !state.exploration.revealed['north-ridge']; step++) {
    state = engine.runUtilityAction(state, scout.id, 'survey', { rng });
  }
  assert.equal(state.exploration.revealed['north-ridge'], true);
  assert.equal(state.inventory.rune_shard, 1);
  state = engine.selectProjectAction(state, projectId);
  const harvest = verifyHarvestResponses(state, grainRoute);
  for (let step = 0; step < 5; step++) state = year(state);
  const start = checkpointRoundTrip(state);
  assert.equal(start.projects.selectedProjectId, projectId);
  assert.equal(start.inventory.stone, 8);
  assert.equal(start.projects.resourceCommitted[projectId], false);

  const before = structuredClone(start);
  const comparison = engine.annualGrainTradeComparison(start, grainRoute.fromJobId);
  assert.equal(comparison.years, 5);
  assert.equal(comparison.stop, null);
  assert.deepEqual(start, before);
  const run = (id, input) => {
    const forecast = comparison.options.find(row => row.id === id);
    let current = checkpointRoundTrip(input);
    let startedYear = null;
    let completedYear = null;
    let stoneReceived = 0;
    for (let step = 0; step < comparison.years; step++) {
      current = year(current);
      const trade = current.tribe.lastProduction.tradeRoute;
      if (step === 0) assert.deepEqual(trade || null, forecast.firstTrade);
      if (trade) {
        assert.equal(trade.offerId, grainRoute.offerId);
        assert.deepEqual(trade.spent, { grain: 3 });
        assert.deepEqual(trade.received, { stone: 2 });
        stoneReceived += trade.received.stone;
      }
      if (current.projects.resourceCommitted[projectId]) startedYear ??= current.calendar.completedYears;
      if (current.projects.completed[projectId]) completedYear ??= current.calendar.completedYears;
    }
    const result = { startedYear, completedYear, stoneReceived, foodStock: data.tribeFoodStock(current.inventory) };
    assert.deepEqual(result, { startedYear: forecast.startedYear, completedYear: forecast.completedYear,
      stoneReceived: forecast.stoneReceived, foodStock: forecast.foodStock });
    assert.equal(current.projects.progress[projectId], forecast.progress);
    assert.ok(result.completedYear);
    return { state: checkpointRoundTrip(current), result };
  };
  const reserve = run('reserve', start);
  const trade = run('grain', engine.configureAnnualTradeRouteAction(start, grainRoute));
  assert.ok(trade.result.startedYear < reserve.result.startedYear);
  assert.ok(trade.result.completedYear < reserve.result.completedYear);
  assert.ok(trade.result.foodStock < reserve.result.foodStock);
  const restored = checkpointRoundTrip(engine.configureAnnualTradeRouteAction(trade.state, { rivalId: '' }));
  const funding = restored.projects.tradeFunding[projectId];
  assert.equal(funding.offerId, grainRoute.offerId);
  assert.deepEqual(funding.supplied, { stone: 1 });
  assert.equal(funding.completedYear, trade.result.completedYear);
  const invalid = structuredClone(restored);
  invalid.projects.tradeFunding[projectId].supplied = { clay: 1 };
  assert.equal(checkpoint.isValidRunState(invalid), false);

  const summary = engine.annualTradeRouteSummary(start);
  const html = renderToStaticMarkup(React.createElement(TradeRoute, { tradeRoute: summary, comparison,
    onCompareGrain() {}, onConfigure() {} }));
  assert.match(html, /붉은강 부족.*곡물 교역/);
  assert.match(html, /기간 끝 식량 비축/);
  assert.match(html, /교역으로 받은 돌/);
  assert.match(html, new RegExp(`정착 ${trade.result.completedYear}년`));
  assert.match(html, new RegExp(`정착 ${reserve.result.completedYear}년`));
  console.log('PASS irrigated grain exports start and finish the real stone monument earlier from the same restored normal campaign');
  return { startYear: start.calendar.completedYears, reserve: reserve.result, trade: trade.result,
    fundedStone: funding.supplied.stone, harvest };
}

const originalRandom = Math.random;
Math.random = () => { throw Error('project trade campaign requested ambient randomness'); };
try {
  const { state, settlementDay, handoverYear } = startNaturalCampaign();
  const outposts = verifyAnnualOutposts(state);
  const before = structuredClone(state);
  const summary = engine.annualTradeRouteSummary(state);
  assert.equal(summary.project.id, WORKS);
  assert.deepEqual(summary.project.materials.find(row => row.id === 'stone'),
    { id: 'stone', name: '돌', stock: 1, required: 4, missing: 3 });
  assert.deepEqual(summary.rivals.find(row => row.id === SUPPLIER).supplies, [{ id: 'stone', name: '돌', amount: 2 }]);

  const comparison = engine.annualProjectTradeComparison(state, SUPPLIER);
  assert.equal(comparison.years, 5);
  assert.equal(comparison.stop, null);
  assert.deepEqual(state, before);
  assert.equal(engine.annualProjectTradeComparison(state, 'sky-ridge'), null);
  const builder = compareActualRun(state, comparison, 'builder');
  const scholar = compareActualRun(state, comparison, 'scholar');
  assert.ok(scholar.completedYear < builder.completedYear);
  assert.ok(scholar.researchPoints < builder.researchPoints);

  let withoutTrade = state;
  for (let step = 0; step < comparison.years; step++) withoutTrade = year(withoutTrade);
  assert.equal(withoutTrade.projects.resourceCommitted[WORKS], false);
  assert.equal(Object.hasOwn(withoutTrade.projects, 'tradeFunding'), false);
  console.log('PASS actual unassisted supplies do not start the work; the two trade branches complete it from the same natural save');

  const supplied = { ...state, inventory: { ...state.inventory, stone: 4 } };
  const fromStock = year(withTrade(supplied, 'builder'));
  assert.equal(fromStock.projects.resourceCommitted[WORKS], true);
  assert.equal(fromStock.tribe.lastProduction.tradeRoute.status, 'applied');
  assert.equal(Object.hasOwn(fromStock.projects, 'tradeFunding'), false);
  const forged = structuredClone(builder.state);
  forged.projects.tradeFunding[WORKS].supplied.stone = 3;
  assert.equal(checkpoint.isValidRunState(forged), false);
  assert.throws(() => engine.normalizeState(forged), RangeError);
  console.log('PASS payment from already sufficient reserves creates no trade attribution, and excess credits are rejected');

  const hungry = structuredClone(state);
  for (const [id] of data.TRIBE_FOOD_VALUES) hungry.inventory[id] = 0;
  for (const job of engine.TRIBE_JOBS) {
    hungry.tribe.assignments[job.id] = 0;
    hungry.tribe.autoAssignments[job.id] = 0;
  }
  hungry.tribe.assignments.builder = hungry.tribe.population - 2;
  hungry.tribe.assignments.scholar = 2;
  const hungryBefore = structuredClone(hungry);
  const unsafe = engine.annualProjectTradeComparison(hungry, SUPPLIER);
  assert.equal(unsafe.years, 0);
  assert.equal(unsafe.stop.kind, 'food');
  assert.equal(unsafe.stop.year, state.calendar.completedYears + 1);
  assert.equal(unsafe.stop.shortages.length, 2);
  assert.deepEqual(hungry, hungryBefore);
  console.log('PASS both options use the same comparison period and stop before an unfed year');

  const html = renderToStaticMarkup(React.createElement(TradeRoute, { tradeRoute: summary, comparison,
    onCompare() {}, onConfigure() {} }));
  assert.match(html, /돌 · 비축 1\/4개 · 3개 부족/);
  assert.match(html, /붉은강 부족/);
  assert.match(html, /돌 2개/);
  assert.match(html, new RegExp(`정착 ${builder.completedYear}년`));
  assert.match(html, new RegExp(`정착 ${scholar.completedYear}년`));
  const restored = scholar.state;
  const actor = restored.party[0];
  const ledger = renderToStaticMarkup(React.createElement(TribeTab, { state: restored, annual: engine.annualSettlementSummary(restored),
    projects: engine.projectRows(restored), hydrated: true, canAct: true, tribe: engine.tribeSummary(restored), actor, actorId: actor.id }));
  assert.match(ledger, /사업에 투입된 교역 자재/);
  assert.match(ledger, /그해 교역이 메운 부족분 돌 1개/);
  assert.match(ledger, new RegExp(`정착 ${scholar.completedYear}년 완공`));
  console.log('PASS actual trade and public works components render shortages, donor projections and restored payment evidence');
  const { state: irrigated, beforeNextProject, result: irrigation } = verifyAnnualIrrigation(scholar.beforeCompletion);
  const grainTrade = verifyGrainTradeAfterIrrigation(irrigated);
  const constructionMonument = verifyMonumentConstruction(beforeNextProject);
  console.log(JSON.stringify({ seed: 7, settlementDay, handoverYear, tradeRouteYear: state.calendar.completedYears,
    startYear: builder.state.projects.tradeFunding[WORKS].year, builder: { complete: builder.completedYear, research: builder.researchPoints },
    scholar: { complete: scholar.completedYear, research: scholar.researchPoints }, irrigation, grainTrade, constructionMonument, outposts }));
} finally {
  Math.random = originalRandom;
}
