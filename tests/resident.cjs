// Only use via local_browser.py resident with fictional data and no provider keys.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 390, height: 844 },
    });
    const p = await context.newPage();
    const errors = [];
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => errors.push(e.message));

    await context.route('**/*', async (route) => {
      const path = new URL(route.request().url());
      if (
        path.origin !== url.origin ||
        path.pathname.startsWith('/gmail/') ||
        path.pathname === '/api/voice'
      ) {
        errors.push('Unexpected provider request');
        return route.abort();
      }
      await route.continue();
    });
    await p.addInitScript(() => {
      window.mics = [];
      window.SpeechRecognition = class {
        static async available() {
          return 'available';
        }
        processLocally = false;
        start() {
          if (!this.processLocally) throw Error();
          mics.push(this);
          this.onstart();
        }
        abort() {
          this.stopped = true;
        }
      };
    });
    const btn = (k) => p.locator('[data-do="' + k + '"]').first();
    const h = p.locator('h1');
    const { home, signOut } = require('./profile-navigation.cjs');
    const start = p.getByRole('button', { name: 'Talk to Florence' });
    const stop = p.getByRole('button', { name: 'Stop listening' });
    const type = async (words) => {
      const input = p.getByLabel('Florence command');
      if (!(await input.isVisible())) await p.locator('.fc-toggle').click();
      await input.fill(words);
      await input.press('Enter');
    };
    const say = async (text, final = true) => {
      await p.waitForFunction(() => window.mics.at(-1) && !mics.at(-1).stopped);
      await p.evaluate(
        ({ text, final }) => {
          const r = mics.at(-1);
          r.onspeechstart();
          r.onresult({ results: [{ isFinal: final, 0: { transcript: text } }] });
        },
        { text, final },
      );
    };
    await p.goto(url.href);
    await start.click();
    await say('Add a note, Packed a blue bag.');
    await p.locator('#draft').waitFor();
    await say('Review my node.');
    await btn('confirm').waitFor();
    assert.equal(await p.evaluate(() => state.approval.text), 'Packed a blue bag.');
    await say('Confirm');
    await p.locator('.fc-hint').filter({hasText: 'Voice cannot approve'}).waitFor();
    await btn('confirm').waitFor();
    await signOut(p);
    await btn('demo-role-0').click();
    await start.click();
    await say('go into email', false);
    assert.equal(await p.locator('.fc-caption.interim').innerText(), 'go into email');
    assert.equal(await p.locator('.fc-status').innerText(), '');
    assert.equal(await p.locator('.talk').count(), 1);
    await say('go into email');
    await h.filter({ hasText: 'Email' }).waitFor();
    await say('send an email to my doctor');
    await p.locator('[name=address]').waitFor();
    await say('message delayed', false);
    await p.locator('[name=body]').fill('Typed draft');
    await p.evaluate(() =>
      mics.at(-1).onresult({ results: [{ isFinal: true, 0: { transcript: 'message delayed' } }] }),
    );
    assert.equal(await p.locator('[name=body]').inputValue(), 'Typed draft');
    assert(await p.evaluate(() => mics.at(-1).stopped));
    await signOut(p);
    // No real provider credentials. Expose the controls and intercept every provider endpoint.
    let withVoice = false;
    await p.route('**/api/start', async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      if (json.features) Object.assign(json.features, { voice: withVoice, ai: true });
      await route.fulfill({ response: res, json });
    });
    await btn('demo-role-0').click();
    await btn('notes').click();
    await btn('ask-record').click();
    assert.equal(await p.locator('[data-option=rank]').count(), 0);
    await p.locator('#ask-text').fill('What helped during the fire drill?');
    let ranked;
    await p.route('**/api/ask', async route => {
      const data = route.request().postDataJSON();
      ranked = data.ai;
      await route.continue({ postData: JSON.stringify({ ...data, ai: false }) });
    });
    await btn('ask-send').click();
    await btn('passage-0').waitFor();
    assert.equal(ranked, true);
    await home(p);
    const navigation = [];
    await p.route('**/api/navigate', async (route) => {
      const body = route.request().postDataJSON();
      navigation.push(body);
      await route.fulfill({
        json: { destination: body.text === 'open anything' ? 'mail-send' : 'mail' },
      });
    });

    await start.click();
    await say('Has anyone written to me?');
    await h.filter({ hasText: 'Email' }).waitFor();
    assert.equal(navigation[0].current, 'today');
    assert.equal(await start.count(), 0);
    await say('open anything');
    await p.locator('.fc-hint').filter({ hasText: 'Which action' }).waitFor();
    await h.filter({ hasText: 'Email' }).waitFor();
    assert.equal(navigation[1].current, 'mail');
    assert.equal(navigation[1].previous, 'today');
    await say('open today');
    await stop.click();
    await signOut(p);
    withVoice = true;
    await btn('demo-role-0').click();
    await btn('account').click();
    await btn('services').click();
    assert.equal(await p.locator('[data-option=route],[data-option=cloud],[data-option=rank]').count(), 0);
    assert.ok(await p.locator('[data-option=reply]').isChecked());
    assert.doesNotMatch(await p.locator('#app').innerText(), /paid|activate/i);
    await btn('voice-dialog').click();
    assert.ok(await p.locator('.v-sample').isEnabled());
    assert.equal(await p.locator('.v-readback').isChecked(), false);
    await p.locator('.v-done').click();
    await btn('back').click();
    await btn('back').click();
    const spoken = [];
    let uploads = 0;
    await p.route('**/api/voice', async (route) => {
      const body = route.request().postDataJSON();
      assert.equal(body.consent, true);
      if (body.action === 'options') return route.fulfill({ json: { enabled: true } });
      if (body.action === 'transcribe') {
        uploads++;
        return route.fulfill({ json: { text: uploads === 1 ? 'go into email' : 'open calendar' } });
      }
      assert.equal(body.action, 'speak');
      spoken.push(body.status);
      await route.fulfill({ json: { audio: 'YWJj' } });
    });
    await p.evaluate(() => {
      window.tracks = window.paused = window.played = 0;
      window.gate = 'denied';
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          if (gate === 'denied') throw new DOMException('fake', 'NotAllowedError');
          if (gate === 'late')
            await new Promise((resolve) => {
              window.grant = resolve;
            });
          const track = {
            stop() {
              tracks++;
            },
          };
          return { getTracks: () => [track] };
        },
      });
      window.AudioContext = class {
        state = 'running';
        resume() {}
        close() {}
        createAnalyser() {
          return { getFloatTimeDomainData: (s) => s.fill(window.loud ? 0.15 : 0) };
        }
        createMediaStreamSource() {
          return { connect() {} };
        }
      };
      window.MediaRecorder = class {
        static isTypeSupported() {
          return true;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.ondataavailable({ data: new Blob([new Uint8Array(256)]) });
          this.onstop();
        }
      };
      window.Audio = class {
        play() {
          played++;
        }
        pause() {
          paused++;
        }
        removeAttribute() {}
        load() {}
      };
    });
    await start.click();
    await p
      .locator('.fc-status')
      .filter({ hasText: /denied/ })
      .waitFor();
    await p.evaluate(() => (window.gate = 'late'));
    await start.click();
    await p.waitForFunction(() => window.grant);
    await stop.click();
    await p.evaluate(() => grant());
    await p.waitForFunction(() => tracks === 1);
    assert.equal(uploads, 0);
    await p.evaluate(() => {
      window.gate = 'ok';
      window.loud = true;
    });
    await start.click();
    await p.locator('.fc[data-phase=speech]').waitFor();
    await p.waitForFunction(() => Number(document.querySelector('.bloom').style.getPropertyValue('--voice-scale')) > 1);
    await p.evaluate(() => (window.loud = false));
    await p.waitForFunction(() => played === 1);
    assert.deepEqual(spoken, ['mail']);
    await p.evaluate(() => (window.loud = true));
    await p.waitForFunction(() => paused === 1);
    await p.evaluate(() => (window.loud = false));
    await h.filter({ hasText: 'Calendar' }).waitFor();
    await stop.click();
    assert.equal(await p.locator('.fc').count(), 0);
    await home(p);
    assert.equal(await p.evaluate(() => tracks), 2);
    assert.equal(uploads, 2);
    // A stale command cannot cross a denied access check, even with a frame already open.
    await p.route('**/api/controls', (route) => route.fulfill({ status: 403, json: {} }));
    await type('go into email');
    await btn('demo-role-0').waitFor();
    assert.equal(await p.locator('.fc,iframe').count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      'Mobile local voice, email edits, OpenAI routing, cloud microphone, interruption and lock passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
