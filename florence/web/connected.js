// Same mobile views for authenticated local, hosted and synthetic sessions.
import { cleanTurn, namedRequest, personChoice, reviewTarget, reviewAction, visibleAction, settingsAction, setOption, listedItem, resultCue } from './voice-ui.js';
import { providerQueue } from './actions.js';
import { createCoordinator } from './coordinator.js';
import { listenForTurns } from './listen.js';
import { listenLocal, playCue } from './local.js';
import { createVoice } from './voice.js';
import { createNotebook } from './notebook.js';
import { createPdfForms } from './pdf-forms.js';
import { scopeOf, toolsFor } from './assistant.js';
import { intent, recipient } from './intent.js';
import { captureScreen } from './screen-actions.js';

let session,
  member,
  locked,
  voice,
  notebook,
  coordinator,
  pdfForms,
  options,
  requestedTool,
  expanded = false,
  self = sessionStorage.getItem('florence-view') === 'self',
  pending = false;
let epoch = new AbortController(), visibility = 0;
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
  page !== 'opening';
const notice = (text) => {
  const target = $('#connection-message') || $('.fc-status') || $('#announce');
  if (target) target.textContent = text;
};
// Retain a distinguishing detail when several records are available.
function profileDetail({ name, id }) {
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
  coordinator?.cancel();
  coordinator = null;
  notebook?.cancelLookup();
  notebook?.conversation.clear();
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
  const metered = path === '/api/navigate' || path === '/api/understand' ||
    (path === '/api/ask' && body.ai) ||
    ['transcribe', 'speak', 'readback', 'reply'].includes(body.action);
  if (metered) await reserve(combined);
  combined.throwIfAborted();
  const request = {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: combined,
    headers: { 'Content-Type': 'application/json', 'X-Florence': '1' },
    body: JSON.stringify(
      path === '/api/start' ? body : { generation: session?.generation, ...body },
    ),
  };
  const url = new URL(path.slice(1), location.href);
  let response = await fetch(url, request);
  // A delayed first arrival can put two properly spaced calls inside the
  // same server window. Only the pre-dispatch meter sends Retry-After.
  if (metered && response.status === 429 && response.headers.get('Retry-After') === '1') {
    await new Promise((resolve, reject) => {
      combined.throwIfAborted();
      const cancel = () => { clearTimeout(timer); reject(combined.reason); };
      const timer = setTimeout(() => {
        combined.removeEventListener('abort', cancel);
        resolve();
      }, 1000);
      combined.addEventListener('abort', cancel, {once:true});
    });
    await reserve(combined);
    combined.throwIfAborted();
    response = await fetch(url, request);
  }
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
      const input = $('#draft');
      if (!input || !text?.trim()) return;
      const next = [input.value.trimEnd(), text.trim()].filter(Boolean).join(' ');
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
  account.loadCaptions(data.actor);
  if (practice) {
    for (const profile of data.children)
      if (profile.name === 'Sam (practice)') profile.name = 'Sam';
  }
  const f = data.features;
  options = { cloud: f.voice, route: f.ai, conversation: f.ai, reply: f.voice || f.localCues };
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
    state.calendar.events = (data.appointments || []).map(event => ({
      ...event, recipient: care.label, revision: event.id,
    }));
    state.mail.threads = (data.outgoing || []).map(item => ({
      ...item, outgoing: true, date: new Date(item.recorded).toLocaleDateString(),
    }));
    state.rides = [{ text: 'No pickup recorded.', time: 'Not set', entered: '—', author: '—' }];
  }
  attachVoice();
  notebook = createNotebook({ api, member, session, notice, voice, label, openTool });
  if (data.features.pdfForms)
    pdfForms = createPdfForms({
      api, member, library: self, onExit: returnToTab,
      people: session.children.map(person => ({ id: person.id, label: label(person) })),
      openPerson: id => enter('/api/select', { child: id }, { tool: 'documents', library: true }),
    });
  if (destination.handsFree) {
    expanded = !!session.selfId && !self;
    go(expanded ? 'recipients' : 'today', true);
    const owner = epoch;
    if (!document.hidden && destination.visibility === visibility) {
      void ledgerControl.resume((signal, host) => finishDestination(destination, signal, host)).catch(() => {
        if (owner === epoch) notice('Try that request again.');
      });
    }
    return;
  }
  // The only information carried across a manual choice is the destination.
  // Rebuild tools from the new server grants before opening anything.
  if (destination.tool) {
    if (destination.library && pdfForms) {
      return pdfForms.browse();
    }
    expanded = !!session.selfId && !self;
    go(expanded ? 'recipients' : 'today', true);
    if (destination.tool === 'appointment') go('calendar');
    const opening = destination.conversation
      ? finishDestination(destination, epoch.signal, $('.fc-turn'))
      : runDestination(destination, epoch.signal);
    void opening.catch(() => {
      if (session === data) notice('Unable to finish the request.');
    });
    return;
  }
  expanded = destination === 'recipients';
  go(destination, true);
  if (expanded) $('.care-person[aria-expanded=true]')?.focus();
}
function openTool(tool, person = member.id, search = '', handsFree = false) {
  if (handsFree) return routeVoice({tool, person, search}, epoch.signal);
  if (tool === 'pdfChange' && pdfForms && person === member.id && !self)
    return pdfForms.command(search, { type: 'context' }, epoch.signal).then(result => {
      if (page === 'ask-record') notice(result || 'Choose a document to edit.');
    });
  if (person !== member.id) {
    if (!session.children.some(p => p.id === person)) return;
    return enter('/api/select', { child: person }, { tool, search });
  }
  if (['open_document','edit_document'].includes(tool) && pdfForms)
    return pdfForms.openDocument(search || null, tool === 'edit_document', epoch.signal);
  if (tool === 'pdfEdit' && pdfForms) return pdfForms.findDocument(search, epoch.signal);
  const tools = toolsFor(session, member);
  if (tool === 'talk') return handle('ask-record');
  if (!Object.hasOwn(tools, tool)) {
    handle('ask-record');
    notice('That tool isn’t available for this profile.');
    return;
  }
  if (tool === 'documents' && pdfForms) return pdfForms.browse(search);
  if (tool === 'ask' && search) {
    handle('ask-record');
    return notebook.conversation.talk(search, epoch.signal, null, true);
  }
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
    // Re-rendering a view in this notebook can finish after narration starts.
    // User interruption and changing notebooks still cancel the whole turn.
    voice.onViewChange();
    const target = $('#dictation');
    voiceHost.className = target ? '' : 'voice-background';
    (target || document.body).append(voiceHost);
  }
  const recipientSelect = $('#event-recipient');
  if (recipientSelect) recipientSelect.onchange = () => {
    const child = recipientSelect.value;
    recipientSelect.value = member.id;
    if (child === member.id || !session.children.some(p => p.id === child && p.edit)) return;
    const draft = state.calendar.draft;
    if (($('#event-title').value || $('#event-time').value || $('#event-date').value !== draft.date ||
         +$('#event-reminder').value !== draft.reminder) &&
        !window.confirm('Switch care recipient and discard this draft?')) return;
    void enter('/api/select', { child }, { tool: 'appointment' });
  };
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
    return !['account', 'back', 'support-settings', 'voice-captions'].includes(key) &&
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
async function routeVoice(destination, signal) {
  const { person } = destination;
  if (signal.aborted || document.hidden || pending) return;
  if (person && person !== member.id) {
    if (!session.children.some(p => p.id === person)) return 'Choose a listed person.';
    return enter('/api/select', {child: person}, { ...destination, handsFree: true, visibility });
  }
  return runDestination(destination, signal);
}

