// 별도 임시 브라우저에 시험 자료만 만들며 기존 프로필과 서버에는 연결하지 않는다.
import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.EH_PLAYWRIGHT_CORE || 'playwright-core');
const lib = new URL('../src/app/simulation/_lib/', import.meta.url);
const read = (name) => readFileSync(new URL(name, lib), 'utf8');
const { createSimulationRunInput, REPLAY_SCHEMA } = await import(new URL('simulationReplayRuntime.js', lib));
const input = createSimulationRunInput({ runSeed: 'quota-fixture', settings: { matchMode: 'solo' },
  activeMap: { _id: 'local', zones: [{ zoneId: 'a' }] },
  survivors: [{ _id: 'a', hp: 100 }, { _id: 'b', hp: 100 }] }, null);
const origin = 'http://127.0.0.1:18761';
const runtime = read('simulationReplayRuntime.js');
// 지도·카탈로그·엔진 실행 의존성 없이 실제 입력/결과 검증 함수와 저장 모듈을 실행한다.
const validator = [
  'const REPLAY_SCHEMA = ' + JSON.stringify(REPLAY_SCHEMA) + ';',
  'const SIMULATION_ENGINE_VERSION = ' + JSON.stringify(input.engineVersion) + ';',
  runtime.slice(runtime.indexOf('function getCapturedMapId('), runtime.indexOf('export function createSimulationRunInput(')),
  runtime.slice(runtime.indexOf('export function validateSimulationRunInput('), runtime.indexOf('export function prepareReplayPreview(')),
].join('\n');
const modules = new Map([
  ['/_lib/simulationReplayRuntime', validator],
  ['/_lib/simulationRestart', 'export const restartScope = () => window.fixtureOwner || "anon";'],
  ['/_lib/simulationReplayStorage.js', read('simulationReplayStorage.js')],
  ['/_components/simulationReplayDeletionRuntime.js', read('../_components/simulationReplayDeletionRuntime.js')],
]);
const browser = await chromium.launch({ headless: true, executablePath: process.env.EH_CHROME_PATH || undefined,
  args: ['--disable-background-networking', '--disable-component-update', '--no-first-run', '--disable-sync'] });
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>기기 저장 시험</title>' });
    const body = modules.get(url.pathname);
    return body ? route.fulfill({ contentType: 'text/javascript', body }) : route.abort();
  });
  async function newTab() {
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(async ({ input, schema }) => {
      const storage = await import('/_lib/simulationReplayStorage.js');
      const removal = await import('/_components/simulationReplayDeletionRuntime.js');
      window.storage = storage;
      window.remove = removal.deleteSimulationReplay;
      window.makeRun = (id, size) => ({ id: 'fixture-' + id, schema, finishedAt: id, input,
        events: [{ kind: 'fixture', data: Array.from({ length: size }, () => crypto.randomUUID()).join('') }, { kind: 'match_end' }],
        random: { state: id }, summary: { ending: { outcome: 'last_team', atSec: 10 }, participantCount: 2 },
        finalFrame: { survivors: [{ _id: 'a' }], dead: [{ _id: 'b' }] } });
      window.snapshot = async () => {
        const rows = await storage.listSimulationReplays();
        return Promise.all(rows.map(async ({ id }) => {
          const record = await storage.loadSimulationReplay(id);
          const bytes = new TextEncoder().encode(JSON.stringify(record));
          const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('.');
          return { id, hash };
        }));
      };
    }, { input, schema: REPLAY_SCHEMA });
    return page;
  }
  const [a, b] = await Promise.all([newTab(), newTab()]);
  const cdp = await context.newCDPSession(a);
  const quota = (quotaSize) => cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize });
  const usage = () => cdp.send('Storage.getUsageAndQuota', { origin });
  // 첫 쓰기 전에 한도를 설정해 용량 조회가 새 시험 프로필의 기본값을 재사용하지 않도록 한다.
  await quota(4900000);
  await a.evaluate(async () => {
    for (let i = 1; i <= 11; i++) await window.storage.saveSimulationReplay(window.makeRun(i, i === 6 ? 110000 : 5));
  });
  const baseline = await a.evaluate(() => window.snapshot());
  assert.equal(baseline.length, 10);
  assert.equal(baseline.at(-1).id, 'fixture-2');
  assert.deepEqual(await b.evaluate(() => window.snapshot()), baseline);
  const used = await usage();
  const limit = Math.floor(used.usage + 65536);
  assert.ok(used.usage > 700000);
  await quota(limit);
  const bounded = await usage();
  assert.equal(bounded.overrideActive, true);
  assert.equal(bounded.quota, limit);
  // IndexedDB가 앞선 트랜잭션의 여유 공간을 재사용할 수 있어 대기 후 새 연결로 확인한다.
  await new Promise(resolve => setTimeout(resolve, 35000));
  const kind = await a.evaluate(async () => {
    window.candidate = window.makeRun(12, 55000);
    try { await window.storage.saveSimulationReplay(window.candidate); return 'unexpected-success'; }
    catch (error) { return window.storage.classifySimulationReplayStorageError(error).kind; }
  });
  assert.equal(kind, 'quota', JSON.stringify({ kind, limit, before: used.usage, after: (await usage()).usage }));
  assert.deepEqual(await b.evaluate(() => window.snapshot()), baseline);
  const kept = baseline.filter((row) => row.id !== 'fixture-6');
  await b.evaluate(() => window.remove('fixture-6'));
  assert.deepEqual(await a.evaluate(() => window.snapshot()), kept);
  const remaining = await usage();
  assert.equal(remaining.overrideActive, true);
  assert.equal(remaining.quota, limit);
  const retry = await a.evaluate(() => window.candidate);
  await Promise.all([a, b].map((page) => page.evaluate((record) => window.storage.saveSimulationReplay(record), retry)));
  const saved = await b.evaluate(() => window.snapshot());
  assert.equal(saved.length, 10);
  assert.equal(saved[0].id, retry.id);
  assert.deepEqual(saved.slice(1), kept);
  assert.deepEqual(await a.evaluate(() => window.storage.loadSimulationReplay(window.candidate.id)), retry);
  const final = await usage();
  assert.equal(final.overrideActive, true);
  assert.ok(final.usage <= limit);
  await b.evaluate(() => { window.fixtureOwner = 'account-B'; });
  assert.deepEqual(await b.evaluate(() => window.snapshot()), []);
  await b.evaluate(() => window.remove('fixture-12'));
  assert.deepEqual(await a.evaluate(() => window.snapshot()), saved);
  await quota(undefined);
  console.log('PASS', JSON.stringify({ browser: browser.version(), tabs: 2, before: used.usage, limit, failure: kind,
    preserved: baseline.length, afterDelete: remaining.usage, afterRetry: final.usage, copies: saved.filter((r) => r.id === retry.id).length }));
  await context.close();
} finally { await browser.close(); }
