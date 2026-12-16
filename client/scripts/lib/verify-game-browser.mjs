import assert from 'node:assert/strict';

const sizes = [
  [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [1024, 768],
  [1100, 770], [1000, 800], [999, 850], [820, 900], [390, 844], [360, 740],
];

// Also check menu and clock visibility: an oversized diagnostic row can
// cover the header even when the island itself is entirely on screen.
export async function inspectObserver(page) {
  return page.evaluate(() => {
    const box = selector => {
      const node = document.querySelector(selector);
      const rect = node?.getBoundingClientRect();
      if (!rect?.width || !rect.height) throw Error('Missing ' + selector);
      return rect;
    };
    const overlaps = (a, b) => a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
      && a.left < b.right - 0.5 && b.left < a.right - 0.5;
    const viewport = box('[data-observer-map-viewport]');
    const content = box('[data-observer-map-content]');
    const header = box('.screen-header');
    const menu = box('.simulation-view-menu > summary');
    const panel = box('.control-panel');
    const clock = box('.screen-header-right .weather-badge:nth-of-type(2)');
    const within = rect => rect.left >= -0.5 && rect.top >= -0.5
      && rect.right <= innerWidth + 0.5 && rect.bottom <= innerHeight + 0.5;
    const flags = {
      scroll: scrollY === 0 && scrollX === 0,
      fits: within(viewport) && within(content),
      width: document.documentElement.scrollWidth <= innerWidth + 1,
      header: within(header) && within(clock) && within(panel) && within(menu)
        && !overlaps(menu, panel) && !overlaps(clock, panel),
      side: !overlaps(viewport, box('.simulation-side-column')),
      legends: !overlaps(viewport, box('.minimap-team-legend')) && !overlaps(viewport, box('.minimap-status-row')),
    };
    return { width: innerWidth, height: innerHeight, top: Math.round(viewport.top), bottom: Math.round(viewport.bottom),
      mapWidth: Math.round(viewport.width), mapHeight: Math.round(viewport.height),
      failures: Object.keys(flags).filter(name => !flags[name]) };
  });
}

export async function checkObserverLayout(browser, origin, open, watchRoute) {
  const failures = [];
  for (const route of ['/eternalhunger', '/eternalhunger/evaluate', watchRoute]) {
    const { page, context, check } = await open(browser, origin, route);
    const dimensions = [];
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(350);
      const row = await inspectObserver(page);
      dimensions.push([width, height, row.top, row.bottom, row.mapWidth, row.mapHeight]);
      if (row.failures.length) failures.push({ route, ...row });
    }
    console.log(JSON.stringify({ route, dimensions }));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(350);
    const area = page.locator('[data-observer-map-viewport]').first();
    await page.getByLabel('지도 2배 확대', { exact: true }).first().click();
    await page.waitForFunction(() => document.querySelector('[data-observer-map-viewport]')?.classList.contains('is-zoomed'));
    assert.ok(await area.evaluate(node => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight));
    await page.getByLabel('지도 전체 보기', { exact: true }).first().click();
    await page.locator('.minimap-panel-heading button').first().click();
    await page.locator('.battlefield-panel.modal-open').waitFor();
    await page.locator('.battlefield-panel.modal-open .eh-modal-close').click();
    await page.locator('.battlefield-panel.modal-open').waitFor({ state: 'detached' });
    await page.waitForTimeout(400);
    const restored = await inspectObserver(page);
    if (restored.failures.length) failures.push({ route, restored });
    await page.locator('select.autoplay-speed').first().selectOption('8');
    await page.getByRole('button', { name: route === '/eternalhunger' ? '게임 시작' : '평가 시작', exact: true }).first().click();
    await page.waitForFunction(() => document.querySelector('.screen-header h1')?.textContent.includes('DAY 1'));
    for (const [width, height] of [...sizes, [414, 896], [375, 812]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(380);
      const active = await inspectObserver(page);
      if (active.failures.length) failures.push({ route, active });
    }
    check();
    await context.close();
  }
  assert.deepEqual(failures, []);
  console.log(JSON.stringify({ layout: true, initial: sizes.length * 3, active: (sizes.length + 2) * 3, zoomAndRestore: 3 }));
}

export async function checkTaskPackLoading(browser, origin, open) {
  const { page, context, size, check } = await open(browser, origin, '/games/si-coding-sim/play');
  const initial = size();
  const packs = page.locator('#game-feature-panel-tasks select').first();
  const editor = page.locator('#game-feature-panel-code textarea').first();
  const tab = name => page.locator('#game-feature-tab-' + name).click();
  const showPacks = async expected => {
    await tab('tasks');
    await packs.waitFor();
    assert.equal(await packs.inputValue(), expected);
    assert.equal(await packs.locator('option').count(), 15);
  };
  await showPacks('stepAQ_AR');
  const listing = size();
  await packs.selectOption('stepU');
  await editor.waitFor();
  await editor.fill('/* retained on failed selection */');
  await showPacks('stepU');
  const first = size();
  assert.ok(first.files > listing.files, 'Selected pack and code editor loaded');

  // Interrupt only the next split chunk, never the initial app, auth or saves.
  const script = '**/_next/static/**/*.js';
  await page.route(script, request => request.abort('failed'), { times: 1 });
  await packs.selectOption('stepV');
  await page.getByText(/Step V 과제팩을 불러오지 못했습니다/).first().waitFor();
  assert.equal(await packs.inputValue(), 'stepU');
  await tab('code');
  assert.equal(await editor.inputValue(), '/* retained on failed selection */');
  await showPacks('stepU');
  await packs.selectOption('stepV');
  await editor.waitFor();
  await showPacks('stepV');
  const second = size();
  assert.ok(second.files > first.files, 'Retry loaded the selected JSON chunk');

  // A slower first choice must not replace a more recent selection.
  const held = Promise.withResolvers();
  await page.route(script, request => held.resolve(request), { times: 1 });
  await packs.selectOption('stepW');
  const slow = await Promise.race([held.promise, new Promise((_, reject) =>
    setTimeout(() => reject(Error('Missing deferred task pack request')), 15000).unref())]);
  await packs.selectOption('stepX');
  await editor.waitFor();
  await editor.fill('/* newer changes */');
  await slow.continue();
  await page.waitForTimeout(500);
  assert.equal(await editor.inputValue(), '/* newer changes */');
  await showPacks('stepX');
  await packs.selectOption('stepW');
  await editor.waitFor();
  await showPacks('stepW');
  const loaded = size();
  await packs.selectOption('stepU');
  await editor.waitFor();
  await showPacks('stepU');
  assert.deepEqual(size(), loaded, 'Reopening an imported pack should not request another chunk');
  check();
  console.log(JSON.stringify({ taskPacks: true, initial, listing, first, second, loaded }));
  await context.close();
}
