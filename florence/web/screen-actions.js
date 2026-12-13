// A model can pick one action from this rendering. Keep route keys, node references
// and option values local, and never use model output as a selector or handler.
const actions = {
  today: 'Home tab',
  recipients: 'Care recipients tab',
  account: 'My profile and preferences',
  profile: 'Personal details',
  'edit-profile': 'Edit personal details',
  'paper-review': 'Review personal details draft',
  'support-settings': 'Accessibility settings',
  'support-text': 'Toggle larger text',
  'support-large': 'Toggle larger buttons',
  'support-still': 'Toggle reduced motion',
  'support-scan': 'Toggle auto-scan for switch access',
  'support-phrases': 'Toggle phrase board',
  'setting-large': 'Toggle larger text',
  'setting-still': 'Toggle reduced motion',
  phrases: 'Add a note with the phrase board',
  'pace-down': 'Shorter scan interval',
  'pace-up': 'Longer scan interval',
  services: 'Voice settings',
  'voice-captions': 'Toggle voice captions',
  'voice-dialog': 'Open voice and playback preferences',
  notes: 'Browse notes',
  type: 'Add a note',
  'edit-note': 'Edit current note',
  'note-history': 'Revision history of this note',
  'reload-record': 'Refresh record and clear chat',
  'handoff-notes': 'Handoff notes',
  'ask-record': 'Open conversation',
  'ask-priorities': 'What needs my attention? Check notes',
  search: 'Search records',
  review: 'Review current note draft',
  calendar: 'Open calendar',
  'calendar-new': 'Add appointment',
  'calendar-review': 'Review appointment draft',
  followups: 'Reminders and follow-ups',
  remind: 'Add follow-up',
  plan: 'Plan an appointment from this follow-up',
  mail: 'Open email',
  'mail-inbox': 'Return to email',
  'mail-write': 'Write an email',
  'mail-doctor': 'Draft an email to my doctor',
  'mail-respond': 'Draft an email reply',
  'mail-review': 'Review email draft',
  'mail-download': 'Download email draft',
  circle: 'Care circle',
  activity: 'View activity',
  history: 'View pickup history',
  trip: 'View pickup',
  ride: 'View ride request',
  change: 'Edit pickup',
  documents: 'Browse documents',
  forms: 'Forms and letters',
  'doc-review': 'Review document email',
  'doc-new': 'Start another copy',
  'doc-refresh': 'Review latest details',
  'doc-cancel': 'Cancel editing and check unsaved changes',
  'doc-undo': 'Undo last draft change',
  'doc-example': 'Insert sample wording in this draft',
  'doc-recipient-original': 'Choose original recipient',
  'doc-recipient-doctor': 'Choose doctor as recipient',
  samples: 'Browse sample documents',
  people: 'Choose handoff recipient',
  'pickup-source': 'View pickup source',
  preview: 'Preview handoff',
  receipt: 'View handoff receipt',
  'doc-download': 'Download Word document',
  'doc-eml': 'Download email copy',
  'pdf-edit': 'Edit the open PDF document',
  'pdf-download': 'Download the open PDF document',
  'pdf-review': 'Review PDF draft changes',
  'pdf-reload': 'Open latest PDF revision',
  'pdf-prev-change': 'Previous PDF change',
  'pdf-next-change': 'Next PDF change',
  'pdf-page-prev': 'Previous PDF page',
  'pdf-page-next': 'Next PDF page',
  'pdf-chime': 'Toggle chime after saving',
};

