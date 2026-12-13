// The sample record below is only for the offline mobile exercise.
const kitRoutine = [
  {
    label: 'Handoff bag',
    text: 'A notebook was added to the handoff bag on March 7.',
    source: 'Mar 7 · Shift A',
    entry: 'Mar 7 · 8:05 pm UTC',
  },
  {
    label: 'Fire drill',
    text: 'During the fire drill, Kit used a folded blue map to settle.',
    source: 'Feb 3 · Shift A',
    entry: 'Feb 3 · 6 pm UTC',
  },
];
const setup = (care) => ({
  care,
  rides: [
    {
      time: care.time,
      text: 'Pickup at ' + care.time + '.',
      author: 'Sam',
      entered: 'Mar 9 · 4 pm',
    },
  ],
  rideLog: [],
  shares: [],
  ...newRecord(care),
  members: circleAccess.members(care),
  mail: mail.setup(),
  gmailSent: [],
  calendar: calendar.setup(),
  person: null,
  selected: new Set(),
  draft: '',
  dirty: false,
  approval: null,
  review: null,
  preview: null,
});
let state,
  routine = [],
  page = 'welcome',
  trail = [],
  generation = 0;
const latest = () => state.rides.at(-1);
const version = () => state.rides.length;
const request = () => state.rideLog.find((r) => r.version === version());
const handoff = () => state.shares.find((s) => s.version === version());
const rideState = () =>
  request()?.confirmed
    ? 'Confirmed'
    : request()
      ? 'Waiting'
      : state.rideLog.length
        ? 'Update'
        : 'Draft';
const handState = () =>
  handoff()?.read ? 'Received' : handoff() ? 'Saved' : state.shares.length ? 'Review' : '4:00 pm';

const pickup = (text) => {
  // Only recognize this explicit pickup-time pattern in the demo.
  const m = /^pick\s?up (?:at )?(1[0-2]|[1-9])(?::([0-5]\d))?\s*([ap])\.?m\.?$/i.exec(text.trim());
  return m ? m[1] + ':' + (m[2] || '00') + ' ' + m[3].toLowerCase() + 'm' : null;
};
const btn = (key, html, cls = '', args = '') =>
  `<button type="button" class="${cls}" data-do="${key}" ${args}>${html}</button>`;
const ib = (key, i, t) => btn(key, icon(i, 21), 'iconbtn', `aria-label="${esc(t)}"`);
const action = (key, text, i = 'ArrowRight', off = false) =>
  btn(key, esc(text) + (i ? icon(i, 20) : ''), 'primary', off ? 'disabled' : '');
const link = (key, t, i) => btn(key, (i ? icon(i, 20) : '') + esc(t), 'link');
const title = (t) => `<h1 tabindex="-1">${t}<span aria-hidden="true">.</span></h1>`;

