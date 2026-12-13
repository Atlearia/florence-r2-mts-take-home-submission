const assert = require('node:assert/strict');

module.exports = async function care({ p, btn, act, see, content, audit }) {
  const draft = p.locator('#draft');
  const clickRow = async (name) => p.getByRole('button', { name }).first().press('Enter');
  const inspect = async (...steps) => {
    for (const key of steps) {
      await act(key);
      await audit();
    }
  };
  const hasNo = async (regex) => assert.doesNotMatch(await content(), regex);
  const reset = async () => {
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await act('reset', 'setup-care');
  };
  assert.equal(await p.locator('nav button').count(), 0);
  assert.equal(await p.locator('.today .row').count(), 2);
  await inspect('florence', 'display', 'setting-large', 'setting-still', 'today');
  await act('florence', 'display', 'setting-large', 'setting-still', 'today');

  // Editing a prefilled form cannot silently change the profile or the previously sent form.
  await inspect('form-school', 'doc-edit-prefers');
  assert.equal(await p.locator('input[name="name"]').count(), 0);
  await p.getByLabel('After').fill('A quiet room');
  await act('doc-apply');
  await see('A quiet room');
  await inspect('back', 'doc-discard');
  await see('Due today');
  await act('form-school');
  await hasNo(/quiet room/);
  await inspect('doc-review', 'doc-send', 'documents', 'document-1');
  await see('Call the equipment desk');
  await act('back', 'forms', 'form-school');
  assert.equal(await btn('doc-send').count(), 0);
  await act('today');
  await hasNo(/School form/);
  await inspect('florence', 'record', 'profile', 'edit-profile');
  await p.getByLabel('Mobility').fill('Walker for outings');
  await act('paper-review');
  await see('Uses a walker');
  await see('Walker for outings');
  await act('paper-confirm', 'back', 'florence', 'tasks', 'forms', 'form-intake');
  await see('Walker for outings');
  await inspect('back', 'form-school', 'copy-0');
  await see('Uses a walker');
  await hasNo(/Walker for outings/);

  // A fictional document yields suggestions only after the selected person and text are reviewed.
  await inspect('back', 'documents', 'samples', 'sample-0');
  await see('Appointment');
  await act('back', 'back');
  await hasNo(/Appointment letter/);
  await act('samples', 'sample-0', 'add-sample');
  await see('Therapy appointment');
  assert.equal(await p.locator('.row').count(), 2);
  await clickRow(/Therapy appointment/);
  await act('plan');
  assert.equal(await p.locator('#event-date').inputValue(), '2026-03-12');
  assert.equal(await p.locator('#event-time').inputValue(), '11:00');

  // The exact question survives a round trip through a source.
  await reset();
  await inspect('type', 'examples', 'example-0');
  assert.equal(await p.locator('.fc').count(), 0);
  assert.equal(await draft.inputValue(), 'What helped Kit during the fire drill?');
  await inspect('review', 'source-1');
  await see('folded blue map');
  await act('back');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.do), 'source-1');
  await act('back');
  await draft.fill('What is the room number?');
  await act('review');
  await see('No matching record');
  await hasNo(/blue map/);
  await act('back');
  await draft.fill('Is it safe?');
  await act('review');
  await see('Needs clinical review');
  await inspect('search');
  await p.locator('#query').fill('blue map');
  assert.equal(await p.locator('#results button').count(), 1);
  await act('source-1', 'back');
  assert.equal(await p.locator('#query').inputValue(), 'blue map');
  await act('back', 'back', 'back');
  await inspect('florence', 'record', 'activity');
  await see('Past questions');

  // Multiple appointments from one note remain independently reviewable.
  await reset();
  await act('type');
  const note =
    'Dentist appointment Friday at 3 pm. Therapy appointment Wednesday at 1 pm. Remind me to call Dr. Rose tomorrow.';
  await draft.fill(note);
  await act('review', 'confirm');
  await see('Call Dr. Rose');
  await clickRow(/Therapy appointment/);
  await inspect('plan');
  assert.equal(await p.locator('#event-date').inputValue(), '2026-03-11');
  assert.equal(await p.locator('#event-time').inputValue(), '13:00');
  await inspect('calendar-review', 'calendar-confirm', 'revision-0-1');
  await see('Dentist appointment');
  await act('back', 'back', 'florence', 'tasks', 'followups');
  await see('Dentist appointment');
  await hasNo(/Therapy appointment/);
  await act('back', 'back', 'florence', 'record', 'notes', 'note-0', 'edit-note');
  await draft.fill('Do not call Dr. Rose. Bring <bag> tomorrow.');
  await act('review');
  await see('Before');
  await see('After');
  await act('confirm', 'today', 'florence', 'tasks', 'followups');
  await see('Bring <bag>');
  await hasNo(/Dentist|Dr. Rose/);
  await clickRow(/Bring/);
  await inspect('finish', 'reopen');
  await act('back', 'back', 'calendar', 'calendar-event-1', 'revision-0-1');
  await see('Previous note');
  await see('Therapy appointment');
  await hasNo(/Bring/);

  // Invalid pickup changes never become unrelated notes.
  await reset();
  await act('trip', 'change');
  await draft.fill('Pickup at 3.');
  await act('review');
  assert.equal(await btn('confirm').count(), 0);
  await draft.fill('Pickup at 3 pm.');
  await act('review', 'confirm', 'record', 'trip');
  await see('3 pm.');
  await act('back', 'back');
  await see('3:00 pm');
  await act('type', 'examples', 'example-3', 'review');
  assert.equal(await p.getByLabel('To', { exact: true }).inputValue(), 'intake@elm.example');
  await inspect(
    'mail-review',
    'mail-send',
    'mail-inbox',
    'mail-enable',
    'mail-open-1',
    'mail-respond',
  );
  await reset();
  await inspect('calendar', 'calendar-event-0', 'calendar-copy-0', 'calendar-approve-0');
  await reset();
};
