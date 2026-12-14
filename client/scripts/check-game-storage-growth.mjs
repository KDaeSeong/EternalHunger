// Run in an isolated Node process. No accounts, storage or remote services.
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { queryObjects } from 'node:v8';
import { createGamePersistence } from '../src/utils/gamePersistence.js';

const root = new URL('../src/app/games/', import.meta.url);
const game = path => import(new URL(path, root));
registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    return result.url.startsWith(root.href) && result.url.endsWith('.json') ? { ...result, format: 'module' } : result;
  },
  load(url, context, next) {
    if (!url.startsWith(root.href) || !url.endsWith('.json')) return next(url, context);
    return { format: 'module', source: 'export default ' + readFileSync(new URL(url), 'utf8'), shortCircuit: true };
  },
});

const epoch = Date.UTC(2026, 0, 1);
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [epoch])); }
  static now() { return epoch; }
};
const bytes = value => Buffer.byteLength(JSON.stringify(value));

function stepDuel(engine, playtest) {
  const { duel, rules } = playtest;
  if (duel.winner) return playtest;
  if (duel.active === 'opp' || duel.battle) engine.aiStep(duel, rules.firstTurnNoDraw, true);
  else if (duel.phase === 'END') engine.endTurn(duel);
  else engine.advancePhase(duel, rules.firstTurnNoDraw);
  return playtest;
}

function stepBoard(engine, state) {
  if (state.phase === 'battle') return engine.finishBattle(state);
  if (state.phase === 'finished') return state;
  for (let i = 0; i < 5; i++) state = engine.buyUnit(state, i);
  return engine.beginCombat(engine.autoFormation(state));
}

// Public engine entries only. Count both planning and in-battle saves.
const games = [
  ['ba-srpg', 'baSrpgEngine', 20, (e, s, i) => i === 1 ? e.startMissionAction(s, s.selectedMissionId) : e.autoPlayerTurnAction(s)],
  ['ba-vanguard', 'baVanguardCatalog', 100, stepDuel],
  ['company-report', 'companyReportEngine', 365, (e, s) => e.advanceBusinessDayAction(s, 1)],
  ['dual-academy-tcg', 'tcgDuelEngine', 150, (e, s) => e.autoPlayFor(s, s.prompt?.actor || s.turnPlayer)],
  ['infinite-defense', 'infiniteDefenseEngine', 600, (e, s, i) => {
    if (i === 1) return e.startWave(e.assignStudent(s, 'shiroko', 'defend', 'p1'));
    return s.phase === 'wave' ? e.advanceTime(s, 1) : e.startWave(s);
  }],
  ['kivotos-autochess', 'autochessEngine', 70, stepBoard],
  ['primitive-archive', 'primitiveArchiveEngine', 900, (e, s) => e.runAutoDayAction(s)],
  ['racing-logos-demo', 'racingLogosEngine', 100, (e, s, i) => e.advanceRaceToFinishAction(
    e.startRaceSessionAction(s, 'evt_tokyo_cup', 'aurora', { sessionId: 'audit-' + i }))],
  ['rail3d-sim', 'rail3dEngine', 144, (e, s) => e.runForAction(s, 300)],
  ['schale-idle-rpg', 'schaleIdleEngine', 240, (e, s, i) => e.applyOfflineProgressAction(s, epoch + i * 3600000)],
  ['school-simulator', 'schoolSimulatorEngine', 128, (e, s) => e.endWeekAction(s)],
  ['si-coding-sim', 'siCodingSimEngine', 200, (e, s, i) => e.updateReportAction(s, s.currentTaskId, '가'.repeat(1024) + i)],
  ['tonkatsu-teacher', 'tonkatsuTeacherEngine', 14, (e, s) => e.nextDayAction(s)],
];

async function scenario(slug, engine) {
  const now = ['infinite-defense', 'kivotos-autochess'].includes(slug) ? epoch : new Date().toISOString();
  const opts = { seed: 42, runId: 'audit', now };
  if (slug === 'ba-vanguard') {
    const [deck, opponentDeck] = engine.PRESET_DECKS;
    const validation = engine.validateDeck(deck);
    const initial = { presetId: deck.id, opponentPresetId: opponentDeck.id, seed: 42, rules: engine.DEFAULT_RULES, autoGuardMe: true,
      duel: engine.initDuelState({ meDeck: deck, oppDeck: opponentDeck, seed: 42, first: 'opp' }) };
    return { initial, save: s => s, record: ({ presetId, opponentPresetId, seed, rules, duel }) =>
      ({ presetId, opponentPresetId, seed, rules, deck, opponentDeck, validation, duel }) };
  }
  if (slug === 'dual-academy-tcg') {
    const { FALLBACK_DECK_CARD_IDS, FALLBACK_TCG_CARDS } = await game('dual-academy-tcg/_lib/tcgCatalog.js');
    const record = s => ({ deckName: '기본', deckCardIds: FALLBACK_DECK_CARD_IDS,
      engineVersion: engine.ENGINE_VERSION, state: engine.serializeDuelState(s) });
    return { initial: engine.createDuelState(), save: s => ({ ...record(s), cardCatalog: FALLBACK_TCG_CARDS }), record };
  }
  if (slug === 'primitive-archive') {
    const { encodeStoredRun } = await game('primitive-archive/_lib/primitiveArchiveCheckpoint.js');
    const save = state => ({ state: encodeStoredRun(state) });
    return { initial: engine.createNewState(opts), save, record: state => save(engine.normalizeState(state)) };
  }
  const serialize = slug === 'kivotos-autochess' ? (await game('kivotos-autochess/_lib/autochessSave.js')).serializeState
    : engine.serializeState || (state => state);
  const save = s => ({ state: serialize(s), ...(slug === 'company-report' ? { guidanceLevel: 'outsider' } : {}) });
  return { initial: engine.createNewState(opts), save, record: save };
}

