import assert from 'node:assert/strict';

const sizes = [
  [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [1024, 768],
  [1100, 770], [1000, 800], [999, 850], [820, 900], [390, 844], [360, 740],
];

function mapLayersAligned() {
  const terrain = document.querySelector('.minimap-terrain');
  const markers = document.querySelector('.minimap-markers');
  const a = terrain?.getScreenCTM(), b = markers?.getScreenCTM();
  return Boolean(a && b && a.a > 0 && a.d > 0 && terrain.getAttribute('viewBox') === markers.getAttribute('viewBox')
    && ['a', 'b', 'c', 'd', 'e', 'f'].every(key => Math.abs(a[key] - b[key]) < 0.01));
}

// Also check menu and clock visibility: an oversized diagnostic row can
// cover the header even when the island itself is entirely on screen.
export async function inspectObserver(page) {
  const terrainAndMarkers = await page.evaluate(mapLayersAligned);
  return page.evaluate(terrainAndMarkers => {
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
    const brief = document.querySelector('.observer-brief');
    const flags = {
      terrainAndMarkers,
      brief: Boolean(brief) && brief.scrollHeight <= brief.clientHeight + 1
        && brief.scrollWidth <= brief.clientWidth + 1 && !overlaps(box('.observer-brief'), box('.simulation-observer-tabs')),
      move: !document.querySelector('.observer-plan') || box('.observer-plan').bottom <= box('.observer-brief').bottom + 1,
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
  }, terrainAndMarkers);
}

export async function checkObserverLayout(browser, origin, open, watchRoute) {
  const failures = [];
  for (const route of ['/eternalhunger', '/eternalhunger/evaluate', watchRoute]) {
    const { page, context, check } = await open(browser, origin, route);
    const control = page.getByLabel('관전 배속', { exact: true }).first();
    assert.equal(await control.inputValue(), 'auto');
    await page.locator('.observer-pace').first().waitFor();
    assert.deepEqual(await control.locator('option').evaluateAll(options => options.map(o => o.value)),
      ['auto', '1', '2', '4', '8', '16', '32']);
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
    assert.ok(await page.evaluate(mapLayersAligned), 'Zoomed terrain and moving marks must share coordinates');
    await page.getByLabel('지도 전체 보기', { exact: true }).first().click();
    await page.locator('.minimap-panel-heading button').first().click();
    await page.locator('.battlefield-panel.modal-open').waitFor();
    assert.ok(await page.evaluate(mapLayersAligned), 'Expanded terrain and moving marks must share coordinates');
    await page.locator('.battlefield-panel.modal-open .eh-modal-close').click();
    await page.locator('.battlefield-panel.modal-open').waitFor({ state: 'detached' });
    await page.waitForTimeout(400);
    const restored = await inspectObserver(page);
    if (restored.failures.length) failures.push({ route, restored });
    await control.selectOption('auto');
    await page.locator('.observer-pace').first().waitFor();
    await page.getByRole('button', { name: route === '/eternalhunger' ? '게임 시작' : '평가 시작', exact: true }).first().click();
    await page.waitForFunction(() => document.querySelector('.screen-header h1')?.textContent.includes('DAY 1'));
    await page.locator('.observer-plan').first().waitFor();
    for (const [width, height] of [...sizes, [414, 896], [375, 812]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(380);
      const active = await inspectObserver(page);
      if (active.failures.length) failures.push({ route, active });
    }
    await control.selectOption('8');
    assert.equal(await page.locator('.observer-pace').count(), 0);
    assert.equal(await control.inputValue(), '8');
    await page.locator('[data-fast-observer] .minimap-markers').first().waitFor();
    assert.deepEqual((await inspectObserver(page)).failures, []);
    check();
    await context.close();
  }
  assert.deepEqual(failures, []);
  console.log(JSON.stringify({ layout: true, initial: sizes.length * 3, active: (sizes.length + 2) * 3, zoomAndRestore: 3 }));
}

// The baseline and replay share the exact guest input. The second run changes
// the active team, tab and pace without touching the participant settings.
export async function checkObserverDirector(browser, origin, open) {
  const { page, context, check } = await open(browser, origin, '/eternalhunger/evaluate');
  const control = page.getByLabel('관전 배속', { exact: true }).first();
  const start = page.getByRole('button', { name: '평가 시작', exact: true }).first();
  const replay = page.getByRole('button', { name: '동일 조건으로 재경기', exact: true }).first();
  assert.equal(await control.inputValue(), 'auto');
  for (const speed of ['1', '2', '4', '8', '16', '32']) {
    await control.selectOption(speed);
    assert.equal(await control.inputValue(), speed);
    assert.equal(await page.locator('.observer-pace').count(), 0);
  }
  await start.click();
  await replay.waitFor({ timeout: 240000 });
  await page.getByText('주요 장면 돌아보기 · 팀 비교', { exact: true }).click();
  const moments = page.getByLabel('경기 주요 장면');
  // The native details toggle mounts the review in the next React update.
  await moments.waitFor({ state: 'visible' });
  const total = await moments.locator('option').count();
  assert.ok(total > 2, `Expected at least three match highlights, found ${total}`);
  await moments.selectOption({ index: total - 1 });
  assert.match(await page.locator('.observer-review ol strong').textContent(), /우승|전원 탈락/);
  assert.equal(await page.getByRole('region', { name: '팀별 전투와 제작 비교' }).locator('tbody tr').count(), 8);
  await page.locator('.observer-review details > summary').filter({ hasText: '개인별 기여' }).click();
  assert.equal(await page.getByRole('region', { name: '개인별 전투와 제작 비교' }).locator('tbody tr').count(), 24);
  await page.getByText('주요 장면 돌아보기 · 팀 비교', { exact: true }).click();
  await replay.click();
  await start.waitFor();
  assert.equal(await page.locator('.observer-recap').count(), 0);
  const team = page.locator('.observer-brief select').first();
  const initial = await team.inputValue();
  await team.selectOption({ index: 1 });
  assert.notEqual(await team.inputValue(), initial);
  await team.selectOption(initial);
  await control.selectOption('auto');
  await page.getByRole('tab', { name: '전체 로그', exact: true }).first().click();
  await page.locator('.observer-brief').first().waitFor();
  await page.getByRole('tab', { name: '팀 관전' }).first().click();
  await page.evaluate(() => {
    const observations = { speeds: [], decisions: [], contact: false, recap: false, loot: false, move: false, banner: false, impact: false };
    const see = () => {
      const copy = selector => document.querySelector(selector)?.textContent || '';
      const label = copy('.observer-decision strong');
      if (label && copy('.observer-decision span') && !observations.decisions.includes(label)) observations.decisions.push(label);
      const speed = Number(copy('.observer-pace').match(/×(\d+)/)?.[1]);
      if (speed && !observations.speeds.includes(speed)) observations.speeds.push(speed);
      observations.contact ||= /위험도 .*추정 전력.*아군.*적군/.test(copy('.observer-contact'));
      observations.recap ||= /직전 교전.*처치.*사망/.test(copy('.observer-recap'));
      observations.loot ||= /전리품 (\+|아이템)/.test(copy('.observer-recap'));
      observations.move ||= /→.*·/.test(copy('.observer-plan p'));
      observations.banner ||= !!document.querySelector('.observer-battle-banner');
      observations.impact ||= !!document.querySelector('.observer-impact');
    };
    const watcher = new MutationObserver(see);
    watcher.observe(document.querySelector('.observer-brief'), { subtree: true, childList: true, characterData: true });
    window.readDirectorCheck = () => ({ ...observations });
    see();
  });
  await start.click();
  await page.locator('.observer-plan').first().waitFor();
  await page.waitForFunction(() => window.readDirectorCheck().move, null, { timeout: 60000 });
  await control.selectOption('16');
  await page.waitForTimeout(650);
  assert.equal(await control.inputValue(), '16');
  assert.equal(await page.locator('.observer-pace').count(), 0);
  await control.selectOption('auto');
  await page.waitForFunction(() => document.querySelector('.observer-contact'), null, { timeout: 120000 });
  assert.deepEqual((await inspectObserver(page)).failures, []);
  await page.waitForFunction(() => {
    const { speeds, contact, recap } = window.readDirectorCheck();
    return contact && recap && speeds.includes(2) && speeds.includes(1);
  }, null, { timeout: 240000 });
  // The initial team may have lost the encounter. Inspect the other side's
  // receipts as well, while the exchange is still in the observation window.
  await control.selectOption('4');
  const teamCount = await team.locator('option').count();
  for (let i = 0; i < teamCount && !await page.evaluate(() => window.readDirectorCheck().loot); i++) {
    await team.selectOption({ index: i });
    await page.waitForTimeout(90);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert.deepEqual((await inspectObserver(page)).failures, []);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  const observed = await page.evaluate(() => window.readDirectorCheck());
  assert.ok(observed.loot, JSON.stringify(observed));
  assert.ok(observed.banner && observed.impact, JSON.stringify(observed));
  assert.ok(observed.speeds.includes(8), JSON.stringify(observed));
  assert.deepEqual((await inspectObserver(page)).failures, []);
  await control.selectOption('32');
  await replay.waitFor({ timeout: 240000 });
  observed.decisions = await page.evaluate(() => window.readDirectorCheck().decisions);
  assert.ok(observed.decisions.length, 'No selected-team decision was rendered in the full replay');
  assert.equal(await page.locator('.observer-decision').count(), 0);
  const match = await page.getByText(/원본과 사건 .*개·최종 상태·종료 판정이 모두 일치/).first().textContent();
  assert.ok(match);
  check();
  await context.close();
  console.log(JSON.stringify({ director: true, observed, match, total }));
}

export async function checkTouchObserver(browser, origin, open) {
  const { page, context, check } = await open(browser, origin, '/eternalhunger');
  const custom = page.locator('.simulation-pregame-roster__actions button[data-game-sfx="open"]').first();
  const settings = page.locator('details:has(> .simulation-match-settings-body) > summary').first();
  await settings.tap();
  await custom.tap();
  const strategy = page.getByLabel('1팀 전술', { exact: true });
  await strategy.selectOption('ambush');
  await page.locator('.simulation-roster-modal-backdrop .is-primary').tap();
  await custom.tap();
  assert.equal(await strategy.inputValue(), 'ambush');
  await page.getByRole('button', { name: '취소', exact: true }).first().tap();
  await settings.tap();
  const follow = page.getByLabel('관전 팀 자동 추적', { exact: true }).first();
  const view = page.locator('[data-observer-map-viewport]').first();
  await follow.tap();
  assert.equal(await follow.getAttribute('aria-pressed'), 'true');
  await view.tap({ position: { x: 6, y: 6 } });
  assert.equal(await follow.getAttribute('aria-pressed'), 'false');
  await page.getByLabel('지도 전체 보기', { exact: true }).first().tap();
  await page.getByRole('button', { name: '게임 시작', exact: true }).first().tap();
  await page.locator('.observer-plan').first().waitFor();
  for (const [width, height] of [[390, 844], [844, 390], [360, 740]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'horizontal overflow at ' + width);
    for (const control of [view, follow]) {
      const box = await control.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0 && box.x >= -1 && box.x + box.width <= width + 1, JSON.stringify({ width, box }));
    }
  }
  check();
  await context.close();
  console.log('PASS touch emulation, team strategy, follow, manual cancellation, portrait and landscape');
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
