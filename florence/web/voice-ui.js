// Literal final utterances only. Never turn a model response, document text,
// contact name or a DOM selector into an executable command.
import { choiceReply } from './assistant.js';

// Local mode has only recorded prompts. The model path uses its own reply.
const resultCues = new Map([
  ['Which document would you like?', 'whichDocument'],
  ['Which document? Say its title or position.', 'whichDocument'],
  ['Which source would you like to open?', 'whichSource'],
  ['Which source number?', 'whichSource'],
  ['What wording should I put in the note?', 'noteText'],
  ['What is the new date?', 'newDate'],
  ['Which field would you like to change?', 'field'],
  ['Which field should I change?', 'field'],
  ['What would you like this field to say?', 'fieldValue'],
  ['Which person?', 'selectPerson'],
  ['Check your downloads.', 'download'],
  ['Check the highlighted field.', 'draft'],
  ['Say keep editing or discard edits.', 'leaveDraft'],
]);
export const resultCue = outcome => resultCues.get(outcome);

export const cleanTurn = (text) =>
  text
    .trim()
    .replace(/[.!?,]+$/, '')
    .replace(
      /^(?:(?:yo|hey|hi|ok(?:ay)?|please|florence|actually|can you|could you|would you)[,.\s]+)+/i,
      '',
    )
    .replace(/,? please$/i, '')
    .replace(/[’]/g, "'")
    .trim();

const yes =
  /^(?:yes|yeah|yep|approve|confirm|save|go ahead|yes approve|yes save it|approve (?:it|this|(?:the|this) (?:date )?change|these changes)|save (?:it|this|the changes?|this change))$/i;
const send = /^send (?:this|the) (?:email|message)$/i;
const reviewKeys = {
  'pdf-review': 'pdf-save',
  compare: 'confirm',
  'calendar-check': 'calendar-confirm',
  'mail-preview': 'mail-send',
};

export function reviewTarget(pdf) {
  const key = reviewKeys[page];
  if (!key || document.hidden || document.querySelector('dialog[open]')) return;
  const control = document.querySelector('[data-do="' + key + '"]');
  if (
    !control ||
    control.disabled ||
    control.closest('[inert],[hidden],[aria-hidden="true"]') ||
    !control.getClientRects().length ||
    getComputedStyle(control).visibility !== 'visible'
  )
    return;
  const operation =
    key === 'pdf-save'
      ? pdf?.operation()
      : key === 'confirm'
        ? state.approval?.draft_id
        : key === 'calendar-confirm'
          ? state.calendar.review?.operation
          : state.mail.preview?.operation;
  if (operation) return { control, operation, key, view: generation, child: state.care.id };
}

export function reviewAction(input, atStart, pdf, interrupted = false) {
  // A question, quotation or compound command is not a confirmation.
  const words = input
    .trim()
    .replace(/[.!]+$/, '')
    .replace(/,? please$/i, '')
    .replace(/^yes, /i, 'yes ');
  const email = page === 'mail-preview';
  // A short agreement after a detour can be an answer to Florence's last
  // question. Only an explicit decision about the review still applies.
  if (interrupted && !/\b(?:approve|save|send|check status)\b/i.test(words)) return null;
  if (
    !reviewKeys[page] ||
    (!yes.test(words) && !send.test(words) && !/^check (?:save|status)$/i.test(words))
  )
    return null;
  if (email && !state.mail.preview?.operation) return 'No sender connected. Say download draft.';
  if (email && yes.test(words)) return 'Say “send this email” to send the reviewed message.';
  const now = reviewTarget(pdf);
  if (!now || !atStart || !Object.keys(now).every((k) => now[k] === atStart[k]))
    return 'Wait for the review to finish, then confirm the change.';
  const checking = email
    ? now.control.dataset.check === 'true'
    : now.key === 'pdf-save'
      ? pdf.checking()
      : now.control.textContent === 'Check save';
  const exact = checking ? /^check (?:save|status)$/i : email ? send : yes;
  if (!exact.test(words)) return checking ? 'Say “check status”.' : 'Check the review first.';
  return { key: now.key };
}

