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
    await p.locator('.fc-toggle').click();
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
        const { text, previous, channel, view, screen, outcome } = r.request().postDataJSON();
        assert.equal(channel, 'text');
        assert.ok(view.controls.length);
        const propose = (tool, extra = {}) =>
          r.fulfill({ json: {tool, pick:false, search:'', ai:'assisted', ...extra} });
        if (outcome) {
          const answer = outcome.feedback || (outcome.tool === 'ask'
            ? 'Lookup result ' + outcome.decision
            : 'Result in ' + screen);
          return propose('reply', {answer, turn:{answer, question:text, audible:true}});
        }
        plans.push({ text, previous });
        if (text === question) {
          const prompt = 'Which person did you have in mind?';
          return propose('documents', {pick:true, prompt, turn:{question:text,answer:prompt,audible:true}});
        }
        if (text === 'the second one') return propose('documents', {person:view.choices[1]});
        if (text.includes('Zoya')) return propose('documents', {person:'demo/012'});
        if (text.includes('office visit')) return propose('documents', {search:'office visit'});
        if (text.startsWith('Delete')) return propose('reply', {answer:'I haven’t changed any records.'});
        if (text.startsWith('Add a note')) return propose('note', {value:'Packed a blue bag.'});
        if (text === 'What can you do?') {
          return r.fulfill({ json: {tool:'reply', pick:false, ai:'assisted', answer:'I can explain things and help you work with your notes.'} });
        }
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
    await response.filter({ hasText: 'Which person did you have in mind?' }).waitFor();
    await shot('choose');
    assert.equal(await p.locator('.ask-people .row').count(), 3);
    assert.equal(plans[0].text, question);
    for (const forbidden of ['/api/ask', '/api/select', '/api/form-list'])
      assert.ok(!calls.includes(forbidden), forbidden);
    await p.locator('.ask-people .row').filter({ hasText: 'Odel' }).click();
    await p.locator('.pdf-row').first().waitFor();
    assert.match(await p.locator('.identity').innerText(), /Odel/);
    assert.doesNotMatch(await p.locator('#app').innerText(), /Zoya|Temi|pull up/);
    await shot('documents');
    await home(p);
    await command(question);
    await p.locator('.fc-turn .ask-people').waitFor();
    const second = await button('assistant-person-1').innerText();
    await command('the second one');
    await p.locator('.pdf-row').first().waitFor();
    assert.ok((await p.locator('.identity').innerText()).includes(second.trim().split(' ')[0]));
    await home(p);
    await enterAsk();
    await ask('Show me the documents for Zoya');
    await p.locator('.pdf-row').first().waitFor();
    assert.match(await p.locator('.identity').innerText(), /Zoya/);
    await home(p);
    await enterAsk();
    await ask('Show me office visit forms');
    await p.locator('.pdf-row').first().waitFor();
    assert.equal(await p.inputValue('#pdf-query'), 'office visit');
    await home(p);
    await enterAsk();
    await ask('Have a peek in my diary');
    await p.getByRole('heading', { name: /Calendar/ }).waitFor();
    await p.locator('#app > .fc .talk-reply').filter({hasText:/calendar/i}).waitFor();
    assert.equal(plans.length, 6);
    await home(p);
    await enterAsk();
    await ask('What got lost?');
    await response.filter({ hasText: 'conversation service' }).waitFor();
    assert.equal(calls.includes('/api/ask'), false);
    await ask('malformed request');
    await response.filter({ hasText: 'unavailable' }).waitFor();
    await ask('What happened yesterday?');
    await p.fill('#ask-day', '2026-03-01');
    await click('assistant-day');
    await p.locator('#ask-user').filter({hasText:'2026-03-01'}).waitFor();
    await response.filter({ hasText: 'Lookup result abstain' }).waitFor();
    assert.equal(await p.inputValue('#ask-text'), '');
    assert.match(await p.locator('#ask-user').innerText(), /2026-03-01/);
    await ask('What can you do?');
    await response.filter({hasText:'I can explain things'}).waitFor();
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
