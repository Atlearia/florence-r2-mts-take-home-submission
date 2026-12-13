// Exercise the mobile study offline. All identities and responses are fictional.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const url = pathToFileURL(path.join(__dirname, '../index.html')).href;

async function exercise(browser, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  const errors = [];
  p.setDefaultTimeout(3500);
  p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue();
    errors.push('Unexpected request');
    return route.abort();
  });
  const button = (key) => p.locator('[data-do="' + key + '"]').first();
  const body = () => p.locator('#app').innerText();
  const absent = async (key) => assert.equal(await button(key).count(), 0, key);
  const act = async (...keys) => {
    for (const key of keys) {
      await button(key).press('Enter');
      const issues = await p.evaluate(() => {
        const items = [
          document.body,
          ...document.querySelectorAll(
            '#app, .scroll, .line, header, nav, footer, .support-option',
          ),
        ];
        return items
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [page, el.tagName, el.className]);
      });
      assert.deepEqual(issues, [], key + ' at ' + width + 'px: ' + JSON.stringify(issues));
    }
  };
  const audit = async () => {
    if (width !== 390) return;
    const report = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    assert.deepEqual(
      report.violations.map((v) => [v.id, v.nodes[0].target]),
      [],
    );
  };
  await p.goto(url);
  await p.keyboard.press('Escape');
  await act('supports','back');
  assert.doesNotMatch(await body(), /Kit|Orchard|Sam|Pickup/);
  await act('supports', 'support-text', 'support-large', 'support-phrases', 'support-still');
  assert.equal(await p.locator('html').evaluate((el) => getComputedStyle(el).fontSize), '20px');
  await audit();
  await act('back','setup-self');
  assert.match(await body(), /Hello, Sam/);
  assert.doesNotMatch(await body(), /Kit|Handoff|School|Circle/);
  await audit();
  await act('phrases');
  const first = p.locator('.access-choices button').first();
  await first.press('Enter');
  assert.equal(await p.locator('#draft').inputValue(), 'What time is pickup?');
  await p.getByRole('button', { name: 'Undo phrase' }).press('Enter');
  assert.equal(await p.locator('#draft').inputValue(), '');
  await first.press('Enter');
  await audit();
  await act('review');
  assert.match(await body(), /11:45 am/);
  assert.doesNotMatch(await body(), /Kit|1:30 pm/);
  await act('back', 'back', 'florence', 'tasks', 'forms');
  await absent('form-school');
  await act('form-intake');
  assert.doesNotMatch(await body(), /Kit|Orchard|Caregiver|Speech differences|Switch access/);
  await act('back', 'back', 'mail', 'mail-enable', 'mail-open-0', 'mail-respond');
  assert.doesNotMatch(await p.locator('[name=body]').inputValue(), /Kit|Orchard/);
  await require('../../tests/profile-navigation.cjs').signOut(p);
  assert.equal(await p.locator('.access-board,.access-switch,.access-large,html.large').count(), 0);
  await act('setup-care', 'type');
  await p.fill('#draft', 'Private blue notebook.');
  await act('review', 'confirm', 'today', 'account');
  await audit();
  await act('add-person', 'request-access', 'care-robin', 'send-request');
  await absent('open-care');
  await audit();
  await act('review-reply', 'deny-record', 'care-list');
  await absent('care-robin');
  await act('request-access', 'care-leo', 'send-request', 'cancel-request');
  await absent('care-leo');
  await act('request-access', 'care-leo', 'send-request', 'review-reply');
  assert.match(await body(), /Guardian verification/);
  await audit();
  await act('approve-record', 'open-care');
  await absent('care-list');
  await act('account', 'care-list');
  assert.match(await button('care-leo').innerText(), /Current/);
  await act('care-kit');
  assert.match(await body(), /Kit’s day/);
  await act('account', 'care-list', 'care-leo', 'open-care');
  assert.match(await body(), /Leo’s day/);
  await act('florence', 'record', 'notes');
  assert.doesNotMatch(await body(), /Kit|blue notebook|Fire drill/);
  await act('type');
  await p.fill('#draft', 'Green backpack.');
  await act(
    'review',
    'confirm',
    'today',
    'account',
    'add-person',
    'invite',
    'member-2',
    'send-invite',
    'back',
    'circle',
  );
  await absent('person-2');
  await act('account', 'care-list', 'care-leo', 'end-care', 'confirm-end', 'florence', 'record', 'notes');
  assert.match(await body(), /blue notebook/);
  assert.doesNotMatch(await body(), /Green backpack/);
  await act(
    'back',
    'account',
    'care-list',
    'request-access',
    'care-leo',
    'send-request',
    'review-reply',
    'approve-record',
    'open-care',
  );
  await act('account', 'circle-access');
  await absent('member-2');
  await act('back', 'back', 'florence', 'record', 'notes');
  assert.match(await body(), /Green backpack/);
  await act('back', 'account', 'care-list', 'care-kit');
  await act('account', 'add-person', 'invite', 'member-2', 'toggle-scope', 'back', 'member-2');
  assert.match(await body(), /Pickup only/);
  await audit();
  await act('send-invite', 'reply-invite', 'deny-invite', 'circle-access');
  await absent('member-2');
  await act('invite', 'member-2', 'send-invite', 'cancel-invite');
  await absent('member-2');
  await act('invite', 'member-2', 'send-invite', 'reply-invite', 'accept-invite');
  await audit();
  await act('member-2', 'circle', 'person-2');
  await absent('pick-1');
  await act('pick-0', 'preview');
  // A change of grant while the preview is open must invalidate sharing.
  await p.evaluate(() => {
    state.members[2].grant++;
  });
  await act('share');
  assert.equal(await p.evaluate(() => state.shares.length), 0);
  await absent('share');
  await act('circle-access', 'member-2', 'review-revoke', 'confirm-revoke', 'back', 'circle');
  await absent('person-2');
  await act(
    'account',
    'add-person',
    'request-access',
    'care-robin',
    'send-request',
    'review-reply',
    'approve-record',
    'open-care',
  );
  assert.match(await body(), /Robin/);
  assert.doesNotMatch(await body(), /Kit|Handoff|School/);
  await act('circle', 'circle-access');
  await absent('invite');
  await act(
    'back',
    'account',
    'sign-out',
    'setup-self',
    'account',
  );
  for (const key of ['add-person','circle-access','care-list','circle']) await absent(key);
  await act('back');
  assert.doesNotMatch(await body(), /Kit|1:30 pm|Circle|Handoff|Orchard/);
  await p.locator('.fc-toggle').click();
  for (const text of ['Open circle', 'Handoff']) {
    await p.getByLabel('Florence command').fill(text);
    await p.getByLabel('Florence command').press('Enter');
    assert.equal(await p.evaluate(() => page), 'today');
    await absent('person-0');
  }
  await act('account', 'sign-out', 'setup-self');
  await absent('circle');
  await p.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  );
  assert.equal(await p.evaluate(() => state), null);
  assert.match(await body(), /Locked/);
  assert.deepEqual(errors, []);
  await ctx.close();
}

