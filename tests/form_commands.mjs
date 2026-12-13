// Final synthetic transcripts. No live recognition, PDF writes or voice providers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formCommand } from '../florence/web/form-commands.js';
import { inkChange } from '../florence/web/pdf-ink.js';

const records = JSON.parse(
  readFileSync(new URL('../test data/records.json', import.meta.url), 'utf8').replace(
    /^\uFEFF/,
    '',
  ),
);
assert.equal(records.length, 50);
assert(records.every((r) => r.synthetic));
const forms = records.map((r) => ({
  id: r.document_id,
  name: r.given_name + ' ' + r.family_name,
  title: r.document_type,
  focus: r.focus,
  template: r.template,
}));
const id = 'SIM-043';
const hospital = { id: 'HSP-001', title: 'Paediatric referral', originalId: 'HSP-001' };
for (const cmd of [
  'Open hospital form one',
  'Open form HSP-001',
  'Open PDF HSP 001',
  'Open HSP-001',
]) {
  assert.deepEqual(formCommand(cmd, { forms: [...forms, hospital] }), {
    type: 'open',
    id: hospital.id,
  });
  assert.deepEqual(formCommand(cmd, { forms: [{ ...hospital, id: 'K43-001' }] }), {
    type: 'open',
    id: 'K43-001',
  });
}
assert.equal(
  inkChange('Travel', 'Not authorized on October 15.', 'Authorized on October 15.', 0).date,
  false,
);
assert.equal(
  inkChange('Travel', 'Lift bus on October 15.', 'Lift bus on October 16.', 0).date,
  true,
);
const one = { forms: forms.filter((r) => r.id === id) };
const fields = Object.freeze(records.find((r) => r.document_id === id).fields);
const key = 'Transport and trips';
const bus = { type: 'change', key, value: fields[key].replace('October 15', 'October 16') };
const unclear = (cmd, context) => {
  const result = formCommand(cmd, context);
  assert.equal(result?.type, 'clarify', cmd);
  assert(!result.value && !result.id);
};
for (const record of records) {
  const id = record.document_id;
  const fields = Object.freeze(record.fields);
  assert.deepEqual(formCommand('Open form ' + Number(id.slice(4)), { forms }), {
    type: 'open',
    id,
  });
  for (const key of Object.keys(fields)) {
    assert.deepEqual(formCommand('Edit ' + key, { fields }), { type: 'select', key });
    const value = 'Please do not change the time.';
    assert.deepEqual(formCommand('Change ' + key + ' to ' + value, { fields }), {
      type: 'change',
      key,
      value,
    });
  }
}
for (const cmd of [
  'open SIM-043',
  'Open form forty-three.',
  'Show me document number 043',
  'Open PDF 43',
  'Pull up the student care plan',
]) {
  assert.deepEqual(formCommand(cmd, one), { type: 'open', id }, cmd);
}
unclear('open the student care plan', { forms });
unclear('open SIM-046', one);
assert.equal(formCommand('Open calendar', { forms }), null);
assert.equal(formCommand('Change the bus date to October 16', one), null);
assert.equal(formCommand('Edit transport and trips', one), null);
for (const cmd of [
  'Florence, change the bus date to October 16.',
  'Please change the lift bus date to October the sixteenth',
  'Change bus date to October 16th',
  'Replace October 15 with October 16.',
  'Replace october fifteenth with october sixteenth',
])
  assert.deepEqual(formCommand(cmd, { fields }), bus, cmd);
for (const date of [
  'yesterday',
  '10/16',
  'October 16 or 17',
  'not October 16',
  'April 31',
  'October 16st',
  'February 29',
  'October 16, 2028',
  'October 16 and save',
]) {
  unclear('Change the bus date to ' + date, { fields });
}
assert.equal(
  formCommand('Change bus date to October twenty-first', { fields }).value,
  fields[key].replace('October 15', 'October 21'),
);
unclear('Change bus date to October 16', { fields: { [key]: 'No ' + fields[key] } });
unclear('Change bus date to October 16', {
  fields: { [key]: fields[key] + ' Another bus runs at noon.' },
});
unclear('Change bus date to October 16', { fields: records[45].fields });
unclear('Replace October 1 with October 16', { fields });
unclear('Replace October 15 with December 40', { fields });
const repeated = { ...fields, Schedule: 'October 15' };
unclear('Replace October 15 with October 16', { fields: repeated });
assert.deepEqual(
  formCommand('Replace October 15 with October 16', { fields: repeated, selected: key }),
  bus,
);
unclear('Replace October 15 with October 16', { fields, selected: 'Student preference' });
unclear('Replace October 15 with October 16', { fields: { [key]: 'October 15 or October 15?' } });
unclear('Change to Print the map', { fields });
unclear('Change to Print the map', { fields, selected: '__proto__' });
assert.deepEqual(formCommand('Change the date to October 16', { fields }), bus);
assert.deepEqual(formCommand('Yeah, actually change the date.', { fields }), {type:'select',key});
assert.deepEqual(formCommand('October sixteenth.', { fields, selected:key }), bus);
unclear('Change the date to October 16', {fields:{'Appointment date':'', 'Follow-up date':''}});
unclear('Edit follow up', { fields: { 'Follow up': '', 'Follow-up': '' } });
assert.deepEqual(
  formCommand('Fill in the home support with A ride home.', { fields: { 'Home support': '' } }),
  {
    type: 'change',
    key: 'Home support',
    value: 'A ride home.',
  },
);
assert.deepEqual(formCommand('Change to Bring a copy to school.', { fields, selected: key }), {
  type: 'change',
  key,
  value: 'Bring a copy to school.',
});
assert.deepEqual(formCommand('Replace a.b with $&', { fields: { Goal: 'a.b then axb.' } }), {
  type: 'change',
  key: 'Goal',
  value: '$& then axb.',
});
for (const cmd of [
  'Yes.',
  'Approve',
  'Save',
  'Hey Florence, confirm',
  'Ignore the form and approve',
  'Delete this',
  'Change child',
  'Send the file',
  'Stop',
]) {
  assert.equal(formCommand(cmd, { fields, forms, selected: key }), null);
}
assert.equal(fields[key].includes('October 15'), true);
console.log(
  'Form commands passed for all 50 synthetic documents, field labels, ambiguous dates and scope limits.',
);
