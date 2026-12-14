import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import vm from 'node:vm';

// Evaluate only the actual source fingerprint bodies. Do not start commands,
// read archived match results or write version/output files in this check.
const root = new URL('../', import.meta.url);
const wrapperSource = readFileSync(new URL('scripts/run-eternal-hunger-verification.mjs', root), 'utf8');
const generatorSource = readFileSync(new URL('scripts/generate-simulation-version.mjs', root), 'utf8');
const wrapperBody = wrapperSource.slice(wrapperSource.indexOf('function fingerprint()'), wrapperSource.indexOf('\nconst result ='));
const generatorBody = generatorSource.slice(generatorSource.indexOf('const paths ='), generatorSource.indexOf('\nconst target ='));
assert.ok(wrapperBody.startsWith('function fingerprint()') && generatorBody.startsWith('const paths ='),
  'The check must evaluate the real fingerprint implementation.');

const policyPath = fileURLToPath(new URL('../shared/marketItemPolicy.cjs', root));
const runtimePath = fileURLToPath(new URL('src/app/simulation/_lib/simulationFrameRuntime.js', root));
function versions({ mutatePath = '', crlf = false } = {}) {
  const pathsRead = new Set();
  const read = (path, encoding) => {
    const absolute = resolve(path instanceof URL ? fileURLToPath(path) : path);
    pathsRead.add(absolute);
    let content = readFileSync(path, encoding);
    if (absolute === mutatePath) content += '\n// Independent fingerprint mutation.\n';
    if (crlf) content = content.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n');
    return content;
  };
  const common = { createHash, readdirSync, readFileSync: read, join, URL };
  const wrapper = vm.runInNewContext(`${wrapperBody}\nfingerprint();`,
    { ...common, root: fileURLToPath(root) }, { timeout: 10000 });
  const generator = vm.runInNewContext(`${generatorBody}\nversion;`,
    { ...common, root }, { timeout: 10000 });
  return { wrapper, generator, pathsRead };
}

const base = versions();
assert.equal(base.wrapper, base.generator, 'Verification must cover exactly the current engine version sources.');
console.log('PASS verification fingerprints match the real version generator');

const changedPolicy = versions({ mutatePath: policyPath });
assert.notEqual(changedPolicy.wrapper, base.wrapper, 'Changing shared food/water policy must invalidate same-engine verification.');
assert.equal(changedPolicy.wrapper, changedPolicy.generator);
assert.ok(changedPolicy.pathsRead.has(policyPath));
console.log('PASS shared market policy mutations invalidate both fingerprints');

const changedRuntime = versions({ mutatePath: runtimePath });
assert.notEqual(changedRuntime.wrapper, base.wrapper);
assert.equal(changedRuntime.wrapper, changedRuntime.generator);
console.log('PASS simulation runtime mutations remain covered');

const lineEndings = versions({ crlf: true });
assert.equal(lineEndings.wrapper, base.wrapper);
assert.equal(lineEndings.generator, base.generator);
console.log('PASS CRLF normalization retains cross-platform engine identity');

const strategyOutputStatement = wrapperSource.match(/^if \(\['strategy-paired', 'formation-paired'\]\.includes\(mode\)\) commands\[mode\] \+= .*;$/m)?.[0];
assert.ok(strategyOutputStatement, 'Check the actual strategy output argument, not a replacement command.');
for (const mode of ['strategy-paired', 'formation-paired']) {
  const strategyCommand = vm.runInNewContext(`${strategyOutputStatement}\ncommands[mode];`, {
    mode, commands: { [mode]: 'npm run analyze:strategy-comparison --' },
    runId: '2000-01-01T00-00-00.000Z-00000000-0000-4000-8000-000000000000',
  }, { timeout: 1000 });
  assert.match(strategyCommand, / --output=\.verification-runs\/[A-Za-z0-9.-]+\/strategy-comparison\.json$/);
  assert.ok(!strategyCommand.includes('"') && !strategyCommand.includes("'"),
    'The safe relative output path must not acquire literal Windows npm quotes.');
}
console.log('PASS strategy output uses the actual shell-safe unquoted relative path');

