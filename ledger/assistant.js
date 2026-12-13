// Explicit examples and local search. Only input in the composer can start a draft.
const pickupQuestion = ['Clock3', 'What time is pickup?'];
const examples = () => [
  state.care.id === 'kit' ? ['Search', 'What helped Kit during the fire drill?'] : pickupQuestion,
  ['Bell', 'Remind me to call Elm Centre tomorrow.'],
  ['CalendarDays', 'Dentist appointment Friday at 3 pm.'],
  ['Mail', 'Ask Elm Centre for a copy of the intake form.'],
  ['ClipboardList', state.care.adult ? 'Fill out the intake form.' : 'Fill out the school form.'],
  ...(state.care.id === 'kit' ? [pickupQuestion] : []),
  ['FilePen', 'Start a support application.'],
  ['Stethoscope', 'Draft a letter to my doctor.'],
];
function intent(text) {
  // Connected notes are always record drafts. Commands have their own input.
  if (window.careWorkspace || state.editing) return 'Review';
  if (
    /^(?:ask|email) .+ (?:for|about) .+/i.test(text) ||
    /^(?:draft|write|send) (?:an? )?email\b/i.test(text)
  )
    return 'Draft email';
  if (
    /^(?:fill|prepare|start|open|draft|write|make|create)\b.*\b(?:application|form|document|letter)s?\b/i.test(
      text,
    )
  )
    return 'Prepare draft';
  if (/^(?:show|check|open) (?:my |the )?(?:email|inbox)\b/i.test(text)) return 'Open email';
  if (/^(?:show|check|open) (?:my |the )?(?:calendar|appointments)\b/i.test(text))
    return 'Open calendar';
  if (
    /^(?:what|when|how|who|why|where|is|can|does|do|has|did|find|search|show|tell me)\b|\?$/i.test(
      text,
    )
  )
    return 'Ask';
  return 'Review';
}
const draftAction = () => intent(state.draft.trim());
function draftStatus() {
  if (draftAction() !== 'Review' || !state.draft || pickup(state.draft)) return '';
  const items = detect(state.draft);
  if (!items.length) return '';
  if (items.length > 1) return items.length + ' follow-ups';
  return [items[0].type === 'appointment' ? 'Appointment' : 'Follow-up', dueLabel(items[0])]
    .filter(Boolean)
    .join(' · ');
}
function runRequest(text) {
  switch (intent(text)) {
    case 'Draft email':
      if (/^ask /i.test(text)) mail.handle('mail-write', text);
      else correspondence.open(text);
      break;
    case 'Open email':
      mail.handle('mail');
      break;
    case 'Open calendar':
      calendar.handle('calendar');
      break;
    case 'Prepare draft':
      paperwork.request(text);
      break;
    case 'Ask':
      if (!state.questions.includes(text)) state.questions.unshift(text);
      go('question-' + state.questions.indexOf(text));
      break;
    default:
      return false;
  }
  return true;
}
function searchIndex() {
  const results = [
    ...(state.care.blankRide ? [] : [['Elm Centre pickup', latest().text, 'trip']]),
    ...routine.map((r, i) => [r.label, r.text, 'source-' + i]),
    ...state.notes.map((versions, i) => ['Private note', versions.at(-1).text, 'note-' + i]),
    ...state.documents.map((d, i) => [d.name, d.text, 'document-' + i]),
    ...Object.entries(profile()).map(([k, v]) => [labels[k], v, 'profile']),
    ...openFollowUps().map((item) => [
      'Follow-up',
      item.name,
      'followup-' + state.followUps.indexOf(item),
    ]),
  ];
  for (const e of calendar.items()) {
    if (e.key === 'trip') continue;
    const date = new Date(e.date + 'T' + e.time + 'Z').toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    });
    results.push(['Appointment', e.title + ' · ' + date, e.key]);
  }
  return results;
}
// Questions about a specific person's access still go through record search.
function asksAboutAccess(text) {
  const words = text.trim().toLowerCase().replace(/[,.!?]+/g, '').replace(/\s+/g, ' ')
    .replace(/^(?:ask )?florence /, '').replace(/\bexactly\b ?/, '').trim();
  return /^(?:what (?:(?:records|notes|data|information|info) )?)?(?:do you have access to|can you (?:access|see|read))(?: here| for this profile)?$/.test(words);
}
function resultsFor(query, ask = false) {
  const words = query.toLowerCase().match(/[a-z0-9]+/g) || [];
  const skip =
    /^(what|who|is|where|when|next|i|how|are|that|this|the|a|an|and|has|can|have|did|does|we|do|time|s|for|helped|helps|help|during|in|show|find|tell|search|me|my|to|at|on|about|use|used|with|was|any)$/;
  const terms = ask
    ? words
        .filter((w) => !skip.test(w) && w !== state.care.first.toLowerCase())
        .map((w) => w.replace(/s$/, '').replace(/^preference$/, 'prefer'))
    : words;
  if (ask && /\b(safe|unsafe|dose|dosage|allerg\w*|should|treat\w*|diagnos\w*)\b/i.test(query))
    return card(phrase('Needs clinical review.'));
  const hits = searchIndex().filter(([name, text]) => {
    const source = (name + ' ' + text).toLowerCase();
    return (!ask || terms.length) && terms.every((w) => source.includes(w));
  });
  if (!hits.length) return card(phrase('No matching record.'));
  if (!ask)
    return hits
      .map(([name, text, key]) =>
        row(key, 'FileText', name === 'Private note' ? short(text) : name),
      )
      .join('');
  return hits.map(([name, text, key]) => card(phrase(text) + link(key, name, 'FileText'))).join('');
}
function assistantScreen() {
  if (page === 'florence') {
    return wrap(
      '<div class="heading">' +
        title(state.care.self ? 'My shortcuts' : 'Care shortcuts') +
        ib('display', 'Settings2', 'Display settings') +
        '</div>' +
        row('calendar', 'CalendarDays', 'Calendar') +
        row('calendar-new', 'CalendarCheck', 'Add appointment') +
        row('mail', 'Mail', 'Email') +
        row('followups', 'Bell', 'Reminders') +
        row('forms', 'ClipboardList', 'Forms and letters') +
        row('documents', 'FolderClosed', 'Documents') +
        row('record', 'BookOpen', state.care.self ? 'My records' : 'Care records') +
        row('tasks', 'Route', 'Plans') +
        row('search', 'Search', 'Find a record'),
    );
  }
  if (page === 'display') {
    const toggle = (cls, name) => {
      const on = document.documentElement.classList.contains(cls);
      return btn(
        'setting-' + cls,
        icon(on ? 'CheckSquare' : 'Square', 24) + name,
        'checkrow',
        'aria-pressed="' + on + '"',
      );
    };
    return wrap(
      title('Display') +
        '<div class="choice">' +
        toggle('large', 'Larger text') +
        '</div><div class="choice">' +
        toggle('still', 'Reduce motion') +
        '</div>',
      action('today', 'Today', 'House'),
    );
  }
  if (page === 'examples')
    return wrap(
      title('Examples') +
        examples().map(([symbol, text], i) => row('example-' + i, symbol, text)).join(''),
    );
  if (page === 'search')
    return wrap(
      title('Search records') +
        '<div class="fields"><input type="search" id="query" autocomplete="off" aria-label="Search records" placeholder="Search" value="' +
        esc(state.query) +
        '"></div>' +
        '<div id="results">' +
        resultsFor(state.query) +
        '</div>',
    );
  if (page.startsWith('question-')) {
    const question = state.questions[+page.split('-')[1]];
    if (!window.careWorkspace && asksAboutAccess(question))
      return wrap(
        title('Ask Florence') + phrase('I can search this profile’s notes, documents, details, reminders and appointments.'),
        action('search', 'Search records', 'Search'),
      );
    return wrap(
      title('From the record') +
        '<p class="asked">' +
        esc(question) +
        '</p>' +
        resultsFor(question, true),
      action('search', 'Search records', 'Search') + link('back', 'Back'),
    );
  }
}
function handleAssistant(key) {
  if (key.startsWith('example-') && page === 'examples') {
    state.draft = examples()[+key.split('-')[1]][1];
    state.approval = null;
    handle('back');
  } else if (key.startsWith('setting-') && page === 'display') {
    document.documentElement.classList.toggle(key.split('-')[1]);
    render(page, { key }, true);
  } else if (key === 'search') {
    state.query = '';
    go(key);
    $('#query').focus();
  } else return false;
  return true;
}
document.addEventListener('input', (e) => {
  if (e.target.id !== 'query') return;
  state.query = e.target.value;
  $('#results').innerHTML = resultsFor(state.query);
  const n = $$('#results button').length;
  $('#announce').textContent = n === 1 ? '1 match' : n + ' matches';
});
