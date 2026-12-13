// Exercise the connected screen adapter in Chrome without a model or live records.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('../ledger/node_modules/playwright');
let browser, page;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
  page = await browser.newPage();
  const source = await readFile(
    new URL('../florence/web/screen-actions.js', import.meta.url),
    'utf8',
  );
  await page.route('**/*', (route) => route.abort());
  await page.setContent('<main id="app"></main>');
  await page.evaluate(async (script) => {
    const { captureScreen } = await import(
      'data:text/javascript;charset=utf-8,' + encodeURIComponent(script)
    );
    window.capture = captureScreen;
    window.appRoot = document.querySelector('#app');
    window.clicked = [];
    document.addEventListener('click', (event) =>
      clicked.push(event.target.closest('button')?.dataset.do),
    );
  }, source);
});
after(async () => browser?.close());

test('appointment context reports the actual controls and HTML requirements, without their values', async () => {
  const form = await page.evaluate(() => {
    appRoot.innerHTML = `
      <label>Care recipient<select id="event-recipient" disabled><option>Private name</option></select></label>
      <label>Appointment<input id="event-title" value="Private title" required></label>
      <label>Date<input id="event-date" type="date" value="2030-01-01" required></label>
      <label>Time<input id="event-time" type="time" value="10:30" required></label>
      <label>Reminder<select id="event-reminder"><option>Private reminder</option></select></label>
      <label hidden>Subject<input required></label>
      <div inert><label>To<input></label></div>
      <details><summary>Other</summary><label>Message<textarea></textarea></label></details>`;
    return capture().fields;
  });
  assert.deepEqual(form, [
    { label: 'Care recipient', type: 'select', required: false, disabled: true },
    { label: 'Appointment', type: 'text', required: true, disabled: false, id:'f1', filled:true },
    { label: 'Date', type: 'date', required: true, disabled: false, id:'f2', filled:true },
    { label: 'Time', type: 'time', required: true, disabled: false, id:'f3', filled:true },
    { label: 'Reminder', type: 'select', required: false, disabled: false },
  ]);
});

test('mail, note and PDF forms disclose only static field labels and respect a modal', async () => {
  const result = await page.evaluate(() => {
    appRoot.innerHTML = `
      <label>To<input type="email" value="private@example.test" required></label>
      <label>Subject<input value="Private subject" aria-required="true"><small>Private hint</small></label>
      <label><span class="sr">Message</span><textarea required>Private draft</textarea></label>
      <textarea id="draft" aria-label="Write a note">Private note</textarea>
      <fieldset disabled><label>Category<select><option>Private category</option></select></label></fieldset>
      <label for="doc-input">Your answer</label><input id="doc-input" aria-disabled="true">
      <textarea id="pdf-text" aria-label="Private heading">Private proposal</textarea>
      <dialog><label>Pace<select><option>Private option</option></select></label></dialog>`;
    const form = capture().fields;
    const dialog = appRoot.querySelector('dialog');
    dialog.showModal();
    const modal = capture().fields;
    dialog.close();
    return { form, modal };
  });
  assert.deepEqual(result.form, [
    { label: 'To', type: 'email', required: true, disabled: false },
    { label: 'Subject', type: 'text', required: true, disabled: false },
    { label: 'Message', type: 'textarea', required: true, disabled: false },
    { label: 'Write a note', type: 'textarea', required: false, disabled: false },
    { label: 'Category', type: 'select', required: false, disabled: true },
    { label: 'Your answer', type: 'text', required: false, disabled: true },
    { label: 'Selected PDF field', type: 'textarea', required: false, disabled: false },
  ]);
  assert.deepEqual(result.modal, [{ label: 'Pace', type: 'select', required: false, disabled: false }]);
});

