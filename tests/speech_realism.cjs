// Run with tests/local_browser.py speech_realism on the prepared Windows machine.
// Add --live to pay for Sol routing and Sol/Astra Healthcare evidence ranking.
// Only the input MediaStream is synthetic. Exercise the AudioWorklet, local
// Whisper, authenticated turns, rendered reply and interruption in Chrome.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { chromium } = require('../ledger/node_modules/playwright');

const url = new URL(process.argv[2]);
const live = process.argv.includes('--live');
assert.equal(url.hostname, '127.0.0.1');
const synthesize = input => execFileSync('powershell.exe', ['-NoProfile', '-File', 'resources/windows.ps1'], {
  input, maxBuffer: 2 * 1024 * 1024,
}).toString('base64');
const turns = [
  'Pull up, like, any documents that there is for any of the child, uh, any of the care recipient I have?',
  'The second one please.',
  'Go home.',
  'What happened yesterday?',
  'March the fourth, twenty twenty six.',
  'What helped at the fire drill?',
  "What's the deal with the sesame allergy?",
  'All right. Anything new?',
  'The fire drill.',
  'Open my calendar.',
  ...live ? [] : ['Go home.', 'Edit a document.', 'The first one.', 'Yeah, actually change the date.',
    'October sixteenth.', 'Yeah.', 'Approve this change.'],
].map(synthesize);

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-fake-device-for-media-stream', '--mute-audio'],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [],
      cues = [],
      latencies = [];
    let requests = 0,
      answer,
      checkedDate = false;
    p.setDefaultTimeout(live ? 35000 : 15000);
    p.on('pageerror', (e) => errors.push(e.name));
    p.on('popup', () => errors.push('unexpected new window'));
    await p.route('**/*', async (route) => {
      const req = route.request();
      const dest = new URL(req.url());
      if (
        dest.origin !== url.origin ||
        (req.method() !== 'GET' &&
          !/^\/api\/(start|check|controls|speech|ask|cue|select|form-list)$/.test(dest.pathname) &&
          !(!live && /^\/api\/form-(?:open|review|save)$/.test(dest.pathname)) &&
          !(live && dest.pathname === '/api/understand'))
      ) {
        errors.push('unexpected network request');
        return route.abort();
      }
      if (dest.pathname === '/api/speech') requests++;
      if (dest.pathname === '/api/cue') cues.push(req.postDataJSON().key);
      if (dest.pathname === '/api/ask' || dest.pathname === '/api/understand') {
        const response = await route.fetch({ timeout: 30000 });
        const data = await response.json();
        if (!response.ok() || data.ai === 'unavailable') errors.push('AI request failed');
        if (dest.pathname === '/api/ask') {
          answer = data;
          if (req.postDataJSON().question.includes('2026-03-04')) checkedDate = true;
        }
        console.log('Turn', requests, dest.pathname, data.tool || data.decision, data.ai);
        return route.fulfill({ response });
      }
      return route.continue();
    });
    await p.addInitScript(() => {
      // Feed real generated waveform data without microphone or speaker access.
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext({ sampleRate: 16000 });
        await audio.resume();
        const sink = audio.createMediaStreamDestination();
        window.say = async (encoded) => {
          const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
          const source = audio.createBufferSource();
          source.buffer = await audio.decodeAudioData(bytes.buffer);
          source.connect(sink);
          await new Promise((resolve) => {
            source.onended = resolve;
            source.start(audio.currentTime + 0.15);
          });
          source.disconnect();
        };
        window.isReleased = () => sink.stream.getTracks().every((t) => t.readyState === 'ended');
        return sink.stream;
      };
      window.playback = [];
      const play = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        const index = window.playback.push('starting') - 1;
        this.addEventListener('playing', () => (window.playback[index] = 'playing'));
        this.addEventListener('ended', () => (window.playback[index] = 'ended'));
        this.addEventListener('pause', () => {
          if (window.playback[index] === 'playing') window.playback[index] = 'paused';
        });
        return play.call(this);
      };
    });
    await p.goto(url.href);
    await p.click('[data-do=login]');
    await p.fill('[name=username]', 'admin');
    await p.fill('[name=password]', readFileSync(0, 'utf8'));
    await p.click('#login [type=submit]');
    await p.locator('.fc-start').click({ timeout: 60000 });
    const listen = () => p.locator('.fc[data-phase=listening] .fc-live').waitFor();
    const say = async (index, check) => {
      await listen();
      answer = undefined;
      const final = p.waitForResponse((r) => new URL(r.url()).pathname === '/api/speech');
      await p.evaluate((clip) => window.say(clip), turns[index]);
      const end = Date.now();
      const result = await final;
      const transcript = (await result.json()).text;
      assert.ok(result.ok() && transcript, 'Expected a decoded turn');
      try { await check(transcript); } catch (error) {
        console.log('Synthetic turn',index,transcript,await p.locator('.fc').allInnerTexts(), errors);
        throw error;
      }
      latencies.push(Date.now() - end);
      assert.equal(requests, index + 1, 'A natural pause split the turn');
      assert.equal(await p.locator('#ask-text, #draft').count(), 0, 'Unexpected editor');
      await p.locator('.fc-live').waitFor();
      await p.waitForFunction((i) => window.playback[i] === 'ended', index);
    };
    const choices = p.locator('.fc-turn [data-do^=talk-person-]');
    await say(0, () =>
      p
        .locator('.fc-turn')
        .filter({ hasText: /Whose documents/i })
        .waitFor(),
    );
    assert.equal(await choices.count(), 3);
    const second = await choices.nth(1).innerText();
    await say(1, () => p.locator('#pdf-results .pdf-row').first().waitFor());
    assert.equal(await p.locator('.identity').innerText(), second);
    assert.equal(answer, undefined);
    await say(2, () => p.locator('.home .fc-live').waitFor());
    assert.equal(await p.locator('.identity, #pdf-results').count(), 0);
    assert.equal(cues.at(-1), 'today');
    await say(3, () =>
      p
        .locator('.fc-turn')
        .filter({ hasText: /which date/i })
        .waitFor(),
    );
    await say(4, () =>
      p
        .locator('.fc-turn')
        .filter({ hasText: /find a match/i })
        .waitFor(),
    );
    assert.ok(checkedDate, 'Did not resolve the follow-up to the exact event day');
    assert.equal(answer.decision, 'abstain');
    assert.equal(answer.sources.length, 0);

    const evidence = async (index, decision, expected) => {
      const quotes = p.locator('.fc-turn article blockquote');
      await say(index, () => quotes.nth(expected.length - 1).waitFor());
      assert.equal(answer.ai, live ? 'assisted' : 'off');
      assert.equal(answer.decision, decision);
      assert.deepEqual((await quotes.allTextContents()).sort(), expected.sort());
      assert.deepEqual(Object.values(answer.evidence).sort(), expected);
      assert.equal(answer.sources.length, expected.length);
      for (const note of answer.sources) {
        assert.equal(note.child, 'home/01');
        assert.equal(note.text, answer.evidence[note.id]);
        assert.ok(
          (await p.locator('.fc-turn details').allTextContents()).some((s) => s.includes(note.id)),
        );
      }
    };
    await evidence(5, 'answer', ['During the fire drill, a folded blue map helped me settle.']);
    await evidence(6, 'conflict', [
      'Parent reports a sesame allergy. Verification pending.',
      'Intake form states no sesame allergy. Verification pending.',
    ]);
    assert.match(await p.locator('.fc-turn .talk-reply').innerText(), /conflict.*clinician/i);
    assert.equal(answer.readable, false);
    await p.locator('.fc-turn [data-do=chat-reset]').click();
    await p.locator('.fc-start').click();
    await say(7, () =>
      p
        .locator('.fc-turn')
        .filter({ hasText: /what would you like an update on/i })
        .waitFor(),
    );
    assert.equal(answer, undefined);
    assert.equal(cues.at(-1), 'updates');
    await p.locator('.fc-live').click();
    assert.ok(await p.evaluate(() => window.isReleased()));
    await p.locator('.fc-start').click();
    await evidence(8, 'answer', ['During the fire drill, a folded blue map helped me settle.']);
    await say(9, () => p.locator('[data-do=calendar-new]').waitFor());
    assert.equal(cues.at(-1), 'calendar');
    if (!live) {
      await say(10, () => p.locator('.home .fc-live').waitFor());
      await say(11, () => choices.first().waitFor());
      const position = (await choices.allInnerTexts()).findIndex(name => /Odel/.test(name));
      assert(position >= 0 && position < 3);
      turns[12] = synthesize('Choose the ' + ['first','second','third'][position] + ' person.');
      await say(12, () => p.locator('#pdf-field').waitFor());
      assert.match(await p.locator('.identity').innerText(), /Odel/);
      await say(13, () => p.locator('#pdf-text').waitFor());
      await say(14, () => p.locator('.ink-review.ink-ready .ink-after').filter({hasText:'October 16'}).waitFor());
      await p.locator('[data-do=pdf-save]').waitFor();
      const saved = () => p.locator('.ink-saved.ink-ready').waitFor();
      let retry;
      await say(15, async transcript => {
        // The short synthetic "yeah" can decode as "yet". Never accept a near match.
        retry = !/^(?:yes|yeah|yep)[.!]*$/i.test(transcript.trim());
        if (retry) {
          await listen();
          await p.locator('.ink-review.ink-ready').waitFor();
          assert.equal(await p.locator('.ink-saved').count(), 0);
          console.log('Unclear synthetic reply left the draft pending.');
        } else await saved();
      });
      if (retry) await say(16, saved);
      assert.match(await p.locator('.pdf-success').innerText(), /Revision 2 saved/);
    }
    await p.locator('.fc-live').click();
    assert.ok(await p.evaluate(() => window.isReleased()));
    assert.deepEqual(errors, []);
    console.log('Local Whisper turns passed. Approximate end-of-clip to UI in ms', latencies);
    console.log('Cue IDs', cues, 'player events', await p.evaluate(() => window.playback));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
