import assert from 'node:assert/strict';

// Isolated guest context only. Refuse to follow a real origin or use a profile.
export async function checkGuestRecovery(browser, origin, open) {
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const { page, context, check } = await open(browser, origin, '/eternalhunger');
  const ready = page.locator('.eh-pregame-brief').first();
  const auto = page.locator('.control-row .btn-secondary').first();
  const speed = page.locator('.control-row .autoplay-speed').first();
  const readInput = () => page.evaluate(() => {
    const key = Object.keys(sessionStorage).find(key => key.startsWith('eh_simulation_restart_v1:'));
    if (!key) return null;
    const { input } = JSON.parse(sessionStorage.getItem(key));
    return JSON.stringify(input);
  });
  const report = { missingImages: 0, warnings: 0, dialogs: [] };
  const requests = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/') || request.method() !== 'GET') requests.push(pathname);
  });
  try {
    await ready.waitFor({ timeout: 90000 });
    const token = page.locator('.minimap-markers [role="button"]').first();
    await token.waitFor();
    await token.focus();
    await token.press('Enter');
    const close = page.locator('.minimap-region-roster-heading button').first();
    await close.waitFor();
    assert.ok(await close.evaluate(el => document.activeElement === el));
    await close.press('Escape');
    await close.waitFor({ state: 'detached' });
    assert.ok(await token.evaluate(el => document.activeElement === el));
    report.mapFocusReturned = true;
    await speed.selectOption('1');
    await auto.click();
    const diagnostic = page.locator('.sim-replay-toolbar').getByRole('button', { name: '문제 진단 JSON 저장' });
    await diagnostic.waitFor({ timeout: 90000 });
    await page.waitForFunction(() => Object.keys(sessionStorage).some(key => key.startsWith('eh_simulation_restart_v1:')), null, { timeout: 90000 });
    const original = await readInput();
    assert.ok(original && JSON.parse(original).initialFrame.survivors.length === 24);
    const [file] = await Promise.all([page.waitForEvent('download'), diagnostic.click()]);
    const chunks = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
    await file.delete();
    assert.equal(data.schema, 'eternal-hunger.diagnostic.v1');
    assert.equal(data.runSeed, JSON.parse(original).runSeed);
    assert.equal(data.engineVersion, JSON.parse(original).engineVersion);
    assert.equal(data.sharing.automaticUpload, false);
    assert.ok(data.recentEvents.length <= 24);
    report.diagnostic = { entries: data.recentEvents.length, status: data.settlement.status };
    page.on('dialog', async dialog => {
      report.dialogs.push(dialog.type());
      if (dialog.type() === 'beforeunload') { report.warnings++; await dialog.accept(); }
      else await dialog.dismiss();
    });
    // Simulate local image delivery failure on the reload and throughout this run.
    await page.route('**/*', route => {
      if (route.request().resourceType() !== 'image') return route.fallback();
      report.missingImages++;
      return route.fulfill({ status: 503, contentType: 'text/plain', body: '' });
    });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
    const resume = page.getByRole('button', { name: '중단한 경기 처음부터', exact: true });
    await resume.waitFor({ timeout: 90000 });
    assert.equal(report.warnings, 1);
    assert.ok((await readInput()) === original, 'Exact starting conditions survive a reload');
    await resume.click();
    await page.getByText(/동일 재경기 · 원본 조건으로 관전/).first().waitFor({ timeout: 90000 });
    await speed.selectOption('32');
    await auto.click();
    await diagnostic.waitFor({ timeout: 90000 });
    assert.ok((await readInput()) === original, 'Restored run must start with the original inputs');
    const modal = page.locator('.result-modal').first();
    await modal.waitFor({ timeout: 600000 });
    await modal.locator('[aria-label="동일 재경기 결과"] [role="status"]').filter({ hasText: '경기 보관함에 저장했습니다' }).waitFor({ timeout: 90000 });
    assert.match(await modal.locator('[aria-label="개인 경기와 보상 기준"] [role="status"]').innerText(), /전적과 LP를 추가하지 않습니다/);
    assert.ok((await readInput()) === null);
    assert.ok(report.missingImages > 0);
    assert.deepEqual(requests, []);
    check();
    return { ...report, startedFromBeginning: true, inputMatched: true, completed: true, accountRequests: 0 };
  } finally { await context.close(); }
}