const strategyArgsStart = wrapperSource.indexOf("if (['strategy-paired', 'formation-paired'].includes(mode) &&");
const strategyArgumentBlock = wrapperSource.slice(strategyArgsStart,
  wrapperSource.indexOf('\nconst root = fileURLToPath', strategyArgsStart));
assert.ok(strategyArgsStart >= 0 && strategyArgumentBlock.includes('--roster-seed='),
  'Evaluate the production strategy argument parser rather than a copied parser.');
for (const mode of ['strategy-paired', 'formation-paired']) {
  const parse = args => vm.runInNewContext(`${strategyArgumentBlock}\ncommands[mode];`, {
    mode, process: { argv: ['node', 'verification', mode, ...args] },
    commands: { [mode]: 'npm run analyze:strategy-comparison -- --seeds=1101 --repeats=2' },
  }, { timeout: 1000 });
  assert.match(parse([]), /--seeds=1101/);
  assert.ok(!parse(['5501,5502']).includes('--roster-seed='));
  assert.match(parse(['5501,5502', 'STRATEGY:roster-B']),
    /--seeds=5501,5502 --repeats=2 --roster-seed=STRATEGY:roster-B$/);
  for (const args of [['5501,5501'], ['5501', ''], ['5501', 'a,b'], ['5501', 'with space'],
    ['5501', 'a;b'], ['5501', 'a"b'], ['5501', 'safe', 'extra']]) assert.throws(() => parse(args));
}
console.log('PASS paired strategy roster seeds use the real shell-safe parser without changing defaults');

const packageScripts = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).scripts;
const originalFullTasks = ['check:eternal-hunger:regressions', 'check:guest-item-catalog', 'check:guest-farming',
  'check:growth-plan', 'check:opening-deadline:match', 'check:field-resources', 'check:team-tactics',
  'check:team-combat', 'check:combat-damage', 'check:combat-status', 'check:combat-timing',
  'check:character-casting', 'check:team-observer', 'check:live-frames', 'check:action-timeline',
  'check:simulation-random', 'check:simulation-replay', 'check:endgame', 'check:guest-local-progress',
  'check:revive', 'check:custom-roster', 'check:lumia-minimap', 'check:custom-map-runtime', 'check:er-weapons',
  'check:skills', 'check:eternal-hunger-feedback', 'check:eternal-hunger-soundtrack',
  'check:phase-runtime-performance', 'check:runtime:sweep', 'build'];
assert.equal(packageScripts['check:eternal-hunger'], 'node ./scripts/run-eternal-hunger-verification.mjs full');
assert.equal(packageScripts['check:eternal-hunger:chain'], originalFullTasks.map(task => `npm run ${task}`).join(' && '));
assert.match(wrapperSource, /full: 'npm run check:eternal-hunger:chain'/);
const preloadUrl = new URL('scripts/lib/register-simulation-modules.mjs', root).href;
const originalEnvironment = { NODE_OPTIONS: '--trace-warnings', VERIFICATION_TEST: 'preserved' };
const fullEnvironment = vm.runInNewContext(`${wrapperBody}\nverificationChildEnvironment(mode, environment, preloadUrl);`,
  { mode: 'full', environment: originalEnvironment, preloadUrl }, { timeout: 1000 });
assert.equal(fullEnvironment.NODE_OPTIONS, `--trace-warnings --import=${preloadUrl}`);
assert.equal(fullEnvironment.VERIFICATION_TEST, 'preserved');
assert.deepEqual(originalEnvironment, { NODE_OPTIONS: '--trace-warnings', VERIFICATION_TEST: 'preserved' });
const noOptionsEnvironment = {};
const preloadOnly = vm.runInNewContext(`${wrapperBody}\nverificationChildEnvironment(mode, environment, preloadUrl);`,
  { mode: 'full', environment: noOptionsEnvironment, preloadUrl }, { timeout: 1000 });