const line = (k, v) => `<div class="line"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
const card = (s, cl = '') => `<div class="card ${cl}">${s}</div>`;
const row = (key, i, t, end = '', cl = '') =>
  btn(
    key,
    `<span class="round">${icon(i, 22)}</span><strong>${esc(t)}</strong>${end ? `<span class="value">${esc(end)}</span>` : ''}${icon('ChevronRight', 18)}`,
    'row ' + cl,
  );
const details = (t, s) => `<details><summary>${esc(t)}</summary>${s}</details>`;
const phrase = (t) => `<blockquote>${esc(t)}</blockquote>`;
const bar = (overview) => {
  const label = !window.careWorkspace && /^(proxy-|response-|remove-|request-|care-list|add-person)/.test(page)
    ? 'Sam Rowan'
    : state.care.label;
  const identity = esc(label);
  const profile = btn(
    'account',
    identity + icon('ChevronDown', 16),
    'identity',
    'aria-label="' + identity + ', My profile"',
  );
  return (
    '<header>' +
    ib('back', 'ArrowLeft', 'Back') +
    (page === 'account'
      ? brand
      : overview
        ? profile
        : '<span class="identity">' + identity + '</span>') +
    '</header>'
  );
};
const wrap = (content, foot = '', overview = false, cl = '') =>
  `${bar(overview)}<section aria-label="${overview ? 'Overview' : 'Details'}" tabindex="0" class="scroll ${cl}"><div class="contents">${content}</div></section>${foot ? `<footer>${foot}</footer>` : ''}`;
const dock = () => action('type', 'Add note', 'PenLine');
function stamp(t, check = true) {
  return `<span class="stamp ${check ? '' : 'pending'}">${icon(check ? 'CheckCheck' : 'Clock3', 20)} ${esc(t)}</span>`;
}
const bus = `<div class="art" aria-hidden="true"><img class="map" src="./art/map.svg" alt=""><img class="bus" src="./art/bus.svg" alt=""></div>`;
function folder() {
  return `<div class="folder">${btn('trip', `<span class="tab">${icon('Bookmark', 17)}Next ride</span><span class="rideName">Elm Centre</span><span class="rideTime">${icon('Clock3', 20)}${latest().time}</span>${bus}`, 'file')}</div>`;
}
function today() {
  const { care } = state;
  const date = window.careWorkspace ? '' : btn(
    'calendar',
    icon('CalendarDays', 17) + '<time datetime="2026-03-10">Tuesday, March 10</time>',
    'date',
    'aria-label="Calendar, Tuesday, March 10"',
  );
  const header =
    '<header class="mast">' + brand + ib('account', 'CircleUserRound', 'My profile') + '</header>';
  const heading = care.self || care.greeting
    ? 'Hello, <em>' + esc(care.greeting || care.first) + '</em>'
    : esc(care.first) + '’s <em>day</em>';
  const phrases = account.phrases() ? link('phrases', 'Phrases', 'MessageSquareText') : '';
  return (
    header +
    '<section class="scroll today ' +
    (care.self ? 'personal-day' : 'care-day') +
    '" aria-label="Overview" tabindex="0">' +
    (window.careWorkspace ? '<div class="home simple-home">' : '<div class="home">') +
    '<div class="greeting">' +
    date +
    '<h1 tabindex="-1">' +
    heading +
    '</h1>' +
    (care.detail ? '<small>' + esc(care.detail) + '</small>' : '') +
    '</div>' +
    '<div class="talk">' +
    phrases +
    '</div>' +
    (window.careWorkspace ? window.careWorkspace.destinations() : studyShortcuts(care)) +
    '</div></section>' +
    (window.careWorkspace?.tabs() || '')
  );
}
function studyShortcuts(care) {
  const shortcuts = care.self
    ? [
        ['calendar-new', 'CalendarCheck', 'Add visit'],
        ['mail-write', 'Mail', 'Draft email'],
        ['type', 'PenLine', 'Add note'],
      ]
    : [
        ['type', 'NotebookPen', 'Care note'],
        ['mail-write', 'Mail', 'Draft email'],
        ['circle', 'UsersRound', 'Circle'],
      ];
  shortcuts.push(['florence', 'Ellipsis', 'More']);
  const tools = shortcuts
    .map(([key, symbol, name]) =>
      btn(key, '<span>' + icon(symbol, 23) + '</span>' + name, 'shortcut'),
    )
    .join('');
  const next = calendar.next() || nextFollowUp() || mail.next();
  const agenda = care.self
    ? row('calendar', 'CalendarDays', 'My calendar', calendar.status()) +
      row('notes', 'NotebookPen', 'My notes')
    : btn(
        'trip',
        icon('BusFront', 23) +
          '<strong>Elm Centre pickup</strong><b>' +
          latest().time +
          '</b>' +
          icon('ChevronRight', 18),
        'pickup-line',
      ) +
      (request() || state.rideLog.length ? row('ride', 'Route', 'Ride request', rideState()) : '') +
      handoffRow() +
      next;
  return (
    '<div class="shortcuts">' +
    tools +
    '</div>' +
    '<div class="agenda-slot"><div class="agenda">' +
    agenda +
    '</div></div>'
  );
}
function editor() {
  const heading =
    state.editing === 'trip' ? 'Edit pickup' : state.editing ? 'Edit note' : 'Add note';
  const label = window.careWorkspace ? 'Write a note' : 'Ask Florence or write a note';
  const edit = `<div class="editbox">${icon('PenLine', 22)}<textarea rows="5" spellcheck="false" autocomplete="off" maxlength="${window.careWorkspace ? 20000 : 600}" id="draft" aria-label="${label}" placeholder="Write a note">${esc(state.draft)}</textarea></div>`;
  return wrap(
    title(heading) +
      edit +
      (window.careWorkspace?.editor() || '') +
      (state.editing || window.careWorkspace ? '' : link('examples', 'Examples')) +
      '<div class="detected" role="status">' +
      draftStatus() +
      '</div>',
    action('review', draftAction(), 'ArrowRight', !state.draft.trim()),
    false,
    'write',
  );
}
function compare() {
  const a = state.approval;
  const difference = a.time
    ? `<div class="change"><div><span>Before</span><del>${latest().time}</del></div>${icon('ArrowRight', 24)}<div><span>After</span><ins>${a.time}</ins></div></div>`
    : '';
  return wrap(
    title(a.time ? 'Pickup time' : 'Review note') +
      card(
        (a.editing && !a.time ? correction(currentNote(a.editing).text, a.text) : phrase(a.text)) +
          difference,
        'compare',
      ) +
      (window.careWorkspace?.review(a) || '') +
      (a.time
        ? `<div class="impact">${line('Ride request', 'Needs review')}${state.care.adult ? '' : line('Handoff', 'Needs review')}</div>`
        : suggestionPreview(a.text)),
    action('confirm', recordConfirmation(), 'Check') + link('back', 'Edit'),
  );
}
const info = (r, n) =>
  details(
    'Source details',
    line('Event', 'Mar 10 · ' + r.time) +
      line('Entered', r.entered) +
      line('Author', r.author) +
      line('Version', String(n)),
  );
function trip() {
  const r = latest();
  return wrap(
    title('Elm Centre') +
      card(phrase(r.text) + info(r, version()), 'paper') +
      row('history', 'History', 'History', String(version())) +
      row('ride', 'BusFront', 'Ride request', rideState()),
    action('change', 'Edit pickup', 'PenLine'),
  );
}
function history() {
  return wrap(
    title('History') +
      state.rides
        .map((r, i) =>
          card(
            `<div class="version">${i === version() - 1 ? 'Current' : 'Previous'} · v${i + 1}</div>` +
              phrase(r.text) +
              info(r, i + 1),
            'history',
          ),
        )
        .reverse()
        .join(''),
    action('ride', !request() ? 'Review ride' : 'View ride'),
  );
}
function record() {
  return wrap(
    `<div class="heading">${title(state.care.self ? 'My record' : 'Record')}${ib('search', 'Search', 'Search records')}</div>` +
      row('profile', 'CircleUserRound', 'Personal details') +
      row('documents', 'FolderClosed', 'Documents') +
      row('notes', 'NotebookPen', 'Notes') +
      row('trip', 'BusFront', state.care.blankRide ? 'Add pickup' : 'Elm Centre', latest().time) +
      row('activity', 'History', 'Activity'),
    dock(),
    true,
  );
}
function updated() {
  return wrap(
    `<div class="checked">${icon('Check', 32)}</div>` +
      title('Pickup updated') +
      folder() +
      row('history', 'History', 'History', String(version())) +
      row('record', 'BookOpen', 'Record'),
    action('ride', 'Review ride'),
  );
}
function ticket(r) {
  return card(
    `<div class="route">${icon('BusFront', 31)}<b>North Transit</b></div><div class="routeplaces"><div class="path"></div><div><b>North Gate</b><b>Elm Centre</b></div></div>
 <div class="tear"></div><div class="routefoot"><span>Mar 10</span><strong>${r.time}</strong></div>`,
    'ticket',
  );
}
function ride() {
  const req = request();
  if (!req) {
    const r = state.review;
    return wrap(
      title(state.rideLog.length ? 'Update ride' : 'Ride request') +
        ticket(r) +
        line('Passenger', state.care.first) +
        link('trip', 'Pickup note · v' + r.version, 'FileText'),
      action('send', state.rideLog.length ? 'Save update locally' : 'Save request locally', 'Send') +
        link('change', 'Edit pickup'),
    );
  }
  if (req.confirmed)
    return wrap(
      title('Ride confirmed') + ticket(req) + stamp('Marked confirmed'),
      state.care.adult
        ? action('today', state.care.self ? 'My day' : 'Today', 'House')
        : action(
            handoff() ? 'receipt' : 'people',
            handoff() ? 'View handoff' : 'Prepare handoff',
            'HandHeart',
          ) + link('today', 'Today'),
    );
  return wrap(
    title('Waiting for reply') + ticket(req) + line('Request', 'Saved locally') + line('Reply', 'Pending'),
    action('reply', 'Mark confirmed', 'MailOpen') + link('tasks', 'Plans'),
  );
}
function handoffRow() {
  if (window.careWorkspace) return row('handoff-notes','HandHeart','Handoff');
  if (state.care.adult) return row('notes', 'NotebookPen', 'Care notes');
  return row(
    handoff() ? 'receipt' : 'people',
    'HandHeart',
    'Handoff',
    handState(),
    handoff()?.read ? 'ok' : '',
  );
}
function tasks() {
  const r = request();
  const archive = state.rideLog.filter((r) => r.version !== version());
  return wrap(
    title('Plans') +
      row('followups', 'ListTodo', 'Follow-ups', pendingCount()) +
      row('forms', 'ClipboardList', 'Forms') +
      row('calendar', 'CalendarDays', 'Calendar', calendar.status()) +
      row('mail', 'Mail', 'Email', mail.status()) +
      `<div class="rows">${row('ride', 'BusFront', 'North Transit', rideState(), r?.confirmed ? 'ok' : '')}${state.care.self ? '' : handoffRow()}</div>` +
      (archive.length
        ? details(
            'Past requests',
            archive
              .map((r) => line('Mar 10 · ' + r.time, r.confirmed ? 'Confirmed' : 'Saved'))
              .join(''),
          )
        : ''),
    r && !r.confirmed ? action('reply', 'Mark confirmed', 'MailOpen') : '',
    true,
  );
}
function personRow(i) {
  const member = state.members[i];
  if (member.status !== 'Active' || member.subject !== state.care.id) return '';
  const avatar = member.art
    ? `<img class="avatar" src="art/${member.art}.svg" alt="">`
    : `<span class="round">${icon('UserRoundCheck')}</span>`;
  return btn(
    'person-' + i,
    `${avatar}<strong>${esc(member.name)}</strong>${icon('ChevronRight', 20)}`,
    'person row',
  );
}
function people(tabs) {
  const recipients = state.members.map((_, i) => personRow(i)).join('');
  const sent = state.shares
    .map((r, i) =>
      row('sent-' + i, r.read ? 'CheckCheck' : 'Send', r.to, r.read ? 'Received' : 'Saved'),
    )
    .join('');
  return wrap(
    title(tabs ? 'Circle' : 'Choose caregiver') +
      (recipients ? `<div class="people">${recipients}</div>` : card('No active caregivers')) +
      (tabs || !recipients
        ? row('circle-access', 'ShieldCheck', 'Manage access', circleAccess.pending())
        : '') +
      (sent ? details('Past handoffs', sent) : ''),
    tabs ? '' : link('today', 'Cancel'),
    tabs,
  );
}
function recipient() {
  const member = state.members[state.person];
  return member?.status === 'Active' &&
    member.subject === state.care.id &&
    circleAccess.approved(member.subject)
    ? member
    : null;
}
function available() {
  const member = recipient();
  if (!member) return [];
  return [
    {
      label: 'Pickup · ' + latest().time,
      text: 'Elm Centre · Mar 10. ' + latest().text,
      source: 'pickup-source',
    },
    ...(member.scope === 'selected'
      ? routine.map((r, i) => ({ ...r, source: 'source-' + i }))
      : []),
  ];
}
const selectedLines = () =>
  available()
    .filter((_, i) => state.selected.has(i))
    .map((x) => x.text);
function choose() {
  const n = state.selected.size;
  return wrap(
    title('For ' + esc(recipient().name)) +
      available()
        .map((entry, i) => {
          const selected = state.selected.has(i);
          return `<div class="choice ${selected ? 'selected' : ''}">${btn('pick-' + i, icon(selected ? 'CheckSquare' : 'Square', 24) + entry.label, 'checkrow', `aria-pressed="${selected}"`)}${ib(entry.source, 'FileText', 'View source for ' + entry.label)}</div>`;
        })
        .join(''),
    action('preview', 'Review' + (n ? ' (' + n + ')' : ''), 'Eye', !n),
  );
}
const previewCard = (p) =>
  card(line('To', p.to) + line('About', state.care.first) + p.lines.map(phrase).join(''), 'share');
function preview() {
  return wrap(
    title('Review handoff') + previewCard(state.preview),
    action('share', 'Save handoff locally', 'Send') + link('back', 'Edit'),
  );
}
function receipt(p) {
  const label = 'Handoff';
  return wrap(
    `<div class="checked">${icon(p.read ? 'CheckCheck' : 'Send', 31)}</div>` +
      title(label + (p.read ? ' received' : ' saved')) +
      previewCard(p),
    p.read
      ? action('today', 'Today', 'House')
      : action('read-' + state.shares.indexOf(p), 'Mark received', 'CheckCheck') +
          link('today', 'Today'),
  );
}

function content() {
  const connected = window.careWorkspace?.screen();
  if (connected) return connected;
  const accountScreen = account.screen();
  if (accountScreen) return accountScreen;
  const screens = {
    today,
    editor,
    leave: () =>
      wrap(
        title('Discard draft?') + card(phrase(state.draft)),
        action('back', 'Keep editing', 'PenLine') + link('discard', 'Discard'),
      ),
    compare,
    history,
    record,
    trip,
    'pickup-source': () =>
      wrap(
        title('Elm Centre') + card(phrase(latest().text) + info(latest(), version())),
        action('back', 'Back', 'ArrowLeft'),
      ),
    updated,
    ride,
    tasks,
    circle: () => people(true),
    people: () => people(false),
    choose,
    preview,
    receipt: () => receipt(handoff()),
  };
  if (screens[page]) return screens[page]();
  if (page === 'locked')
    return `<div class="locked">${flower(50)}${title('Locked')}${action('reset', 'Start over', 'RotateCcw')}</div>`;
  const [kind, id] = page.split('-');
  if (kind === 'source') {
    const r = routine[+id];
    return wrap(
      title(r.label) +
        card(
          phrase(r.text) +
            details('Source details', line('Event', r.source) + line('Entered', r.entry)),
        ),
      action('back', 'Back', 'ArrowLeft'),
    );
  }
  if (kind === 'sent') return receipt(state.shares[+id]);
  if (kind === 'mail') return mail.screen();
  if (kind === 'calendar') return calendar.screen();
  const extra =
    gmail.screen() || assistantScreen() || paperwork.screen() || recordScreen() || followUpScreen();
  if (extra) return extra;
  throw Error('Unknown screen');
}
// Short screens scroll the entire layout, including the mobile navigation.
function scrollContainer() {
  const panel = $('.scroll');
  return panel && getComputedStyle(panel).overflowY === 'auto' ? panel : $('.glass');
}
function render(next, restore, keep = false) {
  generation++;
  page = next;
  emailActions.enterPage();
  const y = keep ? scrollContainer().scrollTop : 0;
  $('#app').className = keep ? 'steady' : restore ? 'backwards' : '';
  $('#app').innerHTML = content();
  ledgerControl.sync();
  window.careWorkspace?.mount();
  if (restore?.expanded)
    $$('details').forEach((d, i) => {
      d.open = !!restore.expanded[i];
    });
  scrollContainer().scrollTop = restore?.y ?? y;
  const focus = restore?.key ? $$('[data-do]').find((b) => b.dataset.do === restore.key) : null;
  const entry = next === 'locked' ? $('[data-do="reset"]') : null;
  (focus || entry || $('#app h1'))?.focus({ preventScroll: true });
  if (focus && keep) focus.scrollIntoView({ block: 'nearest' });
  $('#announce').textContent = next === 'locked' ? 'Locked' : keep ? 'Selection updated' : '';
}
function go(key, root = false) {
  if (root) trail = [];
  else {
    const draft =
      page === 'editor' ? { draft: state.draft, editing: state.editing, dirty: state.dirty } : null;
    const expanded = $$('details').map((d) => d.open);
    trail.push({
      page,
      draft,
      expanded,
      key: document.activeElement?.dataset.do,
      y: scrollContainer().scrollTop,
    });
  }
  render(key);
}
function clearReview() {
  state.approval = state.review = state.preview = null;
  state.draft = '';
  state.dirty = false;
  state.editing = null;
  state.formDraft = null;
  state.profileDraft = null;
  state.query = '';
  state.person = null;
  state.selected.clear();
}
function navTo(k) {
  clearReview();
  go(k, true);
}
function openRide(root = false) {
  state.review = { version: version(), time: latest().time };
  go('ride', root);
}
function startDraft(value, editing = null) {
  state.dirty = false;
  state.editing = editing;
  state.draft = value;
  state.approval = null;
  window.careWorkspace?.startEditor(editing);
  go('editor');
  if (!ledgerControl.listening()) $('#draft').focus({ preventScroll: true });
}
function handle(key) {
  const connected = window.careWorkspace?.handle(key);
  if (connected) return connected;
  if (key === 'reset' || key === 'lock' || (page === 'account' && key === 'sign-out')) {
    account.reset();
    go(key === 'lock' ? 'locked' : 'welcome', true);
    return;
  }
  if (page === 'locked') return;
  if (
    state?.care.self &&
    /^(?:circle|people|person-|add-person|invite|member-|care-list|request-access|share|choose|preview|receipt|sent-)/.test(
      key,
    )
  )
    return;
  if (account.handle(key)) return;
  if (emailActions.handle(key)) return;
  if (gmail.handle(key) || paperwork.handle(key)) return;
  if (key === 'discard' && page === 'leave') {
    trail.pop();
    state.dirty = false;
    state.draft = '';
    state.editing = null;
    return handle('back');
  }
  if (key === 'back') {
    if (page === 'editor' && state.dirty && state.draft.trim() && draftAction() === 'Review')
      return go('leave');
    const prev = trail.pop();
    if (!prev) return navTo('today');
    if (page === 'preview') state.preview = null;
    if (page === 'compare') state.approval = null;
    if (page === 'choose') {
      state.selected.clear();
      state.person = null;
    }
    if (page === 'editor') {
      state.draft = '';
      state.editing = null;
      state.dirty = false;
    }
    if (prev.page === 'ride') state.review = { version: version(), time: latest().time };
    if (prev.draft && page !== 'examples') Object.assign(state, prev.draft);
    render(prev.page, prev);
    return;
  }
  if (['today', 'record', 'tasks', 'circle'].includes(key)) return navTo(key);
  if (/^mail(-|$)/.test(key)) return mail.handle(key);
  if (/^calendar(-|$)/.test(key)) return calendar.handle(key);
  if (handleAssistant(key) || handleRecord(key) || handleFollowUp(key)) return;
  if (key === 'phrases') {
    startDraft('');
    return accessTools.open();
  }
  if (key === 'type') return startDraft('');
  if (key === 'change') return startDraft(latest().text, 'trip');
  if (key === 'review') {
    const text = state.draft.trim();
    if (page !== 'editor' || !text) return;
    if (!state.editing && runRequest(text)) return;
    const time = state.editing && state.editing !== 'trip' ? null : pickup(text);
    const input = $('#draft');
    const invalid = state.editing === 'trip' && !time;
    const unchanged = !window.careWorkspace && (
      time === latest().time ||
      (state.editing?.startsWith('note-') && currentNote(state.editing).text === text));
    input.setCustomValidity(
      invalid ? 'Use a time like “Pickup at 3 pm.”' : unchanged ? 'No changes yet.' : '',
    );
    if (!input.reportValidity()) return;
    if (window.careWorkspace) return window.careWorkspace.prepare(text, time);
    state.approval = { text, time, version: version(), editing: state.editing };
    go('compare');
    return;
  }
  if (key === 'confirm') {
    const a = state.approval;
    if (
      page !== 'compare' ||
      !a ||
      a.version !== version() ||
      a.text !== state.draft.trim() ||
      a.editing !== state.editing
    )
      return;
    if (window.careWorkspace) return window.careWorkspace.commit(a);
    clearReview();
    if (a.time) {
      state.rides.push({ time: a.time, text: a.text, author: 'Sam', entered: 'Mar 10 · 9:41 am' });
      logChange('Pickup changed', a.time);
      go('updated', true);
    } else {
      saveNote(a);
    }
    return;
  }
  if (key === 'ride') return openRide(page === 'history' && trail.some((t) => t.page === 'ride'));
  if (key === 'send') {
    if (
      page !== 'ride' ||
      !state.review ||
      request() ||
      state.review.version !== version() ||
      state.review.time !== latest().time
    )
      return;
    state.rideLog.unshift({ ...state.review, confirmed: false });
    logChange('Ride request saved', state.review.time);
    state.review = null;
    go('ride', true);
    return;
  }
  if (key === 'reply') {
    const r = request();
    if (!r || r.confirmed) return;
    r.confirmed = true;
    logChange('Ride marked confirmed', r.time);
    go('ride', true);
    return;
  }
  if (key.startsWith('person-')) {
    if (!['people', 'circle'].includes(page)) return;
    state.person = Number(key.split('-')[1]);
    if (!recipient()) return;
    state.selected.clear();
    state.preview = null;
    go('choose');
    return;
  }
  if (key.startsWith('pick-')) {
    const id = +key.split('-')[1];
    if (page !== 'choose' || !available()[id]) return;
    state.preview = null;
    if (state.selected.has(id)) state.selected.delete(id);
    else state.selected.add(id);
    render('choose', { key }, true);
    return;
  }
  if (key === 'preview') {
    if (page !== 'choose' || !state.selected.size || !recipient()) return;
    state.preview = {
      to: recipient().name,
      recipient: recipient().address,
      grant: recipient().grant,
      subject: state.care.id,
      version: version(),
      lines: selectedLines(),
    };
    go('preview');
    return;
  }
  if (key === 'share') {
    const p = state.preview;
    if (page !== 'preview' || !p) return;
    const member = recipient();
    const lines = selectedLines();
    if (
      !p.lines.length ||
      p.version !== version() ||
      !member ||
      p.subject !== state.care.id ||
      p.grant !== member.grant ||
      p.recipient !== member.address ||
      p.to !== member.name ||
      p.lines.length !== lines.length ||
      p.lines.some((text, i) => text !== lines[i])
    ) {
      navTo('circle');
      $('#announce').textContent = 'Sharing changed. Choose a recipient and review again.';
      return;
    }
    state.shares.unshift({ ...p, read: false });
    logChange('Handoff saved', p.to);
    clearReview();
    go('receipt', true);
    return;
  }
  if (key.startsWith('read-')) {
    const i = +key.split('-')[1],
      p = state.shares[i];
    if (!p || p.read) return;
    p.read = true;
    logChange('Handoff marked received', p.to);
    go(page, true);
    return;
  }
  go(key);
}
document.addEventListener('click', (e) => {
  const control = e.target.closest('[data-do]');
  if (control && !control.disabled) handle(control.dataset.do);
});
document.addEventListener('keydown', (e) => {
  // A switch user can start scanning on entry, without first tapping a control.
  if (['welcome', 'create-account'].includes(page) && e.key === ' ' && e.target === $('#app h1')) {
    e.preventDefault();
    if (!e.repeat) handle('support-scan');
  }
  if ($('dialog[open]') || e.target.closest('#login')) return;
  if (e.key === 'Escape' && page !== 'locked' && page !== 'today') handle('back');
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'draft') return;
  e.target.setCustomValidity('');
  state.draft = e.target.value;
  state.dirty = true;
  state.approval = null;
  const hint = $('.detected'),
    status = draftStatus();
  if (hint.textContent !== status) hint.textContent = status;
  const review = $('[data-do="review"]');
  review.disabled = !state.draft.trim();
  review.firstChild.textContent = draftAction();
});
account.reset();
if (!$('meta[name=florence]')) render('welcome');
