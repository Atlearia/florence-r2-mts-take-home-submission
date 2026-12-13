// Florence control protocol v1. Pure orchestration, no browser or layout dependencies.
import { createActions } from './actions.js';

export const VERSION = 1;
const records = [
  'records',
  'handoff',
  'ask',
  'search',
  'children',
  'source',
  'note',
  'settings',
  'listen',
];
const ledger = [
  'today',
  'tasks',
  'calendar',
  'appointment',
  'mail',
  'compose',
  'forms',
  'form',
  'followups',
  'documents',
  'circle',
  'ride',
  'trip',
  'activity',
  'notes',
  'profile',
  'display',
  'accessibility',
  'florence',
  'reminder',
  'school',
  'intake',
  'support',
  'letter',
  'reply',
  'plan',
];
const shared = ['back', 'context', 'review', 'edit', 'history', 'item'];
const localOnly = new Set(['back', 'context', 'listen', 'item']);
const known = new Set([...records, ...ledger, ...shared]);
const routeFor = (id, surface) =>
  ledger.includes(id) ? 'ledger' : records.includes(id) ? 'workspace' : surface;
const screen = (name) => (known.has(name) && !localOnly.has(name) ? name : null);

// Commands with literal field values stay in the adapter. An optional model can
// propose a single capability ID, never a value, recipient, selector or approval.
function indirect(type, value, focus) {
  if (type === 'ask')
    return /\b(?:written to me|messages?|appointments?|schedule|coming up|calendar|inbox|emails?|mailed me|contacted me)\b/i.test(
      value,
    );
  if (type !== 'context') return false;
  if (focus.draft && focus.draft !== 'none')
    return /^(?:let me (?:check|review)|show me the preview|ready for review|go back to editing)\b/i.test(
      value,
    );
  return !/^(?:open (?:email|message) \d|draft reply|reply|follow up|remind me|pickup at|pick up at|to |message |subject |body )/i.test(
    value,
  );
}

export function createCoordinator({ current, snapshot, authorize, navigate, execute }) {
  let previous = null,
    pending,
    outcome;
  const registry = createActions({ current });
  for (const id of known)
    registry.register('view.' + id, {
      valid: (action) => pending?.valid() && action.value.length <= 800,
      run: (action) => {
        outcome = execute(
          routeFor(id, pending.surface),
          { type: id, value: action.value },
          pending.signal,
        );
      },
    });

  async function dispatch(command, signal, ai = false, source = 'voice') {
    if (
      !current() ||
      signal.aborted ||
      !command ||
      !known.has(command.type) ||
      !['manual', 'voice'].includes(source) ||
      Object.keys(command).some((k) => !['type', 'value'].includes(k))
    )
      return;
    let { type, value = '' } = command;
    if (typeof value !== 'string' || value.length > 800) return;
    const view = snapshot();
    if (view.version !== VERSION || !['workspace', 'ledger'].includes(view.surface)) return;
    const valid = () =>
      pending === turn && current() && !signal.aborted && snapshot().revision === view.revision;
    const turn = (pending = { surface: view.surface, signal, valid });
    const grant = await authorize(signal, view.focus);
    if (!valid() || grant.version !== VERSION || !Array.isArray(grant.actions)) return;
    const from = screen(view.screen);
    if (ai && indirect(type, value, view.focus)) {
      const proposal = await navigate(
        { text: value, consent: true, current: from, previous, focus: view.focus },
        signal,
      );
      if (!valid()) return;
      if (
        !proposal ||
        Object.keys(proposal).length !== 1 ||
        !known.has(proposal.destination) ||
        !grant.actions.includes(proposal.destination)
      )
        return 'Which action did you mean? Try naming a screen or field.';
      type = proposal.destination;
      if (type !== 'ask') value = '';
    }
    if (!grant.actions.includes(type) && !grant.local?.includes(type))
      return 'That action is unavailable here. Check the open screen.';
    if (!registry.dispatch({ type: 'view.' + type, value }, source)) return;
    const result = await outcome;
    if (pending !== turn || signal.aborted || !current()) return;
    if (result && from && from !== screen(snapshot().screen)) previous = from;
    return result;
  }
  return {
    dispatch,
    cancel() {
      pending = previous = outcome = null;
      registry.cancel();
    },
  };
}