function objectCount(root) {
  const seen = new Set();
  const visit = item => {
    if (!item || typeof item !== 'object' || seen.has(item)) return;
    seen.add(item);
    Object.values(item).forEach(visit);
  };
  visit(root);
  return seen.size;
}

async function measure([slug, name, steps, step]) {
  let rng = 1234;
  Math.random = () => ((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296);
  const engine = await game(slug + '/_lib/' + name + '.js');
  const { initial, save, record } = await scenario(slug, engine);
  let state = initial;
  const firstBytes = bytes(save(state));
  const firstObjects = objectCount(state);
  let changed = 0, peakBytes = firstBytes, peakObjects = firstObjects, peakRecord = bytes(record(state));
  for (let i = 1; i <= steps; i++) {
    const before = JSON.stringify(state);
    state = step(engine, state, i);
    peakBytes = Math.max(peakBytes, bytes(save(state)));
    peakRecord = Math.max(peakRecord, bytes(record(state)));
    peakObjects = Math.max(peakObjects, objectCount(state));
    if (before === JSON.stringify(state)) break;
    changed++;
  }
  assert.ok(changed > 0, slug + ' did not advance');
  assert.ok(peakBytes <= 1024 * 1024 && peakRecord <= 512 * 1024, slug + ' exceeds default payload budget');
  return { slug, changed, firstBytes, peakBytes, lastBytes: bytes(save(state)), peakRecord,
    firstObjects, peakObjects, lastObjects: objectCount(state) };
}

const results = [];
for (const row of games) results.push(await measure(row));

// The Hunger Games editor stores input and replay progress in its own 6 MiB slot.
const { defaultHungerConfig } = await import('../src/app/hungergames/_lib/hungerGamePresets.js');
const { createHungerRun, advanceHungerRun } = await import('../src/app/hungergames/_lib/hungerGameRuntime.js');
const { createHungerPack, restoreHungerPack } = await import('../src/app/hungergames/_lib/hungerGamePersistence.js');
const config = { ...defaultHungerConfig(), seed: 'storage-audit' };
let run = createHungerRun(config);
const packSize = () => bytes(createHungerPack(config, run));
const firstBytes = packSize(), firstObjects = objectCount(run);
let peakBytes = firstBytes, peakObjects = firstObjects;
while (!run.finished) {
  run = advanceHungerRun(run);
  peakBytes = Math.max(peakBytes, packSize());
  peakObjects = Math.max(peakObjects, objectCount(run));
}
assert.ok(peakBytes <= 6 * 1024 * 1024);
assert.deepEqual(restoreHungerPack(createHungerPack(config, run)).run, run);
results.push({ slug: 'hunger-games', changed: run.history.length, firstBytes, peakBytes,
  lastBytes: packSize(), peakRecord: null, firstObjects, peakObjects, lastObjects: objectCount(run) });
console.table(results);

// Marker objects expose *retention*, without relying on total heap size or RSS.
// Keep a deferred callback for every read to test that it never holds the full save.
class RevisionMarker {}
class PayloadMarker {}
let revision = 0;
const pending = [];
const send = createGamePersistence({
  request: async () => ({ save: { id: 'a'.repeat(24), gameSlug: 'primitive-archive', slotKey: 'slot',
    revision: new RevisionMarker(), payload: new PayloadMarker() } }),
  capture: () => ({ scope: 'fixture', revision }),
  current: session => session.revision === revision,
  confirmReplace: () => false,
});
async function renew() {
  for (let i = 0; i < 256; i++) {
    revision++;
    await send('PUT', '/game-saves/primitive-archive/slot', {});
    const { acceptRevision } = await send('GET', '/game-saves/' + 'a'.repeat(24), null, { deferSaveRevision: true });
    pending.push(acceptRevision);
  }
}
await renew();
await setImmediate();
const retained = type => queryObjects(type, { format: 'count' });
assert.equal(retained(PayloadMarker), 0);
pending.length = 0;
await setImmediate();
assert.equal(retained(RevisionMarker), 1);
console.log('PASS 256 renewals. No saved payloads in pending callbacks. One active slot revision remains.');
// Keep the transport reachable through the final collection.
assert.equal(typeof send, 'function');
