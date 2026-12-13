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
    // After a detour a bare agreement must not accidentally commit the note.
    for (const words of ['Do not approve', 'Yeah']) {
      await Promise.all([p.waitForResponse('**/api/check'), say(words)]);
      await p.locator('.fc[data-phase=listening]').waitFor();
      await btn('confirm').waitFor();
    }
    await say('Approve this change');
    await btn('edit-note').waitFor();
    assert.match(await p.locator('#app').innerText(), /Packed a blue bag/);
    await signOut(p);
    await btn('demo-role-0').click();
    await start.click();
    await say('go into email', false);
    assert.equal(await p.locator('.fc-caption.interim').innerText(), 'go into email');
    assert.equal(await p.locator('.fc-status').innerText(), '');
    assert.equal(await p.locator('.talk').count(), 1);
    await say('go into email');
    await btn('mail-write').waitFor();
    await p.locator('#app > .fc .fc-live').waitFor();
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
    await p.locator('.fc-toggle').click();
    await btn('ask-record').click();
    assert.equal(await p.locator('[data-option=rank]').count(), 0);
    await p.locator('#ask-text').fill('What helped during the fire drill?');
    let ranked;
    await p.route('**/api/ask', async route => {
      const data = route.request().postDataJSON();
      ranked = data.ai;
      await route.continue({ postData: JSON.stringify({ ...data, ai: false }) });
    });
    // Every new message, including a follow-up and a familiar command, goes
    // through the conversational planner. Return synthetic tool decisions here.
    const planned = [];
    const completed = [];
    const feedback = {
      ask: 'I found a passage about the drill.',
      mail: 'Email is open. You can write a message here.',
      today: 'You are back on Home.',
      calendar: 'Your calendar is open.',
    };
    const offer = {
      question: 'Has anyone written to me?',
      answer: 'Would you like me to open Email?',
      proof: 'synthetic',
    };
    const replies = new Map([
      ['What helped during the fire drill?', {tool:'ask'}],
      [offer.question, {tool:'reply', answer:offer.answer, turn:offer}],
      ['Yes, please.', {tool:'mail'}],
      ['go home', {tool:'today'}],
      ['open anything', {tool:'reply', answer:'Which part of your workspace would you like to see?'}],
      ['open today', {tool:'today'}],
      ['go into email', {tool:'mail'}],
      ['open calendar', {tool:'calendar'}],
    ]);
    await p.route('**/api/understand', async route => {
      const data = route.request().postDataJSON();
      assert.equal(data.channel, data.text === 'What helped during the fire drill?' ? 'text' : 'speech');
      assert.ok(Array.isArray(data.view.controls));
      assert.ok(replies.has(data.text), data.text);
      if (data.outcome) {
        assert.equal(data.text, planned.at(-1));
        const {tool, status} = data.outcome;
        assert.equal(tool, replies.get(data.text).tool);
        if (tool === 'ask') {
          assert.equal(status, 'displayed');
          assert.ok(data.outcome.sources > 0);
        } else {
          assert.equal(status, 'returned');
          assert.equal(data.screen, tool);
        }
        const answer = feedback[tool];
        const turn = {question:data.text, answer, audible:true, proof:'synthetic-' + completed.length};
        completed.push(turn);
        return route.fulfill({json:{tool:'reply', answer, turn, pick:false, search:'', ai:'assisted'}});
      }
      if (data.text === 'Yes, please.') assert.deepEqual(data.recent.at(-1), offer);
      if (data.text === 'go home')
        assert.ok(data.view.controls.some(control => control.label === 'Write an email'));
      if (data.text === 'go into email') assert.deepEqual(data.recent, []);
      planned.push(data.text);
      await route.fulfill({json:{...replies.get(data.text),pick:false,search:'',ai:'assisted'}});
    });
    await btn('ask-send').click();
    await btn('passage-0').waitFor();
    assert.match(await p.locator('#ask-response').innerText(), /passage about the drill/);
    assert.equal(ranked, true);
    await home(p);
    await start.click();
    await say(offer.question);
    await p.locator('.home .fc-turn').filter({hasText:'open Email'}).waitFor();
    assert.equal(planned.at(-1), offer.question);
    await say('Yes, please.');
    await btn('mail-write').waitFor();
    const reply = text => p.locator('.fc-turn > .talk-reply').filter({hasText:text}).waitFor();
    await reply(feedback.mail);
    await say('go home');
    await p.locator('.home .fc-live').waitFor();
    await reply(feedback.today);
    await say('open anything');
    await p.locator('.fc-turn').filter({ hasText: 'Which part of your workspace' }).waitFor();
    await p.locator('.home .fc-live').waitFor();
    await say('open today');
    await reply(feedback.today);
    await p.locator('.fc[data-phase=listening]').waitFor();
    assert.deepEqual(planned, [...replies.keys()].slice(0,6));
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
        if (uploads === 2) return route.fulfill({status:422, json:{}});
        return route.fulfill({ json: { text: uploads === 1 ? 'go into email' : 'open calendar' } });
      }
      if (body.action === 'reply') {
        assert.deepEqual(body.turn, completed.at(-1));
        spoken.push(body.turn.answer);
      } else {
        assert.equal(body.action, 'speak');
        spoken.push(body.status);
      }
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
    assert.deepEqual(spoken, [feedback.mail]);
    await p.evaluate(() => (window.loud = true));
    await p.waitForFunction(() => paused === 1);
    await p.evaluate(() => (window.loud = false));
    await p.waitForFunction(() => played === 2);
    assert.deepEqual(spoken, [feedback.mail, 'again']);
    await p.locator('.fc-hint').filter({hasText:'say that again'}).waitFor();
    await p.evaluate(() => (window.loud = true));
    await p.waitForFunction(() => paused === 2);
    await p.evaluate(() => (window.loud = false));
    await btn('calendar-new').waitFor();
    await p.waitForFunction(() => played === 3);
    assert.deepEqual(spoken, [feedback.mail, 'again', feedback.calendar]);
    await stop.click();
    assert.equal(await p.evaluate(() => paused), 3);
    await home(p);
    assert.equal(await p.evaluate(() => tracks), 2);
    assert.equal(uploads, 3);
    assert.deepEqual(planned, [...replies.keys()]);
    assert.deepEqual(completed.map(turn => turn.question),
      [...replies].filter(([,step]) => step.tool !== 'reply').map(([question]) => question));
    // A stale command cannot cross a denied access check, even with a frame already open.
    await p.route('**/api/check', (route) => route.fulfill({ status: 403, json: {} }));
    await type('go into email');
    await btn('demo-role-0').waitFor();
    assert.deepEqual(planned, [...replies.keys()]);
    assert.equal(await p.locator('.fc,iframe').count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      'Simulated voice, email edits, synthetic model routing, interruption and lock passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
