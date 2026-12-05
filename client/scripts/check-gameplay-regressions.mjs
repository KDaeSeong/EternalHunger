import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const sourceRoot = new URL('../src/', import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!context.parentURL?.startsWith(sourceRoot.href) || !specifier.startsWith('.')) return nextResolve(specifier, context);
    if (specifier.endsWith('.json')) return { ...nextResolve(specifier, context), format: 'module' };
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND' || /\.[a-z]+$/i.test(specifier)) throw error;
      return nextResolve(specifier + '.js', context);
    }
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(sourceRoot.href) || !url.endsWith('.json')) return nextLoad(url, context);
    return { format: 'module', source: 'export default ' + readFileSync(new URL(url), 'utf8'), shortCircuit: true };
  },
});

const game = (file) => import(new URL('app/games/' + file, sourceRoot).href);

test('Schale save completion keeps equipment and credits changed while the request was pending', async () => {
  const engine = await game('schale-idle-rpg/_lib/schaleIdleEngine.js');
  const hookFile = new URL('app/games/schale-idle-rpg/_hooks/useSchaleIdlePersistence.js', sourceRoot);
  const source = readFileSync(hookFile, 'utf8');
  const initial = engine.createNewState({ runId: 'first-duty' });
  let current = initial;
  let sent;
  let complete;
  const hook = runInNewContext(source.slice(source.indexOf('export default function')).replace('export default function', 'function') + '\nuseSchaleIdlePersistence;', {
    ...engine,
    useState: (value) => [value, () => {}],
    apiPut: (_path, body) => {
      sent = body.payload.state;
      return new Promise((resolve) => { complete = resolve; });
    },
    clearApiGetCache: () => {},
  });
  const { saveRun } = hook({
    state: initial,
    token: 'fixture-account',
    setState: (update) => { current = typeof update === 'function' ? update(current) : update; },
    showToast: () => {},
  });
  const save = saveRun();
  current = engine.craftRecipeAction(current, 'rcp_rusty_rifle');
  assert.equal(initial.credits - current.credits, 120);
  const equipment = JSON.stringify(current.equipment);
  complete({});
  await save;
  assert.equal(sent.credits, initial.credits);
  assert.equal(current.credits, initial.credits - 120);
  assert.equal(JSON.stringify(current.equipment), equipment);
  assert.equal(current.lastSavedAt, sent.lastSavedAt);

  const saveAgain = saveRun();
  const secondDuty = engine.createNewState({ runId: 'second-duty' });
  current = secondDuty;
  complete({});
  await saveAgain;
  assert.equal(current, secondDuty);
});

test('Vanguard clears both sides’ temporary damage-check bonuses at end of turn', async () => {
  const engine = await game('ba-vanguard/_lib/baVanguardCatalog.js');
  const deck = engine.getPreset();
  const duel = engine.initDuelState({ meDeck: deck, oppDeck: deck, seed: 1 });
  for (let step = 0; step < 3; step++) engine.advancePhase(duel);
  engine.endTurn(duel);
  for (let step = 0; step < 35 && duel.phase !== 'END'; step++) {
    if (duel.battle?.step === 'GUARD') engine.guardEnd(duel);
    else engine.aiStep(duel, true, false);
  }
  assert.equal(duel.active, 'opp');
  assert.equal(duel.phase, 'END');
  const defender = duel.players.me.circles.VC;
  assert.equal(defender.powerMod, 10000);
  assert.equal(defender.critMod, 1);
  assert.equal(engine.endTurn(duel), true);
  assert.equal(duel.active, 'me');
  assert.equal(defender.powerMod, 0);
  assert.equal(defender.critMod, 0);
});

test('TCG invalid attack targets leave the attacker available for a legal attack', async () => {
  const engine = await game('dual-academy-tcg/_lib/tcgDuelEngine.js');
  let state = engine.createDuelState();
  state = engine.normalSummon(state, state.players.player.hand[0].instanceId, 0);
  if (state.prompt.kind === 'TRIGGER_CONFIRM') state = engine.confirmTrigger(state, false);
  for (let step = 0; step < 5 && state.turn === 1; step++) state = engine.advancePhase(state);
  state = engine.autoPlayEnemy(state);
  state = engine.advancePhase(state);
  assert.equal(state.phase, 'BATTLE');
  assert.equal(state.turnPlayer, 'player');
  const empty = state.players.enemy.monster.findIndex((card) => !card);
  const opponent = state.players.enemy.monster.findIndex(Boolean);
  assert.ok(empty >= 0 && opponent >= 0);
  const rejected = engine.declareAttack(state, 0, empty);
  assert.equal(rejected.players.player.monster[0].hasAttacked, false);
  assert.match(rejected.log[0], /직접 공격할 수 없습니다/);
  assert.equal(engine.declareAttack(rejected, 0, null).players.player.monster[0].hasAttacked, false);
  const attacked = engine.declareAttack(rejected, 0, opponent);
  assert.ok(attacked.events.some(event => event.type === 'ATTACK_DECLARE'));
});

test('Tonkatsu blocks zero-HP battle and allows the student to fight after recovery', async () => {
  const engine = await game('tonkatsu-teacher/_lib/tonkatsuTeacherEngine.js');
  let state = engine.createNewState();
  const id = state.students[0].id;
  for (let attempt = 0; attempt < 20 && state.students[0].currentHp > 0; attempt++) {
    state = engine.battleAction(state, id, { rng: () => 0.99999 });
  }
  assert.equal(state.students[0].currentHp, 0);
  assert.equal(engine.battleForecast(state, id).chancePct, 0);
  const blocked = engine.battleAction(state, id, { rng: () => assert.fail('unfit student entered battle') });
  assert.equal(blocked.gold, state.gold);
  assert.equal(blocked.floor, state.floor);
  assert.equal(blocked.counters.battles, state.counters.battles);
  const recovered = engine.nextDayAction(blocked);
  assert.ok(recovered.students[0].currentHp > 0);
  assert.equal(engine.battleAction(recovered, id, { rng: () => 0 }).floor, state.floor + 1);
});