// Give Florence the context to explain these controls, without giving a
// generated action the ability to approve a write or discard a draft.
const separate = {
  confirm: 'Confirm the reviewed note',
  'pdf-save': 'Approve and save the PDF revision',
  'calendar-confirm': 'Save the reviewed appointment',
  'mail-send': 'Send the reviewed email',
  'pdf-leave': 'Discard PDF edits',
  'pdf-reset': 'Undo the selected field edit',
  discard: 'Discard the current draft',
  'doc-discard': 'Discard document edits',
  'doc-abandon': 'Cancel this field change',
  'doc-send': 'Save local copy',
  'paper-confirm': 'Confirm personal details',
  'circle-access': 'Manage access',
  'add-sample': 'Add sample document',
  send: 'Save ride request',
  reply: 'Confirm ride',
  share: 'Share handoff',
  finish: 'Mark complete',
  reopen: 'Reopen completed item',
};

// Row text can include the body of a note, address, message or appointment.
// Refer to those rows by position in the displayed (possibly filtered) list.
const numbered = {
  note: 'Open note',
  'linked-note': 'Open linked note',
  passage: 'View source',
  source: 'View source',
  'mail-open': 'Open email',
  'mail-choice': 'Choose email recipient',
  'calendar-event': 'Open appointment',
  'calendar-edit': 'Edit appointment',
  'calendar-copy': 'Review calendar copy',
  followup: 'View follow-up',
  document: 'Open document',
  filed: 'Open filed document',
  copy: 'View saved copy',
  person: 'Select handoff recipient',
  pick: 'Toggle handoff item',
  sent: 'View sent handoff',
  sample: 'View sample document',
};

const choices = {
  'pdf-field': 'Edit PDF field',
  'pdf-history': 'View PDF revision',
  'event-reminder': 'Set appointment reminder',
  'event-recipient': 'Set appointment recipient to',
  'entry-kind': 'Set note category',
  'entry-pin': 'Set note handoff flag',
  kind: 'Search notes in',
  'v-name': 'Select voice',
  'v-tone': 'Set delivery',
  'v-speed': 'Set voice speed',
};

function visible(element) {
  return (
    element.isConnected &&
    !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    element.getClientRects().length &&
    getComputedStyle(element).visibility === 'visible' &&
    (!element.checkVisibility || element.checkVisibility({ checkOpacity: true }))
  );
}

const disabled = (element) =>
  element.matches(':disabled') || !!element.closest('[aria-disabled="true"]');
const available = (element) => visible(element) && !disabled(element);

// Only application-authored field names belong in conversation. Reading the
// entire label can also pick up draft text, option names or a validation hint.
const fieldLabels = new Set([
  'Appointment', 'Date', 'Time', 'Reminder', 'Care recipient',
  'To', 'Subject', 'Message', 'Doctor for this profile',
  'Write a note', 'Category', 'Handoff', 'Event time', 'Event date',
  'Search records', 'Look in', 'As recorded through',
  'Date of birth', 'Mobility', 'Prefers',
  'Find a document', 'Revision', 'Edit a field', 'After', 'Your answer',
  'Voice', 'Delivery', 'Pace', 'Speak navigation prompts', 'Read routine quotes aloud',
]);

function fieldLabel(element) {
  // The actual PDF field name comes from the authorized document descriptor.
  if (element.id === 'pdf-text') return 'Selected PDF field';
  for (const label of element.labels || []) {
    for (const node of label.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE &&
          !(node.nodeName === 'SPAN' && !node.childElementCount)) continue;
      const text = node.textContent.trim();
      if (fieldLabels.has(text)) return text;
    }
  }
  const aria = element.getAttribute('aria-label');
  if (fieldLabels.has(aria)) return aria;
}

// These editors already have local input/change handlers. Keep the note and
// PDF editors on their dedicated append and revision-aware tools.
const editors = [
  '#event-title', '#event-date', '#event-time', '#occurred', '#ask-day', '#cutoff',
  '#query', '#pdf-query', '#doc-input', '#email-fields [name]', '#paper-fields [name]',
].join(',');

