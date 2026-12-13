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
  const coordinates = () => p.locator('.greeting, .fc-start, .workspace-tabs').evaluateAll(
    els => els.map(el => [el.offsetTop, el.offsetLeft, el.offsetWidth, el.offsetHeight]),
  );
  const shot = async name => {
    if (process.env.FLORENCE_UI_PROOFS)
      await p.screenshot({ path: process.env.FLORENCE_UI_PROOFS + '/' + name + width + 'x' + height + '.png',
        animations: 'disabled' });
  };
  const greet = async () => {
    await p.evaluate(() => mic.onresult({results: [{isFinal: true, 0: {transcript: 'Hello Florence'}}]}));
    await p.locator('.fc-turn').filter({ hasText: /listening/i }).waitFor();
    await p.waitForFunction(() => !!window.mic && !mic.stopped);
  };
  await p.goto(url.href);
  await start.waitFor();
  await p.evaluate(() => document.fonts.ready);
  assert.equal(await p.locator('.person-label, [data-do=lock], [data-do=care-list]').count(), 0);
  assert.equal(await p.locator('.fc-start, .fc-toggle').allInnerTexts().then(t => t.join('')), '');
  const idle = await coordinates();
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
  assert.deepEqual(await coordinates(), before);
  const long = 'Could you help me find the appointment we discussed last week '.repeat(8);
  await interim(long);
  assert.deepEqual(await coordinates(), before);
  assert(await p.locator('.fc-caption').evaluate(el => el.scrollTop > 0 && el.scrollWidth <= el.clientWidth));
  await shot('captions');
  await greet();
  await shot('reply');
  assert.deepEqual(await coordinates(), before);
  assert.deepEqual(before, idle);
  await interim('another question');
  assert.deepEqual(await coordinates(), before);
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
  assert.equal(await p.locator('[data-do=change-role], [data-do=lock]').count(), 0);
  assert(await button('Talk to Florence').isVisible());
  assert(await button('Type').isVisible());
  assert.equal(await p.locator('.contents > :last-child').innerText(), 'Sign out');
  const captions = p.getByRole('switch', {name: 'Voice captions'});
  assert.equal(await captions.getAttribute('aria-checked'), 'true');
  await captions.press('Space');
  assert.equal(await captions.getAttribute('aria-checked'), 'false');
  assert(await captions.evaluate(el => el === document.activeElement));
  await shot('profile');
  if (width === 390 && height === 844) {
    // Check final colors once the page entrance fade has completed.
    await p.locator('.contents').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const audit = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(audit.violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]), []);
  }
  await button('Back').click();
  await p.reload();
  await start.click();
  await p.waitForFunction(() => !!window.mic);
  await interim(long);
  assert(await p.locator('.fc-caption').isHidden());
  await greet();
  assert.equal(await p.locator('.fc-caption').textContent(), '');
  await shot('quiet');
  await button('Stop listening').click();
  await button('Type').click();
  await button('Open conversation').click();
  await p.locator('#ask-response').filter({hasText: /listening/i}).waitFor();
  assert.equal(await p.locator('#ask-log .talk-question').count(), 0);
  await p.fill('#ask-text', 'Hello Florence');
  await p.press('#ask-text', 'Enter');
  await p.locator('#ask-user .talk-question').waitFor();
  assert.equal(await p.locator('#ask-history .talk-question').count(), 0);
  await button('Back').click();
  await button('My profile').click();
  assert.equal(await captions.getAttribute('aria-checked'), 'false');
  await captions.click();
  assert.equal(await captions.getAttribute('aria-checked'), 'true');
  await button('Back').click();
  await start.click();
  await p.waitForFunction(() => !!window.mic && !mic.stopped);
  await interim('captions are back');
  assert.equal(await p.locator('.fc-caption').innerText(), 'captions are back');
  await button('Stop listening').click();
  await button('My profile').click();
  await captions.click();
  await button('Sign out').press('Enter');
  await p.locator('[data-do=demo-role-0]').waitFor();
  assert.doesNotMatch(await p.locator('#app').innerText(), /orchard|Kit/i);
  await p.locator('[data-do=demo-role-1]').click();
  await button('My profile').click();
  assert.equal(await captions.getAttribute('aria-checked'), 'true');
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
