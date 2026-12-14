import './lib/register-simulation-modules.mjs';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { performance } from 'node:perf_hooks';

// Time actual view calculations, without browser layout, timers, effects or account calls.
const root = new URL('../src/app/games/', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    if (context.parentURL?.startsWith(root.href) && specifier.endsWith('.json')) return { ...resolved, format: 'module' };
    return resolved;
  },
  load(url, context, next) {
    if (!url.startsWith(root.href) || !url.endsWith('.json')) return next(url, context);
    return { format: 'module', source: 'export default ' + readFileSync(new URL(url), 'utf8'), shortCircuit: true };
  },
});
const load = (game, file) => import(new URL(game + '/_lib/' + file + '.js', root));
const results = [];
function measure(game, workload, read, samples = 20) {
  const first = read();
  assert.ok(first != null, game);
  assert.deepEqual(read(), first, game + ' repeated calculation');
  const times = [];
  for (let batch = 0; batch < 5; batch++) {
    const start = performance.now();
    for (let i = 0; i < samples; i++) read();
    times.push((performance.now() - start) / samples);
  }
  results.push({ game, workload, medianMs: +times.sort((a, b) => a - b)[2].toFixed(4) });
}

const initial = engine => engine.createNewState({ runId: 'route-check', now: '2026-12-14T00:00:00Z' });
for (const [slug, name] of [['company-report', 'CompanyReport'], ['school-simulator', 'SchoolSimulator'],
  ['schale-idle-rpg', 'SchaleIdle'], ['si-coding-sim', 'SiCodingSim']]) {
  const base = name[0].toLowerCase() + name.slice(1);
  const view = await load(slug, base + 'PlayViewModel');
  const engine = await load(slug, base + 'Engine');
  const state = initial(engine);
  const stateView = () => view['build' + name + 'StateViewModel'](state);
  const snapshot = stateView();
  const options = { state, selectedSalvageUids: [], taskFilters: { query: 'a', difficulty: 'all', status: 'all', tag: 'all', capability: 'all' } };
  const full = () => view['build' + name + 'PlayViewModel'](options);
  const restorePlan = engine.ledgerRestorePlan?.(state);
  const select = slug === 'company-report'
    ? () => view.buildCompanyReportSelectionViewModel({ ...options, stateViewModel: snapshot, restorePlan })
    : () => view['build' + name + 'PlayViewModel'](options, snapshot);
  assert.deepEqual(select(), full(), slug + ' selection');
  measure(slug, 'state', stateView);
  measure(slug, 'selection', select);
}

for (const [slug, base, keys] of [
  ['primitive-archive', 'primitiveArchive', ['createArchiveOverview', 'explorationSummary', 'recipeRows']],
  ['ba-srpg', 'baSrpg', ['formationRows', 'inventoryRows', 'equipmentRows', 'shopRows']],
  ['rail3d-sim', 'rail3d', ['buildRailReports', 'blockSummary']],
  ['tonkatsu-teacher', 'tonkatsuTeacher', ['recipeRows', 'facilityRows', 'researchRows', 'cosmeticRows']],
  ['kivotos-autochess', 'autochess', ['standings', 'nextOpponent']],
  ['infinite-defense', 'infiniteDefense', ['miningRate', 'summaryForState']],
]) {
  const engine = await load(slug, base + 'Engine');
  const state = initial(engine);
  measure(slug, 'summary', () => keys.map(key => engine[key](state)));
  if (slug === 'primitive-archive') measure(slug, 'growth', () => [engine.techRows(state), engine.civicRows(state)], 5);
}

{
  const v = await load('ba-vanguard', 'baVanguardCatalog');
  const state = v.initDuelState({ meDeck: v.PRESET_DECKS[0], oppDeck: v.PRESET_DECKS[1], seed: 2401 });
  measure('ba-vanguard', 'duel', () => [v.summarizeDuel(state), v.duelTacticalReport(state), v.vanguardReplayReport(state)]);
}
{
  const tcg = await load('dual-academy-tcg', 'tcgDuelEngine');
  const state = tcg.createDuelState();
  measure('dual-academy-tcg', 'duel', () => [tcg.turnAdvisorForState(state, 'player'), tcg.matchReportForState(state)]);
}

{
  const slug = 'racing-logos-demo';
  const racing = await load(slug, 'racingLogosEngine');
  const state = initial(racing);
  const separate = current => ({
    tracks: racing.visibleTracks(current), events: racing.visibleEvents(current),
    allTracks: racing.buildTracks(current), allEvents: racing.buildEvents(current),
  });
  const first = racing.buildRaceCatalogView(state).allTracks[0];
  const filters = [{}, { region: first.region }, { surface: first.surface }, { region: 'absent' }];
  for (const patch of filters) {
    const selected = racing.setFilterAction(state, patch);
    assert.deepEqual(racing.buildRaceCatalogView(selected), separate(selected));
  }
  measure(slug, 'separate', () => separate(state));
  measure(slug, 'shared', () => racing.buildRaceCatalogView(state));
}
{
  const { twentyQuestionsRoomProgress } = await import('../src/app/twenty-questions/_lib/twentyQuestionsProgress.js');
  const questions = Array.from({ length: 15 }, (_, i) => ({ response: i < 10 ? 'yes' : 'pending' }));
  const room = { maxQuestions: 20, status: 'active', questions };
  measure('twenty-questions', 'roomProgress', () => twentyQuestionsRoomProgress(room));
}
{
  const { defaultHungerConfig } = await import('../src/app/hungergames/_lib/hungerGamePresets.js');
  const { normalizeHungerRoster } = await import('../src/app/hungergames/_lib/hungerGameContract.js');
  const { roster } = defaultHungerConfig();
  measure('hunger-games', 'rosterUpdate', () => normalizeHungerRoster(roster));
}
{
  const { createRandomIsolationInput } = await import('./lib/run-random-isolation-match.mjs');
  const { buildTeamObserverModel } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');
  const { settings, survivors, items } = JSON.parse(await createRandomIsolationInput('1101'));
  const frame = { settings, survivors, events: [], teamId: 'team:1', matchSec: 0, publicItems: items, forbiddenIds: [] };
  measure('eternal-hunger', 'teamObserver', () => buildTeamObserverModel(frame));
}
console.table(results);