async function finishDestination(destination, signal, host) {
  // Only carry the requested operation into a fresh authorized workspace.
  // Rebuild the response under the new account context and conversation.
  const owner = epoch;
  const {tool, search, handsFree} = destination;
  if (session.features.ai && tool === 'ask' && search) {
    handle('ask-record');
    return notebook.conversation.talk(search, signal, host, true, null, !!handsFree);
  }
  const result = await runDestination(destination, signal);
  if (signal.aborted || owner !== epoch || document.hidden || !session?.features.ai) return result;
  return notebook.conversation.resumeAction(tool, result, signal, host, !!handsFree);
}

async function runDestination({ tool, search = '', value, updates }, signal) {
  if (tool === 'person') {
    if (session.selfId && !self) {
      expanded = true;
      go('recipients', true);
      $('.care-person[aria-expanded=true]')?.scrollIntoView({block:'nearest'});
    } else if (page !== 'today') go('today', true);
    return 'Opened profile.';
  }
  if (tool === 'today') {
    expanded = false;
    navTo('today');
    return 'Opened Home.';
  }
  if (tool === 'pdfEdit' && pdfForms)
    return pdfForms.findDocument(search, signal);
  if (['open_document','edit_document'].includes(tool) && pdfForms)
    return pdfForms.openDocument(search || null, tool === 'edit_document', signal);
  if (tool === 'pdfChange' && pdfForms && !self)
    return pdfForms.command(search, {type:'context'}, signal);
  // The PDF controller owns Back and all in-document actions. Exit the
  // clean viewer before dispatching a different workspace tool.
  if (page.startsWith('pdf-') && tool !== 'documents' && !pdfForms?.dirty())
    go(expanded ? 'recipients' : 'today', true);
  if (tool === 'talk') {
    if (page !== 'ask-record') handle('ask-record');
    return 'Opened conversation.';
  }
  if (tool === 'children') {
    expanded = false;
    requestedTool = null;
    go('recipients', true);
    return 'Opened care recipients.';
  }
  if (tool === 'account' || tool === 'accessibility') {
    go(tool === 'account' ? 'account' : 'support-settings');
    return 'Opened settings.';
  }
  if (tool === 'search') return coordinator.dispatch({type:tool, value:search}, signal);
  if (['activity','trip','ride','forms','school','intake','support','letter','display','reminder'].includes(tool))
    return coordinator.dispatch({type:tool}, signal);
  if (value && ['note','compose','appointment'].includes(tool) &&
      Object.hasOwn(toolsFor(session, member), tool))
    return ledgerControl.dispatch({type:tool, value});
  if (!Object.hasOwn(toolsFor(session, member), tool)) return 'That tool is unavailable here.';
  if (tool === 'documents' && pdfForms)
    return await pdfForms.browse(search, signal) ? 'Opened documents.' : 'Unable to load the document list.';
  await openTool(tool, member.id, search);
  if (updates?.length) {
    if (signal.aborted || document.hidden) return;
    const target = {appointment:'calendar-form', compose:'mail-editor'}[tool];
    const form = captureScreen();
    if (page !== target || !form.fillMany(updates, true))
      return 'Could not apply the requested fields. The draft needs review.';
    return form.result();
  }
  return 'Opened ' + tool + '.';
}

