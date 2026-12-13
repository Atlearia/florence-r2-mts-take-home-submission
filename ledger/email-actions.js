// Commands are scoped to a single, fictional Ledger email.
const emailActions = (() => {
  let session;
  const active = () => !!session && session.box === state?.mail && session.care === state.care;
  const listening = () => active() && !!session.listening;
  const canSend = (draft) =>
    !session ||
    (active() &&
      page === 'mail-preview' &&
      session.review === draft &&
      Object.isFrozen(draft) &&
      !session.speech &&
      !document.hidden);
  const fields = {
    to: 'address',
    recipient: 'address',
    subject: 'subject',
    message: 'body',
    body: 'body',
  };
  function cue() {
    if (page === 'mail-commands') return 'Start with “Open compose”.';
    if (page === 'mail-preview')
      return listening()
        ? 'Say “Save copy” or change a field.'
        : 'Check the draft before saving.';
    if (session.manual) return 'Voice off. Edit any field.';
    const { address, subject, body } = state.mail.draft;
    if (!address) return 'Try “To Elm Centre”.';
    if (!subject) return 'Try “Subject Bus pass”.';
    if (!body) return 'Try “Message Is the pass ready?”';
    return 'Try “Review email” or change a field.';
  }
  function status(text) {
    if (listening()) session.feedback = text;
    const label = $('#email-status');
    if (label) label.textContent = text;
  }

  function frame(content, foot) {
    if (!active()) return wrap(content, foot);
    return wrap(
      content,
      '<div class="email-tools">' +
        controls() +
        '</div><div class="email-buttons">' +
        foot +
        '</div>',
      false,
      'email-view',
    );
  }
  function startScreen() {
    return frame(
      title('Voice email') +
        '<p>Say one command at a time or try typing it.</p>' +
        '<ol class="email-examples"><li>Open compose</li><li>To Elm Centre</li><li>Subject Bus pass</li>' +
        '<li>Message Is the pass ready?</li><li>Review email</li></ol>' +
        '<p>Try “Change subject to Travel” or “Cancel”. The microphone uses on-device English.</p>',
      action('mail-write', 'Open compose', 'PenLine'),
    );
  }
  function controls() {
    const { listening, manual, speech } = session;
    const mic = listening
      ? link('mail-stop', 'Stop mic', 'MicOff')
      : session.offerEnglish
        ? link('mail-english', 'Download English', 'ArrowDown')
        : link('mail-listen', 'Start mic', 'Mic');
    const audio = page === 'mail-preview' ? link('mail-read', 'Read aloud', 'Volume2') : '';
    const tools = speech ? link('mail-stop', 'Stop reading', 'CircleStop') : mic + audio;
    const input =
      manual || listening || speech
        ? ''
        : '<div class="email-console"><input aria-label="Try a command" placeholder="Try a command" autocomplete="off" id="email-command">' +
          ib('mail-run', 'ArrowUp', 'Run command') +
          '</div>';
    return (
      '<p id="email-status" role="status">' +
      esc(speech ? 'Reading the draft…' : cue()) +
      '</p>' +
      input +
      '<div class="email-links">' +
      tools +
      link('mail-cancel', 'Cancel') +
      '</div>'
    );
  }
  function refresh(message) {
    const panel = $('.email-tools');
    if (!panel || !active()) return;
    panel.innerHTML = controls();
    if (message) $('#email-status').textContent = message;
    const send = $('[data-do="mail-send"]');
    if (send) send.disabled = !!session.speech;
  }
  function takeover() {
    if (!active()) return;
    stop();
    if (page === 'mail-preview') handle('back');
    session.manual = true;
    refresh(page === 'mail-editor' ? 'Voice off. Edit any field.' : 'Voice off.');
  }
  for (const event of ['focusin', 'input']) {
    document.addEventListener(event, ({ target }) => {
      if (
        active() &&
        !session.manual &&
        (listening() || event === 'input') &&
        target.closest('#email-fields')
      )
        takeover();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.target.id === 'email-command' && e.key === 'Enter' && !e.isComposing && !e.repeat) {
      e.preventDefault();
      handle('mail-run');
    }
  });
  function cancel() {
    stop();
    state.mail.preview = state.mail.draft = null;
    // Return to the page that opened the command session, skipping its editor and review.
    trail.length = session.depth + 1;
    session = null;
    handle('back');
  }
  function setField(field, value) {
    if (page === 'mail-preview') handle('back');
    if (page !== 'mail-editor') return status(cue());
    let warning;
    if (field === 'address' && value) {
      const name = value.replace(/[.!?]$/, '');
      value = mail.addressFor(name) || name.replace(/\s+at\s+/i, '@').replace(/\s+dot\s+/gi, '.');
      if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value)) {
        // An unclear correction must never silently retain the old recipient.
        value = '';
        warning = 'Check the address or try “To Elm Centre”.';
      }
    }
    if (field !== 'body' && /[\r\n]/.test(value)) return status('Use one line for this field.');
    mail.change(field, value);
    render(page, null, true);
    const updated = $('#email-fields [name="' + field + '"]');
    updated.closest('label').classList.add('email-updated');
    updated.scrollIntoView({ block: 'nearest' });
    status(
      warning ||
        { address: 'To', subject: 'Subject', body: 'Message' }[field] + ' updated. ' + cue(),
    );
  }
  // A final turn is one operation. Never parse an address, subject or message as another command.
  function execute(text, review) {
    if (!active() || document.hidden || session.speech || typeof text !== 'string') return;
    const words = text.trim();
    const command = words.toLowerCase().replace(/[.!]$/, '');
    if (/^(?:cancel|discard)(?: (?:draft|email))?$/.test(command)) return cancel();
    if (/^(?:stop|stop listening|manual takeover|let me type)$/.test(command)) return takeover();
    if (page === 'mail-commands') {
      if (/^(?:open compose|compose|(?:write|compose|draft|send)(?: an?)? email)$/.test(command))
        return handle('mail-write');
      return status(cue());
    }
    const correction =
      /^(?:change|set|replace|correct) (?:the )?(to|recipient|subject|body|message)(?: field)? (?:to|with) (.+)$/is.exec(
        words,
      );
    const field =
      correction || /^(to|recipient|subject|body|message)(?:\s*[:,]\s*|\s+)(.+)$/is.exec(words);
    if (field) return setField(fields[field[1].toLowerCase()], field[2].trim());
    const clear = /^clear (?:the )?(to|recipient|subject|body|message)$/.exec(command);
    if (clear) return setField(fields[clear[1]], '');
    if (/^(?:review|show|read)(?: (?:the |my )?(?:draft|email))?(?: aloud)?$/.test(command)) {
      if (page === 'mail-editor') handle('mail-review');
      if (page !== 'mail-preview') return status('Check To, Subject and Message before review.');
      if (command.startsWith('read')) read();
      return;
    }
    if (page === 'mail-preview') {
      if (/^edit(?: (?:email|draft))?$/.test(command)) return handle('back');
      if (
        ['save copy', 'confirm send'].includes(command) &&
        review &&
        review === state.mail.preview &&
        review === state.mail.draft &&
        canSend(review)
      )
        return handle('mail-send');
    }
    status('No change. ' + cue());
  }
  function stop() {
    const { listening, speech } = session;
    session.listening = session.speech = session.feedback = null;
    listening?.engine?.abort();
    if (speech) window.speechSynthesis.cancel();
  }

  // Capture the screen and frozen review BEFORE the runtime starts a turn.
  // Only its single final onText callback can consume this binding.
  function beginTurn() {
    const turn = (session.listening = {
      generation,
      review: session.review,
      draft: state.mail.draft,
    });
    turn.current = () =>
      active() &&
      session.listening === turn &&
      !turn.used &&
      turn.generation === generation &&
      turn.review === session.review &&
      turn.draft === state.mail.draft &&
      !document.hidden;
    turn.onText = (text) => {
      if (!turn.current()) return;
      turn.used = true;
      turn.engine?.abort();
      turn.engine = session.feedback = null;
      execute(text, turn.review);
      if (active() && session.listening === turn) {
        session.listening = null;
        listen();
      }
    };
    return turn;
  }

  // The offline Ledger entry consumes the browser's on-device speech runtime.
  // Never fall back to a remote recognizer or install a pack automatically.
  const recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  const english = { langs: ['en-US'], processLocally: true };
  async function setupEnglish() {
    const owner = session,
      view = generation;
    session.offerEnglish = false;
    refresh('Preparing English on this device…');
    let ready = false;
    try {
      ready = await recognition().install(english);
    } catch {
      /* keep typing available */
    }
    if (session === owner && generation === view && !session.listening && !session.speech)
      status(ready ? 'English ready. Choose Start mic.' : 'Setup failed. You can still type.');
  }
  async function listen() {
    if (session.listening || session.speech || document.hidden) return;
    const turn = beginTurn();
    const failed = (message) => {
      if (turn.current()) interrupt(message);
    };
    const unavailable = 'On-device English unavailable. Type a command instead.';
    try {
      const Recognition = recognition();
      const available = await Recognition?.available?.(english);
      if (!turn.current()) return;
      if (available === 'downloadable' && Recognition.install) {
        session.offerEnglish = true;
        return failed('On-device speech needs English. Download it or type instead.');
      }
      if (available !== 'available') return failed(unavailable);
      const engine = new Recognition();
      if (!('processLocally' in engine)) return failed(unavailable);
      engine.processLocally = true;
      engine.lang = english.langs[0];
      engine.continuous = engine.interimResults = false;
      engine.onstart = () => {
        if (turn.current()) {
          status('Listening · ' + (session.feedback || cue()));
          session.feedback = null;
        }
      };
      engine.onerror = (event) =>
        failed(
          event.error === 'not-allowed'
            ? 'Microphone permission denied. You can still type.'
            : 'Mic stopped. Try again or type.',
        );
      engine.onend = () => failed('Mic stopped. Try again or type.');
      engine.onresult = ({ results }) => {
        if (!results[0]?.isFinal) return;
        if (results.length !== 1) return failed('Try one command at a time.');
        turn.onText(results[0][0].transcript);
      };
      turn.engine = engine;
      engine.start();
    } catch {
      failed(unavailable);
    }
  }

  function read() {
    const draft = session.review;
    if (!draft || !canSend(draft) || draft !== state.mail.draft || draft !== state.mail.preview)
      return;
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find((v) => v.localService && /^en\b/i.test(v.lang));
    if (!voice || !window.SpeechSynthesisUtterance)
      return status('No local English voice. Check the text on screen.');
    const resume = !!session.listening;
    stop();
    const utterance = (session.speech = new SpeechSynthesisUtterance(
      ['To', draft.address, 'Subject', draft.subject, 'Message', draft.body].join('\n'),
    ));
    utterance.voice = voice;
    utterance.lang = voice.lang;
    const finish = (success) => {
      if (!active() || session.speech !== utterance || session.review !== draft) return;
      session.speech = null;
      if (!success) return interrupt('Reading stopped. Review the draft again.');
      if (resume) listen();
      refresh();
    };
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    refresh();
    try {
      synth.speak(utterance);
    } catch {
      finish(false);
    }
  }
  function interrupt(message = 'Stopped. You can still type.') {
    if (!active()) return;
    stop();
    if (page === 'mail-preview') handle('back');
    refresh(message);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) interrupt();
  });
  window.addEventListener('pagehide', () => {
    if (active()) cancel();
  });

  function enterPage() {
    if (!session) return;
    const resume = session.listening && !session.speech;
    stop();
    if (!active() || !['mail-commands', 'mail-editor', 'mail-preview'].includes(page)) {
      session.box.preview = session.box.draft = null;
      session = null;
      return;
    }
    session.review = page === 'mail-preview' ? state.mail.preview : null;
    if (page === 'mail-editor') state.mail.preview = null;
    if (resume) listen();
  }
  function route(key) {
    if (key === 'mail-commands' && ['mail', 'florence'].includes(page)) {
      window.speechSynthesis?.getVoices();
      session = { box: state.mail, care: state.care, depth: trail.length };
      go('mail-commands');
      return true;
    }
    if (!active()) return false;
    if (key === 'mail-cancel' || (key === 'back' && page !== 'mail-preview')) cancel();
    else if (key === 'mail-run') {
      const input = $('#email-command');
      if (!input) return true;
      const text = input.value;
      input.value = '';
      execute(text, session.review);
      $('#email-command')?.focus({ preventScroll: true });
    } else if (key === 'mail-listen') {
      session.manual = false;
      listen();
      if (session.listening) refresh('Checking on-device speech…');
    } else if (key === 'mail-stop') interrupt();
    else if (key === 'mail-english' && session.offerEnglish) setupEnglish();
    else if (key === 'mail-read') read();
    else return key.startsWith('gmail-');
    return true;
  }
  return { enterPage, handle: route, active, listening, canSend, frame, startScreen };
})();
