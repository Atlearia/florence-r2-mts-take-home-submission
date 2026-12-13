// Same mobile views for authenticated local, hosted and synthetic sessions.
import { providerQueue } from './actions.js';
import { createCoordinator } from './coordinator.js';
import { listenForTurns } from './listen.js';
import { listenLocal, playCue } from './local.js';
import { createVoice } from './voice.js';
import { createNotebook } from './notebook.js';
import { createPdfForms } from './pdf-forms.js';
import { scopeOf, toolsFor } from './assistant.js';
import { intent, recipient } from './intent.js';

let session,
  member,
  locked,
  voice,
  notebook,
  pdfForms,
  options,
  requestedTool,
  expanded = false,
  self = sessionStorage.getItem('florence-view') === 'self',
  pending = false;
let epoch = new AbortController();
const reserve = providerQueue();
const voiceHost = document.createElement('div');
const practice = location.pathname.startsWith('/practice/');
const localAccounts = () => locked?.personal && !practice;
// Local tabs share a cookie. A fresh page or login invalidates the old session.
// Send only a request to clear the old view, never account or record details.
const localTabs =
  !practice && 'BroadcastChannel' in window ? new BroadcastChannel('florence-local') : null;
localTabs?.addEventListener('message', () => {
  if (session?.features.personal) gate(fallback(), 'Signed out in another tab.');
});
const active = () =>
  !!member &&
  state?.care.id === session?.child &&
  page !== 'services' &&
  (page !== 'recipients' || expanded);