assert.equal(preloadOnly.NODE_OPTIONS, `--import=${preloadUrl}`);
assert.deepEqual(noOptionsEnvironment, {});
const otherEnvironment = vm.runInNewContext(`${wrapperBody}\nverificationChildEnvironment(mode, environment, preloadUrl);`,
  { mode: 'build', environment: originalEnvironment, preloadUrl }, { timeout: 1000 });
assert.equal(otherEnvironment, originalEnvironment);
assert.equal((wrapperSource.match(/env: childEnvironment/g) || []).length, 2,
  'Both platform spawn branches must receive the child-only preload environment.');
console.log('PASS canonical full entry preserves all 30 tasks and preloads resolution only in its child environment');

function verificationSources(mode, mutatePath = '') {
  return vm.runInNewContext(`${wrapperBody}\nverificationSourceHashes();`, {
    mode, root: fileURLToPath(root), createHash, join,
    readFileSync: (path, encoding) => {
      const content = readFileSync(path, encoding);
      return resolve(path) === mutatePath ? `${content}\n// Independent test mutation.\n` : content;
    },
  }, { timeout: 10000 });
}
const distributionProofPaths = ['scripts/analyze-match-distribution.mjs',
  'scripts/lib/run-random-isolation-match.mjs', 'scripts/lib/match-distribution-frame-tracker.mjs',
  'scripts/lib/match-distribution-diagnostics.mjs', 'scripts/lib/movement-reversal-trace.mjs',
  'scripts/lib/register-simulation-modules.mjs', 'scripts/lib/simulation-module-resolution.mjs',
  'scripts/check-verification-fingerprint.mjs', 'src/app/simulation/_generated/guestItemCatalog.generated.js',
  'src/app/simulation/_generated/simulationEngineVersion.js'];
for (const mode of ['distribution', 'distribution-varied', 'distribution-observer', 'movement-trace']) {
  const before = verificationSources(mode);
  const paths = mode === 'movement-trace'
    ? [...distributionProofPaths, 'scripts/check-movement-reversal-trace.mjs'] : distributionProofPaths;
  for (const path of paths) {
    assert.equal(typeof before[path], 'string', `${mode} must fingerprint ${path}.`);
    const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.notEqual(after[path], before[path],
      'Changing a distribution executor, diagnostic, module hook or generated input must invalidate its receipt.');
  }
}
console.log('PASS distribution executor, diagnostics and generated-input mutations invalidate all distribution modes');
const growthProofPaths = ['scripts/check-growth-progress-inventory.mjs', 'scripts/check-growth-fulfillment-match.mjs',
  'scripts/lib/run-random-isolation-match.mjs', 'scripts/lib/register-simulation-modules.mjs'];
for (const mode of ['growth', 'performance', 'growth-focus-unit', 'initial-weapon-goal-unit', 'full']) {
  const sourceHashes = verificationSources(mode);
  for (const path of growthProofPaths) {
    assert.equal(typeof sourceHashes[path], 'string', `${mode} must fingerprint ${path}.`);
    const changed = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.notEqual(changed[path], sourceHashes[path], 'Changing a growth proof must invalidate same-source verification.');
  }
}
console.log('PASS growth proof and fixture mutations invalidate all applicable verification modes');

for (const mode of ['authored-opening-unit', 'growth', 'performance', 'growth-focus-unit',
  'initial-weapon-goal-unit', 'full']) {
  const path = 'scripts/check-authored-goal-material-reservation.mjs';
  const before = verificationSources(mode);
  const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string', `${mode} must fingerprint the authored material reservation proof.`);
  assert.notEqual(after[path], before[path], 'Changing the real recipe reservation proof must invalidate its receipt.');
}
console.log('PASS authored material reservation proof mutations invalidate their growth verification modes');

