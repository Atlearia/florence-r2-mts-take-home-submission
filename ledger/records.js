// Each fictional subject starts with their own documents and history.
const demoTime = 'Mar 10 · 9:41 am';
const labels = {
  name: 'Name',
  born: 'Date of birth',
  contact: 'Caregiver',
  mobility: 'Mobility',
  prefers: 'Prefers',
};
const samples = [
  {
    name: 'Appointment letter',
    author: 'Birch Clinic',
    date: 'Mar 10',
    text: 'Therapy appointment Thursday at 11 am. Bring the referral letter on Thursday.',
  },
  {
    name: 'Bus pass renewal',
    author: 'North Transit',
    date: 'Mar 10',
    text: 'Renew the bus pass by March 16.',
  },
];
function newRecord(care) {
  const details = {
    kit: ['May 6, 2017', 'Uses a walker', 'Written instructions'],
    leo: ['Jun 15, 2015', 'Uses a power chair', 'Picture schedules'],
    sam: ['Aug 19, 1985', 'Step-free routes', 'Text reminders'],
    robin: ['Nov 3, 1958', 'Uses a cane', 'Printed directions'],
  };
  const [born, mobility, prefers] = details[care.id] || ['', '', ''];
  const documents = {
    kit: [
      {
        name: 'School letter',
        author: 'Orchard School',
        date: 'Mar 9',
        text: 'Please send the school form by March 10.',
      },
      {
        name: 'Visit summary',
        author: 'Elm Centre',
        date: 'Mar 6',
        text: 'Kit tried a walker at the visit. Call the equipment desk by March 13.',
      },
    ],
    leo: [
      {
        name: 'School letter',
        author: 'Orchard School',
        date: 'Mar 8',
        text: 'Please send the school form by March 10. The field trip leaves from the east gate.',
      },
    ],
    sam: [
      {
        name: 'Transit letter',
        author: 'North Transit',
        date: 'Mar 8',
        text: 'Bring your transit card today. The west entrance has a ramp.',
      },
    ],
    robin: [
      {
        name: 'Visit instructions',
        author: 'Birch Clinic',
        date: 'Mar 7',
        text: 'Call the front desk today. Printed directions are available.',
      },
    ],
  };
  return {
    profiles: [
      {
        name: care.name,
        born,
        ...(care.self || care.connected ? {} : { contact: 'Sam Rowan' }),
        mobility,
        prefers,
      },
    ],
    documents: documents[care.id] || [],
    samples: samples.map((doc) => ({ ...doc })),
    notes: [],
    activity: [],
    questions: [],
    sentForms: [],
    followUps: [],
    query: '',
    editing: null,
    formDraft: null,
    profileDraft: null,
  };
}
const short = (s, length = 32) => (s.length > length ? s.slice(0, length).trimEnd() + '…' : s);
const currentNote = (key) => state.notes[+key.split('-')[1]].at(-1);
const profile = () => state.profiles.at(-1);
const recordConfirmation = () => 'Confirm for ' + (state.care.self ? 'myself' : state.care.first);
const keyLines = (values) =>
  Object.entries(values)
    .map(([key, v]) => line(labels[key], v))
    .join('');
function logChange(action, detail) {
  state.activity.unshift({ action, detail });
}
function clearMailHistory() {
  state.activity = state.activity.filter((e) => !e.action.startsWith('Email'));
}
function correction(before, after) {
  return (
    '<div class="revision"><del><span>Before</span>' +
    esc(before) +
    '</del><ins><span>After</span>' +
    esc(after) +
    '</ins></div>'
  );
}
function saveNote({ text, editing }) {
  const source = editing || 'note-' + state.notes.length;
  if (!editing) state.notes.push([]);
  const notes = state.notes[+source.split('-')[1]];
  notes.push({ text, entered: demoTime, author: 'Sam' });
  collectSuggestions(source, text);
  logChange(editing ? 'Note changed' : 'Note added', 'Version ' + notes.length);
  go(source, true);
}
function noteScreen() {
  const versions = state.notes[+page.split('-')[1]];
  const note = versions.at(-1);
  const sample = (n) =>
    phrase(n.text) +
    details(
      'Source details',
      line('Event', 'Unspecified') +
        line('Entered', n.entered) +
        line('Author', n.author) +
        line('Version', versions.indexOf(n) + 1),
    );
  return wrap(
    title('Private note') +
      card(sample(note)) +
      suggestedRows(page) +
      (versions.length > 1
        ? details(
            'History',
            versions
              .slice(0, -1)
              .reverse()
              .map((n) => card(sample(n)))
              .join(''),
          )
        : ''),
    action('edit-note', 'Edit note', 'PenLine') + link('today', 'Today'),
  );
}
function documentScreen() {
  const doc = state.documents[+page.split('-')[1]];
  return wrap(
    title(doc.name) +
      card(
        phrase(doc.text) +
          details('Source details', line('From', doc.author) + line('Dated', doc.date)),
      ) +
      suggestedRows(page),
    action('documents', 'Documents', 'FolderClosed'),
  );
}
const oldProfile = (version) =>
  details('Personal details · v' + version, keyLines(state.profiles[version - 1]));