const notice = (text) => {
  const target = $('#connection-message') || $('.fc-status') || $('#announce');
  if (target) target.textContent = text;
};
// Retain a distinguishing detail when several records are available.
function profileDetail({ name, id }) {
  if (id.startsWith('demo/')) return 'SIM-' + id.slice(5);
  if (!session.username) return id.replace('/', ' ');
  const duplicate = session.children.some(
    (other) => other.id !== id && other.name.toLowerCase() === name.toLowerCase(),
  );
  return duplicate ? id.split('/').at(-1) : '';
}
function label(person) {
  const detail = profileDetail(person);
  return detail ? person.name + ' · ' + detail : person.name;
}
const fallback = () => ({
  locked: true,
  personal: session?.features.personal,
  demo: session?.demo,
});
function clear(keep = false) {
  epoch.abort();
  pdfForms?.dispose();
  pdfForms = null;
  epoch = new AbortController();
  voice?.cancel();
  voiceHost.remove();
  voice = null;
  session = member = notebook = options = requestedTool = null;
  pending = false;
  expanded = false;
  account.reset(keep);
  trail = [];
  ledgerControl.sync();
}
function gate(info, message = '', showLogin = false) {
  clear();
  locked = info;
  go(info.demo ? 'roles' : localAccounts() && !showLogin ? 'welcome' : 'login', true);
  notice(message);
}
async function api(path, body = {}, signal) {
  const owner = epoch;
  const combined = AbortSignal.any([
    owner.signal,
    AbortSignal.timeout(30000),
    ...(signal ? [signal] : []),
  ]);
  if (
    path === '/api/navigate' || path === '/api/understand' ||
    body.ai ||
    ['transcribe', 'speak', 'readback'].includes(body.action)
  )
    await reserve(combined);
  combined.throwIfAborted();
  const response = await fetch(new URL(path.slice(1), location.href), {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: combined,
    headers: { 'Content-Type': 'application/json', 'X-Florence': '1' },
    body: JSON.stringify(
      path === '/api/start' ? body : { generation: session?.generation, ...body },
    ),
  });
  const data = await response.json();
  combined.throwIfAborted();
  if (!response.ok) {
    if (
      session &&
      ([401, 403].includes(response.status) ||
        (response.status === 409 && ['/api/check', '/api/controls', '/api/refresh', '/api/understand'].includes(path)))
    ) {
      gate(fallback(), 'Access changed. Unlock again.');
      throw new DOMException('Access changed', 'AbortError');
    }
    throw Object.assign(Error('Request failed'), {
      status: response.status,
      health: data.detail === 'Choose Health for this entry and review the wording.',
    });
  }
  return data;
}
async function lock() {
  const info = fallback(),
    generation = session?.generation;
  gate(info);
  if (!generation) return;
  if (localAccounts()) localTabs?.postMessage('clear');
  const buttons = $$('#login button, .intro button, [data-do^="demo-role-"]');
  for (const button of buttons) button.disabled = true;
  const owner = epoch;
  pending = true;
  try {
    await api('/api/lock', { generation });
  } catch {
    if (owner === epoch) notice('Could not confirm sign-out. Close this browser before sharing.');
  } finally {
    if (owner === epoch) {
      pending = false;
      for (const button of buttons) button.disabled = false;
    }
  }
}
function attachVoice() {
  if (!session.features.voice) return;
  voice = createVoice({
    request: api,
    onStatus: notice,
    onText(text) {
      const input = $('#draft') || $('#ask-text');
      if (!input || !text?.trim()) return;
      // Dictating after Florence asks for clarification starts a fresh turn.
      // A note editor always appends, so a retry cannot erase the draft.
      const followUp = input.id === 'ask-text' && $('#ask-response')?.textContent;
      const next = followUp ? text.trim() : [input.value.trimEnd(), text.trim()].filter(Boolean).join(' ');
      if (next.length > input.maxLength) return notice('Transcript too long. Try a shorter clip.');
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    },
  });
  voice.mount(voiceHost);
}
function show(data, destination) {
  clear(true);
  session = data;
  if (practice) {
    for (const profile of data.children)
      if (profile.name === 'Sam (practice)') profile.name = 'Sam';
  }
  const f = data.features;
  options = { cloud: f.voice, route: f.ai, reply: f.voice || f.localCues };
  if (data.selection) {
    // The workspace can open before a caregiver has chosen a record.
    state = { care: { label: profileName(), greeting: profileName() }, activity: [] };
    return go('today', true);
  }
  member = data.children.find((x) => x.id === data.child);
  if (!member) return gate(fallback(), 'Select an available profile.');
  if (!practice) self = member.id === data.selfId;
  const sample = data.demo && data.features.ledger;
  const care = {
    id: data.child,
    first: member.name,
    name: member.name,
    label: label(member),
    greeting: !practice && !data.demo ? profileName() : null,
    detail: data.username && !data.selfId ? label(member) : profileDetail(member),
    self,
    adult: self,
    connected: true,
    sample,
    blankRide: !sample,
    time: '1:30 pm',
  };
  state = setup(care);
  if (!sample) {
    state.calendar.events = [];
    state.rides = [{ text: 'No pickup recorded.', time: 'Not set', entered: '—', author: '—' }];
  }
  attachVoice();
  notebook = createNotebook({ api, member, session, notice, voice, label, openTool });
  if (data.features.pdfForms)
    pdfForms = createPdfForms({ api, member, library: self, onExit: returnToTab });
  // The only information carried across a manual choice is the destination.
  // Rebuild tools from the new server grants before opening anything.
  if (destination.tool) {
    expanded = !!session.selfId && !self;
    go(expanded ? 'recipients' : 'today', true);
    openTool(destination.tool);
    if (destination.tool === 'ask')
      notice('Profile selected. Ask your question here.');
    return;
  }
  expanded = destination === 'recipients';
  go(destination, true);
  if (expanded) $('.care-person[aria-expanded=true]')?.focus();
}
function openTool(tool, person = member.id, search = '') {
  if (person !== member.id) {
    if (!session.children.some(p => p.id === person)) return;
    return enter('/api/select', { child: person }, { tool });
  }
  const tools = toolsFor(session, member);
  if (!Object.hasOwn(tools, tool)) {
    handle('ask-record');
    notice('That tool isn’t available for this profile.');
    return;
  }
  if (tool === 'documents' && pdfForms) return pdfForms.browse(search);
  if (tool === 'priorities') return notebook.handle('ask-priorities');
  handle(tools[tool][2]);
}
async function enter(path = '/api/start', body = {}, destination = 'today') {
  if (pending) return;
  if (path === '/api/select') {
    // Stop queued turns and remove the old record before the round trip.
    const { actor, generation, features, demo } = session;
    clear(true);
    session = { actor, generation, features, demo };
    go('opening', true);
  }
  pending = true;
  const owner = epoch;
  try {
    const data = await api(path, body);
    if (
      path === '/api/select' &&
      (data.child !== body.child || !data.generation || data.actor !== session.actor)
    )
      return gate(fallback(), 'Unable to verify the selected profile. Unlock again.');
    if (data.locked) {
      locked = data;
      if (localAccounts()) localTabs?.postMessage('clear');
      if (practice && data.personal && !body.password) go('welcome', true);
      else gate(data, '', performance.getEntriesByType('navigation')[0]?.type === 'reload');
    } else {
      try {
        if (path === '/api/start' && data.view) {
          localTabs?.postMessage('clear');
        }
        // Older local servers can return the owner's grants without selecting Home.
        if (data.features.adminDemo || data.username?.toLowerCase() === 'admin') {
          data.selfId ??= 'home/01';
          if (!data.children.some((person) => person.id === data.selfId)) throw Error();
          if (path === '/api/start' && data.child !== data.selfId) {
            session = data;
            pending = false;
            return enter('/api/select', { child: data.selfId });
          }
        }
        // Keep the credential out of greetings, profile details and note attribution.
        if (data.selfId)
          data.displayName = data.children.find((person) => person.id === data.selfId).name;
        pending = false;
        show(data, destination);
      } catch {
        gate(
          { personal: data.features?.personal, demo: data.demo },
          'Unable to open this profile. Unlock again.',
        );
        return;
      }
    }
  } catch (e) {
    if (owner !== epoch) return;
    if (path === '/api/select') return gate(fallback(), 'Unable to open the record. Log in again.');
    if (!$('#app').children.length) go('retry', true);
    if (page === 'register' && e.status === 409)
      return notice('That username is taken. Choose another or log in.');
    if (page === 'login' && localAccounts() && e.status === 401)
      return notice('Check your username and password and try again.');
    notice(
      e.status === 429
        ? 'Wait a few seconds and retry.'
        : e.status === 422
          ? 'Check the fields and try again.'
          : e.status === 401
            ? 'Unable to unlock. Check your passphrase.'
            : 'Unable to connect. Try again.',
    );
  } finally {
    if (owner === epoch) pending = false;
  }
}
const message = '<p role="status" id="connection-message"></p>';
function access(name, body, back = false, after = '') {
  return (
    '<header>' +
    (back ? ib('back', 'ArrowLeft', 'Back') : '') +
    brand +
    '</header><section class="scroll" tabindex="0"><div class="contents">' +
    title(name) +
    body +
    message +
    after +
    '</div></section>'
  );
}
function login() {
  const setup = page === 'register';
  const name = setup
    ? 'Create account'
    : localAccounts()
      ? 'Log in'
      : practice
        ? 'Unlock'
        : 'Sign in';
  const accountField = localAccounts()
    ? '<label>Username<input name="username" required maxlength="32" autocomplete="username" ' +
      'autocapitalize="none" spellcheck="false" pattern="[A-Za-z0-9_.\\-]+" ' +
      'title="Use letters, numbers, dots, underscores or hyphens."></label>'
    : locked.personal
      ? ''
      : '<label>Email<input type="email" name="email" required autocomplete="username"></label>';
  return access(
    name,
    '<form class="fields" id="login">' +
      accountField +
      (setup
        ? '<label>' +
          (self ? 'Your first name' : 'First name of the person you care for') +
          '<input name="first_child" maxlength="36" autocomplete="off" required></label>'
        : '') +
      '<label>' +
      (practice ? 'Passphrase' : 'Password') +
      '<input type="password" name="password" maxlength="1024" required ' +
      (setup ? 'minlength="12" autocomplete="new-password"' : 'autocomplete="current-password"') +
      '></label>' +
      (setup
        ? '<small>At least 12 characters. Keep it safe. There is no reset option.</small>'
        : '') +
      '<button class="primary" type="submit">' +
      name +
      icon('ArrowRight') +
      '</button></form>',
    locked.personal,
    localAccounts() && !setup
      ? link('create-account', 'Create account')
      : '',
  );
}
function toggle(key, text) {
  return (
    '<label class="connection-choice"><input type="checkbox" data-option="' +
    key +
    '" ' +
    (options[key] ? 'checked' : '') +
    '><span>' +
    text +
    '</span></label>'
  );
}
function services() {
  const f = session.features;
  return wrap(
    title('Voice settings') +
      card(
        line('Microphone', f.voice ? 'ElevenLabs' : f.localSpeech ? 'Whisper' : 'On-device English') +
          (f.localCues || f.voice ? toggle('reply', 'Speak navigation prompts') : ''),
      ) +
      (f.voice ? card(link('voice-dialog', 'Voice and playback', 'Settings2')) : '') +
      message,
    action('back', 'Done', 'Check'),
  );
}
function screen() {
  if (page === 'welcome' && localAccounts()) return account.welcome(true, message);
  if (page === 'login' || page === 'register') return login();
  if (page === 'retry') return access('Connection unavailable', action('retry-login', 'Retry'));
  if (page === 'roles')
    return access(
      'Choose a role',
      ['Lead caregiver', 'Visitor', 'Harbor staff']
        .map((v, i) => row('demo-role-' + i, 'User', v))
        .join(''),
    );
  if (page === 'opening') return access('Opening record…', '');
  if (page === 'recipients') return recipients();
  if (page === 'services') return services();
  return pdfForms?.screen() || notebook?.screen();
}
function mount() {
  const loginForm = $('#login');
  if (loginForm)
    loginForm.onsubmit = async (e) => {
      e.preventDefault();
      if (pending) return;
      const fields = Object.fromEntries(new FormData(loginForm));
      if (page === 'register') fields.view = self ? 'self' : 'care';
      loginForm.elements.password.value = '';
      const submit = loginForm.querySelector('[type=submit]');
      submit.disabled = true;
      notice(page === 'register' ? 'Creating account…' : 'Logging in…');
      await enter('/api/start', fields);
      submit.disabled = false;
    };
  for (const box of $$('[data-option]'))
    box.onchange = () => {
      options[box.dataset.option] = box.checked;
    };
  if (voice) {
    voice.stop();
    const target = $('#dictation');
    voiceHost.className = target ? '' : 'voice-background';
    (target || document.body).append(voiceHost);
  }
  notebook?.mount();
  pdfForms?.mount();
}
function intercept(key) {
  if (key === 'lock' || (page === 'account' && key === 'sign-out')) {
    void lock();
    return true;
  }
  if (pending) return true;
  if (key === 'retry-login') {
    void enter();
    return true;
  }
  if (page === 'welcome' && localAccounts()) {
    if (key === 'login' || key === 'create-account') go(key);
    return !['supports', 'support-scan'].includes(key);
  }
  if (page === 'login' && localAccounts() && key === 'create-account') {
    go(key);
    return true;
  }
  if (['login', 'register', 'create-account'].includes(page) && key === 'back' && locked.personal) {
    const previous = trail.pop();
    render(previous?.page || 'welcome', previous);
    return true;
  }
  if (['welcome', 'create-account'].includes(page) && ['setup-care', 'setup-self'].includes(key)) {
    self = key === 'setup-self';
    if (practice) sessionStorage.setItem('florence-view', self ? 'self' : 'care');
    go(practice ? 'login' : 'register');
    return true;
  }
  if (page === 'login' || page === 'register') return true;
  if (page === 'roles') {
    if (key.startsWith('demo-role-'))
      void enter('/api/start', {
        actor: ['lead', 'visitor', 'harbor-staff'][+key.split('-').at(-1)],
      });
    return true;
  }
  if (key === 'recipients' && page === 'today') {
    requestedTool = null;
    expanded = false;
    go('recipients', true);
    return true;
  }
  if (page === 'recipients' && (key === 'today' || key === 'back')) {
    openHome();
    return true;
  }
  if (page === 'recipients' && /^care-record-\d+$/.test(key)) {
    const person = session.children[Number(key.split('-').at(-1))];
    if (!person || person.id === session.selfId) return true;
    if (person.id === session.child) {
      expanded = !expanded;
      render(page, { key }, true);
    } else
      void enter('/api/select', { child: person.id }, requestedTool || 'recipients');
    return true;
  }
  if (session?.selection && page === 'today' && ['notes', 'calendar', 'mail'].includes(key)) {
    requestedTool = key;
    go('recipients', true);
    return true;
  }
  if (session?.selection)
    return !['account', 'back', 'support-settings'].includes(key) &&
      !key.startsWith('support-') && !key.startsWith('pace-');
  if (!member) return !['welcome', 'create-account', 'supports'].includes(page);
  if (pdfForms?.handle(key)) return true;
  if (key === 'today' || key === 'florence') {
    openHome();
    return true;
  }
  if (key === 'back' && !trail.length && (/^note-\d+$/.test(page) || page === 'handoff-notes')) {
    navTo('notes');
    return true;
  }
  if (key === 'back' && !trail.length && page !== 'editor') {
    returnToTab();
    return true;
  }
  if (key === 'circle' && page === 'account' && !self && member.edit) {
    go('circle');
    return true;
  }
  // Older voice commands and links land in the same sections as touch.
  if (key === 'record' || key === 'tasks') {
    const section = key === 'record' ? 'notes' : 'calendar';
    if (page !== section) navTo(section);
    return true;
  }
  if (key === 'voice-dialog') {
    $('.v-settings')?.click();
    return true;
  }
  if (!member.edit && ['type', 'phrases', 'review', 'confirm', 'edit-note'].includes(key)) {
    notice('Read-only record.');
    return true;
  }
  if (key === 'change' && state.care.blankRide) {
    startDraft('Pickup at ');
    return true;
  }
  if ((key === 'trip' || key === 'ride') && state.care.blankRide) {
    startDraft('Pickup at ');
    return true;
  }
  return notebook.handle(key);
}
function controls({ snapshot, dispatch, editing }) {
  const owner = epoch;
  const current = () => owner === epoch && active() && !document.hidden;
  const check = (signal) => api('/api/check', {}, signal);
  const coordinator = createCoordinator({
    current,
    snapshot: () => notebook.snapshot(snapshot()),
    authorize: (signal, focus) => api('/api/controls', { focus }, signal),
    navigate: (body, signal) => api('/api/navigate', body, signal),
    execute: (_, action, signal) => notebook.run(action, signal, dispatch, editing),
  });
  return {
    options,
    check,
    interrupt: () => voice?.stop(),
    run: async (action, signal, ai, words) => {
      const conversational = !editing() && !page.startsWith('pdf-');
      const ask = () => coordinator.dispatch({ type: 'ask', value: words }, signal);
      if (conversational && recipient(words, scopeOf(session))?.pick) return ask();
      if (pdfForms && !editing()) {
        const result = await pdfForms.command(words, action, signal);
        if (result !== null) return result;
      }
      if (!editing() && ['context', 'ask'].includes(action.type) && action.value) {
        const words = action.value.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/, /g, ' ');
        if (asksAboutAccess(words)) {
          return coordinator.dispatch({ type: 'ask', value: action.value }, signal);
        }
        if (/^(hi|hello|hey|are you there|are you listening|(?:can you )?hear me)( florence)?$/.test(words)) {
          await check(signal);
          return 'I’m listening. What would you like to do?';
        }
        if (/^(help|help me|what can you do|what can i say)$/.test(words)) {
          await check(signal);
          return 'Try “Open my calendar” or “Show my notes”.';
        }
        if (!ai) {
          if (/^(?:has (?:anyone|anybody) (?:written to|emailed|contacted) me|(?:do i have )?any (?:new )?(?:emails?|messages?))$/.test(words))
            action = { type: 'mail' };
          if (/^what(?:[’']s| is) (?:coming up|on (?:my |the )?(?:calendar|schedule|agenda))(?: today| tomorrow)?$/.test(words))
            action = { type: 'calendar' };
        }
      }
      // Use the same planner as the question box. Preserve field editing,
      // explicit local commands and contextual navigation inside other views.
      if (conversational && ['context', 'ask', 'search'].includes(action.type) &&
          (intent(words, scopeOf(session)) ||
           (action.type === 'context' && ['today', 'recipients', 'ask-record', 'answer-record'].includes(page) &&
            !/^(?:switch child|pick ?up at|follow up|remind me)\b/i.test(words)))) return ask();
      return coordinator.dispatch(action, signal, ai);
    },
    offline: session.features.localSpeech ? (args) => listenLocal(api, args) : null,
    cloud: voice ? { listen: (args) => listenForTurns(api, args) } : null,
    async respond(action, result, signal) {
      const cue = navigationCue(action, result, snapshot().focus);
      if (voice) return voice.announce(cue);
      if (!session.features.localCues) return;
      try {
        await playCue(api, cue, signal);
      } catch {
        if (current() && !signal.aborted) notice('Audio interrupted. Still listening…');
      }
    },
  };
}
function navigationCue(action, result, focus) {
  if (page.startsWith('pdf-')) return page === 'pdf-review' ? 'draft' : 'screen';
  if (action.type === 'retry') return 'again';
  if (action.type === 'blocked') return 'manual';
  if (!result || result.startsWith('Which action')) return 'help';
  if (result.startsWith('I’m listening')) return 'ready';
  if (result.startsWith('Try “')) return 'help';
  if (result.startsWith('That action') || result.startsWith('Finish this'))
    return focus.draft !== 'none' ? 'stay' : 'again';
  if (page === 'answer-record') return notebook.cue();
  if (focus.stage === 'review') return 'draft';
  if (focus.draft === 'email' && focus.needs !== 'none') return focus.needs;
  if (page === 'calendar-form') return 'appointment';
  if (focus.draft !== 'none') return 'draft';
  if (page === 'handoff-notes') return 'handoff';
  if (page === 'ask-record') return notebook.cue();
  if (['today', 'calendar', 'record', 'mail', 'notes', 'tasks', 'documents', 'forms',
       'followups', 'profile', 'circle', 'florence', 'search'].includes(page)) return page;
  return 'screen';
}
function profileName() {
  return session.displayName ||
    session.username || (practice && self && member ? member.name : session.demo ? session.actor : 'Caregiver');
}
function openHome() {
  if (session.selfId && session.child !== session.selfId)
    return void enter('/api/select', { child: session.selfId });
  expanded = false;
  if (session.selection) go('today', true);
  else navTo('today');
}
function returnToTab() {
  if (expanded && !self) navTo('recipients');
  else openHome();
}
function tabs() {
  if (session.demo || practice || !session.children.some(person => person.id !== session.selfId))
    return '';
  const tab = (key, symbol, name) =>
    btn(key, icon(symbol, 21) + esc(name), 'navitem', page === key ? 'aria-current="page" disabled' : '');
  return '<nav class="workspace-tabs" aria-label="Main">' +
    tab('today', 'House', 'Home') + tab('recipients', 'UsersRound', 'Care recipients') + '</nav>';
}
function recipients() {
  const tool = { notes: 'Notes', calendar: 'Calendar', mail: 'Email' }[requestedTool];
  const people = session.children.map((person, index) => {
    if (person.id === session.selfId || (requestedTool === 'mail' && !person.edit)) return '';
    const detail = profileDetail(person);
    const open = expanded && person.id === session.child;
    const name = '<strong>' + esc(person.name) +
      (detail ? '<small>' + esc(detail) + '</small>' : '') + '</strong>';
    const button = btn('care-record-' + index,
      '<span class="round">' + icon('User', 22) + '</span>' + name +
      icon(tool ? 'ChevronRight' : 'ChevronDown', 19), 'row care-person',
      tool ? '' : 'aria-expanded="' + open + '"');
    return '<div class="recipient">' + button +
      (open ? destinations() + '<div class="pdf-talk"></div>' : '') + '</div>';
  }).join('');
  return '<header class="mast">' + brand + ib('account', 'CircleUserRound', 'My profile') +
    '</header><section class="scroll" tabindex="0"><div class="contents care-links">' +
    title('Care recipients') + (tool ? '<p>Choose a person for ' + tool + '.</p>' : '') +
    people + '</div></section>' + tabs();
}
function destinations() {
  const mail = session.selection ? session.children.some(person => person.edit) : session.features.mail;
  return (
    '<nav class="destinations" aria-label="Workspace">' +
    (pdfForms ? row('pdf-list', 'FileText', pdfForms.listTitle) : '') +
    row('notes', 'NotebookPen', 'Notes') +
    row('calendar', 'CalendarDays', 'Calendar') +
    (mail ? row('mail', 'Mail', 'Email') : '') +
    '</nav>'
  );
}
function preferences() {
  const tools = member?.edit
    ? row('profile', 'User', 'Personal details') +
      row('documents', 'FolderClosed', 'Documents') +
      (self ? '' : row('circle', 'UsersRound', 'Circle', circleAccess.pending())) +
      row('activity', 'History', 'Activity')
    : '';
  return (
    (member ? row('services', 'Settings2', 'Voice settings') : '') +
    row('support-settings', 'Accessibility', 'Accessibility') +
    (tools ? details('More tools', tools) : '')
  );
}
window.careWorkspace = {
  active,
  screen,
  mount,
  handle: intercept,
  cancelPdf: () => pdfForms?.interrupt(),
  controls,
  tabs,
  destinations,
  preferences,
  profileName,
  editable: () => !!member?.edit,
  mailOnly: () => !session.features.ledger,
  startEditor: (key) => notebook.startEditor(key),
  editor: () => notebook.editor(),
  review: (a) => notebook.review(a),
  prepare: (text, time) => notebook.prepare(text, time),
  commit: (a) => notebook.commit(a),
};
async function verify() {
  if (!session || document.hidden || pending) return;
  const owner = epoch;
  try {
    await api('/api/check');
  } catch {
    if (owner === epoch) gate(fallback(), 'Unable to verify access. Unlock again.');
  }
}
let lastUse = Date.now();
for (const event of ['keydown', 'pointerdown', 'input'])
  document.addEventListener(
    event,
    (e) => {
      if (e.isTrusted) lastUse = Date.now();
    },
    { capture: true },
  );
setInterval(() => {
  if (session && Date.now() - lastUse >= 15 * 60 * 1000) void lock();
  else void verify();
}, 15000);
window.addEventListener('focus', verify);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) voice?.stop();
  else void verify();
});
window.addEventListener('pagehide', () => {
  clear();
  go('locked', true);
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) void enter();
});
document.addEventListener('input', (e) => {
  if (e.isTrusted && e.target.matches('#draft,#ask-text')) voice?.stop();
});
void enter();