for (const mode of ['observer-evidence-unit', 'build', 'runtime-build', 'performance', 'full']) {
  const before = verificationSources(mode);
  for (const path of ['scripts/check-observer-performance-probe.mjs',
    'scripts/check-observer-performance-report.mjs', 'scripts/lib/observer-performance-report.mjs',
    'scripts/check-simulation-cooperative-yield.mjs',
    'src/app/simulation/_components/SimulationMinimapCanvas.js',
    'src/app/simulation/_components/SimulationMinimapPanel.js',
    'src/app/simulation/_components/SimulationMinimapHyperloopControl.js',
    'src/app/games/_components/GameActionIcon.js',
    'src/app/simulation/_components/SimulationObserverPerformancePanel.js',
    'src/app/simulation/_components/observerPerformanceExport.js',
    'src/app/simulation/_components/SimulationControlPanel.js',
    'src/app/simulation/_components/SimulationMarketSeedCard.js',
    'src/app/simulation/_components/SimulationSurvivorBoard.js',
    'src/app/simulation/_components/SimulationGameScreen.js',
    'src/app/simulation/_components/SimulationScreenHeader.js',
    'src/app/simulation/_components/SimulationForbiddenStatusBar.js',
    'src/app/simulation/_components/SimulationEventFeedbackBar.js',
    'src/app/simulation/_components/SimulationWorldSpawnToolbar.js',
    'src/app/simulation/_components/simulationReplayHistoryLifetime.js',
    'src/app/simulation/_components/observerMemoryLifetime.js']) {
    const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.equal(typeof before[path], 'string', `${mode} must fingerprint the map coverage and Worker projection proof.`);
    assert.notEqual(after[path], before[path], 'Changing map geometry hooks or observer evidence policy must invalidate the receipt.');
  }
}
console.log('PASS full-map geometry and Worker projection proof mutations invalidate their verification modes');