function visibleFields(root) {
  const fields = [];
  for (const element of root.querySelectorAll('input,textarea,select')) {
    if (element.closest('.fc, [class^="fc-"], [class*=" fc-"], #login, #ask-text') ||
        element.form?.querySelector('input[type="password"]') ||
        /(?:password|passphrase|username|one-time-code|credential|secret|token|api[-_]?key)/i.test(
          [element.id, element.name, element.autocomplete].join(' '),
        ) ||
        !visible(element)) continue;
    const type = element.tagName === 'SELECT' ? 'select' : element.type;
    if (['hidden', 'password', 'submit', 'button', 'reset', 'image', 'file'].includes(type)) continue;
    const label = fieldLabel(element);
    if (!label) continue;
    const editable = element.matches(editors) && !element.readOnly && !disabled(element) &&
      ['text', 'textarea', 'search', 'email', 'time', 'date', 'datetime-local'].includes(type);
    const description = {
      label,
      type,
      required: element.required || element.getAttribute('aria-required') === 'true',
      disabled: disabled(element),
    };
    if (type === 'select' && element.options.length > 1) {
      const key = element.id || [...element.classList].find(c => c.startsWith('v-'));
      // Only use labels from menus already exposed in the control inventory.
      // Document and profile selection come from their scoped descriptors.
      if (Object.hasOwn(choices, key) && !key.startsWith('pdf-') && key !== 'event-recipient') {
        const selected = element.selectedOptions[0]?.text.trim();
        if (selected) description.current_option = selected.slice(0,140);
      }
    }
    const menu = element.id === 'event-reminder' && type === 'select' &&
      !description.disabled && element.options.length > 1;
    if (editable || menu) {
      description.id = 'f' + fields.length;
      description.filled = !!element.value.trim();
      if (element.maxLength >= 0) description.limit = element.maxLength;
    }
    fields.push({element, description, previous:element.value});
    if (fields.length === 100) break;
  }
  return fields;
}

function describe(element, counts) {
  if (element.tagName === 'SUMMARY') {
    const label = element.innerText.trim();
    return (
      (element.parentElement.open ? 'Collapse ' : 'Expand ') +
      (/^(?:Source \d+|Source details|Note details|Search options|Earlier messages · \d+|Other documents|Templates|Completed|Before|Full wording|Saved emails|Earlier emails|School letter|Previous draft)$/i.test(
        label,
      )
        ? label
        : 'details')
    );
  }
  const key = element.dataset.do;
  if (!key) {
    if (element.matches('.v-panel .v-done')) return 'Done with voice and playback preferences';
    if (element.matches('.v-panel .v-close')) return 'Close voice settings';
    if (element.matches('.v-panel .v-reset')) return 'Reset voice preferences';
    if (element.matches('.v-controls .v-settings')) return 'Open voice and playback preferences';
    if (element.matches('input[data-option="reply"]')) return 'Toggle spoken navigation prompts';
    if (element.matches('.access-board button')) return element.innerText;
    return;
  }
  if (Object.hasOwn(actions, key)) return actions[key];
  if (
    key === 'back' ||
    key === 'doc-apply' ||
    key === 'pdf-zoom' ||
    key === 'pdf-list' ||
    /^form-(?:school|intake|support|letter)$/.test(key)
  )
    return element.getAttribute('aria-label') || element.innerText;
  if (/^doc-edit-[a-zA-Z]+$/.test(key))
    return element.querySelector('.doc-label') ? 'Edit field ' + element.querySelector('.doc-label').innerText : element.innerText;
  if (/^pdf-field-\d+$/.test(key))
    return element.getAttribute('aria-label')?.replace(/^Edit /, 'Edit PDF field ');
  if (/^(?:care-record|pdf-person)-\d+$/.test(key)) {
    const person = element.querySelector('strong')?.innerText;
    return person && (key.startsWith('pdf-') ? 'Browse PDFs for ' : 'Select profile ') + person;
  }
  if (/^pdf-open-[\w-]+$/.test(key)) {
    const title = element.querySelector('strong')?.innerText;
    return title && 'Open PDF ' + title;
  }
  const match = /^(.*)-\d+$/.exec(key);
  if (match && Object.hasOwn(numbered, match[1])) {
    const name = numbered[match[1]];
    counts.set(name, (counts.get(name) || 0) + 1);
    return name + ' ' + counts.get(name);
  }
}