test('credential fields, chats, test inputs and untrusted labels never become form context', async () => {
  const fields = await page.evaluate(() => {
    appRoot.innerHTML = `
      <form><label>To<input type="email"></label><label>Subject<input type="password"></label></form>
      <label>Appointment<input name="api_key"></label>
      <label>To<input autocomplete="username"></label>
      <label>Time<input autocomplete="one-time-code"></label>
      <label>Subject<input type="password"></label>
      <div class="fc"><aside><label>Message<textarea id="test-speech"></textarea></label></aside></div>
      <div class="panel fc-input"><label>Subject<input></label></div>
      <textarea id="ask-text" aria-label="Message"></textarea>
      <label>Private custom name<input title="Private hint"></label>
      <input aria-label="Private dynamic data" placeholder="Private placeholder">
      <label style="visibility:hidden">Time<input type="time"></label>`;
    return capture().fields;
  });
  assert.deepEqual(fields, []);
});

test('only live controls and safe labels reach the model, never a draft or action key', async () => {
  const result = await page.evaluate(() => {
    clicked.length = 0;
    appRoot.innerHTML = `
      <button data-do="pdf-edit">Edit</button>
      <button data-do="pdf-download">Download PDF</button>
      <button data-do="pdf-zoom" aria-label="Zoom PDF"></button>
      <button data-do="pdf-review">Review draft</button>
      <button data-do="pdf-save">Approve</button>
      <button data-do="mail-send">Send</button>
      <button data-do="calendar-confirm">Save</button>
      <button data-do="confirm">Confirm</button>
      <button data-do="discard">Discard</button>
      <button data-do="unknown">Unsupported</button>
      <button data-do="calendar" disabled>Calendar</button>
      <button data-do="recipients" hidden>Recipients</button>
      <div inert><button data-do="notes">Notes</button></div>
      <button style="visibility:hidden" data-do="mail">Email</button>
      <details><summary>Templates</summary><button data-do="pdf-open-SIM-011"><strong>Hidden document</strong></button></details>
      <button data-do="note-123">Private note wording</button>
      <button data-do="mail-open-6" aria-label="Private email">Private message</button>
      <button data-do="doc-edit-body" aria-label="Private draft">
        <span class="doc-label">Body</span><span class="doc-value">Private draft</span>
      </button>
      <button data-do="passage-0">View source</button>
      <textarea>Private draft text</textarea>`;
    const screen = capture();
    const token = screen.controls.find((c) => /Download/.test(c.label)).id;
    const attempted = [
      screen.invoke('pdf-save'),
      screen.invoke('button'),
      screen.invoke(token),
      screen.invoke(token),
    ];
    return { controls: screen.controls, separate: screen.separateControls, attempted, clicked };
  });
  assert.deepEqual(result.attempted, [false, false, true, false]);
  assert.deepEqual(result.clicked, ['pdf-download']);
  assert.deepEqual(result.separate, [
    'Approve and save the PDF revision',
    'Send the reviewed email',
    'Save the reviewed appointment',
    'Confirm the reviewed note',
    'Discard the current draft',
  ]);
  assert.deepEqual(
    result.controls.map((c) => c.label),
    [
      'Edit the open PDF document',
      'Download the open PDF document',
      'Zoom PDF',
      'Review PDF draft changes',
      'Expand Templates',
      'Open note 1',
      'Open email 1',
      'Edit field Body',
      'View source 1',
    ],
  );
  assert.doesNotMatch(JSON.stringify(result.controls), /Private|pdf-edit|pdf-download|SIM-011|123/);
});

test('field updates respect native validation, concurrent edits, and one-use IDs', async () => {
  const result = await page.evaluate(() => {
    appRoot.innerHTML = `
      <label>Date<input id="event-date" type="date" min="2030-01-01" value="2030-03-01"></label>
      <label>Appointment<input id="event-title" maxlength="24"></label>
      <label>Subject<input readonly></label>
      <input id="query" type="search" aria-label="Search records">
      <button data-do="calendar-review">Review</button>`;
    const events = [];
    appRoot.oninput = appRoot.onchange = event => events.push([event.type, event.target.value]);
    const screen = capture();
    const late = capture();
    const attempts = [
      screen.fill('f0','2029-08-05'), screen.fill('f0','invalid'),
      screen.fill('f1','a'.repeat(25)), screen.fill('f2','No'),
      screen.fill('f1','Studio time'), screen.invoke('c0'), screen.fill('f1','Other'),
      late.fill('f1','Overwrite'), capture().fill('f3','book club'),
    ];
    const hidden = capture();
    appRoot.querySelector('#event-title').hidden = true;
    attempts.push(hidden.fill('f1','Hidden'));
    return {attempts, events, date:appRoot.querySelector('#event-date').value};
  });
  assert.deepEqual(result.attempts, [false,false,false,false,true,false,false,false,true,false]);
  assert.equal(result.date,'2030-03-01');
  assert.deepEqual(result.events, [
    ['input','Studio time'],['change','Studio time'],['input','book club'],['change','book club'],
  ]);
});

