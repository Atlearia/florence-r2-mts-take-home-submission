// Synthetic evidence and dictation exercise against the same mobile entry point.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const p = await ctx.newPage(),
      errors = [];
    p.setDefaultTimeout(6000);
    p.on('pageerror', (e) => {
      console.log(e.stack);
      errors.push(e.message);
    });
    let lookups = 0, clips = 0,
      commits = 0;
    await ctx.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== url.origin || u.pathname.startsWith('/gmail/')) {
        errors.push('external request');
        return r.abort();
      }
      if (u.pathname === '/api/start') {
        const response = await r.fetch(),
          json = await response.json();
        if (json.features) json.features.voice = true;
        return r.fulfill({ response, json });
      }
      if (u.pathname === '/api/voice') {
        const data = r.request().postDataJSON();
        assert.equal(data.consent, true);
        if (data.action === 'options') return r.fulfill({ json: { enabled: true } });
        assert.equal(data.action, 'transcribe');
        clips++;
        return r.fulfill({ json: { text: 'Packed forty cards.' } });
      }
      if (u.pathname === '/api/ask') lookups++;
      if (u.pathname === '/api/commit') commits++;
      return r.continue();
    });
    await p.addInitScript(() => {
      window.stops = 0;
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => ({ getTracks: () => [{ stop: () => stops++ }] }),
      });
      window.MediaRecorder = class {
        static isTypeSupported() {
          return true;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          queueMicrotask(() => {
            this.ondataavailable?.({ data: new Blob([new Uint8Array(160)]) });
            this.onstop?.();
          });
        }
      };
    });
    const btn = (k) => p.locator('[data-do="' + k + '"]').first(),
      click = (k) => btn(k).click();
    await p.goto(url.href);
    await p.locator('.fc-toggle').click();
    await p.getByLabel('Florence command').fill('do you have access to exactly?');
    await p.getByLabel('Florence command').press('Enter');
    const response = p.locator('#ask-response');
    await response.filter({hasText:/I can search/}).waitFor();
    assert.match(await response.innerText(), /routine/);
    assert.match(await response.innerText(), /health/);
    assert.equal(lookups, 0);
    assert.equal(await p.locator('[data-option=guided]').count(), 0);
    const ask = async (q) => {
      await p.fill('#ask-text', q);
      await click('ask-send');
      await p.locator('#ask-user').filter({hasText:q}).waitFor();
    };
    await ask('Um, can you remind me what helped him calm down during the fire drill?');
    await btn('passage-0').waitFor();
    await ask('Who wrote that?');
    await p.locator('#ask-options details[open]').filter({hasText:/Revision · n01/}).waitFor();
    await click('passage-0');
    await p.locator('mark').filter({ hasText: 'folded blue map' }).waitFor();
    await click('back');
    await p.locator('#ask-history').filter({hasText:'fire drill'}).waitFor();
    await ask('Is there a sesame allergy on file?');
    await btn('passage-1').waitFor();
    assert.match(await response.innerText(), /conflict/i);
    assert.equal(await p.locator('[data-do^=passage-]').count(), 2);
    await click('chat-reset');
    await click('ask-priorities');
    await btn('passage-4').waitFor();
    assert.match(await response.innerText(), /conflict/i);
    const briefing = await p.locator('#ask-current').innerText();
    assert.match(briefing, /qualified clinician/);
    assert.match(briefing, /Local checks only/);
    assert.match(briefing, /Review incomplete/);
    assert.equal(await p.getByText('Compare reports', { exact: true }).count(), 2);
    assert.ok(briefing.indexOf('sesame') < briefing.indexOf('folded blue map'));
    await btn('passage-0').press('Enter');
    assert.match(await p.locator('mark').innerText(), /sesame allergy/);
    await click('back');
    await click('chat-reset');
    const missing = 'Was Kit coughing on the evening of March 6?';
    await ask(missing);
    await response.filter({hasText:/couldn’t find/}).waitFor();
    assert.equal(await p.inputValue('#ask-text'), '');
    assert.match(await p.locator('#ask-user').innerText(), /evening of March 6/);
    assert.doesNotMatch(await p.locator('#app').innerText(), /Insufficient evidence|Play answer status|Edit question/);
    await ask('Show the source');
    await response.filter({hasText:/couldn’t find/}).waitFor();
    assert.doesNotMatch(await p.locator('#app').innerText(), /sesame/);
    await ask('What happened yesterday?');
    await response.filter({hasText:/Which date/}).waitFor();
    await p.locator('#kind').evaluate((el) => (el.closest('details').open = true));
    await p.fill('#cutoff', '2026-03-02T13:00');
    await ask('When was the library visit?');
    await btn('passage-0').waitFor();
    assert.match(await p.locator('#app').innerText(), /March 1/);
    await p.selectOption('#kind', 'routine');
    await ask('Show me all notes');
    await btn('passage-0').waitFor();
    const filtered = await p.locator('#app').innerText();
    assert.match(filtered, /March 1/);
    assert.doesNotMatch(filtered, /sesame|allergy|March 5/);
    await p.reload();
    await click('notes');
    await click('type');
    await p.locator('.v-settings').click();
    const settings = p.locator('dialog.v-panel');
    assert.doesNotMatch(await settings.innerText(), /preview|demo|guided|brief|fictional/i);
    // Only the persistent assistant's captions and status travel into the modal.
    assert.equal(await settings.locator('small:not(.fc small)').count(), 0);
    assert.ok(await settings.locator('.fc-start').isVisible());
    assert.ok(await settings.evaluate(d => d.scrollHeight <= d.clientHeight));
    assert.equal(await settings.locator('.v-allow, .v-room').count(), 0);
    await p.locator('.v-done').click();
    assert.ok(await p.locator('#app > .fc .fc-start').isVisible());
    await p.locator('.v-record').click();
    await p.locator('.v-record').filter({ hasText: 'Finish' }).click();
    await p.waitForFunction(
      () => document.querySelector('#draft')?.value === 'Packed forty cards.',
    );
    assert.equal(clips, 1);
    assert.equal(commits, 0);
    await p.locator('.v-record').click();
    await p.locator('.v-record').filter({ hasText: 'Finish' }).waitFor();
    await p.fill('#draft', 'Typed replacement');
    assert.equal(await p.locator('.v-record').innerText(), 'Dictate');
    assert.equal(clips, 1);
    await p.fill('#draft', 'Medication check.');
    await click('review');
    await p.getByText(/Choose Health/).waitFor();
    await p.selectOption('#entry-kind', 'health');
    await click('review');
    await btn('confirm').waitFor();
    assert.equal(commits, 0);
    assert.match(await p.locator('#app').innerText(), /Needs review/);
    await require('./profile-navigation.cjs').signOut(p);
    await btn('demo-role-1').click();
    await click('notes');
    assert.equal(await btn('type').count(), 0);
    await click('back');
    await p.locator('.fc-toggle').click();
    await click('ask-record');
    await ask('What do you have access to?');
    await response.filter({hasText:/I can search \d+ routine current notes/}).waitFor();
    assert.doesNotMatch(await response.innerText(), /sesame|health|Medication/i);
    await click('back');
    await click('notes');
    await click('handoff-notes');
    assert.doesNotMatch(await p.locator('#app').innerText(), /sesame|Medication/i);
    await click('ask-priorities');
    await btn('passage-2').waitFor();
    assert.equal(await p.locator('[data-do^=passage-]').count(), 3);
    assert.doesNotMatch(await p.locator('#app').innerText(), /sesame|health|Medication/i);
    assert.deepEqual(errors, []);
    console.log(
      'Conflicts, missing evidence, historical queries, dictation, health review and visitor isolation passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
