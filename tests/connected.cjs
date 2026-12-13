// Disposable local store. Provider endpoints are never contacted.
const { chromium } = require('../ledger/node_modules/playwright');
const assert = require('node:assert/strict');
const url = process.argv[2];
const pass = require('node:crypto').randomUUID();
const adminPass = require('node:fs').readFileSync(0, 'utf8');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const p = await context.newPage();
    const errors = [];
    // The local admin login can require two scrypt checks on a busy test host.
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.stack);
    });
    p.on('response', (r) => {
      if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
    });
    await p.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (
        u.origin !== new URL(url).origin ||
        /^\/(gmail\/|api\/(voice|navigate))/.test(u.pathname)
      ) {
        errors.push('external request');
        return r.abort();
      }
      return r.continue();
    });
    const click = (k) =>
      p
        .locator('[data-do="' + k + '"]')
        .first()
        .click();
    const fill = (s, v) => p.locator(s).fill(v);
    const wait = (s) =>
      p
        .locator(s)
        .first()
        .waitFor(s.includes('-day') ? {timeout: 60000} : {})
        .catch(async (e) => {
          console.log(await p.locator('#app').innerText());
          throw e;
        });
    const entry = async () => {
      await p.getByRole('button', { name: 'Log in', exact: true }).waitFor();
      await p.getByRole('button', { name: 'Create account', exact: true }).waitFor();
      assert.equal(await p.locator('[data-do=setup-self], [data-do=setup-care]').count(), 0);
    };
    const { home } = require('./profile-navigation.cjs');
    const signOut = async () => {
      await home(p);
      await click('account');
      assert.equal(await p.locator('[data-do=change-role], [data-do=lock], [data-do=demo-people]').count(), 0);
      assert.doesNotMatch(await p.locator('#app').innerText(), /\bRole\b|\bAccount\b/);
      await wait('.contents > [data-do=sign-out]:last-child');
      const response = p.waitForResponse(new URL('api/lock', url).href);
      await click('sign-out');
      assert.ok((await response).ok());
      await entry();
      assert.doesNotMatch(await p.locator('body').innerText(), /Kit|Sam|\bMorgan\b|green map/);
    };
    const submit = async (username = 'alex', password = pass) => {
      await fill('#login [name=username]', username);
      await fill('#login [name=password]', password);
      const response = p.waitForResponse(new URL('api/start', url).href, { timeout: 20000 });
      await p.locator('#login [name=password]').press('Enter');
      await response;
    };
    const login = async (...credentials) => {
      await click('login');
      await wait('#login [name=username]');
      assert.equal(await p.locator('[name=first_child], [data-do=setup-self]').count(), 0);
      await submit(...credentials);
    };
    const refreshToLogin = async () => {
      await p.reload();
      await wait('#login [name=username]');
      assert.equal(await p.locator('#login [name=password]').inputValue(), '');
      assert.equal(await p.locator('.home, .identity, .profile-picker').count(), 0);
      assert.doesNotMatch(await p.locator('body').innerText(), /Kit|Sam|\bMorgan\b|folded|green map/);
    };
    const command = async (s) => {
      if (!(await p.locator('.fc-input input').isVisible())) await p.locator('.fc-toggle').click();
      await fill('.fc-input input', s);
      await p.locator('.fc-input input').press('Enter');
    };
    const note = 'During the fire drill, Kit used a folded blue map to settle.';
    // Lose the first acknowledgement after the real server accepts the draft.
    const operations = [];
    await p.route('**/api/commit', async (r) => {
      operations.push(r.request().postDataJSON().draft_id);
      if (operations.length === 1) {
        await r.fetch();
        return r.abort();
      }
      return r.continue();
    });
    await p.goto(url);
    await entry();
    await click('login');
    await fill('[name=username]', 'sample');
    await fill('[name=password]', pass);
    await p.evaluate(() => document.fonts.ready);
    for (const [width, height] of [[320, 568], [390, 350], [834, 390], [390, 844], [1280, 720], [1366, 768], [1280, 900]]) {
      await p.setViewportSize({ width, height });
      assert.deepEqual(await p.evaluate(() =>
        [...document.querySelectorAll('html, .glass, #app, .scroll')]
          .filter(el => el.scrollHeight > el.clientHeight).map(el => el.className || el.id)
      ), [], 'Log in at ' + width + ' x ' + height);
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await click('create-account');
    await click('supports');
    await click('back');
    await click('setup-self');
    await p.getByLabel('Your first name').waitFor();
    await click('back');
    await click('back');
    await wait('#login [name=username]');
    await click('back');
    await entry();
    await click('create-account');
    await p.getByRole('heading', { name: /Who do you care for/ }).waitFor();
    await wait('[data-do=setup-self]');
    await click('setup-care');
    await fill('[name=first_child]', 'Kit');
    await submit();
    await wait('.care-day .talk .fc-start');
    assert.equal(await p.locator('iframe').count(), 0);
    const checkHome = async () => {
      assert.equal(await p.locator('.person-label, [data-do=care-list], [data-do=lock], [data-do=sign-out]').count(), 0);
      assert.doesNotMatch(await p.locator('#app').innerText(), /home 01|Talk to Florence|Microphone off/i);
      assert.deepEqual(await p.locator('.destinations button:not([data-do=pdf-list])').allTextContents(), [
        'Notes', 'Calendar', 'Email',
      ]);
      assert.equal(await p.locator('.home [data-do]:not(.destinations button, .care-person)').count(), 0);
    };
    await checkHome();
    await click('notes');
    await p.getByText('No notes yet.').waitFor();
    await click('type');
    for (const text of ['Email the school about the trip', 'What helped Kit?']) {
      await fill('#draft', text);
      assert.equal(await p.locator('[data-do=review]').innerText(), 'Review');
    }
    await fill('#draft', note);
    await p.locator('#entry-pin').evaluate((el) => {
      el.closest('details').open = true;
    });
    await p.selectOption('#entry-pin', 'handoff');
    await click('review');
    await wait('[data-do=confirm]');
    await click('confirm');
    await p.getByText(/Save unconfirmed/).waitFor();
    await click('confirm');
    await wait('[data-do=edit-note]');
    assert.equal(operations[0], operations[1]);
    await click('back');
    await wait('[data-do=note-0]');
    await click('back');
    await checkHome();
    await refreshToLogin();
    await submit();
    await click('notes');
    await click('handoff-notes');
    await click('reload-record');
    await p.getByText('Record refreshed.').waitFor();
    assert.equal(await p.locator('[data-do^=note-]').count(), 1);
    await click('back');
    await wait('[data-do=handoff-notes]');
    await click('note-0');
    await wait('[data-do=edit-note]');
    assert.match(await p.locator('#app').innerText(), /folded blue map/);
    await home(p);
    await command('What helped Kit settle during the fire drill?');
    await wait('[data-do=passage-0]');
    await click('passage-0');
    assert.match(await p.locator('mark').innerText(), /blue map/);
    await click('edit-note');
    await fill('#draft', note.replace('blue', 'green'));
    await click('review');
    await click('confirm');
    await click('note-history');
    await p.getByText('Previous', { exact: true }).waitFor();
    await refreshToLogin();
    await submit();
    await wait('.care-day');
    await click('account');
    assert.equal(await p.locator('.profile-name').innerText(), 'alex');
    await click('back');
    await signOut();
    await login();
    await click('notes');
    await click('handoff-notes');
    await click('note-0');
    assert.match(await p.locator('#app').innerText(), /green map/);
    await signOut();
    const personal = async () => {
      await wait('.personal-day');
      await p.getByRole('button', { name: 'Care recipients' }).waitFor();
      assert.equal(await p.locator('.care-person').count(), 0);
      assert.doesNotMatch(await p.locator('#app').innerText(), /admin|Odel|Zoya|Temi|choose a profile/i);
      assert.equal(await p.locator('h1').innerText(), 'Hello, Morgan');
      assert.equal(await p.locator('[data-do=pdf-list]').innerText(), 'All Documents');
    };
    await login('admin', adminPass);
    await personal();
    await click('account');
    assert.equal(await p.locator('.profile-name').innerText(), 'Morgan');
    await click('back');
    await checkHome();
    await p.getByRole('button', { name: 'Care recipients' }).press('Enter');
    assert.equal(await p.locator('.care-person').count(), 3);
    assert.doesNotMatch(await p.locator('#app').innerText(), /admin|Morgan/i);
    await p.setViewportSize({ width: 320, height: 568 });
    await p.getByRole('button', { name: /Odel/ }).press('Enter');
    await wait('.care-person[aria-expanded=true]');
    assert.equal(await p.locator('.care-person').count(), 3);
    assert.match(await p.locator('h1').innerText(), /Care recipients/);
    assert.equal(await p.locator('.home').count(), 0);
    assert.equal(await p.locator('.scroll').evaluate(el => el.scrollWidth - el.clientWidth), 0);
    await click('notes');
    assert.match(await p.locator('.identity').innerText(), /Odel Fennick · SIM-043/);
    assert.doesNotMatch(await p.locator('#app').innerText(), /Temi|Zoya|All Documents/);
    await click('back');
    await p.getByRole('button', { name: /Temi/ }).click();
    await p.getByRole('button', { name: /Temi/, expanded: true }).waitFor();
    assert.equal(await p.locator('.care-person[aria-expanded=true]').count(), 1);
    await p.setViewportSize({ width: 390, height: 844 });
    await click('account');
    assert.equal(await p.locator('.profile-name').innerText(), 'Morgan');
    await click('back');
    await p.getByRole('button', { name: 'Home', exact: true }).click();
    await personal();
    await refreshToLogin();
    await fill('#login [name=username]', 'admin');
    await p.locator('#login [type=submit]').click();
    assert.equal(await p.locator('#login [name=password]:invalid').count(), 1);
    // Simulate the earlier server response that exposed the username and owner in a picker.
    await p.route('**/api/start', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      delete json.selfId;
      delete json.features.adminDemo;
      delete json.notes;
      Object.assign(json, { selection: true, child: null });
      await route.fulfill({ response, json });
    }, { times: 1 });
    await submit('admin', adminPass);
    await personal();
    assert.equal(await p.locator('h1').innerText(), 'Hello, Morgan');
    await click('notes');
    await p.getByText('No notes yet.').waitFor();
    // Loading the local workspace in another tab ends the shared session.
    const other = await p.context().newPage();
    await other.goto(url);
    await entry();
    assert.doesNotMatch(await p.locator('body').innerText(), /Kit|Sam|\bMorgan\b|green map/);
    await other.close();
    await login();
    await wait('.care-day');
    await checkHome();
    await signOut();
    // A caregiver-only account can have several records but no personal notebook.
    const response = p.waitForResponse(new URL('api/start', url).href);
    await login();
    const { generation } = await (await response).json();
    await wait('.care-day');
    const added = await p.request.post(new URL('api/profile', url).href, {
      headers: { 'X-Florence': '1' },
      data: { generation, name: 'Kit' },
    });
    assert.ok(added.ok());
    await refreshToLogin();
    await submit();
    await wait('.care-day');
    assert.match(await p.locator('h1').innerText(), /Hello, alex/);
    assert.equal(await p.locator('.care-person, .fc-start').count(), 0);
    await click('account');
    assert.equal(await p.locator('.profile-name').innerText(), 'alex');
    await click('back');
    await click('notes');
    await p.getByRole('button', { name: /Kit 02/ }).click();
    await p.getByText('No notes yet.').waitFor();
    await home(p);
    await click('recipients');
    await p.getByRole('button', { name: /Kit 01/ }).click();
    await click('notes');
    await click('note-0');
    assert.match(await p.locator('#app').innerText(), /green map/);
    await signOut();
    await login('admin', pass);
    await p.getByText('Check your username and password and try again.').waitFor();
    assert.equal(await p.locator('#login [name=password]').inputValue(), '');
    assert.doesNotMatch(await p.locator('body').innerText(), /Kit|Sam|\bMorgan\b|green map/);
    assert.deepEqual(errors, []);
    console.log('Mobile login, review, persistence, evidence, history and sign-out passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
