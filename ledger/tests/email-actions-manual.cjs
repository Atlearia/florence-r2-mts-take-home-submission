const assert = require('node:assert/strict');

// Starts at Today in a fresh demo. Uses only keyboard input until the final tap.
module.exports = async function checkManual(p) {
  const button = (key) => p.locator(`[data-do="${key}"]`).first();
  const field = (name) => p.getByRole('textbox', { name, exact: true });
  const command = field('Try a command');
  const delivery = () =>
    p.evaluate(() => [
      state.mail.threads.length,
      state.activity.length,
      state.gmailSent.length,
      state.mail.enabled,
    ]);
  for (const key of ['florence', 'tasks', 'mail', 'mail-commands']) await button(key).press('Enter');
  for (const turn of [
    'Open compose',
    'To alex@example.org',
    'Subject A quick check',
    'Message Hi Alex.',
  ]) {
    await command.fill(turn);
    await command.press('Enter');
  }
  assert.equal(await field('Subject').inputValue(), 'A quick check');
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await field('Subject').fill('Revised question');
  assert.equal(await p.evaluate(() => state.mail.draft.subject), 'Revised question');
  assert.equal(await field('To').inputValue(), 'alex@example.org');
  assert.equal(await field('Message').inputValue(), 'Hi Alex.');
  assert.ok(!(await command.isVisible()) || !(await command.isEditable()));

  await button('mail-review').press('Enter');
  assert.equal(await button('gmail-review').count(), 0);
  assert.equal(await p.locator('.paperwork').textContent(), 'Hi Alex.');
  await p.keyboard.press('Escape');
  await field('Message').fill('Hi Alex.\n\nPlease confirm.');
  assert.equal(await p.evaluate(() => state.mail.preview), null);
  assert.equal(await button('mail-send').count(), 0);
  await button('mail-review').press('Enter');
  assert.equal(await button('gmail-review').count(), 0);
  assert.equal(await p.locator('.paperwork').textContent(), 'Hi Alex.\n\nPlease confirm.');
  assert.deepEqual(await delivery(), [0, 0, 0, false]);

  await button('mail-send').click();
  assert.deepEqual(await delivery(), [1, 1, 0, false]);
  assert.deepEqual(
    await p.evaluate(() => {
      const { address, subject, body } = state.mail.threads[0];
      return [address, subject, body, state.activity[0].action];
    }),
    ['alex@example.org', 'Revised question', 'Hi Alex.\n\nPlease confirm.', 'Email saved locally'],
  );
  assert.equal(await button('mail-send').count(), 0);
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.doesNotMatch(await p.locator('body').innerText(), /alex@example|Revised question|Hi Alex/);
  await button('reset').press('Enter');
  await button('setup-care').press('Enter');
  assert.deepEqual(await delivery(), [0, 0, 0, false]);
};
