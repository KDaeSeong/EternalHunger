import assert from 'node:assert/strict';

const NORMAL = '/eternalhunger';
const EVALUATION = '/eternalhunger/evaluate';
const READY = 120000;
const testName = '편성 점검 대원';
const replayStatusSelector = '.sim-replay-result[aria-label="동일 재경기 결과"] [role="status"]';

export async function checkVariantJourney(browser, origin, open) {
  const { page, context, check } = await open(browser, origin, EVALUATION);
  const requests = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/') || request.method() !== 'GET') requests.push([request.method(), path]);
  });
  const brief = page.locator('.eh-pregame-brief').first();
  const body = brief.locator('.eh-pregame-body');
  const settings = page.locator('.simulation-match-settings').first();
  const modal = page.locator('.result-modal').first();
  const status = modal.locator(replayStatusSelector);
  const replay = modal.getByRole('button', { name: '동일 조건으로 재경기', exact: true });
  const variant = modal.getByRole('button', { name: '편성·전략 바꿔 새 경기', exact: true });
  const fixedSeed = '1789192220412';
  const startInfo = async expected => {
    await brief.waitFor({ state: 'visible', timeout: READY });
    await openSection(brief);
    const summary = await body.innerText();
    const sponsor = expected === '기록 재생' ? '새 특전 없음' : '계정 특전 없음';
    for (const text of [expected, '시드 ' + fixedSeed, '지급 없음', sponsor, '24명', '8팀']) {
      assert.ok(summary.includes(text), `${expected} missing ${text}`);
    }
    const teams = await body.locator('select option').allTextContents();
    assert.equal(teams.length, 8);
    await closeSection(brief);
    return teams;
  };
  const finish = async phase => {
    const speed = page.locator('.control-row .autoplay-speed').first();
    await speed.selectOption('32');
    assert.equal(await speed.inputValue(), '32');
    const button = page.locator(phase === 'variant' ? '.control-row .btn-secondary' : '.control-row .btn-proceed').first();
    await button.click();
    await modal.waitFor({ state: 'visible', timeout: 600000 });
    await status.filter({ hasText: /저장했습니다|모두 일치합니다|결과가 다릅니다|보관 실패|저장하지 않았습니다/ })
      .waitFor({ timeout: READY });
    const result = await status.innerText();
    assert.match(result, phase === 'replay' ? /원본과 사건 .+최종 상태·종료 판정이 모두 일치합니다/ : /경기 보관함에 저장했습니다/, phase + ': ' + result);
    const winner = await modal.locator('.result-hero h1').innerText();
    assert.ok(winner.trim());
    check();
    assert.deepEqual(requests, []);
    return { phase, winner, result };
  };
  try {
    const originalTeams = await startInfo('평가용 편성');
    assert.match(originalTeams[3], /4팀 · 균형/);
    const original = await finish('original');
    await replay.click();
    assert.deepEqual(await startInfo('기록 재생'), originalTeams);
    const repeated = await finish('replay');
    assert.equal(repeated.winner, original.winner);
    await variant.click();
    assert.deepEqual(await startInfo('변경 경기'), originalTeams);
    await openSection(settings);
    await settings.locator('.simulation-pregame-roster__actions button[data-game-sfx="open"]').click();
    const roster = page.locator('.simulation-roster-modal[aria-labelledby="simulation-roster-title"]');
    const tactic = roster.getByLabel('4팀 전술', { exact: true });
    assert.equal(await tactic.inputValue(), 'balanced');
    await tactic.selectOption('attack');
    await roster.locator('.simulation-roster-modal__footer .is-primary').click();
    await roster.waitFor({ state: 'detached' });
    await closeSection(settings);
    const expectedTeams = [...originalTeams];
    expectedTeams[3] = expectedTeams[3].replace('4팀 · 균형', '4팀 · 공세');
    assert.deepEqual(await startInfo('변경 경기'), expectedTeams);
    const changed = await finish('variant');
    await modal.locator(':scope > button.close-btn').click();
    await modal.waitFor({ state: 'detached' });
    await page.locator('.sim-replay-toolbar > button').filter({ hasText: '설문·경기 기록' }).click();
    const archive = page.getByRole('dialog', { name: '경기 보관함', exact: true });
    const rows = archive.locator(':scope > ul > li');
    await rows.nth(1).waitFor({ state: 'visible', timeout: READY });
    assert.equal(await rows.count(), 2, 'replaying the original must not generate a third completed run');
    for (const row of await rows.all()) {
      assert.ok((await row.innerText()).includes('시드 ' + fixedSeed));
    }
    // Storage enumerates finishedAt in descending order. The replay compares
    // against its source without saving a second copy.
    await rows.nth(1).getByRole('button', { name: '비교 기준', exact: true }).click();
    await rows.nth(0).getByRole('button', { name: '비교 대상', exact: true }).click({ timeout: READY });
    const comparison = archive.locator('.sim-run-comparison');
    const warning = comparison.locator('.sim-run-comparison-warning');
    await warning.waitFor({ state: 'visible', timeout: READY });
    const changes = comparison.locator('.sim-run-comparison-changes').first().locator(':scope > li');
    const edited = await changes.allInnerTexts();
    assert.equal(edited.length, 1, JSON.stringify(edited.slice(0, 6)));
    assert.match(edited[0], /4팀 전술\s*균형\s*→\s*공세/);
    assert.match(await warning.innerText(), /시드는 같고 기록상 한 조건만/);
    const text = await comparison.innerText();
    assert.match(text, /바뀐 시작 조건 \(1\)/);
    assert.match(text, /승리 결과.*→/);
    assert.match(text, /종료 판정.*→/);
    const divergence = comparison.locator('details').filter({ hasText: /처음 달라진 사건/ }).first();
    assert.equal(await divergence.count(), 1, 'changed match should expose the first different event');
    const first = await divergence.locator('summary').innerText();
    const sides = await divergence.locator('p').allInnerTexts();
    assert.match(first, /처음 달라진 사건 · [\d,]+번째/);
    assert.match(sides[0], /^기준 경기\s+\S/);
    assert.match(sides[1], /^변경 경기\s+\S/);
    const metrics = await comparison.locator('.sim-run-comparison-table [role="row"]').evaluateAll(nodes =>
      nodes.slice(1).map(node => [...node.querySelectorAll('[role="cell"]')].map(cell => cell.textContent.trim())));
    assert.ok(metrics.length && metrics.every(row => row.length === 4));
    check();
    assert.deepEqual(requests, []);
    return { original, repeated, changed, seed: fixedSeed, savedRuns: 2, changes: edited,
      first, sides, metrics: metrics.length, changedMetrics: metrics.filter(row => row[1] !== row[2]).slice(0, 4),
      accountRequests: requests.length };
  } finally {
    await context.close();
  }
}

