// Route only known view names and editable fields into Ledger's manual handlers.
const ledgerControl = (() => {
  const routes = new Map(
    Object.entries({
      today: 'today',
      tasks: 'tasks',
      records: 'record',
      circle: 'circle',
      mail: 'mail',
      calendar: 'calendar',
      appointment: 'calendar-new',
      forms: 'forms',
      followups: 'followups',
      documents: 'documents',
      ride: 'ride',
      trip: 'trip',
      activity: 'activity',
      notes: 'notes',
      profile: 'profile',
      display: 'display',
      accessibility: 'support-settings',
      florence: 'florence',
      handoff: 'people',
    }),
  );
  let panel, bound;
  const active = () =>
    !!state &&
    (window.careWorkspace ? window.careWorkspace.active() : circleAccess.approved(state.care.id)) &&
    !emailActions.active() &&
    !/^(?:gmail|locked|supports|welcome|care-list|proxy-|request-|response-|remove-|add-person|circle-access)/.test(
      page,
    );
  function sync() {
    const current = active() ? state.care : null;
    if (current !== bound) {
      panel?.dispose();
      panel = null;
      bound = current;
      if (current) {
        panel = FlorenceControl.create({
          mobile: mobileAssistant,
          current: () => active() && bound === state.care,
          interrupt: () => {},
          cancel,
          run: dispatch,
          ...window.careWorkspace?.controls({ snapshot, dispatch, editing }),
        });
      }
    }
    if (panel) {
      const home = $('.talk, .ask-talk');
      const fullChat = panel.bar.querySelector('.fc-panel [data-do="ask-record"]');
      if (fullChat) fullChat.hidden = page !== 'today';
      if (home) home.prepend(panel.bar);
      // Keep the same input, reply and stop control when a task changes screens.
      else if (window.careWorkspace || panel.listening()) $('#app').append(panel.bar);
    }
  }
  // Versioned view contract. Keep private fields and local record IDs inside Ledger.
  function snapshot() {
    const [kind] = page.split('-');
    const draft =
      {
        'mail-editor': 'email',
        'mail-preview': 'email',
        'calendar-form': 'appointment',
        'calendar-check': 'appointment',
        'paper-editor': 'profile',
        'paper-check': 'profile',
        editor: state.editing === 'trip' ? 'pickup' : 'note',
        compare: state.editing === 'trip' ? 'pickup' : 'note',
        choose: 'handoff',
        preview: 'handoff',
      }[page] ||
      (kind === 'document' && state.formDraft?.type) ||
      'none';
    const item = /^mail-open-\d+$/.test(page)
      ? 'message'
      : /^calendar-event-\d+$/.test(page)
        ? 'appointment'
        : /^document-\d+$/.test(page)
          ? 'document'
          : /^followup-\d+$/.test(page)
            ? 'followup'
            : /^note-\d+$/.test(page)
              ? 'note'
              : { trip: 'pickup', ride: 'ride', profile: 'profile' }[page] || 'none';
    const stage =
      draft === 'none'
        ? 'browse'
        : /^(?:mail-preview|calendar-check|document-review|paper-check|compare|preview)$/.test(page)
          ? 'review'
          : 'editing';
    const message = state.mail.draft;
    const needs =
      draft === 'email' && message
        ? !message.address
          ? 'recipient'
          : !message.body
            ? 'message'
            : !message.subject
              ? 'subject'
              : 'none'
        : page === 'document-edit'
          ? 'field'
          : page === 'calendar-form' && !state.calendar.draft.time
            ? 'time'
            : 'none';
    const screen =
      {
        document: draft === 'none' ? 'documents' : 'forms',
        note: 'notes',
        followup: 'followups',
        paper: 'profile',
        editor: 'today',
        record: 'today',
        support: 'accessibility',
      }[kind] || kind;
    return {
      version: 1,
      surface: 'ledger',
      revision: 'ledger-' + generation,
      screen,
      focus: { item, draft, stage, needs },
    };
  }
  function selectItem(value) {
    const [, kind, number] = /^(document|appointment|followup|note|email):(\d+)$/.exec(value) || [];
    if (!kind || !number || editing()) return;
    const index = Number(number) - 1;
    if (index < 0 || !Number.isSafeInteger(index)) return;
    let key;
    if (kind === 'document' && page === 'documents' && state.documents[index])
      key = 'document-' + index;
    if (kind === 'appointment' && page === 'calendar')
      key = calendar.items().filter((i) => i.key !== 'trip')[index]?.key;
    if (kind === 'note' && page === 'notes' && state.notes[index])
      key = 'note-' + (state.notes.length - 1 - index);
    if (kind === 'followup' && page === 'followups') {
      const selected = openFollowUps()[index];
      if (selected) key = 'followup-' + state.followUps.indexOf(selected);
    }
    if (kind === 'email' && page === 'mail' && state.mail.enabled && state.mail.threads[index])
      key = 'mail-open-' + index;
    if (!key) return 'Choose a listed item on the matching screen.';
    handle(key);
    FlorenceControl.mark($('h1'));
    return 'Selected item opened.';
  }
  function cancel() {
    if (!active() || state.care !== bound) return;
    if (window.careWorkspace?.cancelPdf?.()) return;
    if (['mail-preview', 'compare', 'calendar-check'].includes(page)) {
      if (page === 'mail-preview') state.mail.preview = null;
      if (page === 'calendar-check') state.calendar.review = null;
      handle('back');
    }
  }
  function editing() {
    return (
      /^(mail-(editor|preview)|editor|compare|leave|calendar-(form|check)|document-(draft|review|edit)|paper-editor|paper-check|preview|choose)$/.test(
        page,
      ) || !!state?.formDraft
    );
  }
  function field(element, value) {
    if (!element || !value || (element.maxLength > 0 && value.length > element.maxLength)) return;
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    FlorenceControl.mark(element);
    return 'Check the highlighted field.';
  }
  function change(value) {
    if (page === 'mail-preview' || page === 'mail-editor') return correspondence.edit(value);
    if (page === 'editor') {
      const draft = $('#draft');
      const next =
        /^(?:note|change note to|replace note with) /i.test(value) || state.editing
          ? value.replace(/^(?:note|change note to|replace note with) /i, '')
          : [draft.value.trimEnd(), value].filter(Boolean).join(' ');
      return field(draft, next);
    }
    if (page === 'paper-editor') {
      const m = /^(?:change )?(mobility|prefers|born)(?: to)? (.+)$/i.exec(value);
      if (m) return field($('#paper-fields input[name="' + m[1].toLowerCase() + '"]'), m[2]);
      return 'Choose Mobility, Prefers or Born.';
    }
    if (page === 'document-draft' || page === 'document-review') {
      const m =
        /^(?:edit|change) (support|prefers|mobility|letter|subject|body|address)[.!]?$/i.exec(
          value,
        );
      const d = state.formDraft;
      if (!m || !d) return;
      const key = m[1].toLowerCase();
      if (!Object.hasOwn(d.values, key) && !Object.hasOwn(d.email, key)) return;
      handle('doc-edit-' + key);
      return 'Check the field. Apply the change on screen.';
    }
    if (page === 'search') return field($('#query'), value);
    if (['calendar-form', 'calendar-check'].includes(page))
      return mobileAssistant.changeAppointment(value);
    if ($('#doc-input')) return field($('#doc-input'), value.replace(/^change to /i, ''));
    if (page === 'mail' && /^open (?:email|message) \d+[.!]?$/i.test(value)) {
      const index = parseInt(value.split(' ').at(-1), 10) - 1;
      if (!state.mail.enabled || !state.mail.threads[index])
        return 'Choose a visible message first.';
      handle('mail-open-' + index);
      FlorenceControl.mark($('h1'));
      return 'Message opened.';
    }
    if (
      /^mail-open-/.test(page) &&
      /^(?:draft (?:a )?reply|reply|follow up)[.!]?$/i.test(value) &&
      $('[data-do="mail-respond"]')
    ) {
      handle('mail-respond');
      FlorenceControl.mark($('#email-fields'));
      return 'Check the reply draft.';
    }
    if (!editing() && /^(?:remind me|follow up|pickup at|pick up at)\b/i.test(value)) {
      startDraft(value);
      state.dirty = true;
      return 'Check the draft before review.';
    }
  }
  function dispatch({ type, value = '' }) {
    if (!active() || state.care !== bound || document.hidden) return;
    if (typeof value !== 'string' || value.length > 800) return;
    if (state.care.self && ['circle', 'handoff'].includes(type))
      return 'Available in caregiver mode.';
    if (type === 'context') return change(value);
    if (type === 'item') return selectItem(value);
    const { item } = snapshot().focus;
    if (!editing() && ['edit', 'reply', 'plan', 'history'].includes(type)) {
      let key;
      if (type === 'edit') {
        key = { profile: 'edit-profile', note: 'edit-note', pickup: 'change', ride: 'change' }[
          item
        ];
        if (item === 'appointment') key = 'calendar-edit-' + page.split('-')[2];
      }
      if (type === 'history' && item === 'pickup') key = 'history';
      if (type === 'reply' && item === 'message') key = 'mail-respond';
      if (type === 'plan' && item === 'followup') {
        const target = state.followUps[+page.split('-')[1]];
        if (target && !target.done && !target.replaced && target.type !== 'school') key = 'plan';
      }
      if (!key) return 'Select an eligible item first.';
      const old = generation;
      handle(key);
      if (generation === old) return 'This action is unavailable for the selected item.';
      FlorenceControl.mark($('h1'));
      return 'Check the selected item on screen.';
    }
    if (type === 'back') {
      if (page === 'calendar-check') state.calendar.review = null;
      if (page === 'mail-preview') state.mail.preview = null;
      if (
        editing() &&
        ![
          'compare',
          'calendar-check',
          'mail-preview',
          'editor',
          'document-review',
          'paper-check',
        ].includes(page)
      )
        return 'Use the on-screen back control to leave this draft.';

      handle('back');
    } else if (type === 'review') {
      const key = {
        'mail-editor': 'mail-review',
        'calendar-form': 'calendar-review',
        'paper-editor': 'paper-review',
        editor: 'review',
        'document-draft': 'doc-review',
      }[page];
      if (!key) return 'Review the open draft on screen. Confirmation is manual.';
      const before = page;
      if (page === 'editor' && draftAction() !== 'Review')
        return 'Use the editor button to continue.';
      const reviewed = () => {
        if (before === page) return 'Review did not open. Check the draft fields.';
        FlorenceControl.mark($('h1'));
        return 'Review is open. No changes have been committed.';
      };
      const result = handle(key);
      return result?.then ? result.then(reviewed) : reviewed();
    } else if (editing()) return 'Finish this draft or use Back on screen first.';
    else if (type === 'appointment' && value) {
      return mobileAssistant.appointment(value);
    } else if (type === 'compose') return correspondence.open(value);
    else if (['school', 'intake', 'support', 'letter'].includes(type)) handle('form-' + type);
    else if (type === 'reminder') {
      if (value) {
        startDraft(value);
        state.dirty = true;
      } else handle('remind');
    } else if (type === 'form') paperwork.request(value);
    else if (type === 'search') {
      handle('search');
      if (value) field($('#query'), value);
    } else if (type === 'note' || (type === 'ask' && !value)) {
      startDraft(value);
      state.dirty = !!value;
    } else if (type === 'ask') {
      if (!state.questions.includes(value)) state.questions.unshift(value);
      go('question-' + state.questions.indexOf(value));
    } else if (routes.has(type)) handle(routes.get(type));
    else return;
    FlorenceControl.mark($('#app h1'));
    return 'Opened ' + ($('#app h1')?.textContent || 'the selected view');
  }
  return {
    sync,
    noteText(value, replace) {
      if (!active() || state.care !== bound || document.hidden || page !== 'editor') return;
      const draft = $('#draft');
      if (!draft || !value) return;
      const next = replace ? value : [draft.value.trimEnd(), value].filter(Boolean).join(' ');
      return field(draft, next) || 'That text is too long for this note.';
    },
    listening: () => !!panel?.listening(),
    resume: (continuation) => panel?.resume(continuation),
    dispatch,
    stop: () => panel?.stop(''),
  };
})();
