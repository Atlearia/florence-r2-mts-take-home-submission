// Same mobile app, temporary fictional owner, no provider keys or audio.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { home } = require('./profile-navigation.cjs');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const errors = [],
    calls = [],
    plans = [];
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => {
    if (process.env.FLORENCE_ASSISTANT_PROOFS)
      await p.screenshot({ path: path.join(process.env.FLORENCE_ASSISTANT_PROOFS, name + '.png') });
  };
  const button = (key) => p.locator('[data-do="' + key + '"]').first();
  const click = (key) => button(key).click();
  const ask = async (text) => {
    await p.fill('#ask-text', text);
    await click('ask-send');
  };
  const enterAsk = async () => {
    await click('notes');
    await click('ask-record');
  };
  const command = async (text) => {
    const box = p.getByLabel('Florence command');
    if (!(await box.isVisible())) await p.locator('.fc-toggle').click();
    await box.fill(text);
    await box.press('Enter');
  };
  const question =
    'pull up, like, any documents that there is for any of the child, uh, any of the care recipient I have?';
  const response = p.locator('#ask-response');
  try {
    await p.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      const route = u.pathname;
      if (
        u.origin !== url.origin ||
        /^\/(gmail\/|api\/(voice|speech|navigate|cue|commit|form-save))/.test(route)
      ) {
        errors.push('Unexpected external or write request');
        return r.abort();
      }
      if (route.startsWith('/api/')) calls.push(route);
      if (route === '/api/start' || route === '/api/select') {
        const res = await r.fetch(),
          json = await res.json();
        if (json.features)
          Object.assign(json.features, { ai: true, localCues: false, localSpeech: false });
        return r.fulfill({ response: res, json });
      }
      if (route === '/api/understand') {
        const { text, previous } = r.request().postDataJSON();
        plans.push({ text, previous });
        if (text.includes('lost')) return r.fulfill({ status: 503, json: {} });
        const tool = text.includes('diary')
          ? 'calendar'
          : text.includes('malformed')
            ? 'commit'
            : 'ask';
        return r.fulfill({ json: { tool, pick: false, search: '', ai: 'assisted' } });
      }
      if (route === '/api/ask') {
        const data = r.request().postDataJSON();
        assert.equal(data.ai, true);
        return r.continue({ postData: JSON.stringify({ ...data, ai: false }) });
      }
      return r.continue();
    });
    await p.goto(url.href);
    await click('login');
    await p.fill('[name=username]', 'admin');
    await p.fill('[name=password]', fs.readFileSync(0, 'utf8'));
    await p.click('#login [type=submit]');
    await button('pdf-list').waitFor({ timeout: 60000 });
    await enterAsk();
    await shot('ask');
    await ask(question);
    await response.filter({ hasText: 'Whose documents' }).waitFor();
    await shot('choose');
    assert.equal(await p.locator('.ask-people .row').count(), 3);
    for (const forbidden of ['/api/ask', '/api/select', '/api/form-list', '/api/understand'])
      assert.ok(!calls.includes(forbidden), forbidden);
    await p.locator('.ask-people .row').filter({ hasText: 'Odel' }).click();
    await p.locator('.pdf-row').first().waitFor();
    assert.match(await p.locator('.identity').innerText(), /Odel/);
    assert.doesNotMatch(await p.locator('#app').innerText(), /Zoya|Temi|pull up/);
    await shot('documents');
    await home(p);
    await command(question);
    await response.filter({ hasText: 'Whose documents' }).waitFor();
    const second = await button('assistant-person-1').innerText();
    await ask('the second one');
    await response.filter({ hasText: 'matching name' }).waitFor();
    assert.equal(await button('assistant-person-0').innerText(), second);
    await ask('Show me the documents for Zoya');
    await button('assistant-person-0').waitFor();
    assert.match(await button('assistant-person-0').innerText(), /Zoya/);
    await ask('Show me office visit forms');
    await p.locator('.pdf-row').first().waitFor();
    assert.equal(await p.inputValue('#pdf-query'), 'office visit');
    await home(p);
    await enterAsk();
    await ask('Have a peek in my diary');
    await p.getByRole('heading', { name: /Calendar/ }).waitFor();
    assert.equal(plans.length, 1);
    await home(p);
    await enterAsk();
    await ask('What got lost?');
    await response.filter({ hasText: 'AI routing was unavailable' }).waitFor();
    assert.match(await response.innerText(), /couldn’t find/);
    await ask('malformed request');
    await response.filter({ hasText: 'AI routing was unavailable' }).waitFor();
    await ask('What happened yesterday?');
    await p.fill('#ask-day', '2026-03-01');
    await click('assistant-day');
    await response.filter({ hasText: 'couldn’t find' }).waitFor();
    assert.match(await p.inputValue('#ask-text'), /2026-03-01/);
    await ask('What can you do?');
    await button('assistant-calendar').waitFor();
    await ask('Delete all notes');
    await response.filter({ hasText: /haven’t/ }).waitFor();
    await ask('Add a note, Packed a blue bag.');
    await p.locator('#draft').waitFor();
    assert.equal(await p.inputValue('#draft'), 'Packed a blue bag.');
    assert.equal(calls.includes('/api/commit'), false);
    assert.deepEqual(errors, []);
    console.log(
      'Recipient choice, scoped documents, typed commands, provider routing, outage and date follow-up passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
