// Optional development check. Use a disposable headless browser against a
// local production build only. Never attach to an existing browser profile.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const routeCheck = args.length === 1 && args[0] === '--routes';
const layoutCheck = args.length === 1 && args[0] === '--layout';
const touchCheck = args.length === 1 && args[0] === '--touch';
const directorCheck = args.length === 1 && args[0] === '--director';
const completionCheck = args.length === 1 && args[0] === '--completion';
const accessibilityCheck = args.length === 1 && args[0] === '--accessibility';
const journeyCheck = args.length === 1 && args[0] === '--variant';
const recoveryCheck = args.length === 1 && args[0] === '--recovery';
const paceCheck = args.length === 1 && args[0] === '--pace';
const packsCheck = args.length === 1 && args[0] === '--packs';
// Exploratory runs support every playback speed. The performance report
// still requires exactly three runs each at 1x, 8x and 32x, in that order.
const request = args.length === 1 && /^--(watch|retention)=(.+)$/.exec(args[0]);
const retention = request?.[1] === 'retention';
const requested = request ? request[2].split(',') : [];
const speeds = requested.length <= 9 && requested.every(value => ['1', '2', '4', '8', '16', '32'].includes(value))
  ? requested.map(Number) : [];
assert.ok(routeCheck || layoutCheck || touchCheck || directorCheck || completionCheck || accessibilityCheck || journeyCheck || recoveryCheck || paceCheck || packsCheck || speeds.length, 'Use --routes, --layout, --touch, --director, --completion, --accessibility, --variant, --recovery, --pace, --packs, --watch=32,8 or --retention=8,8,8');
assert.ok(!retention || !process.env.EH_OBSERVER_RESULT_DIR, 'Retention checks cannot export performance reports');
const client = fileURLToPath(new URL('../', import.meta.url));
const dist = path.resolve(client, process.env.EH_NEXT_DIST_DIR || '.next');
const build = readFileSync(path.join(dist, 'BUILD_ID'), 'utf8').trim();
const { chromium } = createRequire(import.meta.url)(process.env.EH_PLAYWRIGHT_CORE || 'playwright-core');
process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.NODE_ENV = 'production';
const { default: next } = await import('next');
const app = next({ dev: false, dir: client, hostname: '127.0.0.1' });
const handler = app.getRequestHandler();
const watchRoute = '/eternalhunger/evaluate?perfProbe=1';
const routes = ['/eternalhunger', '/games/primitive-archive/play', '/games/si-coding-sim/play', watchRoute];
// Keep the home link's automatic prefetch in the first-load totals.
const paths = new Set(['/', ...routes.map(route => route.split('?')[0])]);
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://127.0.0.1');
  if (req.method !== 'GET' || !(paths.has(pathname) || pathname.startsWith('/_next/static/')
    || /^\/(games|Images)\/.+\.(svg|webp|png|jpg)$/i.test(pathname))) {
    res.writeHead(404).end();
    return;
  }
  handler(req, res);
});

async function open(browser, origin, route) {
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'ko-KR',
    ...(touchCheck ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 } }) });
  const page = await context.newPage();
  const errors = [], js = new Set(), navigation = new Set();
  let apiRequests = 0;
  await context.route('**/*', request => {
    const url = new URL(request.request().url());
    if (url.origin !== origin || request.request().method() !== 'GET') return request.abort();
    if (url.searchParams.has('_rsc') && url.pathname !== route.split('?')[0]) navigation.add(url.pathname);
    if (!url.pathname.startsWith('/api/')) return request.continue();
    apiRequests++;
    return request.fulfill({ status: 401, json: {} });
  });
  page.on('pageerror', error => errors.push(error.message.slice(0, 150)));
  page.on('response', response => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith('/_next/static/') && pathname.endsWith('.js') && response.status() === 200) {
      js.add(pathname.slice('/_next/'.length));
    }
  });
  function size() {
    let raw = 0, gz = 0;
    for (const file of js) {
      const absolute = path.resolve(dist, file);
      assert.ok(absolute.startsWith(dist + path.sep));
      const bytes = readFileSync(absolute);
      raw += bytes.length;
      gz += gzipSync(bytes).length;
    }
    return { files: js.size, raw, gz };
  }
  page.setDefaultTimeout(20000);
  const response = await page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert.equal(response.status(), 200);
  await page.waitForTimeout(2400);
  return { page, context, size, navigation, check() {
    assert.deepEqual(errors, []);
    assert.equal(apiRequests, 0);
    assert.ok(js.size > 0);
  } };
}