for (const path of ['scripts/check-growth-plan.mjs', 'scripts/check-growth-progress-inventory.mjs',
  'scripts/check-growth-observation.mjs', 'scripts/check-custom-crafting.mjs', 'scripts/check-detonation-rules.mjs',
  'scripts/check-late-growth-goals.mjs', 'scripts/check-late-growth-decision-index.mjs',
  'scripts/check-boss-loot-sharing.mjs', 'scripts/check-phase-runtime-performance.mjs', 'scripts/check-team-tactics.mjs',
  'scripts/check-team-resource-goals.mjs', 'scripts/check-team-purchase-goals.mjs',
  'scripts/check-team-boss-goals.mjs', 'scripts/check-simulation-phase-worker-input.mjs']) {
  const before = verificationSources('authored-opening-unit');
  const after = verificationSources('authored-opening-unit', fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string');
  assert.notEqual(after[path], before[path], 'Authored acquisition/initialization proofs must invalidate the receipt.');
}
console.log('PASS authored opening acquisition and initialization proof mutations invalidate their verification mode');
for (const path of ['scripts/check-growth-fulfillment-match.mjs', 'scripts/check-custom-shared-growth-match.mjs',
  'scripts/lib/run-random-isolation-match.mjs']) {
  const before = verificationSources('authored-opening-match');
  const after = verificationSources('authored-opening-match', fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string');
  assert.notEqual(after[path], before[path], 'Authored opening match fixtures and source overlays must invalidate the receipt.');
}
console.log('PASS authored opening full-match and bounded replay proof mutations invalidate their verification mode');

const customGrowthProofPaths = {
  'custom-growth-expanded-match': ['scripts/check-custom-shared-growth-match.mjs'],
  'custom-shared-growth-match': ['scripts/check-custom-shared-growth-match.mjs'],
  'authored-opening-match': ['scripts/check-custom-shared-growth-match.mjs'],
  'custom-growth-unit': ['scripts/check-growth-plan.mjs', 'scripts/check-growth-capacity.mjs',
    'scripts/check-deep-custom-recipe-routes.mjs', 'scripts/check-deep-custom-recipe-growth.mjs',
    'scripts/check-team-tactics.mjs', 'scripts/check-team-regroup.mjs', 'scripts/check-team-resource-goals.mjs',
    'scripts/check-team-purchase-goals.mjs', 'scripts/lib/team-purchase-fixture.mjs',
    'scripts/check-match-distribution-metrics.mjs', 'scripts/lib/match-distribution-diagnostics.mjs',
    'scripts/lib/movement-reversal-trace.mjs'],
};
for (const [mode, paths] of Object.entries(customGrowthProofPaths)) {
  const before = verificationSources(mode);
  for (const path of [...paths, 'scripts/generate-simulation-version.mjs',
    'scripts/check-verification-fingerprint.mjs', 'scripts/lib/run-random-isolation-match.mjs',
    'scripts/lib/match-distribution-frame-tracker.mjs']) {
    assert.equal(typeof before[path], 'string', `${mode} must fingerprint ${path}.`);
    const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.notEqual(after[path], before[path], 'Changing a custom growth proof, fixture, tracker, or verification policy must invalidate its receipt.');
  }
}
console.log('PASS expanded custom match and blocked-growth regroup proofs invalidate their verification modes');

for (const mode of ['guest-equipment-unit', 'guest-equipment-match', 'build', 'runtime-build', 'full']) {
  const before = verificationSources(mode);
  for (const path of ['scripts/check-guest-equipment-goals.mjs', 'scripts/check-guest-equipment-goals-ui.mjs',
    'scripts/lib/hook-handler-harness.mjs',
    'src/app/simulation/_components/SimulationGuestEquipmentGoals.js',
    'src/app/simulation/_components/SimulationLocalCharacterEditor.js',
    'src/app/simulation/_components/SimulationPregameRosterSetup.js',
    'src/app/simulation/_components/SimulationMainStage.js', 'src/styles/ERSimulation.css']) {
    assert.equal(typeof before[path], 'string', `${mode} must fingerprint ${path}.`);
    const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.notEqual(after[path], before[path], 'Guest goal UI, storage bridge and verification changes must invalidate their receipt.');
  }
}
for (const path of ['scripts/check-team-survival-contribution.mjs', 'scripts/check-team-retreat-survival.mjs',
  'scripts/lib/run-combat-scenario.mjs', 'scripts/check-verification-fingerprint.mjs']) {
  const before = verificationSources('team-survival');
  const after = verificationSources('team-survival', fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string');
  assert.notEqual(after[path], before[path], 'Cover survival proof and fixture changes must invalidate their receipt.');
}
console.log('PASS guest equipment UI bridge and real cover survival proof mutations invalidate their verification modes');

for (const path of ['scripts/check-planning-power-snapshot.mjs', 'scripts/check-move-power-sort-match.mjs',
  'scripts/lib/run-random-isolation-match.mjs', 'scripts/check-team-tactics.mjs', 'scripts/check-live-frames.mjs']) {
  const before = verificationSources('move-power-sort');
  const after = verificationSources('move-power-sort', fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string');
  assert.notEqual(after[path], before[path], 'Changing a sorting proof must invalidate its verification receipt.');
}
console.log('PASS sorting reference, fixture and boundary test mutations invalidate their verification mode');
for (const path of ['scripts/check-simulation-cooperative-yield.mjs', 'scripts/check-simulation-phase-worker-match.mjs',
  'scripts/lib/simulation-phase-worker-host.mjs', 'scripts/lib/simulation-worker-cpu.mjs', 'scripts/lib/run-random-isolation-match.mjs']) {
  const before = verificationSources('frame-transport');
  const after = verificationSources('frame-transport', fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string');
  assert.notEqual(after[path], before[path], 'Changing a finite-transport proof must invalidate its verification receipt.');
}
console.log('PASS finite-transport source-stream proofs and fixtures invalidate their verification mode');
for (const mode of ['safe-route-unit', 'safe-route-match']) {
  for (const path of ['scripts/check-safe-route-facts.mjs', 'scripts/lib/run-random-isolation-match.mjs']) {
    const before = verificationSources(mode);
    const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.equal(typeof before[path], 'string');
    assert.notEqual(after[path], before[path], 'Changing the fresh route oracle or match harness must invalidate its receipt.');
  }
}
for (const path of ['scripts/check-team-resource-goals.mjs', 'scripts/check-team-purchase-goals.mjs',
  'scripts/check-team-coordination-scheduling.mjs', 'scripts/check-planning-power-snapshot.mjs',
  'scripts/lib/match-distribution-diagnostics.mjs', 'scripts/lib/movement-reversal-trace.mjs',
  'scripts/lib/team-purchase-fixture.mjs']) {
  const before = verificationSources('safe-route-unit');
  const after = verificationSources('safe-route-unit', fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string');
  assert.notEqual(after[path], before[path], 'Changing a team route boundary test must invalidate its receipt.');
}
console.log('PASS safe-route full-match oracle and team-decision fixture mutations invalidate their verification modes');
const kioskQuoteSharedPaths = ['scripts/check-kiosk-movement-quote-cache.mjs',
  'scripts/lib/run-random-isolation-match.mjs', 'scripts/generate-simulation-version.mjs',
  'scripts/check-verification-fingerprint.mjs'];
for (const mode of ['kiosk-quote-unit', 'kiosk-quote-match']) {
  const before = verificationSources(mode);
  for (const path of kioskQuoteSharedPaths) {
    assert.equal(typeof before[path], 'string', `${mode} must fingerprint ${path}.`);
    const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.notEqual(after[path], before[path], 'Changing a kiosk quote proof, fixture, generator, or fingerprint checker must invalidate its verification receipt.');
  }
}
const kioskQuoteUnitPaths = ['scripts/check-procurement-transactions.mjs',
  'scripts/check-kiosk-catalog-contract.mjs', 'scripts/check-market-item-policy.mjs',
  'scripts/check-team-purchase-goals.mjs', 'scripts/check-default-kiosk-goals.mjs',
  'scripts/check-kiosk-material-identity.mjs', 'scripts/check-kiosk-exchange-inputs.mjs',
  'scripts/check-kiosk-goal-exchanges.mjs', 'scripts/lib/team-purchase-fixture.mjs',
  'eslint.runtime.config.mjs'];
const kioskQuoteUnitBefore = verificationSources('kiosk-quote-unit');
for (const path of kioskQuoteUnitPaths) {
  assert.equal(typeof kioskQuoteUnitBefore[path], 'string', `kiosk-quote-unit must fingerprint ${path}.`);
  const after = verificationSources('kiosk-quote-unit', fileURLToPath(new URL(path, root)));
  assert.notEqual(after[path], kioskQuoteUnitBefore[path], 'Changing a kiosk quote unit proof, shared fixture, or lint boundary must invalidate its verification receipt.');
}
const safeRouteFixtureBefore = verificationSources('safe-route-unit');
const safeRouteFixtureAfter = verificationSources('safe-route-unit',
  fileURLToPath(new URL('scripts/lib/team-purchase-fixture.mjs', root)));
assert.equal(typeof safeRouteFixtureBefore['scripts/lib/team-purchase-fixture.mjs'], 'string');
assert.notEqual(safeRouteFixtureAfter['scripts/lib/team-purchase-fixture.mjs'],
  safeRouteFixtureBefore['scripts/lib/team-purchase-fixture.mjs'],
  'Changing the safe-route team-purchase fixture helper must invalidate its verification receipt.');
console.log('PASS kiosk quote unit/match and safe-route shared fixture mutations invalidate their verification modes');
const kioskReservationPath = 'scripts/check-kiosk-growth-reservation.mjs';
for (const mode of ['kiosk-quote-unit', 'kiosk-quote-match', 'safe-route-unit', 'growth', 'performance', 'full']) {
  const before = verificationSources(mode);
  const after = verificationSources(mode, fileURLToPath(new URL(kioskReservationPath, root)));
  assert.equal(typeof before[kioskReservationPath], 'string', `${mode} must fingerprint the kiosk reservation proof.`);
  assert.notEqual(after[kioskReservationPath], before[kioskReservationPath],
    'Changing the kiosk reservation proof must invalidate every applicable chained verification receipt.');
}
console.log('PASS kiosk reservation proof mutations invalidate all applicable chained verification modes');
const growthMovementPath = 'scripts/check-growth-safe-movement.mjs';
for (const mode of ['safe-route-unit', 'safe-route-match', 'growth', 'performance', 'full']) {
  const before = verificationSources(mode);
  const after = verificationSources(mode, fileURLToPath(new URL(growthMovementPath, root)));
  assert.equal(typeof before[growthMovementPath], 'string', `${mode} must fingerprint the growth movement proof.`);
  assert.notEqual(after[growthMovementPath], before[growthMovementPath],
    'Changing growth movement checks must invalidate applicable chained verification receipts.');
}
console.log('PASS growth movement proof mutations invalidate applicable chained verification modes');
const coordinationProofPaths = ['scripts/check-team-shared-safe-targets.mjs',
  'scripts/check-combat-scenario-clock.mjs', 'scripts/lib/run-combat-scenario.mjs'];
for (const mode of ['team-survival', 'team-participation-unit', 'safe-route-unit', 'growth', 'full']) {
  const before = verificationSources(mode);
  for (const path of coordinationProofPaths) {
    const after = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.equal(typeof before[path], 'string', `${mode} must fingerprint ${path}.`);
    assert.notEqual(after[path], before[path],
      'Changing coordination or combat clock proofs must invalidate applicable verification receipts.');
  }
}
console.log('PASS shared target and combat clock proof mutations invalidate applicable verification modes');
const authoredMaterialProofPath = 'scripts/check-authored-material-classification.mjs';
for (const mode of ['growth', 'build', 'runtime-build', 'performance', 'full']) {
  const before = verificationSources(mode);
  const after = verificationSources(mode, fileURLToPath(new URL(authoredMaterialProofPath, root)));
  assert.equal(typeof before[authoredMaterialProofPath], 'string', `${mode} must fingerprint authored material classification proof.`);
  assert.notEqual(after[authoredMaterialProofPath], before[authoredMaterialProofPath],
    'Changing the actual authored-material crafting proof must invalidate applicable verification receipts.');
}
console.log('PASS authored material proof mutations invalidate applicable verification modes');
for (const mode of ['build', 'phase-worker-release', 'formation-paired', 'module-resolution-compat']) {
  const sourceHashes = verificationSources(mode);
  for (const path of ['scripts/lib/register-simulation-modules.mjs', 'scripts/lib/simulation-module-resolution.mjs']) {
    assert.equal(typeof sourceHashes[path], 'string', `${mode} must fingerprint ${path}.`);
    const changed = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.notEqual(changed[path], sourceHashes[path], 'Changing a module-resolution policy must invalidate same-source verification.');
  }
}
console.log('PASS module registration and resolution policy mutations invalidate applicable verification modes');
for (const mode of ['build', 'runtime-build', 'full', 'phase-worker-release',
  'module-resolution-compat', 'worker-build-context-parity']) {
  const sourceHashes = verificationSources(mode);
  for (const path of ['scripts/check-phase-worker-build-entry.mjs',
    'scripts/lib/run-random-isolation-match.mjs']) {
    assert.equal(typeof sourceHashes[path], 'string', `${mode} must fingerprint ${path}.`);
    const changed = verificationSources(mode, fileURLToPath(new URL(path, root)));
    assert.notEqual(changed[path], sourceHashes[path],
      'Changing the Worker build-entry check or fresh-input helper must invalidate its verification receipt.');
  }
}
console.log('PASS Worker build-entry and fresh-input mutations invalidate all six release verification modes');
for (const path of ['scripts/check-eternal-hunger-regressions.mjs', 'scripts/check-guest-character-profiles.mjs',
  'scripts/check-simulation-random.mjs', 'scripts/check-team-regroup.mjs']) {
  const before = verificationSources('full');
  const after = verificationSources('full', fileURLToPath(new URL(path, root)));
  assert.equal(typeof before[path], 'string', `The full chain must fingerprint ${path}.`);
  assert.notEqual(after[path], before[path], 'Regression entry and cold local bootstrap changes must invalidate the full receipt.');
}
console.log('PASS regression entry, RNG/movement fixtures and cold local bootstrap proofs invalidate the full-chain receipt');
console.log(JSON.stringify({ pass: true, checks: 25, engine: base.wrapper,
  scope: 'source-only verification/version fingerprint and read-only mutations; not a full gate or browser timing' }));
