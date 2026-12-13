// No browser dependency. Adapters implement this interface across redesigns.
import assert from 'node:assert/strict';
import { createCoordinator, VERSION } from '../florence/web/coordinator.js';

import { providerQueue } from '../florence/web/actions.js';
const reserve = providerQueue(20);
const controller = new AbortController();
await reserve(controller.signal);
const blocked = reserve(controller.signal);
controller.abort();
await assert.rejects(blocked, { name: 'AbortError' });
const log = [];
let view = {
  version: VERSION,
  surface: 'workspace',
  screen: 'records',
  revision: 1,
  focus: { item: 'none' },
};
let actions = [
  'records',
  'calendar',
  'appointment',
  'ask',
  'note',
  'documents',
  'forms',
  'support',
  'mail',
  'compose',
];
let proposed,
  wait,
  requests = 0,
  alive = true;
const adapter = createCoordinator({
  current: () => alive,
  snapshot: () => ({ ...view }),
  authorize: async () => ({ version: VERSION, actions, local: ['context'] }),
  navigate: async (body) => {
    requests++;
    assert.deepEqual(Object.keys(body).sort(), ['consent', 'current', 'focus', 'previous', 'text']);
    assert.deepEqual(body.focus, view.focus);
    if (wait) await wait;
    return proposed;
  },
  execute: (surface, action) => {
    log.push([surface, action]);
    return 'review';
  },
});
async function send(type, value = '', ai = false, signal = new AbortController().signal) {
  return adapter.dispatch({ type, value }, signal, ai);
}
for (const id of [
  'send',
  'confirm',
  'mail-send',
  'commit',
  'view.records',
  'unknown',
  'delete',
  'gmail-send',
  'constructor',
  '__proto__',
  'history',
  'edit',
  'reply',
  'plan',
  'trip',
])
  await send(id);
assert.equal(log.length, 0);
await send('appointment');
assert.deepEqual(log.pop(), ['ledger', { type: 'appointment', value: '' }]);
await send('note', 'Keep this fictional note.');
assert.deepEqual(log.pop(), ['workspace', { type: 'note', value: 'Keep this fictional note.' }]);
proposed = { destination: 'support' };
await send('context', 'I need help with a benefits application', true);
assert.deepEqual(log.pop(), ['ledger', { type: 'support', value: '' }]);
view = {
  ...view,
  surface: 'ledger',
  screen: 'followups',
  focus: { item: 'followup' },
  revision: 2,
};
actions = ['plan'];
proposed = { destination: 'plan' };
await send('context', 'Put this on my schedule', true);
assert.deepEqual(log.pop(), ['ledger', { type: 'plan', value: '' }]);
for (const proposal of [
  { destination: 'plan', recipient: 'x' },
  { destination: 'records' },
  { destination: 'send' },
  { destination: 'none' },
  null,
]) {
  proposed = proposal;
  await send('context', 'do that', true);
}
assert.equal(log.length, 0);
for (const scenario of ['switch', 'stop', 'revoked', 'interrupted']) {
  let resolve;
  wait = new Promise((r) => (resolve = r));
  proposed = { destination: 'plan' };
  const c = new AbortController();
  const pending = send('context', 'do that', true, c.signal);
  await Promise.resolve();
  if (scenario === 'switch') view = { ...view, revision: view.revision + 1 };
  if (scenario === 'stop') c.abort();
  if (scenario === 'revoked') alive = false;
  if (scenario === 'interrupted') await send('records');
  resolve();
  await pending;
  alive = true;
  assert.equal(log.length, 0);
}
wait = undefined;
view = {
  ...view,
  screen: 'compose',
  focus: { draft: 'email', stage: 'editing', needs: 'message' },
  revision: view.revision + 1,
};
actions = ['review'];
const before = requests;
const literal = 'Message Please call the fictional office';
await send('context', literal, true);
assert.equal(requests, before);
assert.deepEqual(log.pop(), ['ledger', { type: 'context', value: literal }]);
proposed = { destination: 'review' };
await send('context', 'Show me the preview', true);
assert.equal(requests, before + 1);
assert.deepEqual(log.pop(), ['ledger', { type: 'review', value: '' }]);
view = { ...view, version: 999 };
await send('plan');
assert.equal(log.length, 0);
adapter.cancel();
console.log('Control v1 adapter contract passed without a DOM or provider.');
