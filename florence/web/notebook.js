import {
  asksForSource,
  canSupplyDate,
  choiceReply,
  dateReply,
  plan,
  toolsFor,
} from './assistant.js';

// One notebook per authorized selection. The Ledger's array positions stay
// local. Evidence, history and corrections always use the server revision ID.
const pins = {
  '': 'No pin',
  review: 'Needs review',
  pinned: 'Pinned support',
  handoff: 'Next shift',
};
const kinds = { all: 'All records', routine: 'Routine', health: 'Health' };
const highlights = {
  ...pins,
  conflict: 'Compare reports',
  change: 'Possible change',
  followup: 'Check follow-up',
  support: 'Possible support',
  suggested: 'AI suggestion',
};
const priorityQuestion = 'What needs my attention?';
const labels = {
  answer: 'From the record',
  review: 'Needs review',
  conflict: 'Unresolved',
  abstain: 'Related notes',
  deny: 'Unavailable',
  clarify: 'One detail needed',
};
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
  const shortcuts = ['documents', 'notes', 'calendar', 'mail', 'note', 'handoff'];
  let previous = null,
    pendingDate,
    lastLookup,
    choices = [],
    suggestion = '';
  const categories = Object.fromEntries(member.kinds.map((k) => [k, kinds[k]]));
  let inlineCue;
  let form = {},
    answer,
    passages = [],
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
      answer = null;
      passages = [];

      syncPickup();
      clearReview();
      go(a.time ? 'updated' : key, true);
      $('#announce').textContent = 'Saved.';
    } catch (e) {
      if (current())
        notice(
          e.status === 409
            ? 'Review expired or record changed. Reopen and review again.'
            : 'Save unconfirmed. Retry this confirmation to check the same note.',
        );
    } finally {
      busy = false;
    }
  }
  function askScreen() {
    return wrap(
      title('Ask Florence') +
        '<div class="fields"><textarea aria-label="Question" autocomplete="off" id="ask-text" maxlength="800" rows="3" placeholder="Ask about a note or tell me what you need…">' +
        esc(query) +
        '</textarea></div>' +
        dictation +
        '<p id="ask-response" role="status"></p><div id="ask-options"></div>' +
        '<div id="ask-start">' +
        link('ask-priorities', priorityQuestion, 'Search') +
        quickTools(['documents', 'calendar', 'mail', 'note']) +
        '</div>' +
        details(
          'Search options',
          '<div class="fields">' +
            dropdown('Look in', 'kind', { all: kinds.all, ...categories }, filter) +
            '<label>As recorded through<input id="cutoff" type="datetime-local" value="' +
            esc(cutoff) +
            '"></label></div>',
        ),
      action('ask-send', 'Ask Florence', 'Search'),
    );
  }
  function quickTools(names) {
    return (
      '<div class="ask-tools">' +
      names
        .filter((t) => Object.hasOwn(tools, t))
        .map((t) => link('assistant-' + t, tools[t][0], tools[t][1]))
        .join('') +
      '</div>'
    );
  }
  function inlineResponse(text = '', cue, options = '') {
    inlineCue = cue;
    $('#ask-response').textContent = text;
    $('#ask-options').innerHTML = options;
    $('#ask-start').hidden = !!options;
    if (text) $('#ask-response').scrollIntoView({ block: 'nearest' });
  }
  function choosePerson(step) {
    // The app can suggest a person but a user must activate a labelled button.
    const tool = ['documents', 'notes', 'calendar', 'mail', 'handoff', 'reminders'].includes(
      step.tool,
    )
      ? step.tool
      : 'ask';
    const people = session.children.filter((p) => p.id !== session.selfId || step.person === p.id);
    if (step.person)
      people.sort((a, b) => Number(b.id === step.person) - Number(a.id === step.person));
    choices = people.map((person) => ({ person: person.id, tool, request: step.request || query }));
    const prompt =
      tool === 'documents'
        ? 'Whose documents would you like to see?'
        : tool === 'ask'
          ? 'Who would you like to ask about?'
          : 'Whose ' + (tools[tool]?.[0].toLowerCase() || 'record') + ' should I open?';
    const instruction = step.person
      ? 'Choose a profile to continue. I put the matching name first.'
      : prompt;
    inlineResponse(
      people.length ? instruction : 'Choose an available tool for this profile.',
      'screen',
      people.length
        ? '<div class="ask-people">' +
            people.map((p, i) => row('assistant-person-' + i, 'User', label(p))).join('') +
            '</div>'
        : quickTools(shortcuts),
    );
  }
  function followUp() {
    return link('assistant-follow', 'Ask a follow-up', 'MessageCircle');
  }
  function followFromAnswer() {
    // Return to this selection's composer without accumulating stale answers
    // in the back stack. Only the last question is used to resolve references.
    handle('back');
    query = '';
    $('#ask-text').value = '';
    $('#ask-text').focus();
    inlineResponse(
      'Ask another question or say “show the source” to revisit the last result.',
      'screen',
    );
  }
  async function ask(text, signal, lookupOnly = false) {
    if (!text?.trim() || text.length > 800) {
      notice('Enter a question up to 800 characters.');
      return;
    }
    text = text.trim();
    const revisit = asksForSource(text) ? lastLookup : null;
    const reply = choiceReply(text, choices, session.children);
    const dated = dateReply(pendingDate, text);
    if (revisit) text = revisit.question;
    lastLookup = null;
    if (dated) text = dated;
    pendingDate = null;
    choices = [];
    suggestion = '';
    if (page !== 'ask-record') {
      if (page === 'answer-record') handle('back');
      if (page !== 'ask-record') {
        query = text;
        filter = 'all';
        cutoff = '';
        go('ask-record');
      }
    }
    asking?.abort();
    const turn = (asking = new AbortController());
    const cancel = () => turn.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const screen = generation;
    const valid = () =>
      current() &&
      screen === generation &&
      asking === turn &&
      !turn.signal.aborted &&
      !document.hidden;
    query = text;
    $('#ask-text').value = text;
    inlineResponse();
    notice('Working on it…');
    try {
      if (asksAboutAccess(text)) {
        await api('/api/check', {}, turn.signal);
        if (!valid()) return;
        const permitted = ['routine', 'health']
          .filter((kind) => member.kinds.includes(kind))
          .join(' and ');
        notice('');
        inlineResponse('I can search ' + permitted + ' notes for this profile.', 'screen');
        return 'Opened Ask Florence';
      }
      const step = reply
        ? { ...reply, pick: true }
        : lookupOnly || dated || revisit
          ? { tool: 'ask' }
          : await plan(text, session, tools, previous, api, turn.signal);
      if (!valid()) return;
      const tool = step.tool;
      const filteredList = (filter !== 'all' || cutoff) && ['notes', 'handoff'].includes(tool);
      if (step.pick || (!filteredList && !['ask', 'priorities'].includes(tool))) {
        await api('/api/check', {}, turn.signal);
        if (!valid()) return;
        notice('');
        if (step.pick || tool === 'children') choosePerson(step);
        else if (tool === 'hello' || tool === 'help')
          inlineResponse(
            (tool === 'hello' ? 'Hi! ' : '') +
              'I can find a note, check what needs attention or open a tool for you. What would you like to do?',
            'screen',
            quickTools(['priorities', ...shortcuts]),
          );
        else if (tool === 'blocked')
          inlineResponse(
            'I haven’t made any changes. You can choose a tool below and review any changes before confirming.',
            'screen',
            quickTools(shortcuts),
          );
        else if (tool === 'today' && step.ai && session.selfId && member.id !== session.selfId)
          inlineResponse('Return to your own profile?', 'screen', quickTools(['today']));
        else if (step.literal && Object.hasOwn(tools, tool)) {
          const feedback = ledgerControl.dispatch({ type: tool, value: step.literal });
          if (valid()) inlineResponse(feedback || 'Check the request and try again.', 'screen');
          return feedback;
        } else if (Object.hasOwn(tools, tool)) {
          previous = tool;
          await openTool(tool, member.id, step.search);
          return 'Opened ' + tools[tool][0];
        } else
          inlineResponse(
            tool === 'clarify'
              ? 'Which would you like to do first?'
              : 'That tool isn’t available for this profile.',
            'screen',
            quickTools(shortcuts),
          );
        return 'Opened Ask Florence';
      }
      previous = tool;
      notice(tool === 'priorities' ? 'Checking priorities…' : 'Checking notes…');
      const question =
        tool === 'priorities'
          ? priorityQuestion
          : filteredList
            ? tool === 'notes'
              ? 'List all notes'
              : 'List handoff notes'
            : text;
      const result = await api(
        '/api/ask',
        {
          question,
          kind: filter,
          ai: session.features.ai,
          as_of: cutoff ? new Date(cutoff).toISOString() : null,
        },
        turn.signal,
      );
      if (!valid()) return;
      result.plannerUnavailable = step.ai === 'unavailable';
      // Numeric-looking object keys can be reordered by JavaScript. Keep the
      // server's source order when displaying a ranked briefing.
      const ordered = result.briefing
        ? result.sources.map(({ id }) => [id, result.evidence[id]])
        : Object.entries(result.evidence || {});
      const hits = [
        ...ordered.flatMap(([id, quote]) => [
          { id, quote },
          ...(result.briefing?.more?.[id] || []).map((q) => ({ id, quote: q, continuation: true })),
        ]),
        ...(result.related || []).map((r) => ({ ...r, related: true })),
      ];
      if (result.decision === 'answer' && !Object.keys(result.evidence || {}).length) throw Error();
      passages = hits.map((p) => {
        const n = result.sources.find((s) => s.id === p.id && s.child === member.id);
        if (!n || !p.quote || !n.text.includes(p.quote)) throw Error();
        return { ...p, n };
      });
      if (!state.questions.includes(query)) state.questions.push(query);
      if (result.decision === 'abstain' && !hits.length && !result.briefing) {
        notice('');
        const outage =
          result.ai === 'unavailable'
            ? 'AI search was unavailable. '
            : result.plannerUnavailable
              ? 'AI routing was unavailable. I checked the notes. '
              : '';
        let options = '';
        if (result.prompt === 'date' && canSupplyDate(text)) {
          pendingDate = text;
          options =
            '<div class="fields"><label>Event date<input id="ask-day" type="date"></label></div>' +
            link('assistant-day', 'Check this date', 'CalendarDays');
        } else if (!result.prompt) {
          suggestion =
            step.search && step.search.toLowerCase() !== text.toLowerCase() ? step.search : '';
          options =
            (suggestion
              ? link('assistant-search', 'Search notes for “' + suggestion + '”', 'Search')
              : '') + quickTools(['notes', 'documents', 'calendar']);
        }
        inlineResponse(
          outage + result.text,
          result.prompt || (outage ? 'screen' : 'abstain'),
          options,
        );
        return 'Opened Ask Florence';
      }
      const ids = hits.map((hit) => hit.id).sort();
      result.changed =
        !!revisit &&
        (ids.length !== revisit.ids.length || ids.some((id, i) => id !== revisit.ids[i]));
      lastLookup = hits.length ? { question, ids } : null;
      answer = result;
      go('answer-record');
      if (revisit && !result.changed && hits.length === 1 && result.decision === 'answer') {
        handleKey('passage-0');
        return 'Source opened.';
      }
      return 'Answer ready. Check the record.';
    } catch (e) {
      if (valid())
        notice(
          e.status === 429
            ? 'Please wait a moment, then try again.'
            : 'I couldn’t finish the lookup. Please try again.',
        );
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (asking === turn) {
        asking = null;
        if (signal?.aborted && current() && page === 'ask-record')
          notice('Interrupted. Ask again.');
      }
    }
  }
  function briefingScreen() {
    const brief = answer.briefing;
    const status = {
      partial: 'AI checked only part of the record.',
      unavailable: 'AI unavailable. Local checks only.',
      off: 'Local checks only.',
      assisted: 'AI helped select passages.',
    }[answer.ai];
    const scope =
      (brief.kind === 'all' ? 'Available notes' : kinds[brief.kind]) +
      ' · ' +
      brief.checked +
      ' checked · ' +
      (answer.as_of ? 'History through ' : '') +
      date(brief.at);
    return wrap(
      title(answer.decision === 'conflict' ? 'Unresolved' : 'Highlights') +
        (answer.changed ? '<p>The matches changed. Review the current sources.</p>' : '') +
        '<small>' +
        esc(scope) +
        '</small>' +
        '<p>' +
        esc(
          answer.decision === 'answer' && !brief.incomplete
            ? 'Highlights may miss details. Check the sources.'
            : answer.text,
        ) +
        '</p>' +
        (answer.ai === 'assisted' ? '' : '<small>' + esc(status) + '</small>') +
        passages
          .map(({ n, quote, continuation }, i) => {
            const reason = brief.reasons[n.id];
            const selected =
              !continuation && brief.selected.includes(n.id) && reason !== 'suggested';
            return card(
              '<b>' +
                (continuation ? 'Same note' : esc(highlights[reason])) +
                '</b>' +
                (selected ? ' <small>· AI pick</small>' : '') +
                phrase(quote) +
                '<div><small>' +
                esc(author(n, session)) +
                '<br>' +
                esc(date(n.occurred)) +
                '</small>' +
                link('passage-' + i, 'Source ' + (i + 1), 'FileText') +
                '</div>',
              'brief-passage',
            );
          })
          .join('') +
        details('About this search', phrase(query) + '<p>' + esc(status) + '</p>') +
        followUp(),
      action('back', 'Edit question', 'PenLine'),
    );
  }
  function resultScreen() {
    if (answer.briefing) return briefingScreen();
    return wrap(
      title(labels[answer.decision] || 'Review') +
        (answer.changed ? '<p>The matches changed. Review the current sources.</p>' : '') +
        phrase(query) +
        (answer.as_of ? line('History through', date(answer.as_of)) : '') +
        (answer.decision === 'answer'
          ? ''
          : answer.decision === 'abstain' && answer.related?.length
            ? '<p>These notes may be related. I couldn’t confirm the answer from them.</p>'
            : phrase(answer.text)) +
        passages
          .map(({ n, quote, related }, i) =>
            card(
              (related ? '<b>Related only</b>' : '') +
                phrase(quote) +
                line(author(n, session), date(n.occurred)) +
                link('passage-' + i, 'Source', 'FileText'),
            ),
          )
          .join('') +
        (answer.plannerUnavailable
          ? '<small>AI routing was unavailable. I checked the notes.</small>'
          : '') +
        (answer.ai === 'assisted'
          ? '<small>AI helped find passages.</small>'
          : answer.ai === 'unavailable'
            ? '<small>AI unavailable. Record search only.</small>'
            : '') +
        (voice && answer.readable
          ? link('play-answer', 'Listen to this excerpt', 'Volume2') + message
          : '') +
        followUp(),
      action('back', 'Edit question', 'PenLine'),
    );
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
    if (page === 'answer-record' && answer) return resultScreen();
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
          link('ask-record', 'Ask Florence', 'MessageCircle') +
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
  async function loadHistory(revision) {
    const screen = generation;
    try {
      const data = await api('/api/history', { id: revision || source().id });
      if (!current() || generation !== screen) return;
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
    } catch {
      if (current() && generation === screen) notice('Unable to load history. Try again.');
    }
  }
  const cue = () => {
    if (page === 'ask-record') return inlineCue || 'topic';
    return page === 'answer-record' ? answer.prompt || answer.decision : 'screen';
  };
  function play() {
    if (!voice || page !== 'answer-record') return;
    if (answer.readable) void voice.readback(answer.answer_id);
    else void voice.announce(cue());
  }
  async function refresh() {
    const view = generation;
    try {
      const data = await api('/api/refresh');
      if (!current() || generation !== view) return;
      if (
        data.child !== member.id ||
        data.generation !== session.generation ||
        data.notes.some((n) => n.child !== member.id)
      )
        throw Error('Wrong selection');
      Object.assign(session, data);
      loadNotes(session.notes);
      answer = null;
      lastLookup = pendingDate = null;
      passages = [];
      history = [];
      item = null;
      syncPickup();
      // A refresh can reorder notes. Drop history that refers to old list positions.
      go(page, true);
      notice('Record refreshed.');
    } catch {
      if (current() && view === generation) notice('Could not refresh. Try again.');
    }
  }
  function handleKey(key) {
    if (busy && page === 'compare') return true;
    if (key.startsWith('linked-note-')) {
      const revision = revisions[Number(key.slice(12))];
      if (revision) void loadHistory(revision);
      return true;
    }
    if (key === 'reload-record') {
      void refresh();
      return true;
    }
    if (key === 'assistant-follow' && page === 'answer-record') {
      followFromAnswer();
      return true;
    }
    if (key.startsWith('assistant-') && page === 'ask-record') {
      const tool = key.slice('assistant-'.length);
      if (tool === 'search' && suggestion) void ask(suggestion, null, true);
      else if (tool === 'day') {
        const day = $('#ask-day')?.value;
        if (day && dateReply(pendingDate, day)) void ask(day);
        else notice('Choose a date or enter it in your question.');
      } else if (/^person-\d+$/.test(tool)) {
        const choice = choices[Number(tool.slice(7))];
        if (choice) {
          choices = [];
          if (
            choice.person === member.id &&
            (filter !== 'all' || cutoff) &&
            ['notes', 'handoff'].includes(choice.tool)
          )
            void ask(choice.tool === 'notes' ? 'List all notes' : 'List handoff notes', null, true);
          else if (choice.person === member.id && choice.tool === 'ask')
            void ask(choice.request, null, true);
          else void openTool(choice.tool, choice.person);
        }
      } else if (Object.hasOwn(tools, tool)) {
        if (tool === 'priorities') void ask(priorityQuestion);
        else if ((filter !== 'all' || cutoff) && ['notes', 'handoff'].includes(tool))
          void ask(tool === 'notes' ? 'List all notes' : 'List handoff notes', null, true);
        else void openTool(tool);
      }
      return true;
    }
    if (key === 'edit-note' && page === 'record-source') {
      const key = keyFor(item.n.id);
      if (key === 'note--1') notice('Open the current revision to edit this note.');
      else startDraft(item.n.text, key);
    } else if (key === 'note-history') void loadHistory();
    else if (key === 'ask-send') void ask($('#ask-text').value);
    else if (key === 'ask-priorities') void ask(priorityQuestion);
    else if (/^question-\d+$/.test(key)) void ask(state.questions[Number(key.slice(9))]);
    else if (key.startsWith('passage-')) {
      item = passages[Number(key.slice(8))];
      go('record-source');
    } else if (key === 'play-answer') play();
    else if (key === 'ask-record') {
      pendingDate = lastLookup = previous = null;
      query = '';
      cutoff = '';
      filter = 'all';
      go(key);
    } else return false;
    return true;
  }
  function mount() {
    if (page !== 'ask-record') {
      asking?.abort();
      choices = [];
      pendingDate = null;
      if (!['answer-record', 'record-source'].includes(page)) lastLookup = null;
    }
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
      inlineCue = null;
      const clearResponse = () => {
        asking?.abort();
        suggestion = '';
        inlineResponse();
        notice('');
      };
      $('#ask-text').oninput = (e) => {
        query = e.target.value;
        clearResponse();
      };
      $('#ask-text').onkeydown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.repeat) {
          e.preventDefault();
          void ask(e.target.value);
        }
      };
      $('#kind').onchange = (e) => {
        choices = [];
        pendingDate = lastLookup = null;
        filter = e.target.value;
        clearResponse();
      };
      $('#cutoff').onchange = (e) => {
        choices = [];
        pendingDate = lastLookup = null;
        cutoff = e.target.value;
        clearResponse();
      };
    }
  }
  function snapshot(view) {
    if (page === 'answer-record') view.focus.item = 'answer';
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
    if (type === 'source' && page === 'answer-record') {
      if (passages.length !== 1) return 'Choose the source on screen.';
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
    run,
    cue,
  };
}