async function tabTo(page, target, maxSteps = 80) {
  for (let n = 0; n <= maxSteps; n++) {
    if (await target.evaluate(node => document.activeElement === node)) return n;
    await page.keyboard.press('Tab');
  }
  throw Error(`Tab could not reach ${target} within ${maxSteps} keys`);
}

async function assertFocused(locator) {
  assert.ok(await locator.evaluate(node => document.activeElement === node
    && node.matches(':focus-visible') && node.getClientRects().length > 0), `Visible keyboard focus required on ${locator}`);
}

async function checkKeyboard(page) {
  const summary = page.locator('.eh-pregame-brief > summary').first();
  const select = page.locator('.eh-pregame-brief select').first();
  const settings = page.locator('.simulation-match-settings > summary').first();
  const tabs = page.locator('.simulation-observer-tabs [role="tab"]');
  const strokes = await tabTo(page, summary);
  await assertFocused(summary);
  await page.keyboard.press('Enter');
  await select.waitFor({ state: 'visible' });
  await page.keyboard.press('Tab');
  await assertFocused(select);
  const selected = await select.inputValue();
  await page.keyboard.press('ArrowDown');
  assert.notEqual(await select.inputValue(), selected);
  await page.keyboard.press('Escape');
  await select.waitFor({ state: 'hidden' });
  await assertFocused(summary);
  await page.keyboard.press('Tab');
  await assertFocused(settings);
  await page.keyboard.press('Enter');
  await page.locator('.simulation-match-settings-body').first().waitFor({ state: 'visible' });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await assertFocused(settings);
  const toTabs = await tabTo(page, tabs.first(), 180);
  for (const [key, index] of [['ArrowRight', 1], ['End', 2], ['ArrowRight', 0], ['ArrowLeft', 2], ['Home', 0]]) {
    await page.keyboard.press(key);
    const tab = tabs.nth(index);
    await assertFocused(tab);
    assert.equal(await tab.getAttribute('aria-selected'), 'true');
    assert.ok(await tab.evaluate(node => !document.getElementById(node.getAttribute('aria-controls'))?.hidden));
  }
  return { tabSteps: strokes + toTabs, arrowAndHomeEnd: 5, escapeRestores: 2 };
}

