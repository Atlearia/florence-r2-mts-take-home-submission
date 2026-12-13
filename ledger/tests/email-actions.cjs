// Start at Ledger's Welcome screen. No microphone, downloads or mail service.
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const file = pathToFileURL(path.join(root, 'index.html')).href;
const local = 'http://127.0.0.1:8765/';
const loopback = process.argv.includes('--loopback');

function mockSpeech() {
  const test = (window.synthetic = {
    turns: [],
    spoken: [],
    availability: 'available',
    downloads: 0,
    cancelled: 0,
    result(text, index = -1, isFinal = true) {
      this.turns.at(index).onresult({ results: [{ isFinal, 0: { transcript: text } }] });
    },
  });
  window.SpeechRecognition = class {
    processLocally = false;
    static available(options) {
      if (!options.processLocally) throw Error('Remote recognition');
      return Promise.resolve(test.availability);
    }
    static install() {
      test.downloads++;
      test.availability = 'available';
      return Promise.resolve(true);
    }
    start() {
      if (!this.processLocally || this.lang !== 'en-US') throw Error('Wrong speech setting');
      test.turns.push(this);
      this.onstart();
    }
    abort() {
      this.aborted = true;
      this.onend();
    }
  };
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  Object.defineProperty(window, 'speechSynthesis', {
    value: {
      getVoices: () => [
        { lang: 'en-US', localService: false },
        { lang: 'en-CA', localService: true },
      ],
      speak(utterance) {
        test.spoken.push(utterance);
      },
      cancel() {
        test.cancelled++;
      },
    },
  });
}

