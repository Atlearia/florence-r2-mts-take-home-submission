// Phone and wide browser use exactly the same controls and navigation.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');
async function exercise(browser, width, height) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
    isMobile: width < 500,
    hasTouch: width < 500,
  });
  const p = await ctx.newPage(),
    errors = [];
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== url.origin || /^\/(gmail\/|api\/(voice|navigate))/.test(u.pathname)) {
      errors.push('Unexpected network');
      return r.abort();
    }
    return r.continue();
  });
  const click = (k) =>
    p
      .locator('[data-do="' + k + '"]')
      .first()
      .click();
  const fits = async (name) => {
    await p.evaluate(() => document.fonts.ready);
    const bad = await p.evaluate(() =>
      [...document.querySelectorAll('html,.glass,#app,.scroll,.contents,.fc,footer')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.tagName),
    );
    assert.deepEqual(bad, [], name + ' ' + width);
    assert(await p.locator('.glass').evaluate((el) => el.clientWidth <= 490));
  };
  await p.goto(url.href);
  await p.locator('.talk .fc-start').waitFor();
  await fits('Home');
  for (const [section, create] of [['calendar', 'calendar-new'], ['mail', 'mail-write']]) {
    await click(section);
    await fits(section);
    assert.equal(await p.locator('[data-do=lock], [data-do=mail-commands]').count(), 0);
    assert(await p.locator('.fc-start').isVisible());
    assert(await p.locator('.fc-toggle').isVisible());
    assert.equal(await p.locator('footer .primary').getAttribute('data-do'), create);
    await click(create);
    await fits(create);
    await click('back');
    await click('back');
    await p.locator('.destinations').waitFor();
  }
  await click('account');
  assert.doesNotMatch(await p.locator('#app').innerText(), /More tools/);
  await click('services');
  await fits('Voice');
  await click('back');
  await click('back');
  await click('notes');
  await fits('Notes');
  assert.equal(await p.locator('[data-do=lock]').count(), 0);
  assert(await p.locator('.fc-start').isVisible());
  assert(await p.locator('.fc-toggle').isVisible());
  assert.equal(await p.locator('[data-do=ask-record]:visible').count(), 0);
  await click('back');
  await p.locator('.fc-toggle').click();
  await click('ask-record');
  await fits('Question');
  await click('ask-priorities');
  await p.locator('[data-do=passage-4]').waitFor();
  await fits('Highlights');
    await click('chat-reset');
  await p.fill('#ask-text', 'What helped Kit during the fire drill?');
  await click('ask-send');
  await p.locator('[data-do=passage-0]').waitFor();
  await fits('Answer');
  await click('passage-0');
  await fits('Source');
  await click('edit-note');
  await fits('Correction');
  await p.fill('#draft', 'During the fire drill, Kit chose a paper boat.');
  await click('review');
  await p.locator('[data-do=confirm]').waitFor();
  await fits('Review');
  await click('back');
  assert.match(await p.inputValue('#draft'), /paper boat/);
  await require('./profile-navigation.cjs').signOut(p);
  await p.locator('[data-do=demo-role-0]').waitFor();
  assert.doesNotMatch(await p.locator('body').innerText(), /paper boat/);
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('Mobile controls fit', width, height);
}
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [w, h] of [
      [320, 568],
      [390, 844],
      [1280, 900],
      [390, 350],
    ])
      await exercise(b, w, h);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
