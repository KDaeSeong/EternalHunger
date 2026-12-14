import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_BGM_PROFILES } from '../src/app/games/_lib/gameBgmProfiles.js';
import { baseCues } from '../src/app/games/_lib/gameSfxProfiles.js';

// Run after next build. Read the assets referenced by each page, not every
// chunk in the output directory (shared and deferred chunks live side by side).
const client = fileURLToPath(new URL('../', import.meta.url));
const build = path.resolve(client, process.env.EH_NEXT_DIST_DIR || '.next');
const read = file => readFileSync(path.join(build, file), 'utf8');
const pages = ['index', 'board', 'games', 'admin', 'balance', 'twenty-questions',
  'games/primitive-archive/play', 'games/school-simulator/play'];
const styles = new Map([
  ['admin', '.admin-shell .admin-sidebar'],
  ['balance', '.balance-container'],
  ['twenty-questions', '.twenty-chat-panel'],
  ['games/primitive-archive/play', '.primitive-archive-workspace .games-action-dock'],
]);
const tracks = [...new Set(Object.values(GAME_BGM_PROFILES).map(row => row.label).filter(label => label.includes(' OST ')))];
const cues = Object.keys(baseCues()).map(key => key + ':[');
assert.ok(tracks.length > 10 && cues.length > 25, 'Expected identifiable music and sound catalogues');

function assets(html, extension) {
  const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="\/_next\/(static\/[^"?]+)/g)];
  const files = new Set(refs.map(match => match[1]).filter(file => file.endsWith(extension)));
  assert.ok(files.size > 0, 'No emitted ' + extension + ' links');
  return [...files].map(read).join('\n');
}

for (const page of pages) {
  const html = read('server/app/' + page + '.html');
  const css = assets(html, '.css');
  for (const [owner, selector] of styles) {
    assert.equal(css.includes(selector), page === owner, page + ' / ' + selector);
  }
  for (const selector of ['.primitive-relation-meter', '.primitive-research-node.is-selected']) {
    assert.equal(css.includes(selector), page === 'games/primitive-archive/play', page + ' / ' + selector);
  }
  const js = assets(html, '.js').replaceAll('\\xb7', '·');
  const music = tracks.filter(track => js.includes(track)).length;
  const effects = cues.filter(key => js.includes(key)).length;
  // The play page is a positive control for the marker test.
  if (page.endsWith('/play') || page === 'twenty-questions') {
    assert.ok(music > 10 && effects > 25, page + ' missing game audio');
  } else {
    assert.equal(music, 0, page + ' includes music');
    assert.ok(effects < 25, page + ' includes sound effects');
  }
  console.log('PASS', page, { music, effects });
}
