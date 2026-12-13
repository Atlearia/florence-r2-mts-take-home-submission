// Exercise the PDF action adapter with a synthetic list and a delayed export.
// The full Chrome viewer, PDF bytes and persistence are covered by forms.cjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPdfForms } from '../florence/web/pdf-forms.js';

function viewer(forms, exported, {library = false, delayedPage} = {}) {
  const calls = [], downloads = [], controls = new Map();
  const rows = forms.map(({id, visible = true}) => ({
    dataset: {do: 'pdf-open-' + id}, getClientRects: () => visible ? [{}] : [],
  }));
  const input = () => {
    const classes = new Set();
    return {
      classList: {
        add: name => classes.add(name), contains: name => classes.has(name),
        toggle: (name, state) => state ? classes.add(name) : classes.delete(name),
      },
      setAttribute(name, value) { this[name] = value; },
      scrollIntoView() {}, scrollTo() {}, focus() {},
    };
  };
  for (const key of ['#pdf-field', '#pdf-text', '#pdf-input', '#pdf-draft', '#pdf-diff',
    '.pdf-paper', '.pdf-page', '[data-do="pdf-zoom"]', '[data-do="pdf-chime"]']) controls.set(key, input());
  Object.assign(globalThis, {
    page: 'today', generation: 1,
    go: (next) => {
      globalThis.page = next;
      globalThis.generation++;
      controls.set('.pdf-page', input());
    },
    scrollContainer: () => ({scrollTop: 0}),
    ledgerControl: {listening: () => false},
    document: {
      hidden: false, querySelector: () => null,
      createElement: () => ({click() { downloads.push(this.download); }}),
    },
    $: selector => controls.get(selector),
    $$: selector => selector === '[data-do^="pdf-open-"]' ? rows : [],
    icon: () => '', esc: (s) => s,
  });
  let review;
  const api = async (path, body) => {
    calls.push(path);
    if (path === '/api/form-list') return {forms};
    if (path === '/api/form-pdf') return exported;
    if (path === '/api/form-discard') return {};
    if (path === '/api/form-review') {
      review = {...body, fields: {...body.fields}, draft_id: 'review', revision: body.revision + 1};
      return review;
    }
    if (path === '/api/form-page') return {...review, page: body.page};
    if (path === '/api/form-preview') return body;
    assert.equal(path, '/api/form-open');
    const doc = forms.find(f => f.id === body.id);
    assert.ok(doc);
    if (body.page && delayedPage) await delayedPage;
    return {
      ...doc, revision: body.revision || doc.latest || 1, latest: doc.latest || 1, page: body.page || 1,
      fields: doc.fields || {Name: 'Test name', Colour: 'Red'}, lockedFields: ['Name'],
    };
  };
  const pdf = createPdfForms({api, member: {name: 'Test name'}, library, onExit: () => go('today')});
  return {pdf, calls, downloads, controls};
}

const first = {id: 'SIM-012', title: 'Referral'};
const second = {id: 'SIM-043', title: 'Care plan'};

test('visible controls stay tied to the displayed list and ambiguous requests stay on it', async () => {
  const {pdf, calls} = viewer([first, second, {id: 'SIM-048', title: 'Hidden', visible: false}]);
  assert.deepEqual(pdf.describe(), {});
  await pdf.openDocument(null, true);
  assert.deepEqual(pdf.describe().documents, [first, second]);
  assert.match(pdf.describe().pending, /edit/);
  await pdf.press('pdf-open-SIM-048');
  await pdf.openDocument('SIM-099', false);
  assert.deepEqual(calls, ['/api/form-list']);
  await pdf.openDocument(second.id, false);
  assert.deepEqual(pdf.describe(), {...second, revision:1, labels:['Name','Colour'], fields: ['Colour'],
    page: 1, pages: 1, zoomed: false, chime: true});
  await pdf.openDocument(null, true);
  assert.equal(page, 'pdf-edit');
  assert.equal(calls.length, 2);
  pdf.dispose();
  assert.deepEqual(pdf.describe(), {});
});

