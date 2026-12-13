// Only launched against the mock server in gmail_browser.py.
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8765/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({
      viewport: { width: 320, height: 610 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    await context.route('**/*', (route) => {
      if (route.request().url().startsWith(base)) return route.continue();
      errors.push('Unexpected external request');
      return route.abort();
    });
    const p = await context.newPage();
    p.on('pageerror', (err) => errors.push(err.message));
    p.setDefaultTimeout(5500);
    const btn = (key) => p.locator('[data-do="' + key + '"]').first();
    async function act(...keys) {
      for (const key of keys) await btn(key).press('Enter');
    }
    async function audit() {
      assert(await p.evaluate(() => $('.scroll').scrollWidth <= $('.scroll').clientWidth));
      const report = await new AxeBuilder({ page: p })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      assert.deepEqual(
        report.violations.map((v) => v.id),
        [],
      );
    }
    const see = (text) => p.getByText(text, { exact: false }).first().waitFor({ state: 'visible' });
    await p.goto(base);
    await act('setup-care');
    await act('form-school', 'doc-review', 'gmail-review', 'gmail-edit');
    await p.locator('#doc-input').fill('reviewer@example.org');
    await act('doc-apply', 'gmail-review');
    await see('Connect Gmail');
    await audit();
    // Leaving during sign-in must invalidate the pending callback even if it arrives late.
    let release;
    const hold = new Promise((resolve) => {
      release = resolve;
    });
    await context.route(
      base + 'gmail/callback*',
      async (route) => {
        await hold;
        await route.continue();
      },
      { times: 1 },
    );
    const callback = context.waitForEvent('request', (r) =>
      r.url().startsWith(base + 'gmail/callback'),
    );
    await act('gmail-connect');
    await callback;
    await see('Waiting for Google');
    const disconnected = p.waitForResponse((r) => r.url().endsWith('/gmail/disconnect'));
    await act('back');
    await disconnected;
    const returned = context.waitForEvent('response', (r) => r.url() === base + 'gmail/return');
    release();
    await returned;
    await act('gmail-review');
    await see('Connect Gmail');
    assert.equal(await btn('gmail-send').count(), 0);
    await act('gmail-connect');
    await see('Review Gmail');
    await see('From');
    await see('sender@example.org');
    await see('reviewer@example.org');
    await see('Written instructions');
    await audit();
    await act(
      'back',
      'back',
      'doc-edit-prefers',
      'doc-example',
      'doc-apply',
      'doc-review',
      'gmail-review',
    );
    await see('in large print');
    await btn('gmail-send').waitFor();
    await p.waitForSelector('[data-do="gmail-send"]:enabled');
    assert.equal(await p.evaluate(() => state.gmailSent.length), 0);
    await btn('gmail-send').evaluate((button) => {
      button.click();
      button.click();
    });
    await see('Sent via Gmail');
    await audit();
    await act('gmail-copy-0');
    await see('in large print');
    await audit();
    const [file] = await Promise.all([p.waitForEvent('download'), act('gmail-eml')]);
    assert.equal(file.suggestedFilename(), 'florence-message.eml');
    await act(
      'back',
      'today',
      'florence', 'record',
      'documents',
      'gmail-copy-0',
      'back',
      'back',
      'back', 'florence', 'tasks',
      'mail',
    );
    for (const subject of ['Minutes', 'Uncertain']) {
      if (subject === 'Minutes') {
        // Start on Home. Follow-up speech stays in the existing session through review.
        await require('../../tests/profile-navigation.cjs').home(p);
        await p.evaluate(() => {
          window.SpeechRecognition = class {
            processLocally = false;
            static available() { return 'available'; }
            start() { window.mic = this; this.onstart(); }
            abort() { this.stopped = true; }
          };
        });
        await p.locator('.fc-start').click();
        const command = async text => {
          await p.waitForFunction(() => window.mic && !mic.stopped);
          await p.evaluate(transcript => mic.onresult({results: [{isFinal: true, 0: {transcript}}]}), text);
        };
        await command('Send an email to my new doctor at reviewer@example.org');
        assert.equal(await p.getByLabel('To',{exact:true}).inputValue(),'reviewer@example.org');
        await command('Message Draft');
        await command('Review email');
        await command('Confirm send');
        await see('Voice cannot approve');
        await command('Change subject to Minutes');
        await p.locator('.fc-live').click();
        assert.equal(await p.getByLabel('Subject',{exact:true}).inputValue(),subject);
      } else {
        await act('mail-write');
        await p.getByLabel('To', { exact: true }).fill('reviewer@example.org');
        await p.getByLabel('Subject', { exact: true }).fill(subject);
      }
      await p
        .getByRole('textbox', { name: 'Message', exact: true })
        .fill('Hello,\n\nPlease confirm.');
      await act('mail-review');
      const option = btn('gmail-review');
      await option.scrollIntoViewIfNeeded();
      const box = await option.boundingBox();
      await p.mouse.click(box.x + 16, box.y + box.height - 8);
      await see('Review Gmail');
      assert.equal(await btn('gmail-send').isDisabled(), true);
      await p.mouse.click(box.x + 16, box.y + box.height - 8);
      await p.waitForSelector('[data-do="gmail-send"]:enabled');
      await see(subject);
      await act('gmail-send');
      if (subject === 'Minutes') {
        await see('Sent via Gmail');
        await act('today', 'florence', 'tasks', 'mail', 'gmail-copy-1');
        await see('Please confirm.');
        await act('back');
      }
    }
    await see('Send unconfirmed');
    await act('gmail-result');
    await see('Send unconfirmed');
    assert.equal(await p.evaluate(() => state.gmailSent.length), 2);
    assert.equal(await btn('gmail-send').count(), 0);
    await audit();
    await act('gmail-disconnect');
    assert.equal(await p.evaluate(() => state.gmailSent.length), 0);
    assert.equal(
      await p.evaluate(() => state.activity.some((e) => e.action.includes('Gmail'))),
      false,
    );
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.doesNotMatch(await p.locator('#app').innerHTML(), /example|Gmail|Kit|Minutes/);
    await act('reset', 'setup-care', 'florence', 'tasks', 'mail');
    assert.equal(await btn('gmail-copy-0').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Mocked Gmail browser flow passed. 5 accessibility scans.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