test('SI career counts a project once and keeps its grade when a new project starts', async () => {
  const engine = await game('si-coding-sim/_lib/siCodingSimEngine.js');
  let state = engine.createNewState();
  for (const task of engine.getActiveTasks(state)) state = engine.submitTaskAction(state, task.id);
  const first = engine.evaluateProjectAction(state);
  const repeated = engine.evaluateProjectAction(first);
  const oldSave = { ...first, projectEvaluations: [first.projectEvaluations[0], first.projectEvaluations[0]] };
  const restored = engine.normalizeState(JSON.parse(JSON.stringify(oldSave)));
  const next = engine.startSelectedProjectSeedAction(restored);
  const unpacked = engine.normalizeState(JSON.parse(JSON.stringify(next)));
  assert.equal(first.projectEvaluations[0].grade, 'FAIL');
  for (const project of [first, repeated, restored, unpacked]) {
    const career = engine.playerProfileSummary(project).career;
    assert.equal(career.failProjects, 1);
    assert.equal(career.completedProjects, 1);
  }
  assert.equal(unpacked.projectEvaluations.length, 0);
  assert.equal(unpacked.archivedProjectGrades.FAIL, 1);
  const packSwitch = engine.selectTaskPackAction(restored, engine.TASK_PACKS[1].id);
  assert.equal(engine.playerProfileSummary(packSwitch).career.failProjects, 1);
});

test('rail departures follow arrival and dwell, including on a route that waits for a token', async () => {
  const engine = await game('rail3d-sim/_lib/rail3dEngine.js');
  let state = engine.createNewState();
  let waiting = false;
  while (state.nowS < 2400 && state.trains.some(train => train.phase !== 'DONE')) {
    state = engine.stepAction(state);
    for (const train of state.trains) {
      if (train.phase === 'DWELL' && train.signalState === 'STOP') {
        waiting = true;
        assert.equal(train.actualDepartS[train.stopIndex], undefined);
      }
      for (const stop of engine.trainDebugDetail(state, train.id).stops) {
        if (stop.actualDepartS === null) continue;
        assert.ok(stop.actualDepartS >= stop.actualArriveS + Math.max(0, stop.scheduledDepartS - stop.scheduledArriveS));
      }
    }
  }
  assert.ok(waiting);
  assert.ok(state.trains.every(train => train.phase === 'DONE'));
  const train = state.trains.find(item => item.id === 'T202');
  assert.ok(train.actualDepartS[1] > train.actualArriveS[1]);
  train.actualDepartS[1] = train.actualArriveS[1] - 1;
  assert.equal(engine.trainDebugDetail(state, train.id).stops[1].actualDepartS, null);
});

test('Tonkatsu daily orders survive save and reset only for the next day', async () => {
  const engine = await game('tonkatsu-teacher/_lib/tonkatsuTeacherEngine.js');
  const fresh = engine.createNewState();
  const recipeId = engine.RECIPES[0].id;
  const partial = engine.fulfillDailyOrdersAction({ ...fresh, mealTokens: { [recipeId]: 1 } });
  assert.equal(partial.dailyOrdersFulfilled, 1);
  const stocked = { ...partial, mealTokens: { [recipeId]: 5 } };
  const finished = engine.fulfillDailyOrdersAction(stocked);
  assert.equal(finished.dailyOrdersFulfilled, 3);
  assert.equal(finished.mealTokens[recipeId], 3);
  const save = JSON.parse(JSON.stringify(finished));
  delete save.dailyOrdersFulfilled;
  const blocked = engine.fulfillDailyOrdersAction(save);
  assert.equal(blocked.gold, finished.gold);
  assert.equal(blocked.counters.orders, 3);
  const nextDay = engine.nextDayAction(blocked);
  const nextOrders = engine.fulfillDailyOrdersAction(nextDay);
  assert.equal(nextOrders.day, 2);
  assert.equal(nextOrders.counters.orders, 6);
});

test('rail time advance matches the requested duration with a partial final step', async () => {
  const engine = await game('rail3d-sim/_lib/rail3dEngine.js');
  const state = engine.setStepSecondsAction(engine.createNewState(), 120);
  const five = engine.runForAction(state, 300);
  const manual = engine.stepAction(engine.stepAction(engine.stepAction(state, 120), 120), 60);
  assert.equal(five.nowS, 300);
  assert.deepEqual(five.trains, manual.trains);
  assert.equal(engine.runForAction(five, 1200).nowS, 1500);
});

test('race length changes stamina use and race scores with identical competitors and rolls', async () => {
  const engine = await game('racing-logos-demo/_lib/racingLogosEngine.js');
  const grid = engine.startRaceSessionAction(engine.createNewState(), 'evt_tokyo_cup', 'aurora', { sessionId: 'identical-rolls' });
  const finish = (distanceM) => engine.advanceRaceToFinishAction({ ...grid, raceSession: { ...grid.raceSession, distanceM } });
  const short = finish(1600);
  const long = finish(2400);
  assert.equal(short.raceSession.status, 'finished');
  assert.equal(long.raceSession.status, 'finished');
  const entry = ({ raceSession }) => raceSession.entries.find(item => item.id === 'aurora');
  assert.ok(entry(short).staminaPct > entry(long).staminaPct);
  assert.notEqual(entry(short).raceScore, entry(long).raceScore);
  assert.equal(engine.normalizeState(JSON.parse(JSON.stringify(long))).raceSession.distanceM, 2400);
});