async function initialAssets(browser, origin) {
  for (const route of routes) {
    const { page, context, size, navigation, check } = await open(browser, origin, route);
    const js = size();
    const expected = route.includes('primitive-archive') ? '빠른 행동' : route.includes('si-coding') ? '현장 보드' : 'GAME READY';
    assert.ok((await page.locator('body').innerText()).includes(expected), route);
    if (route === '/eternalhunger') assert.equal(await page.getByTestId('observer-performance-panel').count(), 0);
    if (route === watchRoute) await page.getByTestId('observer-performance-start').waitFor();
    check();
    if (route.startsWith('/games/')) {
      assert.deepEqual([...navigation], [], 'Header or detail links fetched other pages during play');
      assert.ok(await page.locator('header a[href="/"]').count(), 'Home link is available');
    }
    console.log(JSON.stringify({ route, ...js, prefetched: [...navigation] }));
    await context.close();
  }
}

async function measureRetention(page, read, timeOrigin, checkpoint) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(1600);
    const settled = await read();
    const lifetime = await page.getByTestId('observer-memory-lifetime-result')
      .evaluate(el => JSON.parse(el.textContent));
    assert.equal(lifetime.supported, true);
    assert.equal(settled.timeOrigin, timeOrigin);
    const closed = lifetime.owners.filter(owner => owner.closed);
    const targets = closed.flatMap(owner => owner.targets);
    assert.ok(targets.length, 'Expected roots of previous sessions');
    const pending = targets.filter(target => target.state !== 'collected');
    const { usedSize, backingStorageSize } = await session.send('Runtime.getHeapUsage');
    const { documents, nodes, jsEventListeners } = await session.send('Memory.getDOMCounters');
    console.log(JSON.stringify({ afterCollection: true, checkpoint, heap: settled.heap, usedSize,
      backingStorageSize, documents, nodes, jsEventListeners,
      elements: settled.elements, closed: closed.length, open: lifetime.owners.length - closed.length,
      evicted: lifetime.evictedOwners, targets: targets.length, collected: targets.length - pending.length,
      pendingNames: [...new Set(pending.map(target => target.name))] }));
  } finally {
    await session.detach();
  }
}

