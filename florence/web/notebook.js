import { dateReply, toolsFor } from './assistant.js';
import { createConversation } from './conversation.js';

// One notebook per authorized selection. The Ledger's array positions stay
// local. Evidence, history and corrections always use the server revision ID.
const pins = {
  '': 'No pin',
  review: 'Needs review',
  pinned: 'Pinned support',
  handoff: 'Next shift',
};
const kinds = { all: 'All records', routine: 'Routine', health: 'Health' };
const priorityQuestion = 'What needs my attention?';
const date = (s) => new Date(s).toLocaleString();
const message = '<p role="status" id="connection-message"></p>';
const dictation = '<div id="dictation"></div>' + message;
const dropdown = (name, id, items, selected, disabled = false) =>
  '<label>' +
  name +
  '<select id="' +
  id +
  '" ' +
  (disabled ? 'disabled' : '') +
  '>' +
  Object.entries(items)
    .map(
      ([key, text]) =>
        '<option value="' +
        esc(key) +
        '" ' +
        (selected === key ? 'selected' : '') +
        '>' +
        esc(text) +
        '</option>',
    )
    .join('') +
  '</select></label>';
const author = (n, session) =>
  session.username && n.author === session.actor
    ? session.displayName || session.username
    : n.author;
function meta(n, session) {
  return (
    line('Event', date(n.occurred)) +
    line('Entered', date(n.recorded)) +
    line('Author', author(n, session)) +
    line('Category', kinds[n.kind]) +
    line('Handoff', pins[n.pin || '']) +
    line('Revision', n.id)
  );
}
function excerpt(n, quote) {
  const i = n.text.indexOf(quote);
  if (!quote || i < 0) throw Error('Invalid passage');
  return (
    '<blockquote>' +
    esc(n.text.slice(0, i)) +
    '<mark>' +
    esc(quote) +
    '</mark>' +
    esc(n.text.slice(i + quote.length)) +
    '</blockquote>'
  );
}
export function createNotebook({ api, member, session, notice, voice, label, openTool }) {
  const owner = state;
  const current = () => state === owner;
  const tools = toolsFor(session, member);
  const conversation = createConversation({
    api,
    member,
    session,
    current,
    label,
    openTool,
    voice,
    filters: () => ({ kind: filter, cutoff }),
  });
  const categories = Object.fromEntries(member.kinds.map((k) => [k, kinds[k]]));
  let form = {},
    query = '',
    filter = 'all',
    cutoff = '',
    item,
    history = [],
    busy = false,
    asking;
  const copy = (n) => ({ ...n, entered: date(n.recorded) });
  // Activity and calendar links retain the precise revision, even if refreshing
  // changes the position of a note in the list.
  const revisions = [];
  function linkRevision(n) {
    let index = revisions.indexOf(n.id);
    if (index < 0) index = revisions.push(n.id) - 1;
    return 'linked-note-' + index;
  }
  function loadNotes(notes) {
    const completed = new Set(
      state.followUps.filter((f) => f.done).map((f) => JSON.stringify([f.citation, f.name])),
    );
    state.followUps = state.followUps.filter((f) => !f.source?.startsWith('note-'));
    state.notes = [];
    for (const n of [...notes].reverse()) {
      if (n.child !== member.id) throw Error('Invalid scope');
      state.notes.push([copy(n)]);
      collectSuggestions('note-' + (state.notes.length - 1), n.text, linkRevision(n));
    }
    for (const entry of state.followUps) {
      if (completed.has(JSON.stringify([entry.citation, entry.name]))) entry.done = true;
    }
  }
  loadNotes(session.notes);
  function syncPickup() {
    if (state.care.sample && !session.notes.some((n) => n.kind === 'routine' && pickup(n.text)))
      return;
    const pickups = session.notes.filter((n) => n.kind === 'routine' && pickup(n.text));
    state.care.blankRide = !pickups.length;
    if (pickups.length) {
      const current = pickups[0];
      if (latest()?.id === current.id) return;
      if (state.care.blankRide || !latest()?.id) state.rides = [];
      state.rides.push({ ...copy(current), time: pickup(current.text) });
    } else
      state.rides = [{ text: 'No pickup recorded.', time: 'Not set', entered: '—', author: '—' }];
  }
  syncPickup();
  const keyFor = (id) => 'note-' + state.notes.findIndex((list) => list.at(-1).id === id);
  function startEditor(key) {
    const source = key === 'trip' ? latest() : key ? currentNote(key) : null;
    form = {
      source: source?.id ? source : null,
      kind: source?.kind || member.kinds[0],
      pin: source?.pin || '',
      occurred: '',
    };
  }
  function editor() {
    return (
      dictation +
      details(
        'Note details',
        '<div class="fields">' +
          dropdown('Category', 'entry-kind', categories, form.kind, !!form.source) +
          dropdown('Handoff', 'entry-pin', pins, form.pin) +
          '<label>Event time<input type="datetime-local" id="occurred" value="' +
          esc(form.occurred) +
          '"></label>' +
          '<small>Blank keeps ' +
          (form.source ? 'the original event time' : 'the current time') +
          '.</small></div>',
      )
    );
  }
  function review(a) {
    const checks = a.brief_checks ?? a.checks;
    return card(
      line('For', state.care.label) +
        line('Category', kinds[a.kind]) +
        line('Event', date(a.occurred)) +
        line('Handoff', pins[a.pin || '']) +
        checks.map(phrase).join('') +
        message,
    );
  }
  async function prepare(text, time = null) {
    if (busy || !member.edit) return;
    const screen = generation,
      draft = state.draft,
      selection = JSON.stringify(form);
    busy = true;
    notice('Checking draft…');
    try {
      const request = {
        text,
        kind: form.kind,
        pin: form.pin || null,
        replaces: form.source?.id || null,
        occurred: form.occurred ? new Date(form.occurred).toISOString() : null,
      };
      const d = await api('/api/draft', request);
      if (
        !current() ||
        screen !== generation ||
        state.draft !== draft ||
        selection !== JSON.stringify(form)
      )
        return;
      if (
        d.child !== member.id ||
        d.text !== text ||
        d.kind !== request.kind ||
        d.replaces !== request.replaces
      )
        throw Error();
      state.approval = { ...d, editing: state.editing, time, version: version() };
      go('compare');
    } catch (e) {
      if (!current() || screen !== generation) return;
      if (e.health) $('#entry-kind').closest('details').open = true;
      notice(
        e.health
          ? 'Choose Health in Note details and review again.'
          : e.status === 409
            ? 'This record changed. Reopen the latest version.'
            : 'Check the draft and event time. Try again.',
      );
    } finally {
      busy = false;
    }
  }
  async function commit(a) {
    if (busy || !member.edit || a.child !== member.id || a !== state.approval || !a.draft_id)
      return;
    busy = true;
    notice('Saving…');
    try {
      const saved = await api('/api/commit', { draft_id: a.draft_id });
      if (!current()) return;
      const n = saved.notes.find((n) => n.id === a.draft_id && n.child === member.id);
      if (saved.saved_id !== a.draft_id || saved.child !== member.id || !n || n.text !== a.text)
        throw Error();
      Object.assign(session, saved);
      loadNotes(session.notes);
      const key = keyFor(n.id);
      logChange(n.replaces ? 'Note changed' : 'Note added', date(n.recorded));
      conversation.clear();
      query = '';

      syncPickup();
      clearReview();
      go(a.time ? 'updated' : key, true);
      $('#announce').textContent = 'Saved.';
      return true;
    } catch (e) {
      if (current()) {
        const button = page === 'compare' && $('[data-do=confirm]');
        if (button && e.status !== 409) button.textContent = 'Check save';
        notice(
          e.status === 409
            ? 'Review expired or record changed. Reopen and review again.'
            : 'Save unconfirmed. Check save to verify the same note.',
        );
      }
    } finally {
      busy = false;
    }
  }
  function askScreen() {
    return wrap(
      '<div class="chat-heading">' +
        title('Ask Florence') +
        link('chat-reset', 'New chat', 'Plus') +
        '</div>' +
        '<div id="ask-start"><p>What’s on your mind?</p>' +
        link('ask-priorities', priorityQuestion, 'Search') +
        conversation.choices(['documents', 'calendar', 'mail', 'note']) +
        '</div>' +
        '<div id="ask-log" role="region" aria-label="Conversation" hidden><div id="ask-history"></div>' +
        '<section id="ask-current"><div id="ask-user"></div><div id="ask-response"></div><div id="ask-options"></div></section></div>' +
        '<p id="ask-pending" class="talk-question" hidden></p>' +
        message,
      details(
        'Search options',
        '<div class="fields">' +
          dropdown('Look in', 'kind', { all: kinds.all, ...categories }, filter) +
          '<label>As recorded through<input id="cutoff" type="datetime-local" value="' +
          esc(cutoff) +
          '"></label></div>',
      ) +
        '<div class="chat-composer"><div class="ask-talk"></div>' +
        '<textarea aria-label="Question" autocomplete="off" id="ask-text" maxlength="800" rows="1" placeholder="Message Florence…">' +
        esc(query) +
        '</textarea>' +
        ib('ask-send', 'ArrowUp', 'Send message') +
        '</div>',
      false,
      'chat-scroll',
    );
  }
  function resetChat(keepDraft = false, keepTurn = false) {
    // A filter change invalidates prior evidence. If Florence made the
    // change, let this turn report the new filter with an empty history.
    if (!keepTurn) asking?.abort();
    conversation.clear(keepTurn);
    if (!keepDraft) query = '';
    if (page === 'ask-record') {
      if (!keepDraft) $('#ask-text').value = '';
      conversation.draw();
      notice('');
    }
  }
  async function ask(text, signal, lookupOnly = false) {
    if (!text?.trim() || text.length > 800) return notice('What would you like to ask?');
    if (page !== 'ask-record') go('ask-record');
    asking?.abort();
    const turn = (asking = new AbortController());
    // A model-directed navigation can finish its answer in the persistent
    // dock. A later render still invalidates it via conversation's view token.
    turn.followNavigation = session.features.ai && !lookupOnly;
    const cancel = () => turn.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const view = generation;
    const valid = () =>
      current() && view === generation && !turn.signal.aborted && !document.hidden;
    const input = $('#ask-text');
    const sent = input.value;
    const typed = sent.trim() === text.trim();
    if (typed) {
      input.value = '';
      query = '';
    }
    $('#ask-pending').textContent = text.trim();
    $('#ask-pending').hidden = false;
    $('#ask-current').setAttribute('aria-busy', 'true');
    $('#ask-options').inert = true;
    notice('One moment…');
    $('#connection-message')?.scrollIntoView({ block: 'nearest' });
    try {
      const host = turn.followNavigation ? $('.fc-turn') : null;
      const result = await conversation.talk(text.trim(), turn.signal, host, lookupOnly, null, false);
      if (valid()) notice('');
      return result;
    } catch (error) {
      if (valid()) {
        if (typed && !input.value) input.value = query = sent;
        notice(
          error.status === 429
            ? 'Give me a moment, then try again.'
            : 'I lost the connection. Could you try that again?',
        );
      }
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (asking === turn) {
        asking = null;
        if (current() && view === generation) {
          $('#ask-pending').hidden = true;
          $('#ask-pending').textContent = '';
          $('#ask-options').inert = false;
          $('#ask-current')?.removeAttribute('aria-busy');
          if (turn.signal.aborted) notice('');
        }
      }
    }
  }
  function noteHeading(name) {
    return (
      '<div class="heading">' +
      title(name) +
      (name === 'Notes' && member.edit ? ib('search', 'Search', 'Search records') : '') +
      ib('reload-record', 'RefreshCw', 'Refresh record') +
      '</div>' +
      message
    );
  }
  function screen() {
    if (page === 'ask-record') return askScreen();
    if (page === 'handoff-notes')
      return wrap(
        noteHeading('Handoff') +
          link('ask-priorities', priorityQuestion, 'Search') +
          (session.handoff
            .map((n) => row(keyFor(n.id), 'FileText', short(n.text), pins[n.pin]))
            .join('') || card('No handoff items listed.')),
      );
    if (page === 'note-history')
      return wrap(
        title('History') +
          history
            .map((n, i) =>
              card(
                '<b>' + (i ? 'Previous' : 'Current') + '</b>' + phrase(n.text) + meta(n, session),
              ),
            )
            .join(''),
      );
    if (/^note-\d+$/.test(page) || page === 'record-source') {
      const n = page === 'record-source' ? item.n : currentNote(page);
      const key = keyFor(n.id);
      const present = key !== 'note--1';
      return wrap(
        title(page === 'record-source' ? 'Source' : 'Private note') +
          card(
            (page === 'record-source' ? excerpt(n, item.quote) : phrase(n.text)) +
              details('Source details', meta(n, session)),
          ) +
          (present ? suggestedRows(key) : '') +
          link('note-history', 'History', 'History') +
          message,
        member.edit && present ? action('edit-note', 'Edit note', 'PenLine') : '',
      );
    }
    if (page === 'notes')
      return wrap(
        noteHeading('Notes') +
          '<div class="note-tools">' +
          link('handoff-notes', 'Handoff', 'HandHeart') +
          '</div>' +
          (state.notes
            .map((v, i) => row('note-' + i, 'NotebookPen', short(v.at(-1).text)))
            .reverse()
            .join('') || '<p class="empty-list">No notes yet.</p>'),
        member.edit ? dock() : '',
      );
  }
  const source = () => (page === 'record-source' ? item.n : currentNote(page));
  async function loadHistory(revision, signal) {
    const screen = generation;
    try {
      const data = await api('/api/history', { id: revision || source().id }, signal);
      if (signal?.aborted || !current() || generation !== screen) return;
      if (data.notes.some((n) => n.child !== member.id)) throw Error();
      if (revision) {
        const n = data.notes.find((n) => n.id === revision);
        if (!n) throw Error('Missing revision');
        item = { n, quote: n.text };
        go('record-source');
      } else {
        history = data.notes;
        go('note-history');
      }
      return revision ? 'Opened the requested revision.' : 'Opened revision history.';
    } catch {
      if (!signal?.aborted && current() && generation === screen) notice('Unable to load history. Try again.');
      return 'Unable to load revision history.';
    }
  }
  const cue = () => conversation.latest()?.cue || 'topic';
  function play() {
    if (!voice || page !== 'ask-record') return;
    const answer = conversation.latest()?.record;
    if (answer?.readable) void voice.readback(answer.answer_id);
    else void voice.announce(cue());
  }
  async function refresh(signal) {
    const view = generation;
    try {
      const data = await api('/api/refresh', {}, signal);
      if (signal?.aborted || !current() || generation !== view) return;
      if (
        data.child !== member.id ||
        data.generation !== session.generation ||
        data.notes.some((n) => n.child !== member.id)
      )
        throw Error('Wrong selection');
      Object.assign(session, data);
      loadNotes(session.notes);
      resetChat(false, !!signal);
      history = [];
      item = null;
      syncPickup();
      // A refresh can reorder notes. Drop history that refers to old list positions.
      go(page, true);
      notice('Record refreshed.');
      return 'Record refreshed.';
    } catch {
      if (!signal?.aborted && current() && view === generation) notice('Could not refresh. Try again.');
      return 'Could not refresh the record.';
    }
  }
  function handleKey(key, signal) {
    if (busy && page === 'compare') return true;
    if (key.startsWith('linked-note-')) {
      const revision = revisions[Number(key.slice(12))];
      return revision ? loadHistory(revision, signal) : 'This revision is unavailable.';
    }
    if (key === 'reload-record') {
      return refresh(signal);
    }
    if (key === 'chat-reset') {
      ledgerControl.stop();
      resetChat();
      $('#ask-text')?.focus();
      return true;
    }
    if (
      (key.startsWith('assistant-') || key.startsWith('talk-person-')) &&
      (page === 'ask-record' || ledgerControl.listening() || $('.fc-turn:not(:empty)'))
    ) {
      const tool = key.replace(/^(assistant|talk)-/, '');
      const suggestion = conversation.latest()?.suggest;
      if (tool === 'search' && suggestion) void ask(suggestion, null, true);
      else if (tool === 'day') {
        const day = $('#ask-day')?.value;
        if (day && dateReply(conversation.pendingDate(), day)) void ask(day);
        else notice('Choose a date or enter it in your question.');
      } else if (tool === 'priorities' && page === 'ask-record') void ask(priorityQuestion);
      else if (
        page === 'ask-record' &&
        (filter !== 'all' || cutoff) &&
        ['notes', 'handoff'].includes(tool)
      )
        void ask(tool === 'notes' ? 'List all notes' : 'List handoff notes', null, true);
      else if (!conversation.latest() && Object.hasOwn(tools, tool)) void openTool(tool);
      else
        void conversation.choose(tool).catch(() => {
          if (current()) notice('Please try again.');
        });
      return true;
    }
    if (key === 'edit-note' && page === 'record-source') {
      const key = keyFor(item.n.id);
      if (key === 'note--1') notice('Open the current revision to edit this note.');
      else startDraft(item.n.text, key);
    } else if (key === 'note-history') return loadHistory(null, signal);
    else if (key === 'ask-send') void ask($('#ask-text').value);
    else if (key === 'ask-priorities') void ask(priorityQuestion);
    else if (/^question-\d+$/.test(key)) void ask(state.questions[Number(key.slice(9))]);
    else if (key.startsWith('passage-')) {
      const entry = conversation.latest(),
        view = generation;
      return conversation
        .check(signal)
        .then(() => {
          if (
            signal?.aborted || !current() ||
            document.hidden ||
            view !== generation ||
            entry !== conversation.latest()
          )
            return;
          item = entry?.hits?.[Number(key.slice(8))];
          if (!item) return 'The source is no longer available.';
          go('record-source');
          return 'Opened the verified source.';
        })
        .catch(() => {
          if (!signal?.aborted && current() && view === generation)
            notice('I couldn’t reopen that source. Please try again.');
          return 'The source could not be verified.';
        });
    } else if (key === 'play-answer') play();
    else if (key === 'ask-record') {
      go(key);
    } else return false;
    return true;
  }
  function mount() {
    if (page !== 'ask-record' && !asking?.followNavigation) asking?.abort();
    if (page === 'editor' && $('#entry-kind')) {
      for (const [id, key] of [
        ['entry-kind', 'kind'],
        ['entry-pin', 'pin'],
        ['occurred', 'occurred'],
      ])
        $('#' + id).onchange = (e) => {
          form[key] = e.target.value;
        };
    }
    if (page === 'ask-record') {
      void conversation.resume();
      $('#ask-text').oninput = (e) => {
        query = e.target.value;
        if (!asking) notice('');
      };
      $('#ask-text').onkeydown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.repeat) {
          e.preventDefault();
          void ask(e.target.value);
        }
      };
      $('#kind').onchange = (e) => {
        filter = e.target.value;
        resetChat(true, !e.isTrusted);
      };
      $('#cutoff').onchange = (e) => {
        cutoff = e.target.value;
        resetChat(true, !e.isTrusted);
      };
    }
  }
  function snapshot(view) {
    if (page === 'ask-record' && conversation.latest()?.hits?.length) view.focus.item = 'answer';
    if (page === 'record-source' || (!session.features.ledger && /^note-\d+$/.test(page)))
      view.focus.item = 'source';
    if (page === 'editor' || page === 'compare') view.focus.draft = 'record';
    return view;
  }
  async function run(action, signal, dispatch, editing) {
    const { type, value } = action;
    if (busy) return 'Wait for the current step.';
    if (type === 'listen') {
      play();
      return;
    }
    if (type === 'source' && page === 'ask-record') {
      if (conversation.latest()?.hits?.length !== 1) return 'Choose a source on screen.';
      handleKey('passage-0');
      return 'Source opened.';
    }
    if (
      ['edit', 'history'].includes(type) &&
      (/^note-\d+$/.test(page) || page === 'record-source')
    ) {
      handle(type === 'edit' ? 'edit-note' : 'note-history');
      return 'Check the record.';
    }
    if (!editing()) {
      if (type === 'ask' && value) return ask(value, signal);
      const route = {
        ask: 'ask-record',
        settings: 'services',
        handoff: 'handoff-notes',
      }[type];
      if (route) {
        handle(route);
        return 'Opened ' + route;
      }
    }
    if (type === 'review' && page === 'editor' && draftAction() === 'Review') {
      await handle('review');
      if (signal.aborted || !current()) return;
      return page === 'compare'
        ? 'Check the draft before confirming.'
        : 'Check the draft and details before review.';
    }
    return dispatch(action);
  }
  return {
    screen,
    mount,
    handle: handleKey,
    prepare,
    commit,
    startEditor,
    editor,
    review,
    snapshot,
    conversation,
    cancelLookup: () => asking?.abort(),
    run,
    cue,
  };
}