async function oneSwitch(browser) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  await p.clock.install();
  await p.goto(url);
  const select = async (selector) => {
    for (let i = 0; i < 45; i++) {
      if (await p.locator(selector + '.access-current').count()) {
        await p.keyboard.press('Space');
        return;
      }
      await p.clock.runFor(1000);
    }
    assert.fail('Cannot scan to ' + selector);
  };
  await p.keyboard.press('Space');
  await select('[data-do=supports]');
  await select('[data-do=pace-down]');
  await select('[data-do=support-phrases]');
  await select('[data-do=back]');
  await select('[data-do=setup-self]');
  await select('[data-do=phrases]');
  await select('.access-choices button:first-child');
  await select('[data-do=review]');
  assert.match(await p.locator('#app').innerText(), /11:45 am/);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.access-current').count(), 0);
  await p.keyboard.press('Space');
  await select('header [data-do=back]');
  await select('header [data-do=back]');
  await select('[data-do=account]');
  await select('[data-do=sign-out]');
  assert.equal(await p.locator('.access-switch').count(), 0);
  await p.keyboard.press('Space');
  await select('[data-do=setup-care]');
  await p.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [600, 375],
    ])
      await exercise(browser, width, height);
    await oneSwitch(browser);
    console.log(
      'Mobile profiles, permission lifecycle, private drafts and switch navigation passed',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