// Compare the shipped animation rules without requiring a live hit at the
// instant of the check. These tiny SVG probes are removed on every path.
async function readMotionRules(page, reducedMotion) {
  await page.emulateMedia({ reducedMotion });
  return page.evaluate(() => {
    const layer = document.querySelector('.minimap-markers');
    return ['observer-impact-ring', 'observer-impact-trail'].map(name => {
      const probe = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      probe.setAttribute('class', name);
      layer.append(probe);
      try { return getComputedStyle(probe).animationName; } finally { probe.remove(); }
    });
  });
}

async function checkAccessibleViewport(page, width, height) {
  await page.setViewportSize({ width, height });
  const view = page.locator('[data-observer-map-viewport]').first();
  await view.waitFor();
  await page.waitForFunction(() => {
    const terrain = document.querySelector('.minimap-terrain')?.getScreenCTM();
    const markers = document.querySelector('.minimap-markers')?.getScreenCTM();
    return terrain && markers && terrain.a > 0
      && ['a', 'b', 'c', 'd', 'e', 'f'].every(key => Math.abs(terrain[key] - markers[key]) < .01);
  });
  // Small landscape viewports can scroll vertically. Check the map and the
  // long-name summary in turn, including their hit targets under the sticky bar.
  await view.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const map = await view.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { pageOverflow: document.documentElement.scrollWidth - innerWidth,
      withinWidth: rect.width > 0 && rect.left >= -1 && rect.right <= innerWidth + 1,
      reachable: rect.height > 0 && Boolean(target && node.contains(target)) };
  });
  assert.ok(map.pageOverflow <= 1 && map.withinWidth && map.reachable, JSON.stringify({ width, height, map }));
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const brief = page.locator('.eh-pregame-brief').first();
  await openSection(brief);
  const body = brief.locator('.eh-pregame-body');
  const info = await body.evaluate(node => {
    const panel = node.getBoundingClientRect();
    const select = node.querySelector('select');
    select.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const box = select.getBoundingClientRect();
    return { overflow: node.scrollWidth - node.clientWidth,
      bounds: { left: panel.left, top: panel.top, right: panel.right, bottom: panel.bottom },
      fits: panel.left >= -1 && panel.right <= innerWidth + 1 && panel.top >= 0 && panel.bottom <= innerHeight + 1,
      selectable: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === select };
  });
  assert.ok(info.overflow <= 1 && info.fits && info.selectable, JSON.stringify({ width, height, info }));
  await closeSection(brief);
  return { width, height, map, panel: info };
}

