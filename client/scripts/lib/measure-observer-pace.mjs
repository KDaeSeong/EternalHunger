import assert from 'node:assert/strict';

// Sample the displayed speed once per paint. The warmup establishes a
// replayable match without counting page loading or setup in the timing.
export async function measureObserverPace(browser, origin, open) {
  const { page, context, check } = await open(browser, origin, '/eternalhunger/evaluate');
  const select = page.getByLabel('관전 배속', { exact: true }).first();
  const start = page.getByRole('button', { name: '평가 시작', exact: true }).first();
  const replay = page.getByRole('button', { name: '동일 조건으로 재경기', exact: true }).first();
  const team = page.locator('.observer-brief select').first();
  const seed = page.locator('.sim-evaluation-brief__meta').first();
  const hero = page.locator('.result-hero-copy').first();
  const setup = { seed: await seed.textContent(), team: await team.inputValue(), initial: await select.inputValue() };
  console.log(JSON.stringify(setup));
  await select.selectOption('32');
  await start.click();
  await replay.waitFor({ timeout: 240000 });
  const original = await hero.innerText();
  await replay.click();
  await start.waitFor();
  assert.equal(await seed.textContent(), setup.seed);
  assert.equal(await team.inputValue(), setup.team);
  await select.selectOption('auto');
  await page.locator('.observer-pace').first().waitFor();
  await start.evaluate(button => {
    button.addEventListener('click', () => {
      const started = performance.now();
      const totals = {}, reasons = {};
      let at = started, previous, reason, changes = 0;
      const hidden = () => { if (document.hidden) window.paceHidden = true; };
      hidden();
      document.addEventListener('visibilitychange', hidden);
      const sample = () => {
        const now = performance.now();
        const label = document.querySelector('.observer-pace')?.textContent;
        const match = label?.match(/×(\d+) · (.+)/);
        if (previous) {
          totals[previous] = (totals[previous] || 0) + now - at;
          reasons[reason] = (reasons[reason] || 0) + now - at;
          at = now;
        }
        if (match) {
          if (previous && previous !== match[1]) changes++;
          [, previous, reason] = match;
        }
        const done = !!document.querySelector('.result-modal')?.getClientRects().length;
        window.paceSample = { elapsedMs: now - started, changes, done,
          clock: document.querySelector('.screen-header-right .weather-badge:nth-child(2)')?.textContent };
        if (done) {
          document.removeEventListener('visibilitychange', hidden);
          Object.assign(window.paceSample, { totals, reasons, hidden: !!window.paceHidden });
        } else requestAnimationFrame(sample);
      };
      sample();
    }, { capture: true, once: true });
  });
  await start.click();
  for (let i = 1; i <= 16; i++) {
    await page.waitForFunction(ms => window.paceSample?.done || window.paceSample?.elapsedMs >= ms,
      i * 30000, { timeout: 60000, polling: 300 });
    const sample = await page.evaluate(() => window.paceSample);
    console.log(JSON.stringify(sample));
    if (sample.done) {
      assert.equal(sample.hidden, false);
      assert.ok(sample.changes > 0);
      assert.ok(Math.abs(Object.values(sample.totals).reduce((a, b) => a + b, 0) - sample.elapsedMs) < 1);
      break;
    }
    assert.ok(i < 16, 'Timed out waiting for adaptive playback');
  }
  assert.equal(await hero.innerText(), original);
  assert.equal(await team.inputValue(), setup.team);
  const proof = await page.getByText(/원본과 사건 .*개·최종 상태·종료 판정이 모두 일치/).first().textContent();
  check();
  await context.close();
  console.log(JSON.stringify({ proof, original }));
}
