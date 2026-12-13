// Run with tests/local_browser.py control_access. Fictional data, no outside network.
const { chromium } = require('../ledger/node_modules/playwright');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const url = new URL(process.argv[2]);
assert.equal(url.hostname, '127.0.0.1');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const exercised = [];
  const filled = [];
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    p.setDefaultTimeout(12000);
    const errors = [];
    // Exercise a rejection by the local meter before any provider dispatch.
    let rejectFirst = true;
    const firstTurn = [];
    p.on('response', (r) => {
      if (!r.url().endsWith('/api/understand')) return;
      const { text, outcome } = r.request().postDataJSON();
      if (text === 'Press Care recipients tab') firstTurn.push([r.status(), !!outcome]);
    });
    p.on('pageerror', (error) => errors.push(error.message));
    await p.route('**/*', async (route) => {
      const request = route.request();
      const { origin, pathname } = new URL(request.url());
      if (
        origin !== url.origin ||
        (request.method() !== 'GET' &&
          !/^\/api\/(start|check|select|understand|draft|controls|appointment-review|mail-review|form-list|form-open|form-pdf)$/.test(
            pathname,
          ))
      ) {
        errors.push(pathname);
        return route.abort();
      }
      if (pathname === '/api/start' || pathname === '/api/select') {
        const response = await route.fetch(),
          json = await response.json();
        if (json.features) Object.assign(json.features, { localSpeech: false, localCues: false });
        return route.fulfill({ response, json });
      }
      if (pathname === '/api/understand' && rejectFirst) {
        rejectFirst = false;
        return route.fulfill({
          status: 429,
          headers: { 'Retry-After': '1' },
          json: { detail: 'Please wait a moment before the next voice or AI request.' },
        });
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
    await p.fill('[name=password]', readFileSync(0, 'utf8'));
    await p.click('#login [type=submit]');
    await p.locator('.fc-start').click({ timeout: 60000 });

    // Operate the app by final speech events. Only the microphone itself is tapped.
    const button = (key) => p.locator('[data-do="' + key + '"]').first();
    const visible = (selector) => p.locator(selector).first().waitFor();
    const response = (continuation) =>
      p.waitForResponse(
        (r) =>
          r.url().endsWith('/api/understand') &&
          !(r.status() === 429 && r.headers()['retry-after']) &&
          !!r.request().postDataJSON().outcome === continuation,
      );
    const say = async (words) => {
      await p.waitForFunction(() => window.mic && !mic.stopped);
      const result = response(false);
      await p.evaluate((transcript) => {
        mic.onspeechstart();
        mic.onresult({ results: [{ isFinal: true, 0: { transcript } }] });
      }, words);
      const reply = await result,
        request = reply.request().postDataJSON();
      assert.equal(reply.status(), 200);
      assert.equal(request.text, words);
      assert.equal(request.channel, 'speech');
      const { controls, separate_controls } = request.view;
      assert.equal(new Set(controls.map((c) => c.id)).size, controls.length);
      assert.ok(controls.every((c) => !separate_controls.includes(c.label)));
      return { request, step: await reply.json() };
    };
    const press = async (label, destination) => {
      const { request, step } = await say('Press ' + label);
      const control = request.view.controls.find((c) => c.id === step.search);
      const list = request.view.controls.map((c) => c.label).join(', ');
      assert.equal(step.tool, 'press', request.screen + ' missing ' + label + ' from ' + list);
      assert.equal(control.label.replace(/ \((on|off)\)$/, ''), label);
      if (control.profile) assert.equal(step.person, control.profile);
      if (destination) {
        const result = await response(true);
        const after = result.request().postDataJSON();
        assert.equal(after.screen, destination, label + ' on ' + request.screen);
        if (control.profile || label === 'Home tab') {
          assert.equal(after.outcome.switched, true);
          assert.notEqual(after.generation, request.generation);
          assert.deepEqual(after.recent, []);
        } else assert.equal(after.outcome.tool, 'press');
        assert.equal((await result.json()).tool, 'reply');
      }
      exercised.push(label);
      return request.view;
    };
    const fill = async (label, value, selector) => {
      const { request, step } = await say('Set ' + label + ' to ' + value);
      assert.equal(step.tool, 'fill_field', label + ' on ' + request.screen);
      assert.equal(step.value, value);
      const field = request.view.fields.find((f) => f.id === step.search);
      assert.equal(field.label, label);
      const after = (await response(true)).request().postDataJSON();
      assert.equal(after.outcome.tool, 'fill_field');
      assert.equal(after.screen, request.screen);
      assert.equal(await p.inputValue(selector), value);
      assert.ok(
        !JSON.stringify(after.view).includes(value),
        'Draft value leaked into the screen inventory',
      );
      filled.push(label);
    };
    const excluded = async (label, separate = false) => {
      const { request, step } = await say('Press ' + label);
      assert.equal(step.tool, 'reply');
      assert.equal(step.answer, '0 enabled matches for ' + label);
      assert.equal(request.view.separate_controls.includes(label), separate);
      assert.ok(!request.view.controls.some((c) => c.label === label));
    };

    await press('Care recipients tab', 'recipients');
    await visible('.care-person');
    assert.deepEqual(firstTurn, [
      [429, false],
      [200, false],
      [200, true],
    ]);
    assert.ok(await button('recipients').isDisabled());
    await excluded('Care recipients tab');
    await press('Select profile Zoya Elmwell', 'recipients');
    await p
      .locator('.care-person[aria-expanded=true]')
      .filter({ hasText: 'Zoya Elmwell' })
      .waitFor();
    await press('Documents','pdf-list');
    await press('Open PDF Specialist referral','pdf-view');
    await visible('.pdf-paper:not(.pdf-wait)');
    await press('Zoom PDF','pdf-view');
    await visible('.pdf-page.pdf-zoom');
    const zoomed = await press('Fit page','pdf-view');
    assert.equal(zoomed.pdf.zoomed, true);
    assert.equal(await p.locator('.pdf-page.pdf-zoom').count(), 0);
    const [download] = await Promise.all([
      p.waitForEvent('download'), press('Download the open PDF document','pdf-view'),
    ]);
    assert.equal(download.suggestedFilename(), zoomed.pdf.id + '-r' + zoomed.pdf.revision + '.pdf');
    assert.equal(readFileSync(await download.path()).subarray(0,5).toString(), '%PDF-');
    await press('Edit the open PDF document','pdf-edit');
    await visible('#pdf-field');
    await press('Back','pdf-list');
    await press('Back','recipients');
    const chat = await say('Show the full conversation');
    assert.equal(chat.step.tool,'talk');
    await response(true);
    await press('Expand Search options','ask-record');
    await press('Search notes in Routine','ask-record');
    assert.equal(await p.inputValue('#kind'),'routine');
    await press('Back','recipients');
    await press('Open calendar', 'calendar');
    await button('calendar-new').waitFor();
    assert.match(await p.locator('header').innerText(), /Zoya Elmwell/);
    // A caregiver can re-open the microphone directly on Calendar.
    await p.getByRole('button', { name: 'Stop listening' }).click();
    await p.getByRole('button', { name: 'Talk to Florence' }).click();
    await visible('.fc-live');
    await press('Add appointment', 'calendar-form');
    await visible('#event-title');
    const availableRecipients = await p
      .locator('#event-recipient option:not(:checked)')
      .evaluateAll((options) => options.map((option) => option.value));
    const recipient = await say('Could you make this appointment for Odel');
    assert.equal(recipient.step.tool, 'appointment');
    const recipientOptions = recipient.request.view.controls.filter((c) =>
      c.label.startsWith('Set appointment recipient to '),
    );
    assert.deepEqual(
      recipientOptions.map((c) => c.profile),
      availableRecipients,
    );
    assert.ok(recipientOptions.some((c) => c.profile === recipient.step.person));
    const switched = (await response(true)).request().postDataJSON();
    assert.equal(switched.outcome.switched, true);
    assert.equal(switched.screen, 'calendar-form');
    assert.deepEqual(switched.recent, []);
    assert.equal(await p.inputValue('#event-recipient'), recipient.step.person);
    assert.match(await p.locator('#event-recipient option:checked').innerText(), /Odel Fennick/);
    await press('Set appointment recipient to Zoya Elmwell', 'calendar-form');
    assert.match(await p.locator('#event-recipient option:checked').innerText(), /Zoya Elmwell/);
    await press('Set appointment recipient to Odel Fennick', 'calendar-form');
    assert.equal(await p.inputValue('#event-recipient'), recipient.step.person);
    await fill('Appointment', 'Library visit', '#event-title');
    await fill('Date', '2027-04-09', '#event-date');
    await fill('Time', '15:15', '#event-time');
    const appointment = await press('Set appointment reminder 15 minutes before', 'calendar-form');
    assert.equal(await p.inputValue('#event-reminder'), '15');
    assert.deepEqual(
      appointment.fields.filter((f) => f.required).map((f) => f.label),
      ['Appointment', 'Date', 'Time'],
    );
    await press('Review appointment draft', 'calendar-check');
    await button('calendar-confirm').waitFor();
    const summary = await p.locator('.card').innerText();
    for (const phrase of ['Odel Fennick', 'Library visit', 'Apr 9', '3:15 pm', '15 minutes before'])
      assert.ok(summary.includes(phrase), summary);
    await excluded('Save the reviewed appointment', true);
    await press('Edit', 'calendar-form');
    await press('Back', 'recipients');
    // The reply occupies Home's shortcut card while listening. Only the
    // selected profile's visible rows can be pressed in the voice session.
    await press('Open email', 'mail');
    await button('mail-write').waitFor();
    await press('Write an email', 'mail-editor');
    await visible('[name=address]');
    await fill('To', 'coordinator@example.org', '[name=address]');
    await fill('Subject', 'Visit details', '[name=subject]');
    await fill('Message', 'Please confirm the time.', '[name=body]');
    const mail = await press('Review email draft', 'mail-preview');
    assert.deepEqual(
      mail.fields.filter((f) => f.required).map((f) => f.label),
      ['To', 'Subject', 'Message'],
    );
    await button('mail-download').waitFor();
    const preview = await p.locator('section.scroll').innerText();
    for (const phrase of ['coordinator@example.org', 'Visit details', 'Please confirm the time.'])
      assert.ok(preview.includes(phrase), preview);
    assert.equal(await button('mail-send').count(), 0);
    await excluded('Send the reviewed email');
    await press('Edit', 'mail-editor');
    await press('Back', 'mail');
    await press('Back', 'recipients');
    await press('Home tab', 'today');
    await visible('.home');
    assert.ok(await button('today').isDisabled());
    await excluded('Home tab');

    await press('My profile and preferences', 'account');
    await button('services').waitFor();
    const captions = button('voice-captions');
    const before = await captions.getAttribute('aria-checked');
    await press('Toggle voice captions', 'account');
    assert.notEqual(await captions.getAttribute('aria-checked'), before);
    await press('Voice settings', 'services');
    await p.locator('h1').filter({ hasText: 'Voice settings' }).waitFor();
    await press('Done', 'account');
    await press('Accessibility settings', 'support-settings');
    await press('Toggle larger text', 'support-settings');
    assert.equal(await button('support-text').getAttribute('aria-pressed'), 'true');
    await press('Done', 'account');
    await press('Back', 'today');

    await press('Care recipients tab', 'recipients');
    await press('Select profile Zoya Elmwell', 'recipients');
    await press('Browse notes', 'notes');
    await press('Search records', 'search');
    await fill('Search records', 'azurezeppelin', '#query');
    assert.match(await p.locator('#results').innerText(), /No matching record/);
    await press('Back', 'notes');
    await press('Handoff notes', 'handoff-notes');
    await p.locator('h1').filter({ hasText: 'Handoff' }).waitFor();
    await press('Back', 'notes');
    await press('Add a note', 'editor');
    await visible('#draft');
    assert.ok(await button('review').isDisabled());
    await excluded('Review current note draft');
    await press('Expand Note details', 'editor');
    await press('Set note handoff flag Next shift', 'editor');
    assert.equal(await p.inputValue('#entry-pin'), 'handoff');
    const note = 'Packed a blue notebook.';
    const { step } = await say('Type ' + note);
    assert.equal(step.tool, 'draft_input');
    await response(true);
    assert.equal(await p.inputValue('#draft'), note);
    await fill('Event time', '2026-03-09T13:15', '#occurred');
    // The asynchronous server draft replaces the editor with a review screen.
    const editor = await press('Review current note draft', 'compare');
    assert.ok(!JSON.stringify(editor).includes(note));
    await button('confirm').waitFor();
    // A spoken reply to a typed detour cannot approve the unrelated note.
    // Tap the review to take over manually. The explicit Stop button also
    // returns to the editor, so it would no longer be testing a live review.
    await p.locator('h1').first().click();
    assert.ok(await button('confirm').isEnabled());
    await p.getByRole('button', { name: 'Type', exact:true }).click();
    await p.getByLabel('Florence command').fill('Can we talk about something else?');
    await p.getByLabel('Florence command').press('Enter');
    await p.locator('.fc-turn .talk-reply').filter({hasText:'Would you like a story?'}).waitFor();
    await p.getByRole('button', { name: 'Close keyboard' }).click();
    await p.getByRole('button', { name: 'Talk to Florence' }).click();
    await say('Yes');
    await p.locator('.fc-turn .talk-reply').filter({hasText:'There was once a lantern.'}).waitFor();
    assert.ok(await button('confirm').isEnabled());
    await excluded('Confirm the reviewed note', true);
    assert.ok(await button('confirm').isEnabled());
    assert.match(await p.locator('.compare').innerText(), /Packed a blue notebook/);
    assert.deepEqual(errors, []);
    console.log(
      exercised.length,
      'voice presses across',
      new Set(exercised).size,
      'control labels and',
      filled.length,
      'fields. Disabled controls, commits and email send excluded.',
    );
  } catch (error) {
    console.error(error.message, 'Completed presses:', exercised, 'Completed fields:', filled);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