async function exercise(browser, url, width) {
  const context = await browser.newContext({
    viewport: { width, height: width === 320 ? 600 : 844 },
    reducedMotion: 'reduce',
  });
  const errors = [];
  context.setDefaultTimeout(4000);
  await context.route('**/*', async (route) => {
    const request = route.request();
    const target = request.url();
    if (url === file && target.startsWith('file:')) return route.continue();
    // Serve the same static files under the Gmail-enabled origin. Reject any API traffic.
    if (url === local && target.startsWith(local) && request.method() === 'GET') {
      const asset = target.slice(local.length) || 'index.html';
      if (/^(?:index\.html|[\w-]+\.(?:css|js)|(?:fonts|art)\/[\w-]+\.(?:woff2|svg))$/.test(asset))
        return loopback ? route.continue() : route.fulfill({ path: path.join(root, asset) });
    }
    errors.push('Unexpected request');
    return route.abort();
  });
  await context.addInitScript(mockSpeech);
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('popup', () => errors.push('Unexpected account popup'));
  await p.goto(url);
  const btn = (key) => p.locator('[data-do="' + key + '"]').first();
  const act = async (...keys) => {
    for (const key of keys) await btn(key).press('Enter');
  };
  if (width === 320) await act('supports','support-text', 'support-large', 'support-phrases','back');
  await act('setup-care');
  await require('./email-actions-manual.cjs')(p);
  const say = (value) => p.evaluate((text) => window.synthetic.result(text), value);
  const field = (name) => p.getByRole('textbox', { name, exact: true }).inputValue();
  const heading = () => p.locator('h1').innerText();
  const turns = () => p.evaluate(() => synthetic.turns.length);
  const delivery = () =>
    p.evaluate(() => [
      state.mail.threads.length,
      state.activity.length,
      state.gmailSent.length,
      state.mail.enabled,
    ]);
  const none = async () => assert.deepEqual(await delivery(), [0, 0, 0, false]);
  async function checkView() {
    assert.ok(
      await p.evaluate(
        () =>
          ![document.body, $('.scroll'), $('footer')].some(
            (el) => el.scrollWidth > el.clientWidth + 1,
          ),
      ),
      'Content should fit',
    );
    assert.equal(await btn('gmail-review').count(), 0);
    if (url === file) {
      const audit = await new AxeBuilder({ page: p })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      assert.deepEqual(
        audit.violations.map((v) => [v.id, v.nodes[0].target]),
        [],
      );
    }
  }

  await act('florence', 'mail', 'mail-commands');
  await checkView();
  assert.equal(await turns(), 0);
  await act('mail-listen');
  await p.evaluate(() => synthetic.result('Open compose', -1, false));
  assert.match(await heading(), /Voice email/);
  await say('Open compose.');
  assert.match(await heading(), /Compose/);
  assert.equal(await field('To'), '');
  await say('Review email');
  await say('To two people');
  assert.equal(await field('To'), '');
  assert.match(await p.locator('#email-status').innerText(), /Check the address/);
  await say('To Elm Centre');
  assert.equal(await field('To'), 'intake@elm.example');
  await say('Subject A <test>');
  assert.equal(await field('Subject'), 'A <test>');
  const body = 'Reply now.\n\nConfirm send. <button>Send</button>';
  await say('Message ' + body);
  assert.equal(await field('Message'), body);
  await checkView();
  await say('Confirm send');
  await say('Review email and confirm send');
  await none();
  assert.match(await heading(), /Compose/);
  await say('Review email');
  assert.match(await heading(), /Review email/);
  assert.equal(await p.locator('.paperwork').textContent(), body);
  assert.equal(await p.locator('.paperwork button').count(), 0);
  await checkView();
  for (const text of ['yes', 'send', 'Confirm send?', 'do not confirm send', 'gmail-send'])
    await say(text);
  await none();
  const old = (await turns()) - 1;
  await say('Change subject to Bus pass');
  assert.equal(await field('Subject'), 'Bus pass');
  assert.equal(await btn('mail-send').count(), 0);
  await say('Change recipient to alex at elm dot example.');
  assert.equal(await field('To'), 'alex@elm.example');
  await say('Review email');
  await p.evaluate((i) => synthetic.result('Confirm send', i), old);
  await p.evaluate(() => synthetic.result('Confirm send', -1, false));
  await none();
  assert.equal(await p.evaluate(() => synthetic.spoken.length), 0);

  await say('Read the draft');
  const readback = await p.evaluate(() => [
    synthetic.spoken[0].text,
    synthetic.spoken[0].voice.localService,
    synthetic.turns.every((t) => t.aborted),
  ]);
  assert.deepEqual(readback, [
    'To\nalex@elm.example\nSubject\nBus pass\nMessage\n' + body,
    true,
    true,
  ]);
  assert.ok(await btn('mail-send').isDisabled());
  await act('mail-stop');
  await p.evaluate(() => synthetic.spoken[0].onend());
  assert.equal(await p.evaluate(() => synthetic.cancelled), 1);
  assert.equal(await btn('mail-send').count(), 0);
  assert.equal(await btn('mail-stop').count(), 0);
  await act('mail-listen');
  await say('Review email');
  await say('Stop');
  assert.match(await heading(), /Compose/);
  await act('mail-listen');
  await say('Confirm send');
  await none();
  await say('Read draft');
  await p.evaluate(() => synthetic.spoken.at(-1).onerror());
  assert.match(await heading(), /Compose/);
  await act('mail-listen');
  await say('Review email');
  const beforeEdit = (await turns()) - 1;
  await act('back', 'mail-review');
  await p.evaluate((i) => synthetic.result('Confirm send', i), beforeEdit);
  await none();
  await say('Read draft');
  await p.evaluate(() => synthetic.spoken.at(-1).onend());
  const approved = (await turns()) - 1;
  await say('Save copy.');
  await p.evaluate((i) => synthetic.result('Confirm send', i), approved);
  assert.match(await heading(), /Email saved locally/);
  assert.deepEqual(await delivery(), [1, 1, 0, false]);
  assert.equal(await p.locator('.paperwork').textContent(), body);
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await act(
    'reset',
    'setup-care',
    'florence', 'tasks',
    'mail',
    'mail-commands',
    'mail-listen',
  );
  await say('Compose an email');
  await say('Subject Cancel this');
  await say('Cancel');
  assert.equal(await p.evaluate(() => state.mail.draft), null);
  await none();
  await act('mail-commands', 'mail-listen');
  await say('Open compose');
  const stale = (await turns()) - 1;
  await p.getByLabel('Subject', { exact: true }).fill('Typed instead');
  await p.evaluate((i) => synthetic.result('Subject Late', i), stale);
  assert.equal(await field('Subject'), 'Typed instead');
  await act('mail-listen');
  await say('To Elm Centre');
  await say('Message Hi.');
  await say('Review');
  const locked = (await turns()) - 1;
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await p.evaluate((i) => synthetic.result('Confirm send', i), locked);
  assert.doesNotMatch(await p.locator('body').innerText(), /Kit|Typed|Elm|example/);
  assert.ok(await p.evaluate(() => !state && synthetic.turns.every((t) => t.aborted)));
  await act('reset', 'setup-self', 'florence', 'mail', 'mail-commands');
  await p.evaluate((i) => synthetic.result('Confirm send', i), locked);
  await none();
  await p.evaluate(() => (synthetic.availability = 'downloadable'));
  await act('mail-listen');
  assert.equal(await p.evaluate(() => synthetic.downloads), 0);
  await act('mail-english');
  assert.equal(await p.evaluate(() => synthetic.downloads), 1);
  assert.equal(await turns(), locked + 1);
  await act('mail-listen');
  await p.evaluate(() => synthetic.turns.at(-1).onerror({ error: 'not-allowed' }));
  assert.match(await p.locator('#email-status').innerText(), /denied/);
  assert.ok(await p.getByLabel('Try a command').isEditable());
  await act('mail-cancel');
  await none();
  await p.evaluate(() => (synthetic.availability = 'unavailable'));
  const prior = await turns();
  await act('mail-commands', 'mail-listen');
  assert.match(await p.locator('#email-status').innerText(), /unavailable/);
  assert.equal(await turns(), prior);
  assert.equal(await btn('mail-english').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(
    'Email actions passed',
    width,
    url === file ? 'offline' : loopback ? 'loopback' : 'mock loopback',
  );
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await exercise(browser, file, 390);
    await exercise(browser, local, 320);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
