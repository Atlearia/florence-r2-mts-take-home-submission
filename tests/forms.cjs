// Disposable local admin, matching projects' fixture harness. No external services.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const url = new URL(process.argv[2]);
const pass = fs.readFileSync(0, 'utf8');
const hospitals = process.env.FLORENCE_TEST_HOSPITAL_FORMS === '1';
assert.equal(url.hostname, '127.0.0.1');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const failures = [];
  const shot = async (name) => {
    if (process.env.FLORENCE_FORM_PROOFS)
      await p.screenshot({
        path: path.join(process.env.FLORENCE_FORM_PROOFS, name + '.png'),
        animations: /-\d+$/.test(name) ? 'allow' : 'disabled',
      });
  };
  try {
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => failures.push(e.message));
    await p.route('**/*', async (route) => {
      const r = new URL(route.request().url());
      if (
        r.origin !== url.origin ||
        ['/api/voice', '/api/speech', '/api/navigate', '/api/cue'].includes(r.pathname)
      ) {
        failures.push('Unexpected provider');
        return route.abort();
      }
      if (r.pathname === '/api/start' || r.pathname === '/api/select') {
        const res = await route.fetch(),
          json = await res.json();
        if (json.features) Object.assign(json.features, { localSpeech: false, localCues: false });
        return route.fulfill({ response: res, json });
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
      window.bells = 0;
      const create = AudioContext.prototype.createOscillator;
      AudioContext.prototype.createOscillator = function () {
        window.bells++;
        return create.call(this);
      };
    });
    const btn = (key) => p.locator('[data-do="' + key + '"]').first(),
      click = (k) => btn(k).click();
    const { signOut } = require('./profile-navigation.cjs');
    const captureInk = async (name, times) => {
      if (!process.env.FLORENCE_FORM_PROOFS) return;
      for (const ms of times) {
        await p.evaluate((ms) => {
          for (const a of document.getAnimations())
            if (a.animationName?.startsWith('ink-')) {
              a.pause();
              a.currentTime = ms;
            }
        }, ms);
        await shot(name + '-' + ms);
      }
    };
    const login = async () => {
      if (await btn('login').isVisible()) await click('login');
      await p.locator('[name=username]').fill('admin');
      await p.locator('[name=password]').fill(pass);
      await p.locator('#login [type=submit]').click();
      // Initial sign-in validates all 50 source files in the disposable database.
      await btn('pdf-list').waitFor({ timeout: 60000 });
    };
    const fields = () => p.locator('.pdf-hit');
    const type = async (text) => {
      if (!(await p.locator('.fc-input input').isVisible())) await p.locator('.fc-toggle').click();
      await p.locator('.fc-input input').fill(text);
      await p.locator('.fc-input input').press('Enter');
    };
    const image = () => p.locator('#pdf-sheet').evaluate((c) => c.toDataURL());
    const say = async (text) => {
      await p.waitForFunction(() => window.mic && !mic.stopped);
      await p.evaluate((transcript) => {
        mic.onspeechstart?.();
        mic.onresult({ results: [{ isFinal: true, 0: { transcript } }] });
      }, text);
    };
    await p.goto(url.href);
    await p.locator('[data-do=login], [name=username]').first().waitFor();
    await login();
    await p.mouse.move(0, 0);
    await shot('home');
    assert.equal(await p.locator('.care-person').count(), 0);
    await click('recipients');
    await shot('recipients');
    assert.equal(await p.locator('.care-person').count(), 3);
    await click('today');
    await p.getByRole('button', { name: 'All Documents' }).click();
    await p.getByRole('heading', { name: 'All Documents' }).waitFor();
    assert.equal(await p.locator('.identity').innerText(), 'Morgan');
    await btn('pdf-open-SIM-050').waitFor({state:'attached'});
    assert.equal(await p.locator('.pdf-row').count(), hospitals ? 97 : 47);
    assert.equal(await p.locator('[data-do^=pdf-person-]').count(), 3);
    assert.equal(await p.locator('#pdf-count, #pdf-groups, .pdf-row small').count(), 0);
    assert(await p.locator('.fc-start').isVisible());
    assert(await p.locator('.fc-toggle').isVisible());
    await p.getByRole('button', {name: 'Odel Fennick'}).click();
    await btn('pdf-open-SIM-043').waitFor();
    assert.doesNotMatch(await p.locator('body').innerText(), /Temi|Zoya|SIM-043/);
    await click('back');
    await p.locator('#pdf-query').waitFor();
    if (hospitals) {
      await p.getByText('Templates', {exact:true}).click();
      await shot('hospital-library');
      await click('pdf-open-HSP-045');
      await btn('pdf-page-next').waitFor();
      await click('pdf-page-next');
      await p.getByText(/Page 2 of/).waitFor();
      await click('pdf-edit');
      await fields().first().waitFor();
      await shot('hospital-page');
      await fields().first().click();
      await p.locator('#pdf-text').fill('Test');
      await p.locator('.pdf-edited').first().waitFor();
      await click('pdf-page-prev');
      await p.getByText(/Page 1 of/).waitFor();
      await click('back');
      await p.getByRole('button', { name: 'Keep editing' }).click();
      await click('pdf-review');
      await btn('pdf-save').waitFor();
      assert.equal(await p.locator('.ink-after').textContent(), 'Test');
      await click('back');
      await click('back');
      await click('pdf-leave');
      await btn('pdf-open-HSP-001').waitFor();
      await click('pdf-open-HSP-001');
      await click('pdf-edit');
      await fields().first().waitFor();
      assert.equal(await fields().count(), 5);
      await p.selectOption('#pdf-field', 'Patient name');
      await p.locator('#pdf-text').fill('Fictional Example');
      await p.selectOption('#pdf-field', 'Appointment date');
      await p.locator('#pdf-text').fill('October 18');
      await click('pdf-review');
      await btn('pdf-next-change').waitFor();
      assert.equal(await p.locator('[data-do=pdf-save]').count(), 0);
      await click('pdf-next-change');
      await btn('pdf-save').waitFor();
      await click('back');
      await click('back');
      await click('pdf-leave');
      await p.getByText('Templates', {exact:true}).click();
    }
    await shot('library');
    await p.locator('#pdf-query').fill('orchard');
    await p.getByRole('button', {name: 'Odel Fennick'}).click();
    await click('pdf-open-SIM-043');
    await p.locator('.pdf-paper:not(.pdf-wait)').waitFor();
    await shot('viewer');
    assert.equal(await p.locator('.pdf-meta, .pdf-origin, #pdf-field, .pdf-hit').count(), 0);
    assert(await p.locator('.fc-start').isVisible());
    assert(await p.locator('.fc-toggle').isVisible());
    const [original] = await Promise.all([p.waitForEvent('download'), click('pdf-download')]);
    assert.equal(original.suggestedFilename(), 'SIM-043-r1.pdf');
    assert.equal(fs.readFileSync(await original.path()).subarray(0, 5).toString(), '%PDF-');
    await click('pdf-edit');
    await btn('pdf-field-5').waitFor();
    assert.equal(await fields().count(), 8);
    await shot('open');
    await p.selectOption('#pdf-field', 'Transport and trips');
    await p.locator('#pdf-text').waitFor();
    assert.equal(await p.locator('#pdf-field').inputValue(), 'Transport and trips');
    await click('pdf-field-5');
    const input = p.locator('#pdf-text'),
      before = await input.inputValue(),
      img = await image();
    assert.match(before, /Lift bus booked for October 15/);
    // Hold a completed older preview until after the next edit reaches the screen.
    let release, arrived, finished;
    const waitForEdit = new Promise((resolve) => (release = resolve));
    const held = new Promise((resolve) => (arrived = resolve));
    const delivered = new Promise((resolve) => (finished = resolve));
    await p.route(
      '**/api/form-preview',
      async (route) => {
        const response = await route.fetch();
        arrived();
        await waitForEdit;
        await route.fulfill({ response });
        finished();
      },
      { times: 1 },
    );
    await input.fill(before.replace('October 15', 'October 18'));
    await held;
    assert(await btn('pdf-review').isDisabled());
    await input.fill(before.replace('October 15', 'October 16'));
    await p.locator('.pdf-edited').first().waitFor();
    const latest = await image();
    assert(latest !== img);
    release();
    await delivered;
    assert((await image()) === latest);
    await shot('edit');
    await click('pdf-review');
    await p.locator('.ink-ready').waitFor();
    await captureInk('lift', [250, 740, 1030, 1490, 1740, 2400]);
    await btn('pdf-save').waitFor();
    assert.match(await p.locator('.pdf-pair').last().textContent(), /October 16/);
    await shot('review');
    await click('back');
    await click('pdf-reset');
    await click('back');
    assert.equal(await p.locator('[data-do=pdf-profiles], [data-do=lock]').count(), 0);
    await signOut(p);
    await login();
    await click('recipients');
    await p.getByRole('button', { name: /Odel/ }).click();
    await btn('pdf-list').waitFor();
    await shot('recipient-tools');
    await click('pdf-list');
    await btn('pdf-open-SIM-043').waitFor();
    assert.equal(await p.locator('.pdf-row').count(), hospitals ? 3 : 1);
    assert.doesNotMatch(await p.locator('body').innerText(), /Temi|Zoya/);
    if (hospitals) {
      await click('pdf-open-K43-001');
      await click('pdf-edit');
      await fields().first().waitFor();
      assert(await p.locator('#pdf-field option[value="Patient name"]').isDisabled());
      await shot('hospital-original');
      await p.selectOption('#pdf-field', 'Appointment date');
      await p.fill('#pdf-text','October 16');
      await click('pdf-review');
      await p.locator('.ink-review.ink-ready').waitFor();
      assert.equal(await p.locator('.ink-before').textContent(), 'October 15');
      assert.equal(await p.locator('.ink-after').textContent(), 'October 16');
      await captureInk('hospital', [240, 740, 1150, 1490, 1740, 2400]);
      await click('pdf-chime');
      await click('pdf-save');
      await p.locator('.ink-saved.ink-ready').waitFor();
      await captureInk('hospital-approved', [110, 380, 750, 1300]);
      assert.equal(await p.evaluate(() => bells), 0);
      await click('back');
      await btn('pdf-open-K43-001').waitFor();
      await click('back');
      await signOut(p);
      await login();
      await click('recipients');
      await p.getByRole('button', { name: /Odel/ }).click();
      await btn('pdf-list').waitFor();
      await click('pdf-list');
      await btn('pdf-open-SIM-043').waitFor();
    }
    await click('back');
    await click('today');
    // One mic activation, fresh recognition after selection, no button presses.
    await p.locator('.fc-start').click();
    await say("Okay, edit Odel's student care plan.");
    await btn('pdf-field-5').waitFor();
    assert.match(await p.locator('.identity').innerText(), /Odel/);
    await shot('voice-document');
    await say('Yeah, actually change the date.');
    await p.locator('#pdf-text').waitFor();
    assert.equal(await p.locator('#pdf-field').inputValue(), 'Transport and trips');
    await shot('voice-field');
    await say('October sixteenth.');
    await p.locator('.ink-review.ink-ready').waitFor();
    await shot('voice-review');
    assert.equal(await p.locator('.ink-before').textContent(), 'October 15');
    assert.equal(await p.locator('.ink-after').textContent(), 'October 16');
    assert((await p.locator('.ink-marker').boundingBox()).width < 50);
    await btn('pdf-save').waitFor();
    assert.equal(await p.locator('.fc-live').count(), 1);
    assert.equal(await p.evaluate(() => bells), 0);
    let ids = [];
    await p.route('**/api/form-save', async (route) => {
      ids.push(route.request().postDataJSON().draft_id);
      if (ids.length === 1) {
        const r = await route.fetch();
        assert(r.ok());
        return route.abort();
      }
      return route.continue();
    });
    await say('Yeah, actually change the date to October seventeenth.');
    await p.locator('.ink-ready .ink-after').filter({hasText:'October 17'}).waitFor();
    await say('No');
    await btn('pdf-review').waitFor();
    await say('Yeah');
    await p.locator('.fc-hint').filter({hasText:'review the change'}).waitFor();
    assert.deepEqual(ids, []);
    await say('Change the bus date to October sixteenth.');
    await p.locator('.ink-ready .ink-after').filter({hasText:'October 16'}).waitFor();
    await btn('pdf-save').waitFor();
    await p.waitForFunction(() => !document.querySelector('[data-do=pdf-save]').disabled);
    await say('Yeah.');
    await p.getByText('Check save', { exact: true }).waitFor();
    assert.equal(await p.evaluate(() => bells), 0);
    await say('Check save');
    await p.getByText(/Revision 2 saved/).waitFor();
    assert.equal(ids[0], ids[1]);
    assert.equal(await p.evaluate(() => bells), 2);
    await p.locator('.ink-saved.ink-ready').waitFor();
    await captureInk('receipt', [90, 360, 790, 1250]);
    await shot('saved');
    const [pdf] = await Promise.all([p.waitForEvent('download'), say('Download PDF')]);
    assert.equal(pdf.suggestedFilename(), 'SIM-043-r2.pdf');
    assert.equal(await pdf.failure(), null);
    await p.selectOption('#pdf-history', '1');
    await p.getByText(/Earlier revision/).waitFor();
    assert.equal(await fields().count(), 0);
    await signOut(p);
    assert.doesNotMatch(await p.locator('body').innerText(), /Odel|October 16/);
    await login();
    await type('Open all documents');
    await p.getByRole('button', {name: 'Odel Fennick'}).click();
    await click('pdf-open-SIM-043');
    await click('pdf-edit');
    await btn('pdf-field-5').waitFor();
    await click('pdf-field-5');
    assert.match(await input.inputValue(), /October 16/);
    await p.setViewportSize({ width: 320, height: 640 });
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await shot('small');
    assert.equal(await p.locator('.pdf-body').evaluate((el) => el.scrollWidth - el.clientWidth), 0);
    await input.fill(before);
    assert(await p.locator('#pdf-history').isDisabled());
    await click('pdf-review');
    await p.locator('.ink-ready').waitFor();
    assert.equal(await p.locator('.ink-after').textContent(), 'October 15');
    assert.equal(
      await p.locator('.ink-card').evaluate((el) => getComputedStyle(el).animationName),
      'none',
    );
    await shot('still');
    await click('back');
    await click('back');
    await click('pdf-leave');
    await signOut(p);
    await login();
    await click('recipients');
    await p.getByRole('button', { name: /Temi/ }).click();
    await click('pdf-list');
    await btn('pdf-open-SIM-046').waitFor();
    assert.doesNotMatch(await p.locator('body').innerText(), /Odel|SIM-043|October 16/);
    assert.deepEqual(failures, []);
    console.log(
      '50 PDFs, 3 profiles, live typing, viewer download, approval, lost acknowledgement, download, revision history, narrow layout and sign-out passed.',
    );
  } catch (e) {
    await shot('failure');
    console.log(
      await p.evaluate(() => [
        page,
        document.querySelector('#pdf-status')?.textContent,
        document.querySelector('.fc-hint')?.textContent,
      ]),
      failures,
    );
    throw e;
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
