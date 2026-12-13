// Shared by the connected workspace and the offline Ledger. Only final user turns
// enter dispatch. Never listen to DOM text, retrieved records or synthetic events.
const FlorenceControl = (() => {
  const destinations = new Map(
    Object.entries({
      handoff: 'handoff',
      'hand off': 'handoff',
      records: 'records',
      record: 'records',
      'care records': 'records',
      'care record': 'records',
      'care notes': 'notes',
      schedule: 'calendar',
      messages: 'mail',
      'e mail': 'mail',
      'to do list': 'tasks',
      'home screen': 'today',
      'main menu': 'today',
      'ask florence': 'ask',
      ledger: 'today',
      today: 'today',
      home: 'today',
      tasks: 'tasks',
      calendar: 'calendar',
      appointments: 'calendar',
      'new appointment': 'appointment',
      mail: 'mail',
      email: 'mail',
      emails: 'mail',
      inbox: 'mail',
      forms: 'forms',
      paperwork: 'forms',
      'follow ups': 'followups',
      followups: 'followups',
      reminders: 'followups',
      documents: 'documents',
      circle: 'circle',
      ride: 'ride',
      rides: 'ride',
      pickup: 'trip',
      activity: 'activity',
      notes: 'notes',
      profile: 'profile',
      'personal details': 'profile',
      'voice settings': 'settings',
      'search records': 'search',
      'add note': 'note',
      'new note': 'note',
      source: 'source',
      'the source': 'source',
      'change child': 'children',
      'switch child': 'children',
      'display settings': 'display',
      accessibility: 'accessibility',
      florence: 'florence',
    }),
  );
  function parse(raw) {
    const text = raw
      .trim()
      .replace(/^(?:(?:hey|ok(?:ay)?|florence|please|can you|could you|would you)[,.]?\s+)+/i, '');
    const words = text
      .toLowerCase()
      .replace(/[.!?]+$/, '')
      .replace(/,? please$/, '')
      .replace(/\be-mail\b/g, 'email');
    if (/^(?:stop|stop listening|stop voice|mute|let me type|manual takeover)$/.test(words))
      return { type: 'stop' };
    if (/^(?:cancel|cancel that|never mind|nevermind|interrupt)$/.test(words))
      return { type: 'cancel' };
    if (
      /^(?:yes|confirm|approve|save|submit|send|share|delete|grant|allow)(?:\s|$)/.test(words) &&
      !/^send (?:an? |the )?(?:e-?mail|message)\b(?: to .+)?$/.test(words)
    )
      return { type: 'blocked' };
    const name = words
      .replace(
        /^(?:take me (?:back )?(?:to )?|bring (?:me to |up )|go (?:back )?(?:to |in |into )?|navigate to |open (?:up )?|show (?:me )?|view |check |launch |switch to |pull up |let me see )?(?:my |the )?/,
        '',
      )
      .replace(/-/g, ' ');
    if (destinations.has(name)) return { type: destinations.get(name) };
    if (
      /^(?:edit|correct|change)(?: this| the)?(?: pickup| appointment| note| profile| personal details)?$/.test(
        words,
      )
    )
      return { type: 'edit' };
    if (/^(?:show |open )?(?:pickup |revision )?history$/.test(words)) return { type: 'history' };
    if (/^(?:reply|draft (?:a )?reply|respond)$/.test(words)) return { type: 'reply' };
    if (/^(?:plan this|add (?:this|it) to (?:my |the )?calendar)$/.test(words))
      return { type: 'plan' };
    if (/^remind me\b/.test(words)) return { type: 'reminder', value: text };
    const item =
      /^(?:open|show|select) (?:the )?(?:(first|second|third) )?(document|appointment|follow[- ]?up|note|email|message)(?: (?:number )?(\d+|one|two|three))?$/.exec(
        words,
      );
    if (item && Boolean(item[1]) !== Boolean(item[3])) {
      const n = item[1] || item[3],
        index = { first: 1, one: 1, second: 2, two: 2, third: 3, three: 3 }[n] || Number(n);
      return {
        type: 'item',
        value: item[2].replace(/[- ]/, '').replace('message', 'email') + ':' + index,
      };
    }
    if (/^(go )?back$|^close$/.test(words)) return { type: 'back' };
    if (/^(review|review (?:the |my )?(?:note|draft|appointment|email|message))$/.test(words))
      return { type: 'review' };
    if (/^(?:read (?:it|the answer|the excerpt)(?: aloud)?|play answer)$/.test(words))
      return { type: 'listen' };
    if (
      /^(?:new |open |compose |write |draft |send |start |create )(?:an? |the )?(?:e-?mail|message)(?: to .+)?$|^(?:email|e-mail) .+|^open compose$/.test(
        words,
      )
    )
      return { type: 'compose', value: text };
    if (
      /^(?:draft|write|fill|start|prepare|create|open)\b.*\b(form|letter|application|letter to .+)$/.test(
        words,
      )
    )
      return { type: 'form', value: text };
    let match =
      /^(?:add|take|make|write|start|create|new|record) (?:a |an? new )?note(?:\s*[:,]\s*|\s+)?(.*)$/is.exec(
        text,
      );
    if (match && /^(\w+ )+(?:note)\b/i.test(text)) return { type: 'note', value: match[1] };
    match = /^(?:search (?:records )?for|find|search records|look up)\s+(.+)$/i.exec(text);
    if (match) return { type: 'search', value: match[1].replace(/[.?!]$/, '') };
    if (/^(?:add|create|schedule|book|make) (?:an? |a new )?appointment$/.test(words))
      return { type: 'appointment' };
    if (
      /^(?:to|recipient|subject|message|body|change|set|replace|append|correct|update|make)\s/i.test(
        text,
      )
    )
      return { type: 'context', value: text };
    if (
      /^(?:what|where|when|why|who|is|are|how|does|did|has|was|were|tell me|show me|ask florence)\b/.test(
        words,
      ) ||
      text.endsWith('?')
    )
      return { type: 'ask', value: text };
    return { type: 'context', value: text };
  }

  function mark(el) {
    if (!el) return;
    el.classList.add('fc-mark');
    if (el.id !== 'email-fields') el.scrollIntoView({ block: 'nearest', container: 'nearest' });
    setTimeout(() => el.classList.remove('fc-mark'), 1900);
  }

  function create({
    current,
    run,
    interrupt,
    cloud,
    offline,
    respond,
    startConversation,
    endConversation,
    dismissOffer,
    hasOffer,
    reviewTarget,
    options,
    check,
    cancel,
    mobile,
  }) {
    const bar = document.createElement('section');
    bar.className = 'fc';
    bar.setAttribute('aria-label', 'Florence controls');
    bar.innerHTML = mobile.controls;
    if (window.careWorkspace)
      bar.querySelector('.fc-panel').insertAdjacentHTML('beforeend',
        link('ask-record', 'Open conversation', 'MessageCircle'));
    const reply = document.createElement('div');
    reply.className = 'fc-turn';
    bar.append(reply);
    const get = (s) => bar.querySelector(s);
    const input = get('.fc-input input'),
      toggle = get('.fc-toggle'),
      start = get('.fc-start'),
      transcript = get('.fc-caption'),
      bloom = get('.bloom');
    const status = (text) => (get('.fc-status').textContent = text);
    const hint = (text) => (get('.fc-hint').textContent = text);
    // Keep the stable words in place as the recognizer revises the end of a phrase.
    function caption(text, interim = false) {
      const enabled = account.captions();
      transcript.setAttribute('aria-hidden', String(!enabled));
      if (!enabled) {
        transcript.replaceChildren();
        transcript.classList.remove('interim');
        return;
      }
      const words = text.match(/\S+\s*/g) || [];
      let i = 0;
      while (i < words.length && transcript.children[i]?.textContent === words[i]) i++;
      while (transcript.childElementCount > i) transcript.lastChild.remove();
      for (; i < words.length; i++) {
        const word = document.createElement('span');
        word.textContent = words[i];
        transcript.append(word);
      }
      transcript.classList.toggle('interim', interim);
      transcript.scrollTop = transcript.scrollHeight;
    }
    function activity(phase) {
      if (phase !== 'speech') bloom.style.removeProperty('--voice-scale');
      bar.dataset.phase = phase;
      get('.fc-activity').textContent = {
        checking: 'Checking microphone', listening: 'Listening', speech: 'Speech detected',
        processing: 'Transcribing', working: 'Working',
      }[phase] || '';
      status('');
    }
    // Reuse the capture path's RMS level. The browser recognizer exposes events only.
    function level(rms) {
      bloom.style.setProperty('--voice-scale', (1 + Math.min(0.14, rms * 2)).toFixed(2));
    }
    const valid = () => !disposed && !document.hidden && current();
    let listening,
      approval,
      turn,
      disposed = false;
    function reset() {
      turn?.abort();
      turn = null;
      interrupt();
      caption('');
      hint('');
    }
    function stop(message = '') {
      approval = null;
      listening?.abort();
      listening = null;
      reset();
      endConversation?.();
      reply.replaceChildren();
      reply.onclick = null;
      start.setAttribute('aria-label', 'Talk to Florence');
      start.classList.remove('fc-live', 'fc-events');
      get('.fc-install').hidden = true;
      activity('');
      status(message);
      if (!window.careWorkspace && !bar.closest('.talk, .ask-talk')) {
        if (bar.isConnected && message) $('#announce').textContent = message;
        bar.remove();
      }
    }
    function expand(open) {
      stop('');
      get('.fc-panel').hidden = !open;

      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close keyboard' : 'Type');
      if (open) input.focus();
      if (!open) input.value = '';
    }
    get('[data-do=ask-record]')?.addEventListener('click', () => expand(false));
    function begin() {
      // Freeze what was actually on screen when this utterance started.
      // A delayed transcript cannot approve a review that appeared later.
      approval = listening && reviewTarget?.();
      reset();
      reply.replaceChildren();
      reply.onclick = null;
      turn = new AbortController();
      return turn.signal;
    }
    async function submit(text, signal = begin()) {
      if (signal.aborted || !valid()) return;
      if (listening && (typeof text !== 'string' || !text.trim())) {
        dismissOffer?.();
        activity('listening');
        hint('Could you say that again?');
        if (options?.reply) await respond?.({ type: 'retry' }, '', signal);
        return;
      }
      if (typeof text !== 'string' || !text.trim() || text.length > 800)
        return stop('Try a shorter command.');
      const action = /^(?:hey|hi|hello)[, ]+florence[.!?]*$/i.test(text.trim())
        ? { type: 'context', value: text.trim() }
        : mobile.command(text, parse);
      if (action.type === 'stop') {
        stop();
        cancel?.();
        return;
      }
      if (action.type === 'cancel' && !options?.conversation && !(listening && reviewTarget)) {
        stop('Cancelled. Check any open draft on screen.');
        cancel?.();
        return;
      }
      if (listening) caption(text.trim());
      activity('working');
      try {
        const blocked = !options?.conversation && action.type === 'blocked' && !(listening && reviewTarget) &&
          !(listening && hasOffer?.() && /^yes,?(?: please)?[.!]?$/i.test(text.trim()));
        if (blocked) dismissOffer?.();
        const result = blocked
            ? 'Use the review button on screen. Voice cannot approve changes.'
            : await run(action, signal, !!options?.route, text.trim(), listening || options?.conversation ? reply : null, approval, !!listening);
        if (signal.aborted || !valid()) return;
        // The conversation already shows the completed question above its reply.
        if (!account.captions() || (result?.cue && bar.closest('.ask-talk'))) caption('');
        const feedback = result?.cue ? '' :
          result || (action.type === 'listen' ? '' : 'Could you say that again?');
        if (!result?.cue) reply.replaceChildren();
        hint(/^Opened /.test(feedback) ? '' : feedback);
        activity(listening ? 'listening' : '');
        const conversationalReply = result?.turn && !result.navigation;
        if (listening && (options?.reply || conversationalReply) && (action.type !== 'listen' || result?.cue))
          await respond?.(action, result, signal);
      } catch {
        if (!signal.aborted && valid()) {
          activity(listening ? 'listening' : '');
          hint('Could you say that again?');
          if (listening && options?.reply) await respond?.({ type: 'retry' }, '', signal);
        }
      }
    }

    async function local(owner) {
      const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
      const options = { langs: ['en-US'], processLocally: true };
      const available = await Speech?.available?.(options);
      if (owner.aborted || !valid()) return;
      if (available !== 'available') {
        expand(true);
        if (available === 'downloadable' && Speech?.install) {
          get('.fc-install').hidden = false;
          return status(
            cloud
              ? 'Download English or open My profile → Voice settings.'
              : 'English speech needs a download.',
          );
        }
        return status(
          cloud
            ? 'Open My profile → Voice settings, or type.'
            : 'Voice unavailable here. Type instead.',
        );
      }
      start.classList.add('fc-events');
      function listen() {
        if (owner.aborted || !valid()) return;
        const engine = new Speech();
        if (!('processLocally' in engine))
          return stop('On-device speech unavailable. You can type.');
        engine.lang = 'en-US';
        engine.processLocally = true;
        engine.continuous = false;
        engine.interimResults = true;
        let done = false,
          started = false;
        const alive = () => !done && !owner.aborted && valid();
        const discard = () => {
          done = true;
          clearTimeout(timer);
          owner.removeEventListener('abort', discard);
          engine.abort();
        };
        const timer = setTimeout(() => {
          if (alive()) stop('Microphone timed out. You can type.');
        }, 45000);
        owner.addEventListener('abort', discard, { once: true });
        engine.onstart = () => {
          if (alive()) {
            started = true;
            activity('listening');
          }
        };
        let utterance;
        function speechStart() {
          if (alive() && !utterance) {
            utterance = begin();
            activity('speech');
          }
        }
        engine.onspeechstart = speechStart;
        engine.onresult = (e) => {
          if (!alive()) return;
          const result = e.results[e.resultIndex || 0];
          if (!result?.isFinal) {
            speechStart();
            caption(result?.[0]?.transcript?.trim().slice(0, 800) || '', true);
            return;
          }
          discard();
          void submit(result[0].transcript, utterance);
          if (!owner.aborted) setTimeout(listen, 100);
        };
        engine.onerror = (e) => {
          if (!alive()) return;
          if (e.error === 'no-speech' && started) {
            if (utterance) reset();
            discard();
            setTimeout(listen, 200);
            return;
          }
          stop(
            e.error === 'not-allowed'
              ? 'Microphone permission denied. You can type.'
              : 'Microphone stopped. You can type.',
          );
        };
        engine.onend = () => {
          if (!alive()) return;
          if (!started) return stop('Microphone stopped. You can type.');
          // Some on-device engines end a session at a pause without an error.
          discard();
          if (utterance) reset();
          setTimeout(listen, 250);
        };
        try {
          engine.start();
        } catch {
          stop('Microphone unavailable. You can type.');
        }
      }
      listen();
    }

    async function startListening(resuming = false) {
      if (listening) {
        stop();
        cancel?.();
        return;
      }
      if (!valid() || (!resuming && !bar.isConnected)) return;
      stop();
      if (resuming && !bar.isConnected) $('#app').append(bar);
      startConversation?.();
      activity('checking');
      listening = new AbortController();
      const owner = listening.signal;
      input.blur();
      get('.fc-panel').hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Type');
      start.setAttribute('aria-label', 'Stop listening');
      start.classList.add('fc-live');

      const timer = setTimeout(() => stop('Session ended. Start again when ready.'), 600000);
      owner.addEventListener('abort', () => clearTimeout(timer), { once: true });
      if (check) {
        const poll = async () => {
          try {
            await check(owner);
          } catch {
            if (!owner.aborted) stop('Access check failed.');
            return;
          }
          if (!owner.aborted)
            setTimeout(() => {
              if (!owner.aborted) void poll();
            }, 4000);
        };
        setTimeout(() => {
          if (!owner.aborted) void poll();
        }, 4000);
      }
      try {
        if (options?.cloud) {
          await cloud.listen({ owner, begin, submit, activity, level, stop, valid, status, dismissOffer });
        } else {
          await check?.(owner);
          if (!owner.aborted && offline && window.AudioWorkletNode && navigator.mediaDevices)
            await offline({
              owner,
              begin,
              submit,
              activity,
              level,
              status,
              stop,
              valid,
            });
          else if (!owner.aborted) await local(owner);
        }
      } catch (e) {
        if (!owner.aborted)
          stop(
            e.name === 'NotAllowedError'
              ? 'Permission denied. You can type.'
              : 'Speech unavailable. Type a command.',
          );
      }
    }
    get('.fc-install').onclick = async () => {
      const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
      const signal = begin();
      get('.fc-install').hidden = true;
      status('Preparing English…');
      let ready = false;
      try {
        ready = await Speech.install({ langs: ['en-US'], processLocally: true });
      } catch {
        /* Keep typing available. */
      }
      if (!signal.aborted && valid())
        stop(ready ? 'Ready. Tap the mic.' : 'Download failed. You can type.');
    };
    input.onfocus = () => {
      if (listening) stop('');
    };
    toggle.onclick = () => expand(get('.fc-panel').hidden);
    start.onclick = () => startListening();
    get('.fc-go').onclick = () => {
      if (!input.value.trim()) return input.focus();
      const text = input.value;
      input.value = '';
      stop();
      void submit(text);
    };
    input.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        expand(false);
        toggle.focus();
      }
      if (e.key === 'Enter' && !e.repeat && !e.isComposing) {
        e.preventDefault();
        get('.fc-go').click();
      }
    };
    bar.oninput = () => stop('');
    const manual = (e) => {
      if (!e.isTrusted || bar.contains(e.target)) return;
      // The chat view renders its reply outside the microphone bar. Let its
      // checked chooser capture the offered action before it stops listening.
      if (e.target.closest('#ask-options [data-do^="assistant-"]') &&
          (e.type === 'click' || (e.type === 'keydown' && ['Enter', ' '].includes(e.key)))) return;
      if (e.target.closest('.v-controls,.v-panel,[data-do=play-answer]') && !listening && !turn)
        return;
      if (e.type === 'click') expand(false);
      else if (listening || turn) stop('');
    };
    const hide = () => {
      if (document.hidden) {
        stop();
        input.value = '';
      }
    };
    const events = new AbortController();
    for (const type of ['input', 'click', 'keydown'])
      document.addEventListener(type, manual, { capture: true, signal: events.signal });
    document.addEventListener('visibilitychange', hide, { signal: events.signal });
    window.addEventListener('pagehide', () => stop(), { signal: events.signal });
    return {
      bar,
      stop,
      expand,
      listening: () => !!listening,
      async resume(continuation) {
        void startListening(true);
        if (!listening || !valid()) return;
        const signal = begin();
        const result = await continuation(signal, reply);
        if (!valid() || signal.aborted) return;
        if (typeof result === 'string' && !result.startsWith('Opened ')) hint(result);
        if (options?.reply || result?.turn) await respond?.({ type: 'resume' }, result, signal);
      },
      manual,
      dispose() {
        if (disposed) return;
        disposed = true;
        events.abort();
        stop('');
        bar.remove();
      },
    };
  }
  return { create, mark, parse };
})();
