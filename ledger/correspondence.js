// Only explicit contact metadata and user-labelled sent envelopes are eligible.
// No address, instruction or medical detail is extracted from message text.
const correspondence = (() => {
  const valid = (s) =>
    s.length <= 254 && /^[a-z0-9_+%'-]+(?:\.[a-z0-9_+%'-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(s);
  function doctors() {
    const found = new Map();
    if (state.care.id === 'kit') found.set(mail.addressFor('Dr. Ellis'), 'Dr. Ellis · Contact');
    const add = (m) => {
      if (m?.doctor && valid(m.address) && !found.has(m.address))
        found.set(m.address, 'Doctor · Email copy');
    };
    // Copies the caregiver explicitly labelled stay with this profile and mail session.
    for (const m of state.mail.threads) {
      if (m.outgoing) add(m);
      for (const prior of m.previous || []) if (prior.outgoing) add(prior);
    }
    for (const item of state.gmailSent) add(item.email);
    return [...found].map(([address, label]) => ({ address, label }));
  }
  function recipient(value) {
    const name = value
      .trim()
      .replace(/[.?!]$/, '')
      .replace(/^like\s+/i, '');
    const opened = /^mail-open-(\d+)$/.exec(page);
    if (opened && /^(this (?:guy|person|sender|recipient)|them|him|her)$/i.test(name)) {
      const item = state.mail.threads[opened[1]];
      if (item && (item.outgoing || state.mail.enabled) && valid(item.address))
        return {
          address: item.address,
          label: 'Address from the open email',
          doctor: !!item.doctor,
        };
    }
    const members = (state.members || []).filter(
      (person) =>
        person.status === 'Active' &&
        person.subject === state.care.id &&
        valid(person.address) &&
        [person.name, person.name.split(' ')[0]].some(
          (n) => n.toLowerCase() === name.toLowerCase(),
        ),
    );
    if (members.length === 1)
      return { address: members[0].address, label: members[0].name + ' · Active circle contact' };
    if (members.length > 1)
      return { address: '', label: 'Which person? Give the full name or email address.' };
    const role = /^(?:(?:my|our|the|a) )?(?:doctor|physician|pediatrician)$/i.test(name);
    const named = /^(?:dr\.?|doctor) ellis$/i.test(name);
    if (role || named) {
      const choices = doctors().filter((c) => !named || c.label.startsWith('Dr. Ellis'));
      if (choices.length === 1) return { ...choices[0], doctor: true };
      return {
        address: '',
        doctor: true,
        choices,
        label: choices.length
          ? 'Which doctor? Choose an address or dictate a new one.'
          : 'What is the doctor’s email address?',
      };
    }
    if (/\bor\b|\band\b|[,;\r\n]/i.test(name) || (name.match(/@/g) || []).length > 1)
      return { address: '', label: 'Please choose one address.' };
    const fresh = /\b(?:new doctor|doctor|physician|dr\.?)\b/i.test(name);
    const contact = mail.addressFor(name);
    if (contact) return { address: contact, label: 'Contact · ' + name, doctor: false };
    const address = name
      .replace(
        /^(?:(?:my |a |the )?(?:new )?(?:doctor|dr\.? [\w-]+)(?:'s|’s)? )?(?:at|email is|address is|is)\s+(?=\S+@|\S+ at )/i,
        '',
      )
      .replace(/\s+at\s+/i, '@')
      .replace(/\s+dot\s+/gi, '.');
    if (valid(address))
      return { address, label: 'Provided address · check spelling', doctor: fresh };
    return {
      address: '',
      doctor: fresh,
      label: 'Which address? Say “To” followed by one email address.',
    };
  }
  function details(m) {
    if (emailActions.active()) return '';
    const d = m.contact;
    const choices = (d?.choices || [])
      .map(({ address }, i) => link('mail-choice-' + i, address, 'Mail'))
      .join('');
    if (window.careWorkspace) return choices ? '<div class="fc-contact">' + choices + '</div>' : '';
    return (
      '<div class="fc-contact">' +
      (d ? '<p>' + esc(d.label) + '</p>' : '') +
      choices +
      '<label><input id="doctor-contact" type="checkbox" ' +
      (m.doctor ? 'checked' : '') +
      '> Doctor for this profile</label></div>'
    );
  }
  document.addEventListener('change', ({ target }) => {
    if (target.id === 'doctor-contact' && page === 'mail-editor') {
      state.mail.preview = null;
      state.mail.draft = { ...state.mail.draft, doctor: target.checked };
    }
  });
  function hint() {
    const d = state.mail.draft;
    if (!d.address) return d.contact?.label || 'Who should receive it? Say “To” and an address.';
    if (!d.body) return 'What should the message say? Say “Message” and your wording.';
    if (!d.subject) return 'What subject should I use?';
    return 'Check each field or say “Review email”.';
  }
  function open(text) {
    const request = text
      .replace(/^(?:send|write|draft|compose|new|open|start|create)\s+(?:an? |the )?/i, '')
      .replace(/^(?:e-?mail|message)(?:\s+to)?\s*/i, '')
      .replace(/^compose[.!]?$/i, '');
    const [, who, kind, content] =
      /^(.*?)(?:(?:,\s*|\s+)(saying|that says|asking|about|for)\s+(.+))?$/is.exec(request);
    const contact = who && !/^[.!?]$/.test(who) ? recipient(who) : null;
    const about = /^(?:about|for)$/i.test(kind);
    const subject = about
      ? content.replace(/[.?!]$/, '')
      : contact?.doctor
        ? 'Question for the doctor'
        : '';
    const body = !content
      ? ''
      : about
        ? 'Hello,\n\n' +
          (/for/i.test(kind) ? 'Could you send me ' : 'Could you tell me about ') +
          subject +
          '?'
        : content;
    state.mail.draft = {
      address: contact?.address || '',
      subject,
      body,
      contact,
      doctor: !!contact?.doctor,
    };
    state.mail.preview = null;
    go('mail-editor');
    FlorenceControl.mark($('#email-fields'));
    return hint();
  }
  function update(field, value) {
    const box = state.mail;
    if (page === 'mail-preview') handle('back');
    if (page !== 'mail-editor' || !box.draft) return;
    if (field === 'address') {
      const contact = recipient(value);
      const doctor =
        contact.doctor || (box.draft.doctor && !box.draft.address && !mail.addressFor(value));
      mail.change(field, contact.address);
      box.draft = { ...box.draft, contact, doctor };
    } else mail.change(field, value);
    render(page, null, true);
    FlorenceControl.mark($('#email-fields [name="' + field + '"]').closest('label'));
    return hint();
  }
  function choose(index) {
    const option = state.mail.draft?.contact?.choices?.[index];
    if (!option || !doctors().some((c) => c.address === option.address)) return;
    return update('address', option.address);
  }
  function edit(text) {
    if (!['mail-editor', 'mail-preview'].includes(page)) return;
    const draft = state.mail.draft;
    if (draft.contact?.choices?.length && /^(?:the )?(first|second)(?: one)?[.!]?$/i.test(text))
      return choose(/first/i.test(text) ? 0 : 1);
    const match =
      /^(?:(?:change|set|correct|replace|update|make) (?:the )?)?(to|recipient|subject|message|body)(?: line| field)?(?:\s*[:,]\s*|\s+)(?:(?:to|with|is)\s+)?(.+)$/is.exec(
        text,
      );
    if (match) {
      const key = {
        to: 'address',
        recipient: 'address',
        subject: 'subject',
        message: 'body',
        body: 'body',
      }[match[1].toLowerCase()];
      return update(key, match[2].trim());
    }
    if (/^(?:add|append)\s+./i.test(text))
      return update('body', [draft.body, text.replace(/^\S+\s+/, '')].filter(Boolean).join('\n'));
    if (
      /^(?:change )?(?:my |the |a )?(?:new )?doctor(?:'s|’s)? (?:email |address |is |at )/i.test(
        text,
      )
    )
      return update('address', text);
    if (!draft.address && (/@| at /i.test(text) || recipient(text).address))
      return update('address', text);
    if (
      !draft.body &&
      draft.address &&
      /^(?:asking|ask (?:him|her|them)|say|saying|tell (?:him|her|them)) /i.test(text)
    )
      return update(
        'body',
        text.replace(/^(?:asking|ask (?:him|her|them)|say|saying|tell (?:him|her|them)) /i, ''),
      );
    if (/^(?:edit|edit draft|edit email)[.!]?$/i.test(text) && page === 'mail-preview') {
      handle('back');
      return hint();
    }
    return 'Use “To”, “Subject”, “Message” or “Append” to make a change. ' + hint();
  }
  return { open, edit, details, choose, hint };
})();
