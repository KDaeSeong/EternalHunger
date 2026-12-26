import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createHandlerHarness } from './lib/hook-handler-harness.mjs';
import { ETERNAL_HUNGER_SOUNDTRACK as soundtrack, resolveEternalHungerBgmScene as base,
  eternalHungerEventMusic as eventMusic } from '../src/app/simulation/_lib/eternalHungerSoundtrack.js';
import { DEFAULT_GAME_BGM_VOLUME, readGameBgmVolume, writeGameBgmVolume, writeGameBgmEnabled,
  readGameBgmEnabled } from '../src/app/games/_lib/gameBgmPreferences.js';
import { readGameSfxPreference, writeGameSfxPreference } from '../src/app/games/_lib/gameSfxPreferences.js';
import { gameBgmRenderedTrack } from '../src/app/games/_lib/gameBgmRenderedTracks.js';

// 장면 전환과 재생 제어만 검사한다. 음원 요청·디코딩·합성·출력은 모두 메모리 대역이다.
const provider = new URL('../src/app/games/_components/GameBgmProvider.js', import.meta.url).href;
const sfx = new URL('../src/app/games/_lib/useGameSfx.js', import.meta.url).href;
const harness = new URL('./lib/hook-handler-harness.mjs', import.meta.url).href;
const moduleUrl = (source) => 'data:text/javascript,' + encodeURIComponent(source);
const ui = moduleUrl([
  'export * from ' + JSON.stringify(harness),
  'import { useMemo } from ' + JSON.stringify(harness),
  'export const createContext = () => ({ Provider: "provider" }), useContext = () => null',
  'export const useSyncExternalStore = (_, read) => read()',
  'export const useCallback = (call, deps) => useMemo(() => call, deps)',
].join(';\n'));
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ([provider, sfx].includes(context.parentURL)) {
      if (specifier === 'react') return { shortCircuit: true, url: ui };
      if (specifier === 'next/navigation') return { shortCircuit: true, url: moduleUrl('export const usePathname = () => "/eternalhunger";') };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (![provider, sfx].includes(url)) return nextLoad(url, context);
    let source = readFileSync(new URL(url), 'utf8');
    if (url === provider) {
      const schedule = 'scheduleMusicStep(nextSession, nextSession.nextStep, nextSession.nextTime);';
      assert.ok(source.includes(schedule));
      source = source.replace(schedule, 'globalThis.__pumps++;');
    } else {
      const play = 'profile.forEach((spec, index) => playVoice(';
      assert.ok(source.includes(play));
      source = source.replace(play, 'profile.forEach((spec, index) => globalThis.__voice(');
    }
    return { shortCircuit: true, format: 'module', source: ts.transpileModule(source, {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText };
  },
});
let serial = 0, voices = 0;
globalThis.__pumps = 0;
globalThis.__voice = () => { voices++; };
const pending = new Map(), timers = new Map(), storage = new Map(), graphs = [], issues = [];
const settle = () => new Promise(resolve => setImmediate(resolve));
function settleTransitions() {
  for (const [id, item] of timers) {
    if (item.ms === 75) continue;
    timers.delete(id);
    item.run();
  }
}
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)),
};
globalThis.fetch = async (url) => new Promise(resolve => {
  assert.equal(pending.has(url), false);
  pending.set(url, (ok = true) => {
    pending.delete(url);
    resolve({ ok, status: ok ? 200 : 503, arrayBuffer: async () => new ArrayBuffer(0) });
  });
});
class Param {
  value = 0;
  setValueAtTime(value) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  cancelScheduledValues() {}
}
function makeNode() {
  const node = { connect(to) { this.to = to; }, disconnect() {}, start() { this.started = true; },
    stop() { this.stopped = true; this.onended?.(); } };
  for (const key of ['gain', 'Q', 'frequency', 'delayTime', 'threshold', 'knee', 'ratio', 'attack', 'release']) node[key] = new Param();
  return node;
}
class SilentContext {
  currentTime = 1;
  sampleRate = 100;
  state = 'suspended';
  destination = {};
  sources = [];
  gains = [];
  constructor() { graphs.push(this); }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
  async decodeAudioData(data) { assert.equal(data.byteLength, 0); return { duration: 88 }; }
  createBuffer() { return { numberOfChannels: 0, getChannelData: () => ({}) }; }
  createGain() { const node = makeNode(); this.gains.push(node); return node; }
  createDelay = makeNode;
  createBiquadFilter = makeNode;
  createConvolver = makeNode;
  createDynamicsCompressor = makeNode;
  createBufferSource() { const source = makeNode(); this.sources.push(source); return source; }
}
globalThis.window = Object.assign(new EventTarget(), {
  AudioContext: SilentContext, localStorage, clearTimeout: (id) => timers.delete(id),
  setTimeout: (run, ms) => { timers.set(++serial, { run, ms }); return serial; },
});
const dataset = {};
globalThis.document = Object.assign(new EventTarget(), { hidden: false, documentElement: { dataset } });
const { default: Music } = await import(provider);
const { default: useGameSfx } = await import(sfx);
const mount = () => {
  const h = createHandlerHarness(Music, {});
  return {
    h,
    get controls() { return h.flush().props.value; },
    scene(theme) { h.flush().props.value.setMusicScene(theme); h.flush(); },
  };
};
const track = (theme) => gameBgmRenderedTrack(theme).src;
async function respond(theme, ok = true) {
  const callback = pending.get(track(theme));
  assert.ok(callback, '시험 응답 대기 중인 장면 없음 ' + theme);
  callback(ok);
  await settle();
  settleTransitions();
}
const active = (graph) => graph.sources.filter(s => s.started && !s.stopped);
const ready = base({ day: 0 }), day = base({ day: 1 }), night = base({ day: 2, phase: 'night' });
const combat = eventMusic({ action: 'combat-kill' }).theme;
const boss = eventMusic({ action: 'boss-spawn' }).theme;
const rift = eventMusic({ action: 'rift-battle' }).theme;
const final = base({ day: 6 }), result = base({ isGameOver: true, hasWinner: true }), defeat = base({ isGameOver: true });
const themes = [ready, day, night, combat, rift, boss, final, result, defeat];
assert.deepEqual(themes, soundtrack.map(row => row.theme));
assert.equal(readGameBgmEnabled(), false);
if (readGameBgmVolume() !== DEFAULT_GAME_BGM_VOLUME) issues.push('첫 음량 ' + readGameBgmVolume());
const muted = mount();
muted.scene(ready);
window.dispatchEvent(new Event('pointerdown'));
assert.equal(graphs.length, 0);
muted.h.unmount();
writeGameBgmEnabled(true);
writeGameBgmVolume(0.37);
for (const theme of themes) {
  const music = mount();
  music.scene(theme);
  assert.equal(music.controls.volume, 0.37);
  assert.equal(pending.size, 0);
  window.dispatchEvent(new Event('pointerdown'));
  assert.equal(dataset.gameBgmAssetStatus, 'loading');
  await respond(theme);
  assert.equal(dataset.gameBgmTheme, theme);
  assert.equal(dataset.gameBgmSource, 'rendered');
  const graph = graphs.at(-1);
  assert.equal(active(graph).length, 1);
  const source = active(graph)[0];
  assert.equal(source.loop, true);
  assert.ok(source.loopStart < source.loopEnd && source.loopEnd <= 88);
  music.scene(theme);
  assert.equal(graph.sources.length, 1);
  music.h.unmount();
  settleTransitions();
  assert.equal(graph.state, 'closed');
  assert.equal(active(graph).length, 0);
}
const music = mount();
music.scene(day);
window.dispatchEvent(new Event('keydown'));
music.scene(final);
music.scene(day);
await respond(final);
assert.equal(dataset.gameBgmTheme, day);
await respond(day);
assert.equal(dataset.gameBgmSource, 'rendered');
const graph = graphs.at(-1);
const master = graph.gains.find(n => n.to?.threshold && n.to.to === graph.destination);
assert.ok(master);
music.scene(combat);
assert.equal(dataset.gameBgmTheme, day);
music.scene(day);
await respond(combat);
if (dataset.gameBgmTheme !== day || dataset.gameBgmPendingTheme) issues.push('늦은 교전 응답이 낮을 덮음');
music.scene(boss);
music.scene(result);
await respond(result);
await respond(boss);
assert.equal(dataset.gameBgmTheme, result);
assert.equal(active(graph).length, 1);
music.scene(night);
await respond(night, false);
assert.equal(dataset.gameBgmAssetStatus, 'fallback');
assert.equal(dataset.gameBgmSource, 'synth');
assert.ok(globalThis.__pumps > 0);
assert.equal(active(graph).length, 0);
music.scene(defeat);
await respond(defeat);
assert.equal(dataset.gameBgmTheme, defeat);
assert.equal(active(graph).length, 1);
music.scene(night);
await respond(night);
assert.equal(dataset.gameBgmTheme, night);
music.scene(rift);
music.controls.toggleMusic();
music.h.render();
await respond(rift);
assert.equal(readGameBgmEnabled(), false);
assert.equal(active(graph).length, 0);
assert.equal(dataset.gameBgmState, 'paused');
document.hidden = true;
document.dispatchEvent(new Event('visibilitychange'));
document.hidden = false;
document.dispatchEvent(new Event('visibilitychange'));
music.controls.toggleMusic();
music.h.render();
await settle();
if (master.gain.value < 0.01) issues.push('음소거 중 탭 복귀 후 다시 켜도 무음');
music.controls.setVolume(0);
if (master.gain.value !== 0) issues.push('저장 음량 0에서 이득 ' + master.gain.value);
assert.equal(readGameBgmVolume(), 0);
music.controls.setVolume(0.32);
assert.equal(readGameBgmVolume(), 0.32);
music.scene('archive-survival');
await respond('archive-survival');
music.scene('archive-frontier');
music.scene('archive-survival');
await respond('archive-frontier');
if (dataset.gameBgmTheme !== 'archive-survival') issues.push('다른 게임의 늦은 응답이 현재 장면을 덮음');
music.h.unmount();
settleTransitions();
assert.equal(active(graph).length, 0);
assert.equal(readGameBgmVolume(), 0.32);
assert.equal(pending.size, 0);
const sfxHarness = createHandlerHarness(useGameSfx, { enabled: true, theme: 'eternal', volume: 0.18 });
const trigger = sfxHarness.flush();
const originalNow = Date.now;
try {
  let now = 10000;
  Date.now = () => now;
  for (let i = 0; i < 128; i++) trigger('click');
  assert.equal(dataset.gameSfxSerial, '1');
  now += 27;
  trigger('click');
  assert.equal(dataset.gameSfxSerial, '1');
  now++;
  trigger('click');
  assert.equal(dataset.gameSfxSerial, '2');
  assert.ok(voices > 0);
  writeGameSfxPreference('eternal', false);
  assert.equal(readGameSfxPreference('eternal'), false);
  now += 100;
  trigger('click');
  assert.equal(dataset.gameSfxSerial, '2');
  assert.equal(readGameSfxPreference('school'), true);
} finally { Date.now = originalNow; sfxHarness.unmount(); }
assert.deepEqual(issues, []);
console.log('PASS 이터널 헝거 배경음 9장면 · 지연 전환 · 반복 · 503 실패와 복구 · 음소거 · 효과음 128회 · 다른 게임 전환');