// Independent of checkSimulationCompletion: a new isolated guest context, no
// existing replay, ordinary preset or previously injected character required.
export async function checkAccessibleLayout(browser, origin, open) {
  const { page, context, check } = await open(browser, origin, NORMAL);
  try {
    const brief = page.locator('.eh-pregame-brief').first();
    await brief.waitFor({ state: 'visible', timeout: READY });
    await page.locator('.minimap-markers').first().waitFor({ timeout: READY });
    const keyboard = await checkKeyboard(page);
    const originalMotion = await readMotionRules(page, 'no-preference');
    const reducedMotion = await readMotionRules(page, 'reduce');
    assert.deepEqual(originalMotion, ['observer-wave', 'observer-shot']);
    assert.deepEqual(reducedMotion, ['none', 'none']);
    const settings = page.locator('.simulation-match-settings').first();
    await openSection(settings);
    await settings.locator('.simulation-pregame-roster__actions button[data-game-sfx="open"]').click();
    await page.locator('.simulation-roster-edit-character').first().click();
    const editor = page.locator('.simulation-local-character-editor');
    await editor.waitFor({ state: 'visible', timeout: READY });
    const longName = '가나다라마바사아자차카타파하'.repeat(5);
    await editor.getByLabel('캐릭터 이름', { exact: true }).fill(longName);
    await editor.locator('.simulation-roster-modal__footer .is-primary').click();
    const modal = page.locator('.simulation-roster-modal[aria-labelledby="simulation-roster-title"]');
    await modal.locator('.simulation-roster-modal__footer .is-primary').click();
    await modal.waitFor({ state: 'detached' });
    await closeSection(settings);
    await openSection(brief);
    const select = brief.locator('select');
    const teamId = await select.locator('option').filter({ hasText: longName }).getAttribute('value');
    await select.selectOption(teamId);
    assert.ok((await brief.locator('.eh-team-plan').innerText()).includes(longName));
    await closeSection(brief);
    // Increase computed text sizes once, independently of layout units and
    // media breakpoints. This is a text stress test, not OS font scaling.
    const scale = await page.evaluate(async () => {
      const root = document.querySelector('.simulation-page--observer');
      const nodes = [...root.querySelectorAll('button, select, input, label, p, span, strong, b, h1, h2, h3, summary, li, dt, dd, small')];
      const sizes = nodes.map(node => parseFloat(getComputedStyle(node).fontSize));
      const summary = root.querySelector('.eh-pregame-brief > summary');
      const before = parseFloat(getComputedStyle(summary).fontSize);
      nodes.forEach((node, i) => node.style.setProperty('font-size', sizes[i] * 1.25 + 'px', 'important'));
      const immediate = parseFloat(getComputedStyle(summary).fontSize);
      const transitions = summary.getAnimations().filter(animation => animation.transitionProperty === 'font-size');
      await Promise.allSettled(transitions.map(animation => animation.finished));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const after = parseFloat(getComputedStyle(summary).fontSize);
      return { before, requested: before * 1.25, declared: summary.style.fontSize, immediate, after,
        transitions: transitions.length, immediateRatio: immediate / before, ratio: after / before };
    });
    console.log('ACCESSIBLE_TEXT_SCALE', JSON.stringify(scale));
    assert.ok(Math.abs(scale.ratio - 1.25) < .01, JSON.stringify(scale));
    const viewports = [];
    for (const [width, height] of [[1280, 720], [390, 844], [844, 390]]) {
      viewports.push(await checkAccessibleViewport(page, width, height));
    }
    const status = await page.locator('.observer-brief select').first().textContent();
    assert.match(status, /생존\s*3\/3/);
    check();
    return { keyboard, longNameLength: longName.length, textScale: scale, originalMotion, reducedMotion, viewports };
  } finally {
    await context.close();
  }
}

async function openSection(section) {
  if (!await section.evaluate(node => node.open)) await section.locator(':scope > summary').click();
  await section.locator(':scope > summary').waitFor({ state: 'visible' });
}

async function closeSection(section) {
  if (await section.evaluate(node => node.open)) await section.locator(':scope > summary').click();
}

async function readInputs(page) {
  return page.evaluate(() => Object.fromEntries([
    'eh_participant_presets_v1', 'eh_participant_preset_selected_v1', 'eh_guest_character_profiles_v1',
    'eh_sim_match_mode', 'eh_sim_character_skills',
  ].map(key => [key, localStorage.getItem(key)])));
}