test('combined edits validate every target before dispatching any field input', async () => {
  const result = await page.evaluate(() => {
    appRoot.innerHTML = `
      <label>Appointment<input id="event-title" required></label>
      <label>Time<input id="event-time" type="time" required></label>
      <label>Reminder<select id="event-reminder"><option value="0">Off</option>
      <option value="60">1 hour before</option></select></label>`;
    const events = [], screen = capture();
    appRoot.oninput = e => events.push(e.target.value);
    const draft = [{field:'Appointment',value:'Open house'}, {field:'Time',value:'12:60'}];
    const invalid = screen.fillMany(draft,true);
    const before = appRoot.querySelector('#event-title').value;
    draft[1].value = '12:45';
    draft.push({field:'Reminder',value:'60'});
    const valid = screen.fillMany(draft,true);
    const correction = capture().fillMany([{field:'f0',value:'New title'}, {field:'f1',value:'13:15'}]);
    const current = capture().fields.find(f=>f.label === 'Reminder').current_option;
    return {invalid,before,valid,correction,events,current,report:screen.result()};
  });
  assert.deepEqual(result.events,['Open house','12:45','60','New title','13:15']);
  assert.deepEqual([result.invalid,result.before,result.valid,result.correction],[false,'',true,true]);
  assert.equal(result.current,'1 hour before');
  assert.match(result.report,/Time = 12:45, Reminder = 1 hour before/);
  assert.doesNotMatch(result.report,/Open house/);
});

test('draft and PDF controls share their actual local routes, approvals remain separate', async () => {
  const result = await page.evaluate(() => {
    appRoot.innerHTML = `
      <button data-do="doc-edit-letter">Add answer</button>
      <button data-do="doc-apply">Apply change</button>
      <button data-do="doc-send">Save local copy</button>
      <button data-do="pdf-page-next">Next</button>
      <select id="pdf-history"><option>Current</option><option value="2">Earlier</option></select>
      <button data-do="pdf-save">Check save</button>`;
    const actions = [], pdf = [];
    const options = {onAction:key=>actions.push(key), onPdf:(key,val)=>pdf.push([key,val ?? null])};
    for(const c of capture().controls) capture(options).invoke(c.id);
    return {actions,pdf,separate:capture().separateControls};
  });
  assert.deepEqual(result.actions, ['doc-edit-letter','doc-apply']);
  assert.deepEqual(result.pdf, [['pdf-page-next',null],['pdf-history','2']]);
  assert.deepEqual(result.separate, ['Save local copy','Check save']);
});

test('scrolling past a fixed header makes the end of a long list actionable', async () => {
  const result = await page.evaluate(() => {
    clicked.length = 0;
    appRoot.innerHTML = '<header><button data-do="back">Back</button></header>' +
      '<section class="scroll" style="overflow:auto;height:160px">' +
      Array.from({length:145}, (_,i) =>
        '<button style="display:block;height:42px" data-do="note-'+i+'">Content</button>'
      ).join('') + '</section>';
    const section = appRoot.querySelector('section');
    const first = capture();
    section.scrollTop = section.scrollHeight;
    const last = capture();
    const late = first.invoke(first.controls.at(-1).id);
    const ok = last.invoke(last.controls.at(-1).id);
    return {late,ok,clicked,omitted:last.omitted,final:last.controls.at(-1).label};
  });
  assert.deepEqual(result,{late:false,ok:true,clicked:['note-144'],omitted:46,final:'Open note 145'});
});

