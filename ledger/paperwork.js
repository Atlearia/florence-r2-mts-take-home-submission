// Local, fictional templates. A new draft copies only the fields this template requires.
const paperwork = (() => {
  const templates = {
    school: {
      name: 'School form',
      to: 'Orchard School',
      icon: 'School',
      keys: ['name', 'contact', 'mobility', 'prefers'],
    },
    intake: {
      name: 'Intake form',
      to: 'Elm Centre',
      icon: 'ClipboardList',
      keys: ['name', 'born', 'contact', 'mobility'],
    },
    support: {
      name: 'Support application',
      to: 'Elm Centre',
      icon: 'HandHeart',
      keys: ['name', 'contact', 'prefers', 'support'],
    },
    letter: {
      name: 'Letter to doctor',
      to: 'Dr. Ellis',
      icon: 'Stethoscope',
      keys: ['name', 'contact', 'letter'],
    },
  };
  const names = {
    ...labels,
    support: 'Support requested',
    letter: 'Letter',
    address: 'To',
    subject: 'Subject',
    body: 'Message',
  };
  const questions = { support: 'What support do you need?', letter: 'What would you like to say?' };
  const samples = {
    support: 'A quiet space during breaks',
    get letter() {
      return state.care.adult
        ? 'Could we discuss support at the next appointment?'
        : 'Could we arrange a time to discuss support at school?';
    },
    mobility: 'Uses a walker outdoors',
    prefers: 'Written instructions in large print',
  };
  const available = (type) => type !== 'school' || !state.care.adult;
  const valuesFor = (type) =>
    Object.fromEntries(
      templates[type].keys
        .filter((key) => key !== 'contact' || (!state.care.self && profile().contact))
        .map((key) => [key, profile()[key] || '']),
    );
  const submitted = (type) =>
    state.sentForms.findLastIndex(
      (item) => item.type === type && item.email.address === mail.addressFor(templates[type].to),
    );
  function start(type, fresh = false) {
    if (!available(type)) return go('forms');
    const index = submitted(type);
    if (!fresh && index >= 0) return go('filed-' + index);
    const { name, to } = templates[type];
    state.formDraft = {
      type,
      title: name,
      version: state.profiles.length,
      values: valuesFor(type),
      email: {
        address: mail.addressFor(to),
        subject: name,
        body:
          'Hello,\n\nPlease see the attached ' +
          (type === 'letter' ? 'letter' : name.toLowerCase()) +
          '.\n\nThank you' +
          (state.care.self || profile().contact
            ? ',\n' + (state.care.self ? profile().name : profile().contact)
            : '.'),
      },
      changes: [],
      edit: null,
      review: null,
    };
    go('document-draft');
  }
  function request(text) {
    // Only explicit template requests can preselect a recipient. Unknown names go to the chooser.
    const what = text
      .toLowerCase()
      .replace(
        /^(?:fill(?: in| out)?|prepare|start|open|draft|write|make|create) (?:the |an? |my )?/,
        '',
      )
      .replace(/[.!?]$/, '');
    if (/^(school|intake) (?:form|application)$/.test(what)) start(what.split(' ')[0], true);
    else if (what === 'support application') start('support', true);
    else if (/^letter to (?:my doctor|doctor|dr\.? ellis)$/.test(what)) start('letter', true);
    else go('forms');
  }
  function chooser() {
    return wrap(
      title('Forms') +
        Object.entries(templates)
          .filter(([key]) => available(key))
          .map(([key, form]) =>
            row('form-' + key, form.icon, form.name, submitted(key) >= 0 ? 'Saved' : ''),
          )
          .join('') +
        row('documents', 'FolderClosed', 'Documents'),
    );
  }
  const container = (d, key) => (Object.hasOwn(d.email, key) ? d.email : d.values);
  const missing = (d) => Object.keys(d.values).find((key) => !d.values[key].trim());
  function snapshot(d) {
    return Object.freeze({
      type: d.type,
      title: d.title,
      version: d.version,
      values: Object.freeze({ ...d.values }),
      email: Object.freeze({ ...d.email }),
    });
  }
  function source(d) {
    const original = state.profiles[d.version - 1];
    const rows = Object.keys(d.values)
      .filter((k) => Object.hasOwn(original, k))
      .map((k) => line(names[k], original[k]))
      .join('');
    const school =
      d.type === 'school' ? details('School letter', phrase(state.documents[0].text)) : '';
    return details('Personal details · v' + d.version, rows) + school;
  }
  // Compare graphemes to keep an accent or joined emoji with the character being edited.
  const split = (s) =>
    typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment)
      : Array.from(s);
  function highlight(value, other) {
    const a = split(value),
      b = split(other);
    let left = 0,
      right = 0;
    const n = Math.min(a.length, b.length);
    while (left < n && a[left] === b[left]) left++;
    while (left + right < n && a.at(-1 - right) === b.at(-1 - right)) right++;
    const end = a.length - right;
    return (
      esc(a.slice(0, left).join('')) +
      '<mark>' +
      esc(a.slice(left, end).join('')) +
      '</mark>' +
      esc(a.slice(end).join(''))
    );
  }
  function field(d, key, editable, flash) {
    const value = container(d, key)[key];
    const changed = d.changes?.some((change) => change.key === key);
    const open = editable && !['name', 'contact'].includes(key);
    const label = names[key] + (changed ? ' · Edited' : '');
    const before = flash?.key === key ? flash.before : null;
    const display = value || questions[key] || 'Add answer';
    const text = before != null && value ? highlight(value, before) : esc(display);
    const replacement = before
      ? `<span aria-hidden="true" class="outgoing">${esc(before)}</span>`
      : '';
    const content = `<span class="doc-data"><span class="doc-label">${esc(label)}</span>
        <span class="doc-value">${replacement}<span>${text}</span></span></span>`;
    const cls =
      'doc-field' +
      (!value ? ' blank' : '') +
      (changed ? ' amended' : '') +
      (before != null ? ' replaced' : '');
    if (!open) return `<div class="${cls}">${content}</div>`;
    return btn(
      'doc-edit-' + key,
      content + icon(value ? 'PenLine' : 'Plus', 20),
      cls,
      `aria-label="${esc((value ? 'Edit ' : 'Add ') + label + ', ' + display)}"`,
    );
  }
  function sheet(d, editable = false, flash = null) {
    const to =
      Object.values(templates).find((t) => mail.addressFor(t.to) === d.email.address)?.to ||
      d.email.address;
    const top = editable
      ? `<div class="doc-letterhead">${flower(23)}<strong>${esc(to)}</strong><span>Draft</span></div>`
      : `<h2 class="doc-letterhead">${icon('Paperclip', 20)}${esc(d.title)}<span>DOCX</span></h2>`;
    return `<div class="doc-sheet${editable ? ' writable' : ' attached'}">${top}${Object.keys(
      d.values,
    )
      .map((k) => field(d, k, editable, flash))
      .join('')}</div>`;
  }
  const undo = (d) => (d.changes.length ? link('doc-undo', 'Undo', 'Undo2') : '');
  const download = () => link('doc-download', 'Download Word', 'ArrowDown');
  const feedback = '<p class="doc-status" role="status"></p>';
  const wrapDoc = (content, foot) => wrap(content, feedback + foot, false, 'doc-view');
  function draft(d) {
    const question = missing(d);
    return wrapDoc(
      `<div class="doc-heading">${title(d.title)}${undo(d)}</div>` +
        sheet(d, true, d.flash) +
        source(d),
      (question
        ? action('doc-edit-' + question, 'Add answer', 'Plus')
        : action('doc-review', 'Review email', 'Mail')) +
        `<div class="doc-actions">${question ? '' : download()}${link('doc-cancel', 'Cancel')}</div>`,
    );
  }
  function editing(d) {
    const { key, before, value } = d.edit;
    const heading =
      key === 'address' ? 'Recipient' : before ? names[key] : questions[key] || names[key];
    const mark = before
      ? `<div class="doc-prior"><span class="doc-label">Before</span><p>${highlight(before, value)}</p></div>`
      : '';
    const attrs = 'id="doc-input" required autocomplete="off" spellcheck="false"';
    const input = ['address', 'subject', 'born'].includes(key)
      ? `<input ${attrs} type="${key === 'address' ? 'email' : 'text'}" maxlength="${key === 'address' ? 254 : 120}" value="${esc(value)}">`
      : `<textarea ${attrs} rows="${key === 'letter' || key === 'body' ? 6 : 3}" maxlength="1500">\n${esc(value)}</textarea>`;
    const example = samples[key] ? link('doc-example', 'Voice sample', 'Mic') : '';
    const to = templates[d.type].to;
    const other =
      key === 'address'
        ? [...new Set([to, 'Dr. Ellis'])]
            .filter((name) => mail.addressFor(name) !== before)
            .map((name) =>
              btn(
                'doc-recipient-' + (name === to ? 'original' : 'doctor'),
                icon('User', 19) + esc(name),
                'link',
              ),
            )
            .join('')
        : '';
    return wrapDoc(
      (heading.endsWith('?')
        ? `<h1 tabindex="-1">${heading.slice(0, -1)}<span>?</span></h1>`
        : title(heading)) +
        `<div class="doc-zoom">${mark}<div class="fields"><label for="doc-input">${before ? 'After' : 'Your answer'}</label>${input}</div>
      <div class="doc-options">${example}${other}</div></div>`,
      action(
        'doc-apply',
        before ? 'Apply change' : 'Add to draft',
        'Check',
        !value.trim() || value === before,
      ) + link('doc-abandon', before ? 'Cancel change' : 'Cancel'),
    );
  }
  function message(d, editable) {
    return (
      '<div class="doc-mail">' +
      ['address', 'subject', 'body'].map((k) => field(d, k, editable, d.flash)).join('') +
      '</div>'
    );
  }
  function review(d) {
    // Keep the send control after the attachment even at high zoom or with a long answer.
    return wrap(
      `<div class="doc-heading">${title('Review email')}${undo(d)}</div>` +
        message(d, true) +
        sheet(d.review) +
        gmail.option() +
        '<div class="doc-approve">' +
        action('doc-send', 'Save local copy', 'FileText') +
        link('back', 'Edit document', 'PenLine') +
        '</div>',
      '',
      false,
      'doc-view doc-check',
    );
  }
  const flight = () =>
    `<div class="doc-flight" aria-hidden="true"><svg viewBox="0 0 126 60" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="4 4"><path d="M3 45Q59 57 57 29C55 4 22 20 40 37Q57 53 96 18"/></svg>${icon('Send', 33)}</div>`;
  function receipt(d, id) {
    return wrapDoc(
      flight() +
        title('Email saved locally') +
        card(line('To', d.email.address) + line('Document', d.title) + line('Saved', demoTime)) +
        row('copy-' + id, 'MailOpen', 'View saved email') +
        row('doc-download', 'ArrowDown', 'Download Word') +
        row('doc-new', 'FilePen', 'Start another copy'),
      action('today', 'Today', 'House') + link('documents', 'Documents', 'FolderClosed'),
    );
  }
  function copy(d) {
    return wrapDoc(
      title('Saved email') + line('Saved', demoTime) + message(d, false) + sheet(d) + source(d),
      action('doc-eml', 'Outlook copy (.eml)', 'ArrowDown') + download(),
    );
  }
  function discard(d) {
    const editing = !!d.edit;
    return wrapDoc(
      title(editing ? 'Discard change?' : 'Discard draft?') +
        (editing ? card(correction(d.edit.before || 'Blank', d.edit.value || 'Blank')) : sheet(d)),
      action('back', 'Keep editing', 'PenLine') +
        link('doc-discard', editing ? 'Discard change' : 'Discard draft'),
    );
  }
  function screen() {
    const d = state.formDraft;
    if (page === 'forms') return chooser();
    if (page === 'document-draft') return draft(d);
    if (page === 'document-edit') return editing(d);
    if (page === 'document-review') return review(d);
    if (page === 'document-discard') return discard(d);
    if (page === 'document-stale')
      return wrapDoc(
        title('Details changed') +
          details('Previous draft', sheet(d)) +
          source({ ...d, version: state.profiles.length }),
        action('doc-refresh', 'Review latest details', 'RefreshCw') + link('doc-cancel', 'Cancel'),
      );
    const [kind, id] = page.split('-');
    if (kind === 'filed') return receipt(state.sentForms[id], id);
    if (kind === 'copy') return copy(state.sentForms[id]);
  }

  // The entire draft is one entry in Ledger's back stack. Substeps replace one another
  // so leaving or starting a new copy cannot bring a previous approval back to life.
  function show(d, next, focus, flash) {
    d.review = next === 'document-review' ? snapshot(d) : null;
    d.flash = flash;
    render(next, focus && { key: focus }, !!focus);
    d.flash = null;
    if (focus) {
      document.activeElement.scrollIntoView({ block: 'nearest' });
      $('#announce').textContent = flash ? 'Draft updated' : '';
    }
    if (next === 'document-edit') {
      const input = $('#doc-input');
      input.focus();
      input.select();
    }
  }
  function openField(d, key) {
    const before = container(d, key)[key];
    d.edit = { key, value: before, before, from: page };
    show(d, 'document-edit');
  }
  function update(value) {
    const input = $('#doc-input'),
      edit = state.formDraft.edit;
    input.setCustomValidity('');
    edit.value = value;
    const before = $('.doc-prior p');
    if (before) before.innerHTML = highlight(edit.before, value.trim());
    $('[data-do="doc-apply"]').disabled = !value.trim() || value.trim() === edit.before;
    const example = $('[data-do="doc-example"]');
    if (example) example.hidden = value !== edit.before && !!value.trim();
  }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'doc-input') update(e.target.value);
  });
  function fillExample(d, key) {
    const input = $('#doc-input');
    input.value =
      key === 'doc-example'
        ? samples[d.edit.key]
        : mail.addressFor(key === 'doc-recipient-doctor' ? 'Dr. Ellis' : templates[d.type].to);
    update(input.value);
    input.focus();
    input.classList.add('example-filled');
    $('#announce').textContent = 'Suggestion ready for review';
  }
  function closeField(d, apply) {
    const { key, before, value, from } = d.edit;
    const after = value.trim();
    if (apply) {
      const input = $('#doc-input');
      if (key === 'address' && !isDocumentAddress(after))
        input.setCustomValidity('Enter one email address, like name@clinic.example.');
      if (!input.reportValidity() || !after || before === after) return;
      d.changes.push({ key, before });
      container(d, key)[key] = after;
    }
    d.edit = null;
    show(d, from, 'doc-edit-' + key, apply ? { key, before } : null);
  }
  function undoChange(d) {
    const { key, before } = d.changes.pop();
    const values = container(d, key);
    const outgoing = values[key];
    values[key] = before;
    show(
      d,
      values === d.email && !missing(d) ? 'document-review' : 'document-draft',
      'doc-edit-' + key,
      { key, before: outgoing },
    );
    $('#announce').textContent = 'Change undone';
  }
  function exit() {
    state.formDraft = null;
    handle('back');
  }
  function back(d, key) {
    if (page === 'document-review') return show(d, 'document-draft', 'doc-review');
    if (page === 'document-discard') {
      if (key === 'doc-discard') return d.edit ? closeField(d, false) : exit();
      return show(d, d.returnTo);
    }
    if (d.edit && d.edit.value === d.edit.before) return closeField(d, false);
    if (!d.edit && !d.changes.length) return exit();
    d.returnTo = page;
    show(d, 'document-discard');
  }
  function fresh(d) {
    if (d.version === state.profiles.length) return true;
    d.edit = null;
    show(d, 'document-stale');
    return false;
  }
  function refresh(d) {
    const current = valuesFor(d.type);
    for (const key of Object.keys(current)) {
      const first = d.changes.find((c) => c.key === key);
      if (first) first.before = current[key];
      else d.values[key] = current[key];
    }
    d.version = state.profiles.length;
    show(d, 'document-draft');
  }
  function send(d) {
    const reviewed = d.review;
    if (!reviewed || !fresh(d) || missing(d) || !isDocumentAddress(d.email.address)) return;
    if (JSON.stringify(reviewed) !== JSON.stringify(snapshot(d))) return show(d, 'document-draft');
    state.formDraft = null;
    const index = state.sentForms.push(reviewed) - 1;
    mail.addDocument(index);
    if (d.type === 'school' && submitted('school') === index)
      resolveSuggestion(state.followUps.findIndex((item) => item.type === 'school'));
    logChange('Form saved locally', d.title);
    clearReview();
    go('filed-' + index, true);
  }
  function attachment(d) {
    return {
      title: d.title,
      fields: Object.entries(d.values).map(([k, v]) => [names[k], v]),
    };
  }
  function save(d, email) {
    const form = attachment(d);
    const ok = email ? downloadEmail(d.email, form) : downloadDocument(form);
    $('.doc-status').textContent = ok ? 'Download started' : 'Couldn’t download. Check the fields.';
  }
  function route(key) {
    if (key.startsWith('form-') && Object.hasOwn(templates, key.slice(5))) {
      start(key.slice(5));
      return true;
    }
    const sent = /^(filed|copy)-(\d+)$/.exec(page);
    if (sent) {
      const d = state.sentForms[sent[2]];
      if (key === 'doc-download' || key === 'doc-eml') save(d, key === 'doc-eml');
      else if (key === 'doc-new') start(d.type, true);
      else return false;
      return true;
    }
    const d = state.formDraft;
    if (!d || !page.startsWith('document-')) return false;
    if (key === 'back' || key === 'doc-cancel' || key === 'doc-discard') back(d, key);
    else if (page === 'document-edit') {
      if (key === 'doc-apply' || key === 'doc-abandon') closeField(d, key === 'doc-apply');
      else if (key === 'doc-example' || key.startsWith('doc-recipient-')) fillExample(d, key);
    } else if (page === 'document-stale' && key === 'doc-refresh') refresh(d);
    else if (page === 'document-draft' || page === 'document-review') {
      if (key.startsWith('doc-edit-')) openField(d, key.slice(9));
      else if (key === 'doc-undo' && d.changes.length) undoChange(d);
      else if (key === 'doc-send' && page === 'document-review') send(d);
      else if (page === 'document-draft' && !missing(d) && fresh(d)) {
        if (key === 'doc-review') show(d, 'document-review');
        else if (key === 'doc-download') save(d, false);
      }
    }
    return true;
  }
  function reviewed() {
    const d = state.formDraft;
    if (
      !d?.review ||
      d.version !== state.profiles.length ||
      JSON.stringify(d.review) !== JSON.stringify(snapshot(d))
    )
      return null;
    return d.review;
  }
  return { screen, handle: route, request, reviewed, attachment, sheet, flight };
})();