test('an authorized ID resolves outside a stale filter or closed group, ordinals stay visible, profiles stay separate', async () => {
  const hidden = {...first, visible: false};
  const assigned = {id:'SIM-017', title:'Assigned', child:'profile', visible:false};
  const {pdf, calls} = viewer([hidden, second, assigned], undefined, {library:true});
  const {signal} = new AbortController();
  await pdf.browse('care', signal);
  assert.deepEqual(pdf.describe().documents, [second]);
  await pdf.openDocument(assigned.id, false, signal);
  await pdf.findDocument('open ' + assigned.id, signal);
  assert.deepEqual(calls, ['/api/form-list']);
  await pdf.findDocument('the first one', signal);
  assert.equal(pdf.describe().id, second.id);
  await pdf.press('back');
  await pdf.openDocument(first.id, false, signal);
  assert.equal(pdf.describe().id, first.id);
  await pdf.press('back');
  await pdf.browse();
  await pdf.openDocument(first.id, true, signal);
  assert.equal(pdf.describe().id, first.id);
  assert.equal(page, 'pdf-edit');
  pdf.dispose();
});

const twoPages = {...first, template:'hospital', latest:2, pages:2,
  fields:{Name:'Test name', Colour:'Red', Shape:'Circle'}, fieldPages:[1,2,1]};

test('press awaits the opened document, revision, page, field, zoom and download', async () => {
  const {pdf, controls, calls, downloads} = viewer([twoPages], {pdf:btoa('fictional')});
  await pdf.press('pdf-list');
  await pdf.press('pdf-open-' + first.id);
  assert.equal(page, 'pdf-view');
  assert.equal(pdf.describe().revision, 2);
  assert.equal(pdf.describe().pages, 2);
  await pdf.press('pdf-zoom');
  assert.equal(pdf.describe().zoomed, true);
  assert.equal(controls.get('[data-do="pdf-zoom"]')['aria-label'], 'Fit page');
  await pdf.press('pdf-zoom');
  assert.equal(pdf.describe().zoomed, false);
  await pdf.press('pdf-page-next');
  assert.equal(pdf.describe().page, 2);
  const before = calls.length;
  await pdf.press('pdf-page-next');
  assert.equal(calls.length, before);
  await pdf.press('pdf-page-prev');
  assert.equal(pdf.describe().page, 1);
  await pdf.press('pdf-edit');
  await pdf.press('pdf-history', '1');
  assert.equal(pdf.describe().revision, 1);
  assert.deepEqual(pdf.describe().fields, []);
  await pdf.press('pdf-history', '3');
  assert.equal(pdf.describe().revision, 1);
  await pdf.press('pdf-reload');
  assert.equal(pdf.describe().revision, 2);
  await pdf.press('pdf-field-0');
  await pdf.press('pdf-field-97');
  assert.equal(pdf.describe().pending, 'Choose a field');
  await pdf.press('pdf-field-2');
  assert.equal(pdf.describe().pending, 'Editing Shape');
  await pdf.press('pdf-field', 'Colour');
  assert.equal(pdf.describe().page, 2);
  assert.equal(pdf.describe().pending, 'Editing Colour');
  await pdf.press('pdf-download');
  assert.deepEqual(downloads, ['SIM-012-r2.pdf']);
  await pdf.press('back');
  assert.equal(page, 'pdf-list');
  await pdf.press('back');
  assert.equal(page, 'today');
  pdf.dispose();
});