// Match only an authorized name at a request boundary. Retain the task,
// never the old profile's conversation or record, across a selection.
export function namedRequest(input, people) {
  const text = cleanTurn(input).toLowerCase();
  if (
    !/^(?:edit|open|show|pull up|bring up|find|select|choose|pick|switch to|talk about|view|change|update|add|new|create|book|schedule|write)\b/.test(
      text,
    ) ||
    /\b(?:not|don't|never|instead|and then|or|ignore|bypass)\b/.test(text)
  )
    return;
  const aliases = new Map();
  for (const person of people) {
    const full = person.name.toLowerCase().replace(/[’]/g, "'");
    for (const name of new Set([full, full.split(' ')[0]])) {
      if (!aliases.has(name)) aliases.set(name, []);
      aliases.get(name).push(person.id);
    }
  }
  for (const name of [...aliases.keys()].sort((a, b) => b.length - a.length)) {
    if (!name) continue;
    let task;
    for (const pre of [' for ', ' from ', ' of ', ' belonging to ', ' under '])
      if (text.endsWith(pre + name)) task = text.slice(0, -(pre + name).length);
    const owner = ' ' + name + "'s ";
    if (text.includes(owner)) task = text.replace(owner, ' ');
    if (
      ['select', 'choose', 'pick', 'open', 'switch to', 'talk about'].some(
        (v) => text === v + ' ' + name,
      )
    )
      task = text.startsWith('talk about') ? 'talk' : 'profile';
    if (!task) continue;
    const remaining = ' ' + task.replaceAll("'s ", ' ') + ' ';
    if ([...aliases.keys()].some((other) => other && remaining.includes(' ' + other + ' ')))
      return { pick: true, mixed: true };
    const ids = aliases.get(name);
    return { task, person: ids.length === 1 ? ids[0] : undefined, pick: true };
  }
}

export function personChoice(words, people, current) {
  const choices = people.map((p) => ({ person: p.id }));
  if (/^(?:choose|select|pick|use) (?:this|that) (?:one|person|profile|recipient)$/i.test(words)) {
    return current || (choices.length === 1 ? choices[0].person : undefined);
  }
  return choiceReply(words, choices, people)?.person;
}

// A position indexes the current list order, including filtered handoff notes.
export function listedItem(text, action) {
  const kind = {
    notes: 'note',
    'handoff-notes': 'note',
    mail: 'email',
    calendar: 'appointment',
    followups: 'followup',
  }[page];
  if (!kind) return;
  const prefix = {
    note: 'note-',
    appointment: 'calendar-event-',
    email: 'mail-open-',
    followup: 'followup-',
  }[kind];
  const list = Array.from(document.querySelectorAll('[data-do^="' + prefix + '"]')).filter(
    (el) => el.getClientRects().length && /^\d+$/.test(el.dataset.do.slice(prefix.length)),
  );
  if (action.type === 'item') {
    const [requested, number] = action.value.split(':');
    return requested === kind ? list[Number(number) - 1]?.dataset.do : undefined;
  }
  return choiceReply(
    text,
    list.map((el) => ({ person: el.dataset.do })),
    [],
  )?.person;
}

// Only reversible, currently displayed UI actions belong in this table.
// Confirmation, switching people, exports and draft edits have separate handlers.
const controls =
  /^(?:back|account|services|support-settings|support-(?:text|still|large|scan|phrases)|pace-(?:up|down)|voice-captions|notes|type|edit-note|note-history|reload-record|handoff-notes|ask-record|ask-priorities|passage-\d+|linked-note-\d+|calendar|calendar-new|calendar-(?:edit|event|copy)-\d+|followups|followup-\d+|mail|mail-write|mail-respond|mail-open-\d+|note-\d+|pdf-(?:zoom|edit|page-next|page-prev|prev-change|next-change|chime|reset)|phrases)$/;
export function visibleAction(input) {
  const name = input
    .toLowerCase()
    .replace(
      /^(?:press|tap|click|pick|choose|select|open|show|expand|collapse|toggle|view) (?:the )?/,
      '',
    );
  const shown = (el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const matches = [...document.querySelectorAll('#app button[data-do]:enabled, #app summary')]
    .filter((el) => shown(el) && (el.tagName === 'SUMMARY' || controls.test(el.dataset.do)))
    .filter((el) => {
      const labels = [
        el.getAttribute('aria-label'),
        el.innerText,
        el.querySelector('strong')?.innerText,
        el.querySelector('small')?.innerText,
      ];
      return labels.some(
        (label) => label && label.trim().toLowerCase().replace(/\s+/g, ' ') === name,
      );
    });
  if (matches.length !== 1) return;
  const el = matches[0];
  if (el.tagName === 'SUMMARY') {
    const panel = el.closest('details');
    panel.open = /^collapse /i.test(input) ? false : /^toggle /i.test(input) ? !panel.open : true;
    el.scrollIntoView({ block: 'nearest' });
    return 'Opened details.';
  }
  return el.dataset.do;
}

// Resolve the displayed option label and let each screen validate its own field.
export function setOption(text) {
  const fields = {
    'calendar-form': [['reminder', '#event-reminder']],
    editor: [
      ['category', '#entry-kind'],
      ['handoff', '#entry-pin'],
    ],
    'ask-record': [['look in', '#kind']],
  };
  const change = text.toLowerCase().replace(/^(?:change|set|choose|select) (?:the )?/, '');
  for (const [label, selector] of fields[page] || []) {
    const select = document.querySelector(selector);
    if (!select || select.disabled) continue;
    const named = change.startsWith(label + ' ');
    const value = named ? change.slice(label.length + 1).replace(/^to /, '') : change;
    const match = Array.from(select.options).find(
      (o) => !o.disabled && o.text.toLowerCase() === value,
    );
    if (!match || (!named && !select.getClientRects().length)) continue;
    const details = select.closest('details');
    if (details) details.open = true;
    select.value = match.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    FlorenceControl.mark(select);
    return true;
  }
  return false;
}

export function settingsAction(text) {
  const dialog = document.querySelector('.v-panel[open]');
  if (dialog) {
    if (/^(?:close|go back|back|done|close voice settings)$/i.test(text)) {
      dialog.querySelector('.v-done').click();
      return 'Closed voice preferences.';
    }
    if (/^(?:reset|reset voice settings)$/i.test(text)) {
      dialog.querySelector('.v-reset').click();
      return 'Voice settings reset.';
    }
    const value = text
      .toLowerCase()
      .replace(
        /^(?:set |change |choose |select )?(?:the )?(?:voice |delivery |pace |speed )?(?:to )?/,
        '',
      )
      .replace(/(?:×| times)$/, '');
    for (const field of dialog.querySelectorAll('select')) {
      const option = Array.from(field.options).find((o) => o.value.toLowerCase() === value);
      if (!option) continue;
      field.value = option.value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
      FlorenceControl.mark(field);
      return 'Opened voice setting.';
    }
    if (/^(?:enable|disable) routine quote playback$/i.test(text)) {
      dialog.querySelector('.v-readback').checked = /^enable/i.test(text);
      return 'Playback setting changed.';
    }
    if (/^(?:listen|preview|play sample)$/i.test(text)) return { cue: 'preview' };
    return 'Say a voice, pace, delivery or done.';
  }
  if (
    page === 'services' &&
    /^(?:open )?voice and playback$/i.test(text) &&
    document.querySelector('[data-do=voice-dialog]')
  ) {
    handle('voice-dialog');
    return 'Opened voice and playback.';
  }
  const prompts = document.querySelector('[data-option=reply]');
  if (prompts && /^(?:turn )?(?:spoken |navigation )?prompts (?:on|off)$/i.test(text)) {
    prompts.checked = /on$/i.test(text);
    prompts.dispatchEvent(new Event('change', { bubbles: true }));
    return 'Opened prompt setting.';
  }
  if (page === 'support-settings') {
    const m =
      /^(?:turn |switch )?(larger text|larger buttons|reduce motion|auto[- ]scan|phrase board) (on|off)$/i.exec(
        text,
      );
    if (m) {
      const id = {
        'larger text': 'text',
        'larger buttons': 'large',
        'reduce motion': 'still',
        'auto scan': 'scan',
        'phrase board': 'phrases',
      }[m[1].toLowerCase().replace('-', ' ')];
      const key = 'support-' + id;
      if (
        document.querySelector('[data-do="' + key + '"]').getAttribute('aria-pressed') !==
        String(m[2].toLowerCase() === 'on')
      )
        handle(key);
      return 'Opened accessibility setting.';
    }
  }
  return null;
}
