import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const lib = new URL('../src/app/games/_lib/', import.meta.url);
const bgm = new URL('gameBgmProfiles.js', lib);
const sfx = new URL('gameSfxProfiles.js', lib);

// Count actual builds, including accidental eager work during module evaluation.
const hooks = registerHooks({
  load(url, context, nextLoad) {
    if (url !== bgm.href && url !== sfx.href) return nextLoad(url, context);
    let source = readFileSync(new URL(url), 'utf8');
    if (url === bgm.href) {
      const start = 'function profile(options) {';
      assert.ok(source.includes(start));
      source = 'export let built = 0;\n' + source.replace(start, start + '\n  built++;');
    } else {
      source += '\nexport { sharedCues, themeCache, THEME_CUE_FACTORIES };';
    }
    return { format: 'module', source, shortCircuit: true };
  },
});

try {
  const music = await import(bgm);
  const sound = await import(sfx);
  const { GAME_BGM_PROFILE_KEYS: keys, GAME_BGM_PROFILES: profiles, gameBgmProfile } = music;
  assert.ok(Object.isFrozen(profiles));
  assert.deepEqual(Object.keys(profiles), keys);
  assert.equal(music.built, 0);
  const battle = gameBgmProfile('battle');
  assert.strictEqual(gameBgmProfile('BATTLE'), battle);
  assert.equal(music.built, 1);
  assert.strictEqual(gameBgmProfile('unknown-theme'), profiles.default);
  assert.equal(profiles.default.label, music.DEFAULT_BGM_BADGE.label);
  assert.equal(profiles.default.icon, music.DEFAULT_BGM_BADGE.icon);
  for (const key of keys) {
    assert.ok(profiles[key].bpm > 0, key);
    assert.strictEqual(gameBgmProfile(key), profiles[key]);
  }
  assert.equal(music.built, keys.length);

  assert.equal(sound.sharedCues, undefined);
  assert.equal(sound.themeCache.size, 0);
  assert.equal(sound.themeCues('constructor'), undefined);
  const click = sound.cueProfile('click', 'battle');
  assert.ok(click.length > 0);
  assert.strictEqual(sound.cueProfile('click', 'battle'), click);
  assert.deepEqual([...sound.themeCache.keys()], ['battle']);
  assert.equal(sound.sharedCues, undefined);
  assert.deepEqual(sound.cueProfile('unknown-cue', 'unknown-theme'), sound.baseCues().click);
  assert.equal(sound.themeCache.size, 1);
  const themes = Object.keys(sound.THEME_CUE_FACTORIES);
  for (const theme of themes) {
    assert.ok(sound.THEME_SPATIAL_MIXES[theme], theme);
    const cues = sound.themeCues(theme);
    assert.strictEqual(sound.themeCues(theme), cues);
    for (const [key, layers] of Object.entries(cues)) {
      assert.ok(Array.isArray(layers) && layers.length > 0, theme + '/' + key);
      assert.strictEqual(sound.cueProfile(key, theme), layers);
    }
  }
  assert.equal(sound.themeCache.size, themes.length);
  console.log('PASS synchronous lazy audio catalogs', {
    music: keys.length, themes: themes.length, commonCues: Object.keys(sound.baseCues()).length,
  });
} finally {
  hooks.deregister();
}