// The caller supplies profile-game-browser's isolated, API-blocked context.
// Reuse that context on both routes so evaluation must ignore real saved
// choices. Only UI controls in this fresh context may change those choices.
export async function checkSimulationCompletion(browser, origin, open, { finishSolo = false, finishReplay = false } = {}) {
  const { page, context, check } = await open(browser, origin, NORMAL);
  const api = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/') || request.method() !== 'GET') api.push([request.method(), pathname]);
  });
  const brief = page.locator('.eh-pregame-brief').first();
  const body = brief.locator('.eh-pregame-body');
  const team = body.getByLabel('관전할 대상', { exact: true });
  const settings = page.locator('.simulation-match-settings').first();
  const matchMode = settings.locator('.simulation-match-options select');
  const enabled = settings.locator('.sim-skill-toggle input');
  const roster = page.locator('.simulation-roster-modal[aria-labelledby="simulation-roster-title"]');
  const editor = page.locator('.simulation-local-character-editor');
  const result = page.getByRole('button', { name: '동일 조건으로 재경기', exact: true }).first();
  const readBrief = async (size) => {
    await brief.waitFor({ state: 'visible', timeout: READY });
    await openSection(brief);
    await body.waitFor({ state: 'visible' });
    await team.locator('option').nth(size - 1).waitFor({ state: 'attached', timeout: READY });
    assert.equal(await team.locator('option').count(), size);
    const text = await body.innerText();
    assert.match(text, /24명/);
    assert.match(text, /지급 없음/);
    const bounds = await body.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, viewport: innerWidth,
        overflow: node.scrollWidth - node.clientWidth };
    });
    assert.ok(bounds.left >= -1 && bounds.right <= bounds.viewport + 1 && bounds.overflow <= 1, JSON.stringify(bounds));
    return text;
  };
  const openRoster = async () => {
    await openSection(settings);
    await settings.locator('.simulation-pregame-roster__actions button').filter({ hasText: '24인 직접 편성' }).click();
    await roster.waitFor({ state: 'visible' });
  };
  const applyRoster = async () => {
    await roster.locator('.simulation-roster-modal__footer .is-primary').click();
    await roster.waitFor({ state: 'detached' });
  };
  const visit = async route => {
    const response = await page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: READY });
    assert.equal(response.status(), 200, route);
    await brief.waitFor({ state: 'visible', timeout: READY });
  };
  const report = { guest: false, evaluation: false, savedSetup: false, soloFinished: false, replayFinished: false };

  try {
    const initial = await readBrief(8);
    assert.match(initial, /손님/);
    assert.match(initial, /합류·전투 확인/);
    assert.match(initial, /조건을 바꿔 비교/);
    assert.match(initial, /8팀/);
    await closeSection(brief);
    await openRoster();
    const tactics = roster.getByLabel('4팀 전술', { exact: true });
    assert.equal(await tactics.inputValue(), 'balanced');
    await tactics.selectOption('attack');
    const teamCard = roster.locator('.simulation-roster-team').nth(3);
    await openSection(teamCard.locator('.eh-plan-toggle'));
    const plan = await teamCard.locator('.eh-team-plan').innerText();
    for (const item of ['공세', '재료 중복', '합류 후보']) assert.ok(plan.includes(item), item);
    assert.equal(await teamCard.locator('.eh-plan-member').count(), 3);
    await roster.locator('.simulation-roster-modal__footer button').filter({ hasText: '취소' }).click();
    await openRoster();
    assert.equal(await tactics.inputValue(), 'balanced', 'cancelling a roster must discard its staged tactics');

    await roster.locator('.simulation-roster-edit-character').first().click();
    await editor.waitFor({ state: 'visible', timeout: READY });
    await editor.getByLabel('캐릭터 이름', { exact: true }).fill(testName);
    const quick = editor.locator('.eh-quick-setup');
    await openSection(quick);
    await quick.locator('select').selectOption('support');
    await quick.locator('.eh-quick-options label').filter({ hasText: /^W/ }).locator('input').check();
    await quick.locator('button').filter({ hasText: '선택한 1개 항목 적용' }).click();
    await editor.locator('.simulation-local-character-editor__tabs button').nth(1).click();
    assert.equal(await editor.getByLabel('스킬 이름', { exact: true }).inputValue(), '응급 처치');
    await editor.locator('.simulation-roster-modal__footer .is-primary').click();
    await roster.waitFor({ state: 'visible', timeout: READY });
    const profile = JSON.parse((await readInputs(page)).eh_guest_character_profiles_v1).profiles.find(row => row.name === testName);
    assert.equal(profile.characterSkills.w.name, '응급 처치');
    await tactics.selectOption('attack');
    await applyRoster();
    await closeSection(settings);
    const edited = await readBrief(8);
    assert.match(edited, /4팀 균형 → 공세/);
    await team.selectOption('team:4');
    assert.match(await brief.locator(':scope > summary').innerText(), /4팀 · 공세/);
    assert.match(await body.innerText(), /계정 특전 없음/);
    await closeSection(brief);
    await openSection(settings);
    await matchMode.selectOption('solo');
    await enabled.uncheck();
    await closeSection(settings);
    const solo = await readBrief(24);
    assert.match(solo, /스킬 끔/);
    assert.doesNotMatch(solo, /매복|공세|재료 중복|합류 후보/);
    const saved = await readInputs(page);
    const preset = JSON.parse(saved.eh_participant_presets_v1).find(row => row.id === '__custom__');
    assert.equal(preset.strategies['4'], 'attack');
    assert.equal(new Set(preset.characterIds).size, 24);
    assert.equal(saved.eh_sim_match_mode, 'solo');
    assert.equal(saved.eh_sim_character_skills, '0');
    report.guest = true;
    report.strategy = '4팀 균형 → 공세';
    report.guide = '24명 · 8팀 → 24인 솔로';

    await visit(EVALUATION);
    const evaluation = await readBrief(8);
    for (const text of ['평가용 편성', '스킬 켬', '시드 1789192220412', '계정 특전 없음']) assert.ok(evaluation.includes(text), text);
    assert.doesNotMatch(evaluation, /4팀 공세/);
    assert.ok(!(await team.textContent()).includes(testName));
    assert.equal(await settings.count(), 0);
    assert.equal(await page.getByRole('button', { name: '평가 시작', exact: true }).first().isEnabled(), true);
    assert.deepEqual(await readInputs(page), saved, 'evaluation must not replace ordinary game settings');
    report.evaluation = true;
    report.evaluationSeed = '1789192220412';

    await visit(NORMAL);
    assert.match(await readBrief(24), /스킬 끔/);
    assert.ok((await team.textContent()).includes(testName));
    assert.deepEqual(await readInputs(page), saved);
    await closeSection(brief);
    await openSection(settings);
    await matchMode.selectOption('squad');
    await enabled.check();
    await closeSection(settings);
    assert.match(await readBrief(8), /8팀/);
    await visit(NORMAL);
    assert.match(await readBrief(8), /4팀 공세/);
    report.savedSetup = true;

    if (finishSolo || finishReplay) {
      await closeSection(brief);
      await openSection(settings);
      await matchMode.selectOption('solo');
      await openRoster();
      assert.equal(await roster.locator('.observer-team-strategy').count(), 0);
      await applyRoster();
      await closeSection(settings);
      await readBrief(24);
      const members = await team.locator('option').allTextContents();
      const start = async () => {
        await closeSection(brief);
        await page.locator('.control-row .autoplay-speed').first().selectOption('32');
        await page.locator('.control-row .btn-secondary').first().click();
        await result.waitFor({ state: 'visible', timeout: 600000 });
      };
      await start();
      const endingText = await page.locator('body').innerText();
      assert.match(endingText, /최후의 1인|최후 생존자|생존자가 남지 않았습니다|생존자 없음/);
      const finalName = page.locator('.result-modal .result-hero h1').first();
      const replayStatus = page.locator('.result-modal').first().locator(replayStatusSelector);
      const winner = await finalName.innerText();
      assert.match(await replayStatus.innerText(), /경기 보관함에 저장했습니다/);
      report.soloFinished = true;
      report.soloWinner = winner;
      await result.click();
      assert.match(await readBrief(24), /기록 재생/);
      assert.deepEqual(await team.locator('option').allTextContents(), members);
      report.replayPrepared = true;
      if (finishReplay) {
        await start();
        const repeated = await replayStatus.innerText();
        assert.match(repeated, /원본과 사건 .+최종 상태·종료 판정이 모두 일치합니다/);
        assert.equal(await finalName.innerText(), winner);
        report.replayStatus = repeated;
        report.replayFinished = true;
      }
    }
    check();
    assert.deepEqual(api, []);
    report.accountRequests = api.length;
    return report;
  } finally {
    await context.close();
  }
}