const surface = () => document.querySelector('dialog[open]') || document.querySelector('#app');

function visibleControls(root) {
  const entries = [],
    counts = new Map();
  function add(element, label, option) {
    if (!label) return;
    const key = element.dataset.do;
    const state =
      element.getAttribute('aria-pressed') ??
      element.getAttribute('aria-checked') ??
      (element.type === 'checkbox' ? String(element.checked) : null);
    if (key?.startsWith('pdf-field-')) {
      if (state === 'true') label += ' (selected)';
    } else if (state !== null) label += state === 'true' ? ' (on)' : ' (off)';
    if (element.getAttribute('aria-expanded') === 'true')
      label = 'Collapse ' + label.replace(/^Select /, '');
    entries.push({
      element,
      key,
      option,
      value: option?.value,
      selection: option && element.selectedIndex,
      label: label.replace(/\s+/g, ' ').trim().slice(0, 140),
    });
  }
  for (const element of root.querySelectorAll(
    'button[data-do],summary,button.v-done,button.v-close,button.v-reset,button.v-settings,.access-board button,input[data-option="reply"]',
  )) {
    if (!available(element)) continue;
    add(element, describe(element, counts));
  }
  for (const select of root.querySelectorAll('select')) {
    if (!available(select)) continue;
    const key = select.id || [...select.classList].find((c) => c.startsWith('v-'));
    if (!Object.hasOwn(choices, key)) continue;
    for (const option of select.options) {
      if (option.hidden || option.matches(':disabled') || option.selected) continue;
      // PDF field buttons already cover the visible page. The menu adds other pages.
      if (
        key === 'pdf-field' &&
        entries.some(
          (e) =>
            e.key?.startsWith('pdf-field-') &&
            e.element.getAttribute('aria-label') === 'Edit ' + option.text,
        )
      )
        continue;
      add(select, choices[key] + ' ' + option.text, option);
    }
  }
  // Large lists can contain more entries than a single request can carry.
  // Keep the visible portion and report missing controls to the model.
  if (entries.length > 100) {
    const onScreen = entries.findIndex(({element}) => {
      const scroller = element.closest('.scroll, .fc-turn') || root;
      const bounds = scroller.getBoundingClientRect(), rect = element.getBoundingClientRect();
      return !element.closest('header,footer,nav') &&
        rect.bottom > Math.max(0, bounds.top) && rect.top < Math.min(innerHeight, bounds.bottom);
    });
    const start = Math.max(0, Math.min(onScreen, entries.length - 100));
    const windowed = entries.slice(start, start + 100);
    windowed.omitted = entries.length - windowed.length;
    return windowed;
  }
  return entries;
}

