const assert = require('node:assert/strict');

module.exports = async function testMail(p) {
  const button = (key) => p.locator(`[data-do="${key}"]`).first();
  const act = async (...keys) => {
    for (const key of keys) await button(key).press('Enter');
  };
  const content = () => p.locator('#app').innerText();
  const field = (name) => p.getByRole('textbox', { name, exact: true });
  const priority = () => p.evaluate(() => mail.next());

  // The writer is available without reading the inbox.
  await act('florence', 'tasks', 'mail');
  assert.equal(await priority(), '');
  assert.doesNotMatch(await content(), /Bus pass|Intake form/);
  await act('mail-write');
  assert.equal(await field('To').inputValue(), '');
  assert.equal(await field('Message').inputValue(), '');
  await field('To').fill('missing-address');
  await act('mail-review');
  assert.equal(await button('mail-send').count(), 0);
  await act('back', 'mail-enable');
  assert.match(await content(), /Reply by Mar 12/);
  assert.match(await priority(), /Intake form/);

  // Editing a recipient must leave the original request open.
  await act('mail-open-0', 'form-intake');
  assert.match(await content(), /Elm Centre/);
  await act('back', 'mail-respond');
  assert.match(await field('Message').inputValue(), /secure link/);
  await field('To').fill('demo@other.example');
  await field('Subject').fill('Request <draft>');
  await field('Message').fill('First version');
  await act('mail-review');
  assert.match(await content(), /demo@other.example/);
  assert.equal(await p.locator('.line span').first().innerText(), 'To');
  assert.match(await content(), /Request <draft>/);
  assert.equal(await button('mail-receive').count(), 0);
  await p.keyboard.press('Escape');
  assert.equal(await field('Message').inputValue(), 'First version');
  const body = 'New version\n\n<message> & details';
  await field('Message').fill(body);
  await act('mail-review');
  assert.equal(await p.locator('.paperwork').textContent(), body);
  assert.doesNotMatch(await content(), /First version/);
  await act('mail-send');
  assert.equal(await p.locator('.paperwork').textContent(), body);
  assert.equal(await button('mail-send').count(), 0);
  await act('mail-inbox');
  assert.match(await priority(), /Intake form/);

  // Answer the request, then follow up with the other sender.
  await act('mail-open-1', 'mail-respond', 'mail-review', 'mail-send');
  assert.match(await priority(), /Bus pass/);
  await act('mail-receive');
  assert.match(await content(), /Reply template/);
  await act('mail-inbox');
  await p.getByRole('button', { name: /Bus pass/ }).press('Enter');
  await act('mail-respond');
  assert.match(await field('Message').inputValue(), /following up on Kit’s bus pass/);
  await act('mail-review', 'mail-send', 'mail-receive');
  assert.equal(await priority(), '');

  // Closing access also clears prior screens and pending previews.
  await act('mail-inbox', 'mail-disable');
  assert.equal(await priority(), '');
  assert.equal(await p.evaluate(() => state.activity.some((e) => e.action.startsWith('Email'))), false);
  await act('mail');
  assert.doesNotMatch(await p.locator('#app').innerHTML(), /Bus pass|Intake form|other\.example/);
  await act('mail-enable', 'mail-open-0', 'mail-respond', 'mail-review');
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.doesNotMatch(await p.locator('#app').innerHTML(), /Kit|elm\.example|intake/i);
  await act('reset', 'setup-care');
  assert.equal(await priority(), '');
};
