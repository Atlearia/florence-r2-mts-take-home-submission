// Real phone layout and synthetic on-device recognition. No provider or microphone.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const url = require('node:url').pathToFileURL(
  require('node:path').resolve(__dirname, '../index.html'),
).href;

async function run(browser, width, height) {
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const errors = [];
  p.on('pageerror', (error) => errors.push(error.message));
  p.setDefaultTimeout(3500);
  await p.addInitScript(() => {
    window.SpeechRecognition = class {
      static available() {
        return window.unavailable ? 'unavailable' : 'available';
      }
      processLocally = false;
      start() {
        if (!this.processLocally) throw Error();
        window.mic = this;
        this.onstart();
      }
      abort() {
        this.stopped = true;
      }
    };
  });
  const tap = (key) =>
    p
      .locator('[data-do="' + key + '"]')
      .first()
      .tap();
  const say = async (text, final = true) => {
    await p.waitForFunction(() => window.mic && !mic.stopped);
    await p.evaluate(
      ([transcript, isFinal]) => mic.onresult({ results: [{ isFinal, 0: { transcript } }] }),
      [text, final],
    );
  };
  await p.goto(url);
  assert.equal(await p.locator('.page-demo').count(), 0);
  assert.equal((await p.locator('.glass').boundingBox()).width, width);
  await tap('setup-self');
  assert.equal(await p.locator('nav,[data-do=circle]').count(), 0);
  await p.getByRole('button', { name: 'Talk to Florence' }).tap();
  await say('Book an appointment', false);
  assert.equal(await p.locator('#event-title').count(), 0);
  await say('Book a dentist appointment tomorrow at 3 pm');
  assert.equal(await p.locator('#event-title').inputValue(), 'dentist appointment');
  assert.equal(await p.locator('#event-date').inputValue(), '2026-03-11');
  assert.equal(await p.locator('#event-time').inputValue(), '15:00');
  await say('Review appointment');
  await say('Change time to 4 pm');
  assert.equal(await p.locator('#event-time').inputValue(), '16:00');
  assert.equal(await p.evaluate(() => state.calendar.review), null);
  await say('Review appointment');
  await say('Confirm');
  assert.equal(await p.evaluate(() => state.calendar.events.length), 1);
  await tap('calendar-confirm');
  assert.equal(await p.evaluate(() => state.calendar.events.length), 2);
  await tap('back');
  await tap('account');
  await tap('sign-out');
  await tap('setup-care');
  assert.equal(await p.locator('[data-do=circle]').count(), 1);
  await p.locator('.fc-start').tap();
  await say('Draft an email to my doctor about an appointment');
  assert.equal(await p.locator('[name=address]').inputValue(), 'ellis@birch.example');
  assert.match(await p.locator('[name=body]').inputValue(), /an appointment/);
  await say('Review email');
  await say('Send');
  assert.equal(await p.evaluate(() => state.mail.threads.length), 0);
  await require('../../tests/profile-navigation.cjs').signOut(p);
  await p.evaluate(() =>
    mic.onresult({ results: [{ isFinal: true, 0: { transcript: 'Open calendar' } }] }),
  );
  assert.equal(await p.evaluate(() => page), 'welcome');
  await tap('setup-self');
  await p.evaluate(() => (window.unavailable = true));
  await p.locator('.fc-start').tap();
  const input = p.getByLabel('Florence command');
  await input.fill('What exactly do you have access to?');
  await input.press('Enter');
  await p.getByText(/I can search this profile/).waitFor();
  await tap('back');
  if (!(await input.isVisible())) await p.locator('.fc-toggle').tap();
  await input.fill('Open calendar');
  await input.press('Enter');
  assert.equal(await p.evaluate(() => page), 'calendar');
  assert.deepEqual(errors, []);
  await p.close();
}
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await run(browser, 320, 568);
    await run(browser, 390, 844);
    console.log('Mobile speech, typing, draft review and profile isolation passed.');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