test('a late proposal cannot act on another document or newly hidden or disabled control', async () => {
  const result = await page.evaluate(() => {
    clicked.length = 0;
    const button = '<button data-do="pdf-download">Download PDF</button>';
    const mutate = [
      (el) => el.replaceWith(el.cloneNode(true)),
      (el) => (el.disabled = true),
      (el) => (el.dataset.do = 'pdf-save'),
      (el) => (el.hidden = true),
      (el) => el.setAttribute('aria-disabled', 'true'),
      (el) => (el.style.opacity = 0),
      (el) => (el.closest('section').inert = true),
    ];
    const attempts = mutate.map((change) => {
      appRoot.innerHTML = '<section>' + button + '</section>';
      const screen = capture();
      change(appRoot.querySelector('button'));
      return screen.invoke(screen.controls[0].id);
    });
    return { attempts, clicked };
  });
  assert.ok(result.attempts.every((attempt) => !attempt));
  assert.deepEqual(result.clicked, []);
});

test('visible profile and document choices keep their actual indices and use the voice adapter', async () => {
  const result = await page.evaluate(() => {
    clicked.length = 0;
    appRoot.innerHTML = `
      <button data-do="today">Home</button>
      <button data-do="care-record-3"><strong>Zoya Elmwell</strong></button>
      <button data-do="pdf-person-5"><strong>Temi Dawnhill</strong></button>
      <button data-do="pdf-open-SIM-012"><strong>Specialist referral</strong></button>
      <button data-do="calendar-event-17">Private visit title</button>`;
    const routes = [];
    const options = {
      profileAt: i => 'profile-' + i,
      onHome: () => routes.push('home'),
      onSelect: (index, tool) => routes.push([index, tool]),
    };
    const labels = capture().controls.map(({ label }) => label);
    for (const id of capture().controls.map((c) => c.id)) capture(options).invoke(id);
    return { labels, routes, clicked, profile: capture(options).controls[1].profile };
  });
  assert.deepEqual(result.labels, [
    'Home tab',
    'Select profile Zoya Elmwell',
    'Browse PDFs for Temi Dawnhill',
    'Open PDF Specialist referral',
    'Open appointment 1',
  ]);
  assert.deepEqual(result.routes, ['home', [3, 'person'], [5, 'documents']]);
  assert.equal(result.profile, 'profile-3');
  assert.deepEqual(result.clicked, ['pdf-open-SIM-012', 'calendar-event-17']);
});

test('selects use a visible enabled option and an open voice dialog takes precedence', async () => {
  const result = await page.evaluate(() => {
    appRoot.innerHTML = `
      <button data-do="pdf-field-2" aria-label="Edit Name" aria-pressed="false"></button>
      <select id="pdf-field">
        <option disabled selected>Choose</option><option>Name</option>
        <option disabled>Fixed</option><option>Visit date</option>
      </select>
      <dialog class="v-panel"><select class="v-name"><option>Sarah</option><option>Alice</option></select>
        <button class="v-done">Done</button></dialog>`;
    const form = capture();
    const selected = [];
    appRoot.onchange = (event) => selected.push(event.target.value);
    const id = form.controls.find((c) => /Visit date/.test(c.label)).id;
    form.invoke(id);
    const stale = capture();
    const dialog = appRoot.querySelector('dialog');
    dialog.showModal();
    const modal = capture();
    modal.invoke(modal.controls.find((c) => /Alice/.test(c.label)).id);
    return {
      labels: form.controls.map((c) => c.label),
      modal: modal.controls.map((c) => c.label),
      oldClick: stale.invoke(stale.controls[0].id),
      selected,
    };
  });
  assert.deepEqual(result.labels, ['Edit PDF field Name', 'Edit PDF field Visit date']);
  assert.deepEqual(result.modal, [
    'Done with voice and playback preferences',
    'Select voice Alice',
  ]);
  assert.equal(result.oldClick, false);
  assert.deepEqual(result.selected, ['Visit date', 'Alice']);
});
