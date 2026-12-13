// Verify the signed-in profile stays fixed. Only fictional records and stub recognition.
const { chromium } = require('../ledger/node_modules/playwright');
const { AxeBuilder } = require('../ledger/node_modules/@axe-core/playwright');
const assert = require('node:assert/strict');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');

async function check(browser, width, height) {
  const mobile = width < 500;
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: width === 320 ? 'reduce' : 'no-preference',
  });
  const p = await context.newPage();
  const errors = [];
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => errors.push(e.message));
  const selects = [];
  await context.route('**/*', async (route) => {
    const target = new URL(route.request().url());
    if (target.pathname === '/api/select') selects.push(target.pathname);
    if (target.origin === url.origin && !/^\/(gmail\/|api\/voice)/.test(target.pathname))
      return route.continue();
    errors.push('Unexpected provider request');
    return route.abort();
  });
  await p.addInitScript(() => {
    window.SpeechRecognition = class {
      static available() { return 'available'; }
      processLocally = false;
      start() { window.mic = this; this.onstart(); }
      abort() { this.stopped = true; }
    };
  });
  const button = (name) => p.getByRole('button', { name, exact: true });
  const start = button('Talk to Florence');
  const coordinates = () => p.locator('.destinations').evaluate(el => el.offsetTop);
  await p.goto(url.href);
  await start.waitFor();
  await p.evaluate(() => document.fonts.ready);
  assert.equal(await p.locator('.person-label, [data-do=lock], [data-do=care-list]').count(), 0);
  assert.equal(await p.locator('.fc-start, .fc-toggle').allInnerTexts().then(t => t.join('')), '');
  await start.press('Enter');
  await p.waitForFunction(() => !!window.mic);
  const before = await coordinates();
  const interim = (transcript) => p.evaluate((text) => {
    mic.onresult({ results: [{ isFinal: false, 0: { transcript: text } }] });
  }, transcript);
  await interim('open my calendar');
  await p.evaluate(() => { window.firstWord = document.querySelector('.fc-caption span'); });
  await interim('open my notes');
  assert(await p.evaluate(() => firstWord === document.querySelector('.fc-caption span')));
  assert.equal(await p.locator('.fc-caption').innerText(), 'open my notes');
  assert.equal(await p.locator('.fc-status').textContent(), '');
  assert.equal(await coordinates(), before);
  const animations = await p.locator('.bloom').evaluate(el => el.getAnimations().length);
  assert.equal(animations > 0, width !== 320);
  await button('Stop listening').press('Enter');
  assert(await p.evaluate(() => mic.stopped));
  assert.equal(await p.locator('.fc-caption').textContent(), '');
  await button('Type').press('Enter');
  const input = p.getByLabel('Florence command');
  await input.fill('Switch child');
  await input.press('Enter');
  await p.locator('.fc-hint:not(:empty)').waitFor();
  assert.equal(await p.locator('[data-do^=pick-profile-], .profile-layer').count(), 0);
  await input.press('Escape');
  await button('My profile').press('Enter');
  assert.equal(await p.locator('.fc, [data-do=change-role], [data-do=lock]').count(), 0);
  assert.equal(await p.locator('.contents > :last-child').innerText(), 'Sign out');
  if (width === 390 && height === 844) {
    // Check final colors once the page entrance fade has completed.
    await p.locator('.contents').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const audit = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(audit.violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]), []);
  }
  await button('Sign out').press('Enter');
  await p.locator('[data-do=demo-role-0]').waitFor();
  assert.doesNotMatch(await p.locator('#app').innerText(), /orchard|Kit/i);
  assert.deepEqual(selects, []);
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, height] of [
      [320, 568],
      [390, 350],
      [390, 844],
      [1280, 860],
    ])
      await check(browser, width, height);
    console.log('Profile, caption stability, reduced motion and sign-out passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
