// One microphone activation, a disposable signed-in workspace and synthetic turns.
// The mail provider and every external request are blocked.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const p = await browser.newPage({
    viewport: { width: 320, height: 568 },
    reducedMotion: 'reduce',
  });
  const errors = [],
    selects = [],
    saves = [];
  const sender = { name: 'Morgan', address: 'morgan@example.org' };
  let sends = 0;
  p.setDefaultTimeout(5500);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', async (route) => {
    const target = new URL(route.request().url());
    if (
      target.origin !== url.origin ||
      /^\/(gmail\/|api\/(voice|navigate|speech|cue))/.test(target.pathname)
    ) {
      errors.push('provider request');
      return route.abort();
    }
    const path = target.pathname;
    if (path === '/api/start' || path === '/api/select') {
      const response = await route.fetch({ timeout: 60000 }),
        data = await response.json();
      if (path === '/api/select') selects.push(data.child);
      if (data.features) Object.assign(data.features, { localSpeech: false, localCues: false });
      return route.fulfill({ response, json: { ...data, sender } });
    }
    if (path === '/api/mail-review') {
      const { address, subject, body } = route.request().postDataJSON();
      return route.fulfill({
        json: {
          child: 'home/01',
          draft_id: 'test-email',
          payload: { address, subject, body, sender },
        },
      });
    }
    if (path === '/api/mail-send') {
      sends++;
      assert.equal(route.request().postDataJSON().draft_id, 'test-email');
      return route.fulfill({ json: { status: 'sent' } });
    }
    if (['/api/appointment-save', '/api/commit', '/api/form-save'].includes(path))
      saves.push(route.request().postDataJSON().draft_id);
    return route.continue();
  });
  await p.addInitScript(() => {
    window.SpeechRecognition = class {
      processLocally = false;
      static available() {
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
  let turn;
  const say = async (words, selector) => {
    turn = words;
    await p.waitForFunction(() => window.mic && !mic.stopped);
    await p.evaluate((text) => {
      mic.onspeechstart();
      mic.onresult({ results: [{ isFinal: true, 0: { transcript: text } }] });
    }, words);
    if (selector) await p.locator(selector).first().waitFor();
    if (words !== 'Sign out') {
      await p.waitForFunction(
        () => window.mic && !mic.stopped && document.querySelector('.fc-live'),
      );
      assert(await p.locator('.fc-live').isVisible());
    }
  };
  // The next recognizer starts before the previous turn's access checks can
  // finish. Wait for the visible edit so the next utterance doesn't cancel it.
  const dictateField = async (words, selector, value) => {
    await say(words, selector);
    await p.waitForFunction(
      ([target, expected]) => document.querySelector(target)?.value === expected,
      [selector, value],
    );
  };
  try {
    await p.goto(url.href);
    await p.click('[data-do=login]');
    await p.fill('[name=username]', 'admin');
    await p.fill('[name=password]', require('node:fs').readFileSync(0, 'utf8'));
    await p.click('#login [type=submit]');
    await p.locator('.fc-start').click({ timeout: 60000 });
    await say('Open my profile', '[data-do=voice-captions]');
    await say('Turn captions off', '[aria-checked=false]');
    await say('Open accessibility', '[data-do=support-text]');
    await say('Larger text on', 'html.large');
    await say('Larger text off');
    await say('Go home', '.home');
    await say('Open care recipients', '.care-person');
    await say('Choose Odel', '.care-person[aria-expanded=true]');
    assert.deepEqual(selects, ['demo/043']);
    await say('Open documents', '.pdf-row');
    await say('Edit the first document', '#pdf-field');
    await say('Change the bus date to October sixteenth', '.ink-review.ink-ready');
    assert.equal(await p.locator('.fc-caption').textContent(), '');
    // A final result belonging to the previous recognizer cannot save this review.
    await p.evaluate(() => {
      window.abandoned = mic;
    });
    await say('Actually change the date to October eighteenth');
    await p.locator('.ink-ready .ink-after').filter({ hasText: 'October 18' }).waitFor();
    await p.evaluate(() =>
      abandoned.onresult({ results: [{ isFinal: true, 0: { transcript: 'yes' } }] }),
    );
    await say('Can you approve?');
    await say('Yet.');
    assert.deepEqual(saves, []);
    await say('No', '#pdf-field');
    await say('Go back', '[data-do=pdf-leave]');
    await say('Discard edits', '.pdf-row');
    assert.deepEqual(saves, []);
    await say('Go home', '.home');
    await say('Tell me about Odel', '.ask-people');
    await say('Yo, choose that person', '.ask-talk .fc-live');
    assert.match(await p.locator('.identity').innerText(), /Odel/);
    await say('Go home', '.home');
    await say('Add appointment for Odel', '#event-recipient');
    assert.equal(await p.inputValue('#event-recipient'), 'demo/043');
    await dictateField('Title Dental visit', '#event-title', 'Dental visit');
    await dictateField('Date 2027-04-09', '#event-date', '2027-04-09');
    await dictateField('Time 3 pm', '#event-time', '15:00');
    await dictateField('Set reminder to 1 hour before', '#event-reminder', '60');
    await say('Review appointment', '[data-do=calendar-confirm]');
    assert.match(await p.locator('.card').innerText(), /Odel/);
    await say('Yeah', '[data-do=calendar-edit-0]');
    assert.equal(saves.length, 1);
    await say('Open notes', '[data-do=type]');
    await say('Add a note, Packed the green bag.', '#draft');
    await dictateField('Set handoff to next shift', '#entry-pin', 'handoff');
    await say('Review note', '[data-do=confirm]');
    await say('Approve', '[data-do=edit-note]');
    assert.equal(saves.length, 2);
    await say('Open notes', '[data-do=note-0]');
    await say('Choose the first one', '[data-do=edit-note]');
    await say('Go home', '.home');
    await say('Write email', '[name=address]');
    await dictateField('To office@example.org', '[name=address]', 'office@example.org');
    await dictateField('Subject Visit', '[name=subject]', 'Visit');
    await dictateField('Message Please confirm the time.', '[name=body]', 'Please confirm the time.');
    await say('Review email', '[data-do=mail-send]');
    await say('Yeah');
    assert.equal(sends, 0);
    await say('Send this email', '[data-do=mail-inbox]');
    assert.equal(sends, 1);
    await say('Sign out', '[data-do=login]');
    assert.deepEqual(errors, []);
    console.log(
      'Hands-free profile, documents, corrections, calendar, notes and simulated mail passed.',
    );
  } catch (e) {
    console.error(
      turn,
      await p.evaluate(() => [
        page,
        document.querySelector('.fc-hint')?.textContent,
        document.querySelector('#connection-message')?.textContent,
      ]),
      errors,
    );
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