function controls({ snapshot, dispatch, editing }) {
  const owner = epoch;
  const current = () => owner === epoch && active() && !document.hidden;
  const conversation = notebook.conversation;
  const check = conversation.check;
  let interruptedReview;
  async function confirmReview(input, approval, signal) {
    const interrupted = !!approval && interruptedReview === approval.operation;
    const decision = reviewAction(input, approval, pdfForms, interrupted);
    if (!decision) {
      if (approval) interruptedReview = approval.operation;
      return null;
    }
    if (typeof decision === 'string') return decision;
    const receipt = decision.key === 'pdf-save' ? await pdfForms.save() : await handle(decision.key);
    if (signal.aborted || !current()) return;
    if (decision.key === 'mail-send') return {cue:'screen'};
    return receipt === true ? {cue:'saved'} : 'Check the status on screen.';
  }
  async function handsFree(action, signal, input, approval) {
    const view = generation;
    const text = cleanTurn(input);
    const people = session.children.filter(p => p.id !== session.selfId);
    const tools = toolsFor(session, member);
    await check(signal);
    if (signal.aborted || !current() || view !== generation) return;
    const setting = settingsAction(text);
    if (setting !== null) return setting;
    if (setOption(text)) return 'Opened selected option.';
    const decision = await confirmReview(input, approval, signal);
    if (decision !== null) return decision;
    if (action.type === 'cancel' || /^no(?:pe)?$/i.test(text) && approval) {
      if (page === 'pdf-review' && pdfForms.checking()) return 'Say check save to verify the result.';
      if (page === 'pdf-review') pdfForms.interrupt();
      else if (['compare','calendar-check','mail-preview'].includes(page)) handle('back');
      else if (['pdf-edit','editor'].includes(page)) handle('back');
      else conversation.dismissOffer();
      return 'Cancelled.';
    }
    if (/^(?:scroll |page )(?:up|down)|^(?:go to (?:the )?)?(?:top|bottom)$/i.test(text)) {
      const el = $('.fc-turn:not(:empty)') || scrollContainer();
      el.scrollTop = /top$/i.test(text) ? 0 : /bottom$/i.test(text) ? el.scrollHeight :
        el.scrollTop + (/up$/i.test(text) ? -1 : 1) * el.clientHeight * 0.8;
      return 'Opened position.';
    }
    if (action.type === 'back') {
      if (page === 'recipients' || page === 'pdf-list' && !self && !expanded)
        return routeVoice({tool:'today',person:session.selfId}, signal);
      if (page !== 'today') handle('back');
      return 'Opened previous screen.';
    }
    // An affirmative conversational follow-up is just another message. A review
    // decision above already required a matching control at speech onset.
    if (['today', 'ask-record'].includes(page) && conversation.general() &&
        /^(?:yes|yeah|yep|sure|no|nope|go ahead)\b/i.test(text)) return null;
    if (/^(?:yes|yeah|yep|sure|go ahead|open it|that one)$/i.test(text) && conversation.awaitingReply())
      return null;
    if ((action.type === 'blocked' || /^(?:yes|yeah|yep|agree|confirm|approve|save|send|submit|delete|grant|allow|share)\b/i.test(text))
        && !/^(?:yeah|yes)[, ]+(?:actually[, ]+)?(?:change|edit|update|set|replace)\b/i.test(text)
        && action.type !== 'compose' && (!session.features.ai || editing()))
      return 'Open a draft and review the change first.';
    if (conversation.choosing() && ['today','ask-record'].includes(page) &&
        !/^(?:go )?home$/i.test(text)) return null;
    if (page === 'mail-preview' && /^download (?:the )?(?:email|draft)$/i.test(text) && $('[data-do=mail-download]')) {
      await handle('mail-download');
      return 'Check your downloads.';
    }
    if (page === 'calendar-form' && /^(?:for|choose|select|(?:change |set )?(?:the )?(?:care )?recipient(?: to)?) /i.test(text)) {
      const select = $('#event-recipient');
      const person = personChoice(text.replace(/^(?:change |set )?(?:the )?(?:care )?recipient(?: to)? /i, ''), session.children.filter(p => p.edit));
      if (!person || !select || select.disabled) return 'Choose one available recipient by name.';
      if (person === member.id) return 'Already selected.';
      if ($('#event-title').value || $('#event-time').value || $('#event-date').value !== state.calendar.draft.date ||
          +$('#event-reminder').value !== state.calendar.draft.reminder)
        return 'Finish this draft first, or go back and start a new appointment.';
      return routeVoice({tool:'appointment', person}, signal);
    }
    if (editing()) {
      const review = {'mail-editor':'mail-review', 'calendar-form':'calendar-review', editor:'review'}[page];
      if (review && (action.type === 'review' || /^review (?:it|changes)$/i.test(text))) {
        if (page === 'editor' && draftAction() !== 'Review') return 'Check the draft first.';
        await handle(review);
        return generation !== view ? 'Check the review.' : 'Check the fields first.';
      }
      if (page === 'leave' && /^(?:discard (?:draft|note)|keep editing)$/i.test(text)) {
        handle(/^discard/i.test(text) ? 'discard' : 'back');
        return 'Opened previous screen.';
      }
      if (page === 'compare' && /^(?:change|edit|replace)\b/i.test(text)) {
        handle('back');
        if (/^edit(?: note)?$/i.test(text)) return 'What should it say?';
        return dispatch({type:'context',value:text});
      }
    }
    if (/^(?:turn |switch )?(?:voice )?captions? (?:on|off)$|^(?:turn|switch) (?:on|off) (?:voice )?captions?$/i.test(text)) {
      account.setCaptions(/\bon\b/i.test(text));
      return account.captions() ? 'Voice captions on.' : 'Voice captions off.';
    }
    if (/^(?:show |open |go to )?(?:my )?profile$/i.test(text) && !editing() && !pdfForms?.dirty()) {
      if (page !== 'account') go('account');
      return 'Opened My profile.';
    }
    if (!editing() && !pdfForms?.dirty()) {
      if (/^(?:open |show |go to )?(?:my )?(accessibility|voice settings|conversation)$/i.test(text)) {
        const key = /accessibility$/i.test(text) ? 'support-settings' : /conversation$/i.test(text) ? 'ask-record' : 'services';
        if (page !== key) go(key);
        return 'Opened settings.';
      }
      if (/^(?:sign out|log out|lock florence)$/i.test(text)) return lock();
      if (/^(?:open |show |go (?:back )?(?:to )?|take me (?:to )?)?(?:my )?home(?: screen)?$/i.test(text))
        return routeVoice({tool:'today',person:session.selfId}, signal);
      if (/^(?:open |show |go to |show me )?(?:my )?care recipients$/i.test(text) && people.length) {
        expanded = false;
        requestedTool = null;
        go('recipients', true);
        return 'Which person?';
      }
      if (/^(?:open |show )?(?:all |my )?documents$/i.test(text) && pdfForms && !self && /\ball\b/i.test(text))
        return routeVoice({tool:'documents',person:session.selfId}, signal);
      const named = namedRequest(input, people);
      if (named?.mixed) return 'Which person? Say one full name.';
      const target = named || recipient(text, scopeOf(session));
      const task = named?.task || text;
      const plan = intent(task, scopeOf(session));
      if (target?.pick && !target.person && ['today','ask-record'].includes(page)) return null;
      if (named && !named.person) return 'Which person? Say their full name.';
      if (named?.task === 'profile' || named?.task === 'talk')
        return routeVoice({tool: named.task === 'talk' ? 'talk' : 'person', person:named.person}, signal);
      if (page === 'recipients' || page === 'pdf-list' && self) {
        const listed = page === 'recipients' ? people :
          $$('[data-do^=pdf-person-]').map(el => session.children[Number(el.dataset.do.slice(11))]);
        const person = personChoice(text, listed, expanded && !self ? member.id : null);
        if (person) return routeVoice({tool:page === 'pdf-list' ? 'documents' : 'person', person},signal);
      }
      if (pdfForms && /^(?:change|edit|set|update|replace) (?:the )?(?:bus|appointment) date\b/i.test(task) &&
          (named?.person || !self && !page.startsWith('pdf-')))
        return routeVoice({tool:'pdfChange',person:named?.person,search:task},signal);
      if (pdfForms && (named || !page.startsWith('pdf-')) &&
          (named && /^(?:edit|open|view) .+\b(?:form|plan|referral|document|report|file|pdf)\b/i.test(task) ||
          /^(?:edit|open|pull up|show(?: me)?|bring up|view|find) (?:the |this |my |that )?(?:(?:hospital )?(?:document|form|pdf|file)\b|(?:student )?care plan|specialist referral|therapy plan|office visit|discharge plan|sim[- ]?\d)/i.test(task))) {
        if (!named && (target?.pick || /\b(?:for|from|of) \S+/i.test(task)))
          return ['today','ask-record'].includes(page) ? null : 'Say the full name of the person first.';
        if (!named && self && /^edit (?:this |the |a )?(?:document|file|pdf|form)$/i.test(task) && people.length) return null;
        return routeVoice({tool:'pdfEdit', person:named?.person, search:task},signal);
      }
      if (plan && Object.hasOwn(tools, plan.tool) && (!plan.pick && !target?.pick || named?.person)) {
        if (!['ask','priorities','today'].includes(plan.tool) &&
            /^(?:open|go|show|take me|pull up|bring up|view|switch to|navigate to|launch|add|new|create|write|draft|compose|start|book|schedule)\b/i.test(task))
          return routeVoice({tool:plan.tool,person:named?.person,search:plan.search},signal);
      }
      if (target?.pick && !named && !['today','ask-record'].includes(page)) return 'Choose a listed person by name.';
      if (named) return 'Which tool would you like to open for that person?';
      if (['note','compose','appointment'].includes(action.type) && tools[action.type] && !target?.pick) {
        if (page.startsWith('pdf-')) go(expanded ? 'recipients' : 'today', true);
        return dispatch(action);
      }
    }
    if (!editing() && !page.startsWith('pdf-')) {
      const passage = /^(?:open|view|show) (?:the )?source(?: (?:number )?(\d+))?$/i.exec(text);
      if (passage && conversation.latest()?.hits?.length && ['today', 'ask-record'].includes(page)) {
        const hits = conversation.latest().hits;
        if (!passage[1] && hits.length !== 1) return 'Which source number?';
        const index = Number(passage[1] || 1) - 1;
        if (!hits[index]) return 'Choose a listed source.';
        notebook.handle('passage-' + index);
        return 'Opened source.';
      }
    }
    if (!editing()) {
      const item = listedItem(text, action);
      if (item) {
        handle(item);
        return 'Opened item.';
      }
    }
    const key = visibleAction(text);
    if (key) {
      if (key.startsWith('Opened ')) return key;
      await handle(key);
      return 'Opened control.';
    }
    return null;
  }
  coordinator = createCoordinator({
    current,
    snapshot: () => notebook.snapshot(snapshot()),
    authorize: (signal, focus) => api('/api/controls', { focus }, signal),
    navigate: (body, signal) => api('/api/navigate', body, signal),
    execute: (_, action, signal) => notebook.run(action, signal, dispatch, editing),
  });
  const draft = () => editing() || !!pdfForms?.dirty() || ['pdf-review','pdf-leave'].includes(page);
  conversation.connect(({signal, spoken, approval, input}) => {
    const view = generation;
    // A typed detour can also leave an unrelated review on screen. A later
    // short agreement must not approve it.
    if (!spoken) {
      const review = reviewTarget(pdfForms);
      if (review) interruptedReview = review.operation;
    }
    const valid = () => current() && !signal.aborted && generation === view;
    const navigate = destination => {
      const changeRecipient = page === 'calendar-form' && destination.tool === 'appointment' &&
        destination.person && destination.person !== member.id && $('#event-recipient')?.disabled === false &&
        !$('#event-title').value && !$('#event-time').value &&
        $('#event-date').value === state.calendar.draft.date &&
        +$('#event-reminder').value === state.calendar.draft.reminder;
      if (draft() && !changeRecipient) return 'Your draft is still open. Review it or go back before switching screens.';
      if (spoken) return routeVoice(destination, signal);
      if (destination.person && destination.person !== member.id)
        return enter('/api/select', {child:destination.person}, {...destination, conversation:true});
      return runDestination(destination, signal);
    };
    const home = () => navigate({tool:'today',person:session.selfId});
    const back = async () => {
      if ($('.v-panel[open]')) return settingsAction('done');
      if (page === 'recipients' || (page === 'pdf-list' && !self && !expanded)) return home();
      if (page.startsWith('pdf-')) return pdfForms.press('back', null, signal);
      if (page === 'today') return 'Already on Home.';
      await handle('back');
      return view !== generation ? 'Returned to ' + page + '.' : 'The current screen is still open.';
    };
    async function activate(key) {
      if (/^(?:passage-|linked-note-|note-history$|reload-record$)/.test(key))
        return notebook.handle(key, signal);
      if (key === 'ask-record') return navigate({tool:'talk'});
      if (key === 'review' && draftAction() !== 'Review')
        return 'This button would run a different action. The draft is still open.';
      const result = await handle(key);
      if (!current() || signal.aborted) return;
      if (generation !== view) return 'The screen changed to ' + page + '.';
      if (['calendar-review','mail-review','review','paper-review','doc-review'].includes(key))
        return 'Review did not open. Check the required fields and validation messages.';
      if (typeof result === 'string') return result;
      if (key === 'doc-download' || key === 'doc-eml') return $('.doc-status')?.textContent;
      if (key === 'mail-download') return $('#connection-message')?.textContent;
      return 'The control ran. The same screen is open.';
    }
    let navigation;
    const screen = captureScreen({
      profileAt: index => session.children[index]?.id,
      onHome: () => { navigation = home(); },
      onBack: () => { navigation = back(); },
      onDownload: () => { navigation = pdfForms.download(signal); },
      onPdf: pdfForms && ((key, value) => { navigation = pdfForms.press(key, value, signal); }),
      onAction: key => { navigation = activate(key); },
      onRecipient: person => { navigation = navigate({tool:'appointment',person}); },
      onSelect: (index,tool) => {
        const person = session.children[index];
        if (person) navigation = navigate({tool,person:person.id});
      },
    });
    const {documents, fields, labels, ...pdf} = pdfForms?.describe() || {};
    const dialog = !!$('.v-panel[open]');
    return {
      view: {
        controls: screen.controls,
        omitted_controls: screen.omitted,
        fields: screen.fields,
        separate_controls: screen.separateControls,
        focus: notebook.snapshot(snapshot()).focus,
        draft_open: draft(),
        voice_dialog: dialog,
        previous_screen: trail.at(-1)?.page,
        pdf: {...pdf, fields:fields?.slice(0,160), labels:labels?.slice(0,160),
          visible:documents?.slice(0,100).map(d => d.id)},
        date: calendarDay(),
      },
      // Only a separate, literal, final utterance bound to the same visible
      // review can confirm it. A model action can never invoke this handler.
      confirm: () => valid() && spoken && approval ? confirmReview(input, approval, signal) : null,
      async execute(step) {
        if (!valid()) return;
        const {tool, search, person} = step;
        if (tool === 'press') {
          if (!screen.invoke(search)) return 'That control changed. Please try again.';
          return navigation ?? 'Control activated. Completion is unknown.';
        }
        if (tool === 'fill_field' || tool === 'fill_fields') {
          const updated = tool === 'fill_fields' ? screen.fillMany(step.updates) : screen.fill(search, step.value);
          if (!updated)
            return 'Field unchanged. The field changed or the value does not fit its format or length.';
          return screen.result();
        }
        if (tool === 'back') return back();
        if (tool === 'lock') return draft() ? 'Review or close your draft before signing out.' : lock();
        if (tool === 'listen' && voice && conversation.latest()?.record?.readable) {
          await voice.readback(conversation.latest().record.answer_id);
          return {cue:'readback'};
        }
        if (tool === 'settings_change') {
          const text = cleanTurn(input);
          if (/captions?/i.test(text) && /\b(on|off)\b/i.test(text)) {
            account.setCaptions(/\bon\b/i.test(text));
            return 'Opened caption settings.';
          }
          return settingsAction(text) ?? 'Open the setting you want to change.';
        }
        if (tool === 'scroll') {
          const element = scrollContainer();
          if (search === 'top' || search === 'bottom')
            element.scrollTop = search === 'top' ? 0 : element.scrollHeight;
          else if (search === 'up' || search === 'down')
            element.scrollTop += (search === 'up' ? -1 : 1) * element.clientHeight * .8;
          return 'Opened position.';
        }
        if (tool === 'source' && !draft()) {
          const hits = conversation.latest()?.hits || [];
          const index = Number(search || (hits.length === 1 ? 1 : 0)) - 1;
          if (!hits[index]) return 'Which source would you like to open?';
          return notebook.handle('passage-' + index, signal);
        }
        if (dialog) return 'Close voice preferences to switch screens.';
        if (tool === 'download_document' && pdfForms) return pdfForms.download(signal);
        if (tool === 'document_field' && pdfForms)
          return pdfForms.selectField(search, step.value || null, signal, input, step.suggestion === true);
        if (tool === 'document_command' && pdfForms)
          return await pdfForms.command(input, {type:'context'}, signal) || 'Which field should I change?';
        if (tool === 'review' && page === 'pdf-edit')
          return pdfForms.command(input,{type:'review'},signal);
        if (tool === 'review') {
          const button = {editor:'review', 'calendar-form':'calendar-review', 'mail-editor':'mail-review',
            'paper-editor':'paper-review','document-draft':'doc-review'}[page];
          if (button) return activate(button);
          return coordinator.dispatch({type:'review'}, signal);
        }
        if (tool === 'draft_input') {
          if (page.startsWith('pdf-') && pdfForms)
            return pdfForms.command(input, {type:'context'}, signal);
          if (setOption(cleanTurn(input))) return 'Opened selected option.';
          if (page === 'editor') {
            if (!step.value) return 'What wording should I put in the note?';
            return ledgerControl.noteText(step.value, search === 'replace');
          }
          if (editing()) return coordinator.dispatch({type:'context',value:input}, signal);
          return 'Choose a draft to edit.';
        }
        if (tool === 'today') return home();
        return navigate({tool, person, search, value:step.value, updates:step.updates});
      },
    };
  }, draft);
  return {
    options,
    check,
    interrupt: () => voice?.stop(),
    startConversation: notebook.cancelLookup,
    endConversation: conversation.dismissOffer,
    dismissOffer: conversation.dismissOffer,
    hasOffer: conversation.awaitingReply,
    reviewTarget: () => reviewTarget(pdfForms),
    run: async (action, signal, ai, words, host, approval, spoken) => {
      if (spoken && words.trim() && current() && !signal.aborted) lastUse = Date.now();
      if (session.features.ai)
        return conversation.talk(words, signal, host, false, action, spoken, approval);
      if (host) {
        const result = await handsFree(action, signal, words, approval);
        if (result !== null || signal.aborted || !current()) return result;
      }
      const conversational = !editing() && !pdfForms?.dirty() && !['pdf-edit','pdf-review','pdf-leave'].includes(page);
      // Questions and conversational fragments stay under the microphone.
      // Do not pass them to the typed Ask screen or turn them into drafts.
      const ask = () => coordinator.dispatch({ type: 'ask', value: words }, signal);
      if (host && conversational && ['today', 'ask-record'].includes(page) && action.type !== 'listen')
        return conversation.talk(words, signal, host, false, action);
      if (conversational && (conversation.choosing() || conversation.hasTopic() ||
          recipient(words, scopeOf(session))?.pick))
        return host ? conversation.talk(words, signal, host) : ask();
      if (pdfForms && !editing()) {
        const result = await pdfForms.command(words, action, signal);
        if (result !== null) {
          conversation.dismissOffer();
          return result;
        }
      }
      if (host && conversational && ((action.type === 'blocked' && (ai || conversation.awaitingReply())) ||
          action.type === 'source' ||
          ['context', 'ask', 'search', 'children'].includes(action.type)))
        return conversation.talk(words, signal, host);
      conversation.dismissOffer();
      if (!editing() && ['context', 'ask'].includes(action.type) && action.value) {
        const words = action.value.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/, /g, ' ');
        if (asksAboutAccess(words)) {
          return ask();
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
      if (!host && conversational && ['context', 'ask', 'search'].includes(action.type) &&
          (intent(words, scopeOf(session)) ||
           (action.type === 'context' && ['today', 'recipients', 'ask-record'].includes(page) &&
            !/^(?:switch child|pick ?up at|follow up|remind me)\b/i.test(words)))) return ask();
      return coordinator.dispatch(action, signal, ai);
    },
    offline: session.features.localSpeech ? (args) => listenLocal(api, args) : null,
    cloud: voice ? { listen: (args) => listenForTurns(api, args) } : null,
    async respond(action, result, signal) {
      if (result?.cue === 'readback') return;
      // A model response never falls through to the offline phrase table.
      if (result?.turn) return voice?.announce('screen', result.turn);
      if (session.features.ai && !result?.cue && action.type !== 'retry') return;
      const cue = result?.cue || navigationCue(action, result, snapshot().focus);
      if (cue === 'screen') return;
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
  const cue = resultCue(result);
  if (cue) return cue;
  if (result === 'Opened PDF.') return 'pdfOpen';
  if (result === 'Opened profile.' || result === 'Opened care recipients.') return 'recipients';
  if (page === 'pdf-list') return 'documents';
  if (page.startsWith('pdf-')) return page === 'pdf-review' ? 'draft' : 'screen';
  if (action.type === 'retry') return 'again';
  if (action.type === 'blocked' && !result?.startsWith('Opened ')) return 'manual';
  if (!result || result.startsWith('Which action')) return 'help';
  if (result.startsWith('I’m listening')) return 'ready';
  if (result.startsWith('Try “')) return 'help';
  if (result.startsWith('That action') || result.startsWith('Finish this'))
    return focus.draft !== 'none' ? 'stay' : 'again';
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
  else if (!self && session.selfId && page === 'pdf-list')
    void enter('/api/select', { child: session.selfId }, { tool: 'documents' });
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
      (open ? destinations() : '') + '</div>';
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
  return (
    (member ? row('services', 'Settings2', 'Voice settings') : '') +
    row('support-settings', 'Accessibility', 'Accessibility')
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
  appointmentPeople: () => session.children.filter(p => p.edit)
    .map(p => ({ id: p.id, name: label(p) })),
  workspaceApi: () => session.appointments ? api : null,
  personalCalendar: () => !!session && !session.demo && !practice,
  sender: () => session.sender,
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
    if (notebook && page === 'ask-record') await notebook.conversation.check();
    else await api('/api/check');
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
  if (document.hidden) {
    visibility++;
    voice?.stop();
    notebook?.cancelLookup();
    if ($('#ask-log')) $('#ask-log').hidden = true;
  } else {
    void verify();
    if (page === 'ask-record') void notebook?.conversation.resume();
  }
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
