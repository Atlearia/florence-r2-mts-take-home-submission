// Fictional inbox. Opening a draft never opts anyone into inbox checks.
const mail = (() => {
  const setup = () => ({ enabled: false, threads: [], draft: null, preview: null });
  const today = 'Mar 10';
  const addresses = new Map([
    ['elm centre', 'intake@elm.example'],
    ['orchard school', 'office@orchard.example'],
    ['north transit', 'pass@north.example'],
    ['dr. ellis', 'ellis@birch.example'],
  ]);
  const whose = (self = 'my') => (state.care.self ? self : state.care.first + '’s');
  const samples = () => [
    {
      subject: 'Intake form',
      address: addresses.get('elm centre'),
      body: `Hi Sam, could you send ${whose('your')} intake form by March 12?`,
      date: today,
      due: 'Mar 12',
      form: 'intake',
    },
    {
      subject: 'Bus pass',
      address: addresses.get(state.care.adult ? 'north transit' : 'orchard school'),
      body: `Hello,\n\nIs ${whose()} bus pass ready for pickup?\n\nThanks,\nSam`,
      date: 'Mar 5',
      outgoing: true,
      followUp: `Hello,\n\nI’m following up on ${whose()} bus pass. Is it ready for pickup?\n\nThanks,\nSam`,
    },
  ];
  const needsFollowUp = (m) => m.outgoing && m.date !== today;
  const label = (m) => (m.due ? 'Reply by ' + m.due : m.outgoing ? (needsFollowUp(m) ? 'Waiting' : 'Saved') : 'Template');
  function priority() {
    const { enabled, threads } = state.mail;
    if (!enabled) return;
    return threads.find((m) => m.due) || threads.find(needsFollowUp);
  }
  function status() {
    if (!state.mail.enabled) return '';
    const m = priority();
    if (m) return m.due ? 'Reply due' : 'Follow up';
    return 'Up to date';
  }
  function next() {
    const m = priority();
    return m
      ? row(
          'mail-open-' + state.mail.threads.indexOf(m),
          'Mail',
          m.subject,
          m.due ? label(m) : 'Follow up',
        )
      : '';
  }
  function inbox() {
    const { enabled, threads } = state.mail;
    const commands = row('mail-doctor','Stethoscope','Email my doctor') +
      (window.careWorkspace ? '' : row('mail-commands', 'Mic', 'Voice email'));
    const list = threads
      .map((m, i) =>
        row(
          'mail-open-' + i,
          m.outgoing ? 'Send' : 'Mail',
          m.subject,
          enabled ? label(m) : 'Saved',
          enabled && !m.outgoing && !m.due ? 'ok' : '',
        ),
      )
      .join('');
    if (window.careWorkspace) {
      const inboxControl = window.careWorkspace.mailOnly() ? '' : enabled
        ? link('mail-disable', 'Close local inbox')
        : link('mail-enable', 'Open local inbox', 'Inbox');
      return wrap(
        title('Email') +
          gmail.history() +
          (list || '<p class="empty-list">No messages yet.</p>') +
          details('Email options', commands + inboxControl),
        action('mail-write', 'Write email', 'PenLine'),
      );
    }
    if (!enabled) {
      return wrap(
        title('Email') +
          commands +
          gmail.history() +
          card(line('Inbox', 'Local') + line('Find', 'Requests') + line('Track', 'Replies')) +
          (list ? details('Saved emails', list) : ''),
        action('mail-enable', 'Open local inbox', 'Inbox') +
          link('mail-write', 'Write email', 'PenLine'),
      );
    }
    return wrap(
      title('Email') + commands + gmail.history() + '<div class="rows">' + list + '</div>',
      action('mail-write', 'Write email', 'PenLine') +
        link('mail-disable', 'Close local inbox'),
    );
  }
  const message = (m) =>
    card(
      line(m.outgoing ? 'To' : 'From', m.address) +
        line('Subject', m.subject) +
        (m.date ? line(m.outgoing || !m.due ? 'Saved' : 'Received', m.date) : '') +
        (m.due ? line('Reply by', m.due) : '') +
        `<p class="paperwork">${esc(m.body)}</p>` +
        (m.attachment == null ? '' : row('copy-' + m.attachment, 'Paperclip', 'View saved copy')),
    );
  const submitted = (m) =>
    state.sentForms.findLastIndex((d) => d.type === m.form && d.email.address === m.address);
  // Sent copies have stable IDs even when the sample inbox is reordered or disconnected.
  function addDocument(index) {
    const { type, email } = state.sentForms[index];
    const { threads } = state.mail;
    const request = threads.findIndex(
      (m) => m.due && m.form === type && m.address === email.address,
    );
    const sent = { ...email, outgoing: true, date: today, attachment: index };
    if (request >= 0) sent.previous = threads.splice(request, 1);
    threads.unshift(sent);
  }
  function thread(m) {
    let name = m.due ? 'Reply needed' : 'Reply template';
    if (m.outgoing) name = needsFollowUp(m) ? 'Waiting for reply' : 'Email saved locally';
    let form = '';
    if (m.form) {
      const i = submitted(m);
      form =
        i < 0
          ? row('form-' + m.form, 'ClipboardList', 'Prepare form')
          : row('filed-' + i, 'FileText', 'View form', 'Saved', 'ok');
    }
    let primary = '';
    if (state.mail.enabled) {
      if (m.due || needsFollowUp(m))
        primary = action('mail-respond', m.due ? 'Draft reply' : 'Follow up', 'PenLine');
      else if (m.outgoing) primary = action('mail-receive', 'Add reply template', 'MailOpen');
    }
    return wrap(
      title(name) +
        message(m) +
        form +
        (m.previous ? details('Earlier emails', m.previous.map(message).join('')) : ''),
      primary + link('mail-inbox', 'Email', 'Inbox'),
    );
  }
  function newRequest(prompt = 'Ask Elm Centre for a copy of the intake form') {
    const parts = /^(?:ask|email) (.+?) (for|about) (.+?)\s*[.?!]?$/i.exec(prompt.trim());
    if (!parts) return { address: '', subject: 'Request for ' + state.care.first, body: prompt };
    const [, who, kind, what] = parts;
    const request = kind.toLowerCase() === 'for' ? 'send me ' : 'tell me about ';
    const topic = what.replace(/^(?:a copy of )?(?:the |a |an )?/i, '');
    return {
      address: addressFor(who) || '',
      subject: topic.charAt(0).toUpperCase() + topic.slice(1),
      body: `Hello ${who},\n\nCould you ${request}${what}${state.care.self ? '' : ' for ' + state.care.first}?\n\nThanks,\nSam`,
    };
  }
  // One editor model for physical input, assistive keyboards and final voice turns.
  function change(field, value) {
    const box = state.mail;
    if (page !== 'mail-editor' || !box.draft || !['address', 'subject', 'body'].includes(field)) return;
    box.preview = null;
    if (field === 'address') {
      box.draft = {...box.draft, contact:null};
      document.querySelectorAll('.fc-contact p,.fc-contact button').forEach(el=>el.remove());
    }
    box.draft = { ...box.draft, [field]: value };
  }
  document.addEventListener('input', ({target}) => {
    if (!target.closest('#email-fields')) return;
    target.setCustomValidity('');
    change(target.name, target.value);
  });
  function editor(m) {
    return emailActions.frame(
      title(emailActions.active() ? 'Compose' : 'Email draft') +
        `<div class="fields" id="email-fields">
          <label>To<input name="address" type="email" required autocomplete="off" value="${esc(m.address)}"></label>
          <label>Subject<input name="subject" required autocomplete="off" value="${esc(m.subject)}"></label>
          <label>Message<textarea name="body" required rows="${emailActions.active() ? 4 : 8}" autocomplete="off" spellcheck="false">${esc(m.body)}</textarea></label>
        </div>` + correspondence.details(m),
      action('mail-review', 'Review', 'ArrowRight'),
    );
  }
  function screen() {
    const { draft, preview, threads } = state.mail;
    if (page === 'mail-commands') return emailActions.startScreen();
    if (page === 'mail-editor' && draft) return editor(draft);
    if (page === 'mail-preview' && preview) {
      return emailActions.frame(
        title('Review email') + message(preview) + (preview.doctor ? line('Doctor for',state.care.label) : '') + (emailActions.active() ? '' : gmail.option()),
        action('mail-send', 'Save local copy', 'FileText') + link('back', 'Edit'),
      );
    }
    const id = /^mail-open-(\d+)$/.exec(page)?.[1];
    return threads[id] ? thread(threads[id]) : inbox();
  }
  function handle(key, prompt) {
    const box = state.mail;
    if (key === 'mail-doctor') return correspondence.open('Email my doctor');
    if (key.startsWith('mail-choice-') && page==='mail-editor') return correspondence.choose(+key.slice(12));
    if (key === 'mail') return go('mail');
    if (key === 'mail-inbox') return go('mail', true);
    if (key === 'mail-enable' && page === 'mail' && !box.enabled) {
      box.enabled = true;
      box.threads.push(...samples().filter((m) => !m.form || submitted(m) < 0));
      return render('mail');
    }
    if (key === 'mail-disable' && page === 'mail' && box.enabled) {
      state.mail = setup();
      clearMailHistory();
      return window.careWorkspace ? render('mail') : navTo('tasks');
    }
    if (key.startsWith('mail-open-')) return go(key);
    const index = /^mail-open-(\d+)$/.exec(page)?.[1];
    const source = box.threads[index];
    if (key === 'mail-write') {
      box.draft = !prompt || emailActions.active() || window.careWorkspace?.mailOnly() ? { address: '', subject: '', body: '' } : newRequest(prompt);
      box.preview = null;
      return go('mail-editor');
    }
    if (key === 'mail-respond' && box.enabled && source && (source.due || needsFollowUp(source))) {
      box.draft = {
        source,
        address: source.address,
        subject: 'Re: ' + source.subject,
        body:
          source.followUp ||
          (submitted(source) < 0
            ? `Hello,\n\nCould you send me a secure link for ${whose()} intake form?\n\nThanks,\nSam`
            : `Hello,\n\nCould you confirm you received ${whose()} intake form?\n\nThanks,\nSam`),
      };
      box.preview = null;
      return go('mail-editor');
    }
    if (key === 'mail-review' && page === 'mail-editor' && box.draft) {
      const fields = $$('#email-fields input, #email-fields textarea');
      for (const field of fields) {
        field.setCustomValidity(field.value.trim() ? '' : 'Please fill in this field.');
        if (!(emailActions.listening() ? field.checkValidity() : field.reportValidity())) return;
      }
      const [address, subject, body] = fields.map((f) => f.value.trim());
      box.draft = { source: box.draft.source, address, subject, body, outgoing: true, doctor:!!box.draft.doctor };
      box.preview = Object.freeze(box.draft);
      return go('mail-preview');
    }
    if (
      key === 'mail-send' &&
      page === 'mail-preview' &&
      box.preview &&
      box.preview === box.draft &&
      emailActions.canSend(box.preview)
    ) {
      const { source, address, subject, body } = box.preview;
      const id = box.threads.indexOf(source);
      if (source && (!box.enabled || id < 0)) return;
      const sent = { address, subject, body, outgoing: true, date: today };
      if (box.preview.doctor) sent.doctor = true;
      // Redirecting a draft must not mark the original request as answered.
      if (source && source.address === address) {
        sent.previous = [source];
        box.threads.splice(id, 1);
      }
      box.threads.unshift(sent);
      box.draft = box.preview = null;
      logChange('Email saved locally', subject);
      return go('mail-open-0', true);
    }
    if (key === 'mail-receive' && box.enabled && source?.outgoing && source.date === today) {
      box.threads[index] = {
        address: source.address,
        subject: source.subject,
        date: today,
        body: 'Thanks, Sam. We got your email.',
        previous: [source, ...(source.previous || [])],
      };
      render(page);
    }
  }
  const addressFor = (name) => {
    if (window.careWorkspace?.mailOnly()) return;
    const key = name.toLowerCase();
    if (state.care.adult && key === 'orchard school') return;
    return addresses.get(key);
  };
  return { setup, screen, handle, status, next, addressFor, addDocument, change };
})();