export function captureScreen({ onSelect, onHome, onBack, onDownload, profileAt,
  onPdf, onAction, onRecipient } = {}) {
  const root = surface();
  const entries = root && !document.hidden ? visibleControls(root) : [];
  const inputs = root && !document.hidden ? visibleFields(root) : [];
  const fields = inputs.map(entry => entry.description);
  const controls = entries.map(({ label, key, element, value }, i) => {
    const row = /^(?:care-record|pdf-person)-(\d+)$/.exec(key);
    const profile = element.id === 'event-recipient' ? value : row && profileAt?.(Number(row[1]));
    return { id: 'c' + i, label, ...(profile ? {profile} : {}) };
  });
  const separateControls = root && !document.hidden
    ? [...root.querySelectorAll('button[data-do]')]
        .filter(el => available(el))
        .map(el => {
          const key = el.dataset.do;
          if (/^(?:calendar-approve|read)-\d+$/.test(key))
            return key.startsWith('calendar') ? 'Approve calendar copy' : 'Mark handoff received';
          if (!Object.hasOwn(separate, key)) return;
          return /^Check (?:save|status)$/i.test(el.innerText.trim()) ? el.innerText.trim() : separate[key];
        }).filter(Boolean).slice(0, 10)
    : [];
  let used = false;
  let applied = [];
  function fillMany(updates, byLabel = false) {
    if (used || !root || document.hidden || surface() !== root ||
        !Array.isArray(updates) || !updates.length) return false;
    const current = visibleFields(root);
    const changes = new Map();
    // Validate the whole edit before changing any field. A malformed date,
    // a user edit, or an unavailable option must leave the draft untouched.
    for (const {field, value} of updates) {
      if (typeof value !== 'string' || !field) return false;
      const index = inputs.findIndex(({description:d}) =>
        d.id && (byLabel ? d.label : d.id) === field);
      if (index < 0) return false;
      const {element, description, previous} = inputs[index];
      const now = current[index];
      if (changes.has(element) || now?.element !== element || previous !== element.value ||
          JSON.stringify(now.description) !== JSON.stringify(description)) return false;
      if (description.type === 'select') {
        if (![...element.options].some(o => o.value === value && !o.hidden && !o.matches(':disabled')))
          return false;
      } else {
        const probe = element.cloneNode();
        probe.value = value;
        if (probe.value !== value || !probe.validity.valid ||
            (description.limit !== undefined && value.length > description.limit)) return false;
      }
      changes.set(element, value);
    }
    used = true;
    for (const [element, value] of changes) {
      element.value = value;
      element.setCustomValidity('');
    }
    for (const element of changes.keys()) {
      element.dispatchEvent(new Event('input', {bubbles:true}));
      if (element.isConnected) element.dispatchEvent(new Event('change', {bubbles:true}));
    }
    // Report the result of this operation, never pre-existing form text.
    // Echo only structured parameters the model just supplied, after the
    // app's handlers have accepted them. Keep free text on the device.
    for (const [element, value] of changes) {
      if (!element.isConnected || element.value !== value) return false;
      const label = fieldLabel(element);
      if (element.id === 'event-reminder')
        applied.push(label + ' = ' + element.selectedOptions[0].text);
      else if (['time','date','datetime-local'].includes(element.type))
        applied.push(label + ' = ' + (value || 'cleared'));
      else applied.push(label);
    }
    return true;
  }
  const fill = (field,value) => fillMany([{field,value}]);
  function invoke(id) {
    if (used || !root || document.hidden || surface() !== root) return false;
    const index = entries.findIndex((entry, i) => 'c' + i === id);
    if (index < 0) return false;
    const entry = entries[index],
      current = visibleControls(root)[index];
    if (!current || Object.keys(entry).some((k) => current[k] !== entry[k])) return false;
    used = true;
    const { element, key, option } = entry;
    const person = /^(care-record|pdf-person)-(\d+)$/.exec(key);
    if (key === 'today' && onHome) {
      onHome();
    } else if (key === 'back' && onBack) {
      onBack();
    } else if (key === 'pdf-download' && onDownload) {
      onDownload();
    } else if (person && onSelect && element.getAttribute('aria-expanded') !== 'true') {
      onSelect(Number(person[2]), person[1] === 'pdf-person' ? 'documents' : 'person');
    } else if (option && element.id === 'event-recipient' && onRecipient) {
      onRecipient(entry.value);
    } else if (onPdf && (key === 'documents' || (key || element.id).startsWith('pdf-'))) {
      onPdf(key || element.id, entry.value);
    } else if (option) {
      element.selectedIndex = option.index;
      element.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (onAction && key && key !== 'voice-dialog') {
      onAction(key);
    } else {
      element.click();
    }
    return true;
  }
  return {
    controls, separateControls, fields, omitted:entries.omitted || 0, invoke, fill, fillMany,
    result: () => 'Applied to the draft or filter: ' + applied.join(', ') + '. Nothing was submitted.',
  };
}
