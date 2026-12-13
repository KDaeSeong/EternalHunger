// Server accepts records/saves/rooms only for slugs in shared/gameSlugs.cjs
// (plus admin-registered candidates). Every built-in game must be listed there.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_CATALOG, GAME_ROADMAP } from '../src/app/games/_lib/gameCatalog.js';

const require = createRequire(import.meta.url);
const { KNOWN_GAME_SLUGS, isKnownGameSlug } = require('../../shared/gameSlugs.cjs');
const srcRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

for (const game of [...GAME_CATALOG, ...GAME_ROADMAP]) {
  assert.ok(isKnownGameSlug(game.slug), `shared/gameSlugs.cjs is missing catalog slug ${game.slug}`);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(m?js|jsx)$/.test(name)) out.push(full);
  }
  return out;
}

const constants = new Set();
for (const file of walk(srcRoot)) {
  for (const match of readFileSync(file, 'utf8').matchAll(/GAME_SLUG\s*=\s*['"]([a-z0-9-]+)['"]/g)) constants.add(match[1]);
}
for (const slug of constants) assert.ok(isKnownGameSlug(slug), `GAME_SLUG '${slug}' is not accepted by the server`);
assert.equal(new Set(KNOWN_GAME_SLUGS).size, KNOWN_GAME_SLUGS.length, 'duplicate slug in shared/gameSlugs.cjs');

console.log(`PASS game slug allowlist covers ${GAME_CATALOG.length + GAME_ROADMAP.length} catalog games and ${constants.size} GAME_SLUG constants`);