function personalDetails() {
  return wrap(
    title('Personal details') +
      card(keyLines(profile())) +
      (state.profiles.length > 1
        ? details(
            'History',
            state.profiles
              .slice(0, -1)
              .map((_, i) => oldProfile(i + 1))
              .reverse()
              .join(''),
          )
        : ''),
    action('edit-profile', 'Edit details', 'PenLine'),
  );
}
function profileEditor() {
  const d = state.profileDraft;
  const fields = Object.entries(d.values)
    .map(([k, v]) =>
      ['name', 'contact'].includes(k)
        ? line(labels[k], v)
        : `<label>${labels[k]}<input autocomplete="off" spellcheck="false" maxlength="80" name="${k}" required value="${esc(v)}"></label>`,
    )
    .join('');
  return wrap(
    title('Edit details') + '<div class="fields" id="paper-fields">' + fields + '</div>',
    action('paper-review', 'Review'),
  );
}
function reviewProfile() {
  const { values } = state.profileDraft;
  const changed = Object.keys(values).filter((k) => values[k] !== profile()[k]);
  return wrap(
    title('Review changes') +
      changed
        .map((k) => card('<h2>' + labels[k] + '</h2>' + correction(profile()[k], values[k])))
        .join(''),
    action('paper-confirm', recordConfirmation(), 'Check', !changed.length) + link('back', 'Edit'),
  );
}
function confirmProfile() {
  const d = state.profileDraft;
  if (page !== 'paper-check' || !d || d.version !== state.profiles.length) return;
  state.profileDraft = null;
  state.profiles.push(d.values);
  logChange('Details changed', 'Version ' + state.profiles.length);
  go('profile', true);
}
function recordScreen() {
  const [kind, id] = page.split('-');
  if (kind === 'note') return noteScreen();
  if (kind === 'revision') {
    const v = +page.split('-')[2],
      versions = state.notes[+id],
      note = versions[v - 1];
    return wrap(
      title(v === versions.length ? 'Private note' : 'Previous note') +
        card(
          phrase(note.text) +
            line('Version', v) +
            line('Entered', note.entered) +
            line('Author', note.author),
        ),
      action('back', 'Back', 'ArrowLeft'),
    );
  }
  if (kind === 'document') return documentScreen();
  if (kind === 'sample') {
    const doc = state.samples[+id];
    return wrap(
      title(doc.name) +
        card(line('From', doc.author) + phrase(doc.text)) +
        suggestionPreview(doc.text),
      action('add-sample', state.care.self ? 'Add to my record' : 'Add for ' + state.care.first, 'Plus') +
        link('back', 'Cancel'),
    );
  }
  switch (page) {
    case 'profile':
      return personalDetails();
    case 'paper-editor':
      return profileEditor();
    case 'paper-check':
      return reviewProfile();
    case 'documents':
      return wrap(
        title('Documents') +
          gmail.history(true) +
          state.documents
            .map((doc, i) => row('document-' + i, 'FileText', doc.name, doc.date))
            .join('') +
          state.sentForms
            .map((d, i) => row('filed-' + i, 'FileClock', d.title, 'Saved'))
            .reverse()
            .join(''),
        action('forms', 'Fill out a form', 'ClipboardList') +
          (state.samples.some((d) => !state.documents.includes(d))
            ? link('samples', 'Choose a document', 'Plus')
            : ''),
      );
    case 'samples':
      return wrap(
        title('Available documents') +
          state.samples
            .map((d, i) =>
              state.documents.includes(d) ? '' : row('sample-' + i, 'FileText', d.name),
            )
            .join(''),
      );
    case 'notes':
      return wrap(
        title('Notes') +
          state.notes
            .map((changes, i) => row('note-' + i, 'NotebookPen', short(changes.at(-1).text)))
            .reverse()
            .join('') +
          row('history', 'History', 'Pickup history', String(version())) +
          routine.map((r, i) => row('source-' + i, 'BookMarked', r.label)).join(''),
        dock(),
      );
    case 'activity':
      return wrap(
        title('Activity') +
          (state.questions.length
            ? details(
                'Past questions',
                state.questions.map((q, i) => row('question-' + i, 'MessageCircle', q)).join(''),
              )
            : '') +
          state.activity.map((e) => line(e.action, e.detail)).join('') +
          row('history', 'History', 'Pickup history', String(version())),
      );
  }
}
function handleRecord(key) {
  if (key === 'edit-note' && page.startsWith('note-'))
    startDraft(currentNote(page).text, page);
  else if (key === 'add-sample' && page.startsWith('sample-')) {
    const doc = state.samples[+page.split('-')[1]];
    if (state.documents.includes(doc)) return true;
    const source = 'document-' + state.documents.length;
    state.documents.push(doc);
    collectSuggestions(source, doc.text);
    logChange('Document added', doc.name);
    go(source, true);
  } else if (key === 'edit-profile') {
    state.profileDraft = { version: state.profiles.length, values: { ...profile() } };
    go('paper-editor');
  } else if (key === 'paper-review' && page === 'paper-editor') {
    const fields = $$('#paper-fields input');
    for (const field of fields) {
      field.setCustomValidity(field.value.trim() ? '' : 'Enter a value.');
      if (!field.reportValidity()) return true;
    }
    const draft = state.profileDraft;
    const values = {
      ...draft.values,
      ...Object.fromEntries(fields.map((field) => [field.name, field.value.trim()])),
    };
    state.profileDraft = { ...draft, values };
    go('paper-check');
  } else if (key === 'paper-confirm') confirmProfile();
  else return false;
  return true;
}
