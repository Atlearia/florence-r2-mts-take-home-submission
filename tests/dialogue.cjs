// Synthetic final microphone events and the real server. Only the model is stubbed.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 320, height: 568 } });
    p.setDefaultTimeout(6000);
    const errors = [],
      continuations = [],
      modes = [];
    p.on('pageerror', (e) => errors.push(e.name));
    await p.route('**/*', async (route) => {
      const request = route.request(),
        u = new URL(request.url());
      if (
        u.origin !== url.origin ||
        (request.method() !== 'GET' &&
          !/^\/api\/(start|controls|check|understand|context)$/.test(u.pathname))
      ) {
        errors.push(u.pathname);
        return route.abort();
      }
      if (u.pathname === '/api/start') {
        const response = await route.fetch(),
          json = await response.json();
        if (json.features) Object.assign(json.features, { localSpeech: false, localCues: false });
        return route.fulfill({ response, json });
      }
      if (u.pathname === '/api/understand') {
        // Count turns accepted by the app, including any retry only once.
        const response = await route.fetch();
        if (response.status() === 429 && response.headers()['retry-after'] === '1')
          return route.fulfill({ response });
        assert.equal(response.status(), 200);
        const { channel, screen, outcome, view } = request.postDataJSON();
        if (outcome) {
          continuations.push([channel, screen, outcome.section || outcome.tool]);
          if (outcome.tool === 'calendar')
            assert.ok(view.controls.some(control => control.label === 'Add appointment'));
        } else modes.push(channel);
        return route.fulfill({ response });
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
    await p.click('[data-do=login]');
    await p.fill('[name=username]', 'admin');
    await p.fill('[name=password]', require('node:fs').readFileSync(0, 'utf8'));
    await p.click('#login [type=submit]');
    await p.locator('.fc-start').click({ timeout: 60000 });
    const say = async (words, answer, screen = '.home') => {
      await p.waitForFunction(() => window.mic && !mic.stopped);
      await p.evaluate((transcript) => {
        mic.onspeechstart();
        mic.onresult({ results: [{ isFinal: true, 0: { transcript } }] });
      }, words);
      await p.locator('.fc-turn > .talk-reply').filter({ hasText: answer }).waitFor();
      assert.doesNotMatch(await p.locator('.fc-turn > .talk-reply').innerText(), /Let me check/);
      assert.equal(await p.locator('.fc-turn .ask-tools, .fc-turn article, #draft').count(), 0);
      assert.equal(await p.locator(screen + ' .fc-live').count(), 1);
    };
    await say('Is there a way for you to, like, even think?', 'reason through');
    await say('No. Okay, like, can you answer, like, 2 plus 2?', 'Four.');
    await say('Like, answer me, like, what is two plus two?', 'Two plus two');
    await say('Can you answer me what is two plus two?', 'comes to four');
    await say('Turn that into a bedtime story.', 'tiny stars');
    await say('Who are my care recipients?', 'Odel Fennick');
    assert.match(await p.locator('.fc-turn').innerText(), /Here is your care team/);
    await say('What context do you know?', '50 saved PDFs');
    assert.match(await p.locator('.fc-turn').innerText(), /Here is what I can use/);
    await p.locator('.fc-live').click();
    await p.locator('.fc-toggle').click();
    await p.click('[data-do=ask-record]');
    const type = async (words, answer) => {
      await p.fill('#ask-text', words);
      await p.press('#ask-text', 'Enter');
      await p.locator('#ask-response').filter({ hasText: answer }).waitFor();
    };
    await type('Can you help me plan around that?', 'choosing one care recipient');
    await type('What do you have access to?', 'Morgan');
    assert.match(await p.locator('#ask-response').innerText(), /Here is what I can use/);
    await p.click('[data-do=chat-reset]');
    await type('Tell me something different.', 'new idea');
    await require('./profile-navigation.cjs').home(p);
    await p.locator('.fc-start').click();
    await say('Could we check my calendar?', 'You can add an appointment here.', '#app');
    await p.locator('[data-do=calendar-new]').waitFor();
    assert.deepEqual(modes, [...Array(7).fill('speech'), 'text', 'text', 'text', 'speech']);
    assert.deepEqual(continuations, [
      ['speech', 'today', 'people'],
      ['speech', 'today', 'overview'],
      ['text', 'ask-record', 'overview'],
      ['speech', 'calendar', 'calendar'],
    ]);
    assert.deepEqual(errors, []);
    console.log(
      'Synthetic dialogue passed across speech, typing, reset, context listings and calendar navigation.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
