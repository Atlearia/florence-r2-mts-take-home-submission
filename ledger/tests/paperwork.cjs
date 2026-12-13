const assert = require('node:assert/strict');

module.exports = async function paperworkChecks({ p, btn, act, see, content, audit }) {
  const editor = p.locator('#doc-input');
  const reset = async () => {
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await act('reset', 'setup-care');
  };
  const sent = () => p.evaluate(() => state.sentForms.length);
  const no = async (key) => assert.equal(await btn(key).count(), 0, key);
  const focus = async (key) =>
    assert.equal(await p.evaluate(() => document.activeElement.dataset.do), key);
  const download = async (action, filename) => {
    const [file] = await Promise.all([p.waitForEvent('download'), act(action)]);
    assert.equal(file.suggestedFilename(), filename);
    assert.equal(await file.failure(), null);
  };

  await act('type');
  for (const request of [
    'Prepare the intake and school forms',
    'Draft a letter to another doctor',
    'Fill out the school form for Jo',
  ]) {
    await p.locator('#draft').fill(request);
    await act('review');
    await see('Forms');
    await no('doc-review');
    await act('back');
  }
  await p.locator('#draft').fill('Start a support application.');
  await act('review');
  await see('What support do you need?');
  await see('Written instructions');
  await no('doc-review');
  await no('doc-download');
  assert.doesNotMatch(await p.locator('#app').innerHTML(), /Uses a walker|2017/);
  await act('doc-edit-support');
  assert(await btn('doc-apply').isDisabled());
  await editor.fill('   ');
  assert(await btn('doc-apply').isDisabled());
  await editor.fill('Quiet breaks <indoors>');
  await p.keyboard.press('Escape');
  await see('Discard change?');
  await act('back');
  assert.equal(await editor.inputValue(), 'Quiet breaks <indoors>');
  await act('doc-apply');
  await focus('doc-edit-support');
  await see('Quiet breaks <indoors>');
  await act('doc-undo');
  await no('doc-review');
  await act('doc-edit-support', 'doc-example', 'doc-apply', 'doc-edit-prefers');
  await editor.fill('Written instruction');
  assert.equal(await p.locator('.doc-prior mark').textContent(), 's');
  await act('doc-apply', 'doc-undo');
  await see('Written instructions');
  await act('doc-edit-prefers', 'doc-example');
  await see('Before');
  await see('After');
  await act('doc-apply');
  await see('in large print');
  await focus('doc-edit-prefers');
  assert.equal(await p.evaluate(() => profile().prefers), 'Written instructions');
  await download('doc-download', 'florence-document.docx');
  assert.equal(await sent(), 0);
  await act('doc-review', 'doc-edit-address');
  await editor.fill('two@example.org, other@example.org');
  await act('doc-apply');
  await no('doc-send');
  await act('doc-recipient-doctor', 'doc-apply', 'back');
  await see('Dr. Ellis');
  assert.equal(await p.evaluate(() => state.formDraft.review), null);
  await act('doc-review', 'doc-edit-body');
  await editor.fill('Hello,\n\nPlease review this copy.\nThanks!');
  await act('doc-apply', 'doc-edit-subject');
  await editor.fill('Updated <request>');
  await act('doc-apply');
  await see('Updated <request>');
  assert.equal(await sent(), 0);
  await act('doc-send');
  await see('Email saved locally');
  await no('doc-send');
  assert.equal(await sent(), 1);
  await act('copy-0');
  await see('ellis@birch.example');
  await see('Please review this copy.');
  await see('Updated <request>');
  await see('in large print');
  await see('A quiet space during breaks');
  await download('doc-eml', 'florence-local.eml');
  assert.equal(await p.evaluate(() => state.mail.enabled), false);
  await act('back', 'today', 'florence', 'tasks', 'mail');
  await p.getByText('Saved emails', { exact: true }).press('Enter');
  await act('mail-open-0', 'copy-0');
  await see('Updated <request>');

  // Start again from a document, then exercise a stale profile revision at confirmation.
  await reset();
  await act(
    'florence', 'record',
    'documents',
    'forms',
    'form-school',
    'doc-edit-mobility',
    'doc-example',
    'doc-apply',
    'doc-review',
  );
  await p.evaluate(() => state.profiles.push({ ...profile(), mobility: 'Uses crutches' }));
  await act('doc-send');
  await audit();
  await see('Details changed');
  await no('doc-send');
  assert.equal(await sent(), 0);
  await act('doc-refresh', 'doc-undo');
  await see('Uses crutches');
  await act('doc-review');
  await p.evaluate(() => {
    state.formDraft.email.address = 'changed@other.example';
  });
  await act('doc-send');
  assert.equal(await sent(), 0);
  await no('doc-send');

  // A redirected send cannot complete the request, even after a thread reorder.
  await reset();
  await act(
    'form-school',
    'doc-review',
    'doc-edit-address',
    'doc-recipient-doctor',
    'doc-apply',
    'doc-send',
    'today',
  );
  await see('Due today');
  await act(
    'florence', 'tasks',
    'mail',
    'mail-enable',
    'mail-open-1',
    'form-intake',
    'doc-review',
    'doc-edit-address',
    'doc-recipient-doctor',
    'doc-apply',
    'doc-send',
    'today',
    'florence', 'tasks',
    'mail',
  );
  await see('Reply by Mar 12');
  await act('mail-open-2', 'form-intake', 'doc-review', 'doc-send', 'today', 'florence', 'tasks', 'mail');
  assert.doesNotMatch(await content(), /Reply by Mar 12/);
  await act('mail-open-0', 'mail-receive');
  await p.getByText('Earlier emails').press('Enter');
  await act('copy-2');
  await see('intake@elm.example');
  await act('back', 'mail-inbox', 'mail-disable', 'back', 'florence', 'record', 'documents', 'filed-1', 'copy-1');
  await see('ellis@birch.example');
  await see('Intake form');

  await reset();
  await act(
    'florence',
    'display',
    'setting-large',
    'setting-still',
    'today',
    'florence', 'tasks',
    'forms',
    'form-letter',
    'doc-edit-letter',
  );
  await editor.fill('A'.repeat(250) + '\n<example> & 🎨');
  await act('doc-apply', 'doc-review');
  assert.equal(await p.evaluate(() => document.getAnimations().length), 0);
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.doesNotMatch(await p.locator('#app').innerHTML(), /Kit|Ellis|example|AAAA/);
  assert.equal(await p.evaluate(() => state), null);
  await act('reset', 'setup-care');
  assert.equal(await sent(), 0);
  await act('florence', 'display', 'setting-large', 'setting-still', 'today');
};