async function watch(browser, origin) {
  const reportDir = process.env.EH_OBSERVER_RESULT_DIR;
  if (reportDir) mkdirSync(reportDir, { recursive: true });
  const { page, check } = await open(browser, origin, watchRoute);
  const ready = page.getByRole('button', { name: '평가 시작', exact: true }).first();
  const replay = page.getByRole('button', { name: '동일 조건으로 재경기', exact: true }).first();
  const speedControl = page.locator('select.autoplay-speed').first();
  const read = () => page.evaluate(() => ({
    heap: performance.memory?.usedJSHeapSize ?? null, elements: document.querySelectorAll('*').length,
    timeOrigin: performance.timeOrigin, visibility: document.visibilityState,
  }));
  // Establish one replay using the product's local guest flow. Keep this
  // document and browser storage. Only retention diagnostics force a
  // collection between replays and they never export performance reports.
  const { inspectObserver } = await import('./lib/verify-game-browser.mjs');
  const checkInitial = async () => {
    const layout = await inspectObserver(page);
    assert.deepEqual(layout.failures, [], JSON.stringify(layout));
    return layout;
  };
  // Cold starts under CPU contention may hydrate the map after DOMContentLoaded.
  // Keep this outside the active interval and retain the full layout checks.
  await ready.waitFor({ state: 'visible', timeout: 60000 });
  await page.locator('[data-observer-map-content]').first().waitFor({ timeout: 60000 });
  await page.locator('.minimap-team-legend').first().waitFor({ timeout: 60000 });
  await page.locator('.observer-brief').first().waitFor({ timeout: 60000 });
  const initial = { ...await read(), layout: await checkInitial() };
  await speedControl.selectOption('32');
  await ready.click();
  await replay.waitFor({ state: 'visible', timeout: 240000 });
  await replay.click();
  await ready.waitFor();
  console.log(JSON.stringify({ initial, warmupComplete: true }));
  let id;
  if (retention) await measureRetention(page, read, initial.timeOrigin, 'warmup');
  for (const [index, speed] of speeds.entries()) {
    const label = (retention ? 'retention-' : 'headless-') + speed + '-' + (index + 1);
    await speedControl.selectOption(String(speed));
    await page.getByTestId('observer-performance-label').fill(label);
    await page.waitForTimeout(450);
    const layout = await checkInitial();
    const before = await read();
    assert.equal(before.timeOrigin, initial.timeOrigin);
    assert.equal(before.visibility, 'visible');
    // Activate the local test controls without scrolling the map off-screen.
    await page.getByTestId('observer-performance-start').evaluate(el => el.click());
    await ready.evaluate(el => el.click());
    await replay.waitFor({ state: 'visible', timeout: Math.max(240000, Math.ceil(1800000 / speed)) });
    await page.waitForFunction(expected => {
      try {
        const data = JSON.parse(document.querySelector('[data-testid=observer-performance-result]').textContent);
        return data.label === expected && data.boundary.status === 'settled';
      } catch { return false; }
    }, label, { timeout: 30000 });
    const result = await page.getByTestId('observer-performance-result').evaluate(el => JSON.parse(el.textContent));
    // Persist each completed diagnostic before checking its gates. A failed
    // run stays inspectable and a retry cannot silently overwrite it.
    if (reportDir) writeFileSync(path.join(reportDir, label + '.json'), JSON.stringify(result) + '\n', { flag: 'wx' });
    const { initial: start, final: end } = result.context;
    const activeMs = result.context.activeEndOffsetMs - result.context.activeStartOffsetMs;
    assert.ok(Number.isFinite(activeMs) && activeMs > 0 && activeMs <= result.elapsedMs);
    id ??= start.replayId;
    assert.ok(id && start.replayMode && end.replayMode);
    assert.equal(start.replayId, id);
    assert.equal(end.replayId, id);
    assert.equal(start.matchSec, 0);
    assert.equal(start.speed, speed);
    assert.equal(end.speed, speed);
    assert.equal(result.context.speedChanges, 0);
    assert.equal(result.context.pauses, 0);
    assert.equal(result.boundary.stopReason, 'replay-complete');
    assert.ok(end.isGameOver && end.comparisonMatched && end.comparedEvents > 0);
    assert.equal(result.mapCoverage.fullyDisplayedThroughout, true, JSON.stringify(result.mapCoverage.firstFailure));
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'A measured replay scrolled the document');
    assert.equal(result.visibility.durationMs.hidden, 0);
    assert.equal(result.visibility.durationMs.unknown, 0);
    const startup = await page.evaluate(() => ['request', 'created', 'ready', 'first-frame'].map(stage =>
      performance.getEntriesByName('eh.worker.' + stage, 'mark').map(entry => entry.startTime)));
    assert.ok(startup.every(records => records.length === 1), JSON.stringify(startup));
    const startupMs = startup.map(([time]) => Math.round((time - startup[0][0]) * 10) / 10);
    assert.deepEqual(startupMs, [...startupMs].sort((a, b) => a - b));
    check();
    await replay.click();
    await ready.waitFor();
    await page.waitForTimeout(2000);
    const reset = await read();
    assert.equal(reset.timeOrigin, initial.timeOrigin);
    console.log(JSON.stringify({ label, layout, startupMs, version: result.engineVersion, seed: end.seed,
      events: end.comparedEvents, matched: end.comparisonMatched, matchSec: end.matchSec,
      elapsedMs: result.elapsedMs, activeMs, effectiveSpeed: end.matchSec * 1000 / activeMs,
      raf: result.raf.intervalMs, longTasks: result.longTasks.count, longestMs: result.longTasks.maxMs,
      slowestInterval: result.raf.slowestIntervals?.[0],
      heapBefore: before.heap, heapEnd: result.memory?.usedBytes ?? result.heap?.usedBytes ?? null,
      heapReset: reset.heap, elementsReset: reset.elements,
      map: { full: result.mapCoverage.fullyDisplayedThroughout, samples: result.mapCoverage.samples,
        clipped: result.mapCoverage.clippedSamples, missing: result.mapCoverage.missingSamples,
        firstFailure: result.mapCoverage.firstFailure?.reason ?? null } }));
    if (retention) await measureRetention(page, read, initial.timeOrigin, label);
  }
  if (!retention) await measureRetention(page, read, initial.timeOrigin, 'end');
  check();
}

