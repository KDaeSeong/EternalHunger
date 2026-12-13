'use strict';

// Game slugs the server accepts for records, save slots and rooms.
// Keep in sync with client/src/app/games/_lib/gameCatalog.js
// (checked by client/scripts/check-game-slug-allowlist.mjs).
// `myanimecraft` stays for old StarLeague records/saves that players can still read and delete.
const KNOWN_GAME_SLUGS = Object.freeze([
  'ba-srpg',
  'ba-vanguard',
  'company-report',
  'dual-academy-tcg',
  'eternal-hunger',
  'hunger-games',
  'infinite-defense',
  'kivotos-autochess',
  'myanimecraft',
  'primitive-archive',
  'racing-logos-demo',
  'rail3d-sim',
  'schale-idle-rpg',
  'school-simulator',
  'si-coding-sim',
  'tonkatsu-teacher',
  'twenty-questions',
]);

const KNOWN_GAME_SLUG_SET = new Set(KNOWN_GAME_SLUGS);

function isKnownGameSlug(slug) {
  return KNOWN_GAME_SLUG_SET.has(String(slug || ''));
}

module.exports = { KNOWN_GAME_SLUGS, isKnownGameSlug };