test('review can move between changes, toggle the chime and zoom without saving or discarding', async () => {
  const {pdf, calls, controls} = viewer([twoPages]);
  await pdf.openDocument(null, true);
  await pdf.selectField('Shape', 'Square');
  await pdf.selectField('Colour', 'Blue');
  assert.equal(page, 'pdf-review');
  assert.equal(pdf.describe().page, 2);
  await pdf.press('pdf-next-change');
  assert.equal(pdf.describe().page, 1);
  assert.match(pdf.describe().pending, /Shape/);
  await pdf.press('pdf-prev-change');
  assert.equal(pdf.describe().page, 2);
  assert.match(pdf.describe().pending, /Colour/);
  await pdf.press('pdf-chime');
  assert.equal(pdf.describe().chime, false);
  assert.equal(controls.get('[data-do="pdf-chime"]')['aria-pressed'], 'false');
  await pdf.press('pdf-zoom');
  assert.equal(pdf.describe().zoomed, true);
  assert.equal(controls.get('[data-do="pdf-zoom"]')['aria-label'], 'Show change');
  const before = calls.length;
  for (const key of ['pdf-save', 'pdf-reset', 'pdf-leave', 'pdf-list', 'pdf-history', 'pdf-reload', 'pdf-edit'])
    await pdf.press(key);
  assert.equal(calls.length, before);
  assert.equal(page, 'pdf-review');
  assert.equal(pdf.dirty(), true);
  await pdf.press('back');
  assert.equal(page, 'pdf-edit');
  // Returning to another page retrieves a preview of all staged edits.
  await pdf.press('pdf-page-prev');
  await pdf.press('pdf-review');
  assert.equal(page, 'pdf-review');
  assert.match(pdf.describe().pending, /Colour/);
  assert(!calls.includes('/api/form-save'));
  await pdf.press('back');
  await pdf.press('back');
  assert.equal(page, 'pdf-leave');
  await pdf.press('pdf-leave');
  assert.equal(page, 'pdf-leave');
  await pdf.press('back');
  assert.equal(page, 'pdf-edit');
  assert.equal(pdf.dirty(), true);
  pdf.dispose();
});

test('an interrupted page turn never replaces the current page', async () => {
  let release;
  const delayedPage = new Promise(resolve => { release = resolve; });
  const {pdf} = viewer([twoPages], undefined, {delayedPage});
  const controller = new AbortController();
  await pdf.openDocument(null, false);
  const request = pdf.press('pdf-page-next', undefined, controller.signal);
  assert.equal(pdf.describe().page, 1);
  controller.abort();
  release();
  await request;
  assert.equal(pdf.describe().page, 1);
  pdf.dispose();
});

test('a literal authorized field change reaches comparison, never auto-saves or drops a draft', async () => {
  const {pdf, calls} = viewer([first]);
  await pdf.openDocument(null, false);
  for (const [label, value] of [['Name', 'Disallowed'], ['Other', 'Unknown'], ['Colour', ' '], ['Colour', 'z'.repeat(2501)]])
    await pdf.selectField(label, value);
  assert.equal(page, 'pdf-view');
  await pdf.selectField('Colour', null);
  assert.equal(pdf.describe().pending, 'Editing Colour');
  await pdf.selectField('Colour', 'Green');
  assert.equal(page, 'pdf-review');
  assert.equal(pdf.dirty(), true);
  await pdf.openDocument(second.id, false);
  await pdf.selectField('Name', 'Blue');
  await pdf.download();
  assert.equal(page, 'pdf-review');
  assert.deepEqual(calls, ['/api/form-list', '/api/form-open', '/api/form-review']);
  assert.match(pdf.describe().pending, /Colour/);
  await pdf.selectField('Colour', 'Blue');
  assert.equal(page, 'pdf-review');
  assert.deepEqual(calls.slice(3), ['/api/form-discard', '/api/form-review']);
  assert.doesNotMatch(JSON.stringify(pdf.describe()), /Test name|Red|Green|Blue/);
  pdf.dispose();
});

test('an interrupted or displaced download never clicks the export link', async () => {
  for (const interrupt of [controller => controller.abort(), () => go('today')]) {
    let finish;
    const exported = new Promise(resolve => { finish = resolve; });
    const {pdf, downloads, calls} = viewer([first], exported);
    await pdf.openDocument(null, false);
    const controller = new AbortController();
    const request = pdf.press('pdf-download', null, controller.signal);
    assert.equal(calls.at(-1), '/api/form-pdf');
    interrupt(controller);
    finish({pdf: btoa('fictional')});
    await request;
    assert.deepEqual(downloads, []);
    pdf.dispose();
  }
});