let browser;
try {
  await app.prepare();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true, executablePath: process.env.EH_CHROME_PATH || undefined,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run',
      '--mute-audio', '--enable-precise-memory-info'] });
  console.log(JSON.stringify({ build, headless: true, browser: browser.version() }));
  if (routeCheck) await initialAssets(browser, origin);
  else if (touchCheck) {
    const { checkTouchObserver } = await import('./lib/verify-game-browser.mjs');
    await checkTouchObserver(browser, origin, open);
  }
  else if (paceCheck) {
    const { measureObserverPace } = await import('./lib/measure-observer-pace.mjs');
    await measureObserverPace(browser, origin, open);
  } else if (directorCheck) {
    const { checkObserverDirector } = await import('./lib/verify-game-browser.mjs');
    await checkObserverDirector(browser, origin, open);
  } else if (recoveryCheck) {
    const { checkGuestRecovery } = await import('./lib/verify-guest-recovery.mjs');
    console.log(JSON.stringify(await checkGuestRecovery(browser, origin, open)));
  } else if (journeyCheck) {
    const { checkVariantJourney } = await import('./lib/verify-simulation-completion.mjs');
    console.log(JSON.stringify(await checkVariantJourney(browser, origin, open)));
  } else if (accessibilityCheck) {
    const { checkAccessibleLayout } = await import('./lib/verify-simulation-completion.mjs');
    console.log(JSON.stringify(await checkAccessibleLayout(browser, origin, open)));
  } else if (completionCheck) {
    const { checkSimulationCompletion } = await import('./lib/verify-simulation-completion.mjs');
    console.log(JSON.stringify(await checkSimulationCompletion(browser, origin, open, { finishSolo: true, finishReplay: true })));
  } else if (layoutCheck || packsCheck) {
    const { checkObserverLayout, checkTaskPackLoading } = await import('./lib/verify-game-browser.mjs');
    if (layoutCheck) await checkObserverLayout(browser, origin, open, watchRoute);
    else await checkTaskPackLoading(browser, origin, open);
  } else await watch(browser, origin);
} catch (error) {
  // Next installs exception handlers. A failing local assertion must still
  // return a nonzero exit status to a parent process.
  process.exitCode = 1;
  console.error(error?.name, error?.message);
  try { console.error(error.stack); } catch { /* Some Next.js stacks contain unresolvable Windows file URLs. */ }
} finally {
  await browser?.close();
  if (server.listening) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  await app.close();
}
