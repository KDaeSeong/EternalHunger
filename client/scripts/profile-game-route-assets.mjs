import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { GAME_ENTRY_ROUTES } from '../src/app/games/_lib/gameCatalog.js';

// Profile only public page HTML. Never run the page's scripts or send cookies.
// Separate each referenced asset before compression to avoid cross-file savings.
const client = fileURLToPath(new URL('../', import.meta.url));
const build = path.resolve(client, process.env.EH_NEXT_DIST_DIR || '.next');
const routes = { ...GAME_ENTRY_ROUTES, 'twenty-questions': '/twenty-questions' };
const paths = new Set(['/', ...Object.values(routes)]);
const size = new Map();
const kib = bytes => +(bytes / 1024).toFixed(1);
function measure(html) {
  const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="\/_next\/(static\/[^"?]+)/g)];
  const files = new Set(refs.map(match => decodeURIComponent(match[1])).filter(file => /\.(css|js)$/.test(file)));
  const totals = { js: 0, css: 0, gzipJs: 0, gzipCss: 0 };
  for (const file of files) {
    const full = path.resolve(build, file);
    assert.ok(full.startsWith(path.join(build, 'static') + path.sep));
    if (!size.has(file)) {
      const source = readFileSync(full);
      size.set(file, { bytes: source.length, zipped: gzipSync(source).length });
    }
    const { bytes, zipped } = size.get(file);
    if (file.endsWith('.css')) {
      totals.css += bytes;
      totals.gzipCss += zipped;
    } else {
      totals.js += bytes;
      totals.gzipJs += zipped;
    }
  }
  assert.ok(totals.js > 0 && totals.css > 0);
  return { HTML: kib(Buffer.byteLength(html)), JS: kib(totals.js), CSS: kib(totals.css),
    'gzip JS': kib(totals.gzipJs), 'gzip CSS': kib(totals.gzipCss), 'gzip JS+CSS': kib(totals.gzipJs + totals.gzipCss) };
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.NODE_ENV = 'production';
const { default: next } = await import('next');
const app = next({ dev: false, dir: client, hostname: '127.0.0.1' });
const handle = app.getRequestHandler();
const server = createServer((req, res) => {
  if (req.method !== 'GET' || !paths.has(req.url)) {
    res.writeHead(404).end();
    return;
  }
  handle(req, res);
});

try {
  await app.prepare();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const results = [];
  for (const [game, route] of Object.entries({ home: '/', ...routes })) {
    assert.ok(route.startsWith('/') && !route.startsWith('//'));
    const response = await fetch('http://127.0.0.1:' + server.address().port + route,
      { redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(response.status, 200, route);
    const html = await response.text();
    assert.ok(!html.includes('__next_error__'), route);
    results.push({ game, ...measure(html) });
  }
  console.table(results);
} finally {
  if (server.listening) {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
  await app.close();
}
