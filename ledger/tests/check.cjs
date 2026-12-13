const { chromium } = require('playwright'),
  { AxeBuilder } = require('@axe-core/playwright'),
  path = require('path'),
  assert = require('node:assert/strict'),
  { pathToFileURL } = require('url');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
(async () => {
  const br = await chromium.launch({ channel: 'chrome', headless: true });
  const errs = [];
  let tested = 0;
  for (const width of [320, 390, 1280]) {
    const ctx = await br.newContext({
      viewport: { width, height: width === 320 ? 600 : width === 390 ? 844 : 900 },
      reducedMotion: 'reduce',
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(2300);
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('request', (e) => {
      if (!e.url().startsWith('file:')) errs.push(e.url());
    });
    await p.goto(url);
    await p.evaluate(() => document.fonts.ready);
    const app = await p.locator('#app').boundingBox();
    assert.equal(app.width, width === 320 ? width : Math.min(width - 48, 390));
    assert.equal(app.x, (width - app.width) / 2);
    if (width === 320) assert.equal(app.y, 0);
    else assert(app.y > 12, 'Leave room for the phone frame');
    const btn = (name) => p.locator('[data-do="' + name + '"]').first();
    const content = () => p.locator('#app').innerText();
    const see = async (t) => assert((await content()).includes(t), t);
    const view = async () => {
      assert.doesNotMatch(await content(), /\b(?:demo|preview|simulate|practice only)\b/i);
      let state = await p.evaluate(() => {
        let s = $('.scroll');
        return [
          page,
          s ? s.scrollWidth - s.clientWidth : 0,
          document.body.scrollWidth - window.innerWidth,
          $$('svg').filter((e) => e.innerHTML === 'undefined').length,
        ];
      });
      if (state.slice(1).some((v) => v > 0)) errs.push({ width, state });
      tested++;
    };
    const act = async (...steps) => {
      for (const key of steps) {
        let el = btn(key);
        await el.focus();
        await p.keyboard.press('Enter');
        await view();
      }
    };
    let audited = new Set();
    const audit = async () => {
      let name = await p.evaluate(() => page);
      if (audited.has(name) || width !== 1280) return;
      audited.add(name);
      let report = await new AxeBuilder({ page: p })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      for (let v of report.violations)
        errs.push([name, v.id, v.nodes[0].target, v.nodes[0].failureSummary]);
    };
    await view();
    await audit();
    await act('setup-care');
    await audit();

    await audit();
    await see('1:30 pm');
    await act('type');
    await audit();
    assert.equal(await p.locator('#draft').inputValue(), '');
    await p.locator('#draft').fill('Pickup at 2:30 pm.');
    await act('review');
    await audit();
    await see('2:30 pm');
    await see('1:30 pm');
    await act('back', 'back');
    await see('Discard draft?');
    await act('back');
    assert.equal(await p.locator('#draft').inputValue(), 'Pickup at 2:30 pm.');
    await act('back', 'discard');
    await see('1:30 pm');
    await act('type');
    assert(await btn('review').isDisabled());
    await p.locator('#draft').fill('Pickup at 2:30 pm.');
    await act('review', 'confirm');
    await audit();
    await see('Pickup updated');
    await act('history');
    await audit();
    await see('2:30 pm');
    await see('1:30 pm');
    await p.locator('summary').first().focus();
    await p.keyboard.press('Enter');
    await see('Author');
    await see('Event');
    await act('ride');
    await see('2:30 pm');
    await see('Kit');
    await see('North Transit');
    await audit();
    await act('send');
    await audit();
    await see('Waiting for reply');
    await act('tasks');
    await audit();
    await see('Waiting');
    await act('reply');
    await see('Ride confirmed');
    await act('people');
    await audit();
    await act('person-0');
    await audit();
    assert(await btn('preview').isDisabled());
    await act('pick-1', 'back', 'person-1');
    assert(await btn('preview').isDisabled());
    await act('back', 'person-0', 'pick-0', 'pickup-source');
    assert.equal(await btn('ride').count(), 0);
    await act('back', 'preview');
    await audit();
    await see('2:30 pm');
    await see('Alex Park');
    assert(!/notebook|drill|1:30 pm|2:15 pm/i.test(await content()));
    await act('share');
    await audit();
    await see('Handoff saved');
    await act('read-0', 'today');
    await see('Confirmed');
    await see('Received');
    await see('2:30 pm');
    await act('florence', 'record');
    await audit();
    await act('trip');
    await audit();
    await act('change');
    await p.locator('#draft').fill('Pickup at 3:30 pm.');
    await act('review', 'confirm', 'ride');
    await see('3:30 pm');
    await see('Update ride');
    await act('back', 'back', 'circle');
    await audit();
    await act('person-1', 'pick-0', 'preview');
    await see('Jo Rivera');
    await see('3:30 pm');
    assert(!(await content()).includes('2:30 pm'));
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await audit();
    assert(!/Alex|Jo Rivera|Kit|Pickup|3:30/.test(await p.locator('#app').innerHTML()));
    await p.keyboard.press('Escape');
    await see('Locked');
    await act('reset', 'setup-care', 'type');
    await p.locator('#draft').fill('Bring <bag>');
    await act('review', 'confirm');
    await see('Bring <bag>');
    await act('today');
    await see('1:30 pm');
    await p.reload();
    await act('setup-care');
    await require('./calendar.cjs')(p);
    await require('./mail.cjs')(p);
    await require('./care.cjs')({ p, btn, act, see, content, audit });
    await require('./paperwork.cjs')({ p, btn, act, see, content, audit });
    console.log('Keyboard and state tests', width, 'passed. Axe screens', audited.size);
    await ctx.close();
  }
  const landscape = await br.newPage({ viewport: { width: 844, height: 390 } });
  await landscape.goto(url);
  await landscape.locator('[data-do="setup-care"]').click();
  assert.ok((await landscape.locator('#app h1').boundingBox()).y >= 0);
  await landscape.close();
  const p = await br.newPage({ viewport: { width: 390, height: 780 } });
  await p.goto(url);
  await p.locator('[data-do="setup-care"]').click();
  await p.locator('.fc-toggle').click();
  await require('../../tests/profile-navigation.cjs').signOut(p);
  await p.waitForTimeout(1400);
  assert(!/Kit|Pickup|Elm Centre/.test(await p.locator('#app').innerHTML()));
  await br.close();
  console.log('Screens checked', tested, JSON.stringify(errs));
  assert.equal(errs.length, 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
