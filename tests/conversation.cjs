// Final speech events in a real browser. The server uses temporary fictional
// records. Only --live exercises paid routing and evidence ranking.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const url = new URL(process.argv[2]);
const live = process.argv.includes('--live');
assert.equal(url.hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const errors = [],
    calls = [];
  let turn = '';
  p.setDefaultTimeout(live ? 31000 : 7000);
  p.on('pageerror', (e) => errors.push(e.name));
  p.on('popup', () => errors.push('popup'));
  const shot = (name) =>
    process.env.FLORENCE_ASSISTANT_PROOFS
      ? p.screenshot({ path: path.join(process.env.FLORENCE_ASSISTANT_PROOFS, name + '.png') })
      : null;
  try {
    await p.route('**/*', async (route) => {
      const request = route.request(),
        target = new URL(request.url());
      if (
        target.origin !== url.origin ||
        (request.method() !== 'GET' &&
          !/^\/api\/(start|check|controls|ask|understand|select)$/.test(target.pathname))
      ) {
        errors.push('unexpected request');
        return route.abort();
      }
      if (target.pathname === '/api/start') {
        const response = await route.fetch(),
          data = await response.json();
        if (data.features) {
          assert.equal(data.features.ai, live);
          Object.assign(data.features, { localSpeech: false, localCues: false });
        }
        return route.fulfill({ response, json: data });
      }
      if (['/api/ask', '/api/understand'].includes(target.pathname)) {
        if (turn === 'semantic reference' && target.pathname === '/api/understand') {
          const topics = request.postDataJSON().topics;
          assert.equal(topics.length, 2);
          assert.match(topics[0], /library/);
          assert.match(topics[1], /fire drill/);
          assert.doesNotMatch(topics.join(' '), /blue map|n01|February 28/);
        }
        const response = await route.fetch(),
          data = await response.json();
        calls.push([turn, target.pathname, data.ai, data.tool || data.decision]);
        if (!response.ok() || (live && data.ai === 'unavailable'))
          errors.push('provider unavailable');
        return route.fulfill({ response, json: data });
      }
      return route.continue();
    });
    await p.addInitScript(() => {
      window.SpeechRecognition = class {
        processLocally = false;
        static async available() {
          return 'available';
        }
        start() {
          window.mic = this;
          this.onstart();
        }
        abort() {
          this.stopped = true;
        }
      };
    });
    await p.goto(url.href);
    const start = () => p.getByRole('button', { name: 'Talk to Florence' }).click();
    const stop = () => p.getByRole('button', { name: 'Stop listening' }).click();
    let reply = p.locator('.fc-turn');
    const say = async (name, text, pattern, where = '.home') => {
      turn = name;
      await p.waitForFunction(() => window.mic && !mic.stopped);
      const started = Date.now();
      await p.evaluate((value) => {
        mic.onspeechstart();
        mic.onresult({ results: [{ isFinal: true, 0: { transcript: value } }] });
      }, text);
      await reply.filter({ hasText: pattern }).waitFor();
      assert.equal(await p.locator(where + ' .fc-live').count(), 1);
      assert.equal(await p.locator('#draft,dialog[open]').count(), 0);
      if (where === '.home') assert.equal(await p.locator('#ask-text').count(), 0);
      console.log(name, 'PASS', Date.now() - started, 'ms');
    };
    await start();
    await say('greeting', 'Hey Florence!', /listening/i);
    await say('fragment', 'Uh, could you do that thing?', /say that again/i);
    await say(
      'files',
      'Pull up, like, any documents that there is for any of the child, uh, any of the care recipient I have?',
      /Whose documents/,
    );
    await shot('talk-files');
    assert.equal(calls.length, 0);
    await say('ambiguous person', 'Yo, choose that person', /whose documents|which person/i);
    assert.equal(calls.length, 0);
    await reply.locator('[data-do=chat-reset]').click();
    await start();
    await say(
      'record',
      'Ask Florence about what helped him calm down during the fire drill?',
      /folded blue map/i,
    );
    await shot('talk-answer');
    await say('source', 'Who wrote that?', /Revision · n01/);
    assert.equal(await reply.locator('details[open]').count(), 1);
    if (!live) {
      await say('repeat', 'Could you say that again?', /folded blue map/i);
      assert.equal(await reply.locator('details[open]').count(), 0);
    }
    await say('conflict', 'What’s the deal with the sesame allergy?', /conflict/i);
    assert.equal(await reply.locator('article').count(), 2);
    await say(
      'clarification',
      'Did anyone notice him coughing at morning circle yesterday?',
      /Which date/,
    );
    await say('date', 'March the sixth, 2026', /No cough/i);
    await say(
      'no evidence',
      'What about that evening on March 6, was he coughing then?',
      /couldn’t find/i,
    );
    assert.equal(await reply.locator('article').count(), 0);
    await stop();
    assert.equal(await reply.innerText(), '');
    await p.locator('.fc-toggle').click();
    await p.click('[data-do=ask-record]');
    reply = p.locator('#ask-current');
    await reply.filter({ hasText: /couldn’t find/ }).waitFor();
    await p.click('[data-do=chat-reset]');
    await shot('talk-start');
    const type = async (name, text, pattern) => {
      turn = name;
      await p.fill('#ask-text', text);
      await p.press('#ask-text', 'Enter');
      await p.locator('#ask-user').filter({ hasText: text }).waitFor();
      await p.locator('#ask-current').filter({ hasText: pattern }).waitFor();
      assert.equal(await p.inputValue('#ask-text'), '');
      console.log(name, 'PASS');
    };
    const before = calls.length;
    await type('open update', 'All right. Anything new?', /what would you like an update on/i);
    assert.equal(calls.length, before, 'A vague opener should not search the record');
    await shot('thread-opener');
    await start();
    await p.waitForFunction(() => window.mic && !mic.stopped);
    const composer = () => p.locator('.chat-composer').boundingBox();
    const listening = await composer();
    await p.evaluate(() => mic.onresult({
      results: [{ isFinal: false, 0: { transcript: 'I wanted to ask you about '.repeat(15) } }],
    }));
    assert.deepEqual(await composer(), listening);
    await say('spoken subject', 'The fire drill.', /folded blue map/i, '.ask-talk');
    assert.deepEqual(await composer(), listening);
    assert.equal(await p.locator('.fc-caption').textContent(), '');
    assert.match(await p.locator('#ask-user').innerText(), /The fire drill/);
    await stop();
    await p.locator('#ask-history').filter({ hasText: 'Anything new?' }).waitFor();
    await shot('thread-topic');
    await type('typed source', 'Who wrote that?', /Revision · n01/);
    assert.equal(await reply.locator('details[open]').count(), 1);
    await type('stay on topic', 'Any updates?', /do you mean the fire drill/i);
    await start();
    await say('keep context', 'The same one.', /folded blue map/i, '.ask-talk');
    await stop();
    assert.equal(await p.locator('.talk-past').count(), 4);
    await shot('thread-resume');
    if (live) {
      await type('new subject', 'When was the library visit?', /February 28/i);
      const priorCalls = calls.length;
      await type(
        'semantic reference',
        'Could we go back to what we were talking about earlier about the evacuation?',
        /check this question again.*fire drill/i,
      );
      assert.equal(
        calls.length,
        priorCalls + 1,
        'Revisiting requires a separate affirmative turn.',
      );
      await type('confirmed reference', 'Yes please.', /folded blue map/i);
    }
    await p.click('[data-do=chat-reset]');
    assert.doesNotMatch(await p.locator('#app').innerText(), /fire drill|blue map/i);
    await type('broad update', 'What did I miss?', /what would you like an update on/i);
    const overview = p.waitForRequest('**/api/ask');
    await type('bare category', 'The care notes.', /conflict/i);
    assert.equal((await overview).postDataJSON().question, 'What needs my attention?');
    assert.ok((await reply.locator('article').count()) > 0);
    await type('another update', 'Anything new?', /same topic/i);
    const lastLookup = calls.length;
    await type('decline', 'No, something else.', /what did you have in mind/i);
    await type('unsure', 'I don’t know.', /quick overview/i);
    assert.equal(calls.length, lastLookup);
    await type('accept overview', 'Sure.', /conflict/i);
    await type('correction', 'No, I meant the fire drill.', /folded blue map/i);
    await p.click('[data-do=chat-reset]');
    await p.fill('#ask-text', 'My unsent question');
    await p.getByText('Search options').click();
    await p.selectOption('#kind', 'routine');
    await p.locator('#cutoff').fill('2026-03-02T12:00');
    await p.getByText('Search options').click();
    assert.equal(await p.inputValue('#ask-text'), 'My unsent question');
    await p.fill('#ask-text', '');
    await start();
    await say('same view', 'Hey Florence, can you hear me?', /listening/i, '.ask-talk');
    await say('history', 'When was the library visit?', /history through/i, '.ask-talk');
    assert.match(await reply.innerText(), /library/i);
    assert.equal(await reply.locator('article').count(), 1);
    await shot('talk-history');
    assert.equal(await p.inputValue('#ask-text'), '');
    await stop();
    if (live) {
      assert.ok(calls.some((c) => c[1] === '/api/understand' && c[2] === 'assisted'));
      assert.ok(calls.some((c) => c[1] === '/api/ask' && c[2] === 'assisted'));
    } else {
      await p.click('header [data-do=back]');
      reply = p.locator('.fc-turn');
      await start();
      const req = p.waitForRequest('**/api/ask');
      await say('scope on Home', 'Who wrote that?', /Revision · n04/);
      const sent = (await req).postDataJSON();
      assert.equal(sent.kind, 'routine');
      assert.match(sent.as_of, /2026-03-02/);
      await stop();
      await p.locator('.fc-toggle').click();
      // Simulate a record changing while the caregiver is on another screen.
      const changed = (route) =>
        route.request().postDataJSON().revisionStamp
          ? route.fulfill({ json: { active: true, unchanged: false } })
          : route.fallback();
      await p.route('**/api/check', changed);
      await p.click('[data-do=ask-record]');
      reply = p.locator('#ask-current');
      await reply.filter({ hasText: 'The record changed' }).waitFor();
      assert.equal(await p.locator('#ask-log article, [data-do=passage-0]').count(), 0);
      assert.doesNotMatch(await p.locator('#ask-log').textContent(), /n04|February 28/);
      await p.unroute('**/api/check', changed);
      // A slow typed answer must not take over the screen after the mic starts.
      let release;
      const held = new Promise((resolve) => {
        release = resolve;
      });
      await p.route(
        '**/api/ask',
        async (route) => {
          const response = await route.fetch();
          await held;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      await p.fill('#ask-text', 'When was the library visit?');
      const started = p.waitForRequest('**/api/ask');
      await p.click('[data-do=ask-send]');
      await started;
      await start();
      release();
      await say('interrupt typed search', 'Hello Florence', /listening/i, '.ask-talk');
      await say('choose another', 'Can I see the notes for my kids?', /who should/i, '.ask-talk');
      const select = p.waitForResponse((r) => new URL(r.url()).pathname === '/api/select');
      const index = (await reply.locator('.ask-people button').allInnerTexts()).findIndex(s => /orchard 02/i.test(s));
      assert(index >= 0);
      await p.waitForFunction(() => window.mic && !mic.stopped);
      await p.evaluate(n => mic.onresult({ results:[{isFinal:true,0:{transcript:'Yo, choose number ' + n}}] }), index + 1);
      assert.equal((await (await select).json()).child, 'orchard/02');
      await p.locator('h1').filter({ hasText: 'Notes' }).waitFor();
      await p.locator('#app > .fc .fc-live').waitFor();
      assert.equal(await p.locator('#ask-text').count(), 0);
      assert.doesNotMatch(await p.locator('#app').innerText(), /orchard 01|blue map/i);
    }
    assert.deepEqual(errors, []);
  } catch (err) {
    console.log(turn, await p.locator('.fc').allInnerTexts(), errors);
    throw err;
  } finally {
    console.log(calls);
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
