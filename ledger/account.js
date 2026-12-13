// Local design study. Sam's input preferences stay out of the records and their exports.
const account = (() => {
  const subjects = {
    sam: { name: 'Sam Rowan', label: 'Sam Rowan', time: '11:45 am', adult: true, self: true },
    kit: { name: 'Kit Rowan', label: 'Kit · Orchard 01', time: '1:30 pm' },
    leo: { name: 'Leo Rowan', label: 'Leo · Orchard 02', time: '3:15 pm' },
    robin: { name: 'Robin Lane', label: 'Robin · Birch 03', time: '4:30 pm', adult: true },
  };
  const options = [
    ['phrases', 'MessageSquareText', 'Speech differences', 'Phrase board'],
    ['large', 'Hand', 'Limited mobility', 'Larger buttons'],
    ['scan', 'Keyboard', 'Switch access', 'Auto-scan'],
    ['text', 'Eye', 'Low vision', 'Larger text'],
    ['still', 'Sun', 'Motion sensitivity', 'Reduce motion'],
  ];
  const records = new Map();
  let prefs;
  const apply = () => {
    document.documentElement.classList.toggle('large', prefs.text);
    document.documentElement.classList.toggle('still', prefs.still);
    accessTools.set(prefs);
  };
  // A cached mobile page must not restore a previous person's record or pending draft.
  window.addEventListener('pagehide', () => {
    if (window.careWorkspace) return;
    if (page !== 'locked') {
      reset();
      go('locked', true);
    }
  });

  function reset(keepPreferences = false) {
    if (state) gmail.reset();
    records.clear();
    circleAccess.reset();
    state = null;
    routine = [];
    if (keepPreferences) return;
    accessTools.clear();
    prefs = { seconds: 2, captions: true };
    document.documentElement.classList.remove('large', 'still');
  }

  // A device preference for the signed-in caregiver, shared across their records.
  function loadCaptions(actor) {
    const key = 'florence.voiceCaptions.' + actor;
    if (prefs.captionKey === key) return;
    prefs.captionKey = key;
    prefs.captions = true;
    try {
      prefs.captions = localStorage.getItem(key) !== 'off';
    } catch {
      // The switch still works for this session when browser storage is blocked.
    }
  }

  function setCaptions(enabled) {
    prefs.captions = enabled;
    $('[data-do="voice-captions"]')?.setAttribute('aria-checked', String(enabled));
    if (!prefs.captionKey) return;
    try {
      localStorage.setItem(prefs.captionKey, enabled ? 'on' : 'off');
    } catch {
      $('#announce').textContent = 'Caption setting changed for this session only.';
    }
  }

  function endAccess(id) {
    const record = records.get(id);
    if (record) {
      // Invalidate invitations from the old grant. Keep the record's accepted history.
      for (const member of record.members) {
        member.grant++;
        member.status = null;
        member.scope = 'pickup';
      }
    }
    if (state.care.id === id) enter('kit');
    else go('care-list', true);
  }

  function enter(id) {
    // The two starting records model existing grants. Requests never create a record.
    if (!Object.hasOwn(subjects, id) || !circleAccess.approved(id)) return;
    if (state?.care.id === id) return navTo('today');
    if (state) {
      gmail.reset();
      clearReview();
      state.mail.draft = state.mail.preview = null;
      state.calendar.draft = state.calendar.review = null;
      state.calendar.message = '';
    }
    const care = { ...subjects[id], id, first: subjects[id].name.split(' ')[0] };
    if (!records.has(id)) {
      state = setup(care);
      state.documents.forEach((doc, i) => collectSuggestions('document-' + i, doc.text));
      records.set(id, state);
    } else state = records.get(id);
    routine = id === 'kit' ? kitRoutine : [];
    go('today', true);
  }

  const question = (text) => '<h1 tabindex="-1">' + text + '<span aria-hidden="true">?</span></h1>';
  const option = (key, symbol, label) =>
    btn(
      key,
      '<span class="round">' +
        icon(symbol, 26) +
        '</span><strong>' +
        label +
        '</strong>' +
        icon('ArrowRight', 21),
      'role-choice',
    );
  function welcome(entry = false, status = '') {
    return (
      '<section class="scroll intro" tabindex="0" aria-label="Set up Florence">' +
      '<div class="intro-top">' +
      (page === 'create-account' ? ib('back', 'ArrowLeft', 'Back') : '') +
      brand +
      btn('supports', icon('Accessibility', 20) + 'Accessibility', 'switch-link') +
      '</div>' +
      '<div class="intro-body"><img src="art/orchard.svg" alt="">' +
      (entry
        ? title('Welcome to Florence') +
          option('login', 'KeyRound', 'Log in') +
          option('create-account', 'UserRoundPlus', 'Create account')
        : question('Who do you care for') +
          option('setup-self', 'User', 'Myself') +
          option('setup-care', 'HeartHandshake', 'Someone else')) +
      status +
      '</div>' +
      btn(
        'support-scan',
        icon('Keyboard', 19) + 'Use a switch',
        'switch-link',
        'aria-pressed="' + !!prefs.scan + '"',
      ) +
      '</section>'
    );
  }
  function supports(initial) {
    const items = options
      .map(([key, symbol, label, tool]) => {
        const on = !!prefs[key];
        const control = btn(
          'support-' + key,
          icon(symbol, 23) +
            '<span>' +
            label +
            '<small>' +
            tool +
            '</small></span>' +
            icon(on ? 'CheckSquare' : 'Square', 24),
          'support-option' + (on ? ' enabled' : ''),
          'aria-pressed="' + on + '"',
        );
        if (!on || key !== 'scan') return control;
        return (
          control +
          '<div class="scan-pace">' +
          ib('pace-down', 'Minus', 'Shorter scan interval') +
          '<span>Every ' +
          prefs.seconds +
          (prefs.seconds === 1 ? ' second' : ' seconds') +
          '</span>' +
          ib('pace-up', 'Plus', 'Longer scan interval') +
          '</div>'
        );
      })
      .join('');
    const body = title('Accessibility') + '<div class="support-list">' + items + '</div>';
    if (!initial) return wrap(body, action('back', 'Done', 'Check'));
    return (
      '<header>' +
      ib('back', 'ArrowLeft', 'Back') +
      brand +
      '</header>' +
      '<section class="scroll" tabindex="0" aria-label="Accessibility"><div class="contents">' +
      body +
      '</div></section><footer>' +
      action('back', 'Done', 'Check') +
      '</footer>'
    );
  }
  function profileScreen() {
    const { care } = state;
    const preferences = window.careWorkspace?.preferences() ?? (
      row('support-settings', 'Accessibility', 'Accessibility') +
      (care.self
        ? row('profile', 'User', 'My details')
        : row('care-list', 'UsersRound', 'People I care for', circleAccess.waiting()) +
          row('circle-access', 'ShieldCheck', 'Circle access', circleAccess.pending()) +
          row('add-person', 'UserRoundPlus', 'Add a person'))
    );
    const name = window.careWorkspace?.profileName() || 'Sam Rowan';
    return wrap(
      title('My profile') +
        '<div class="profile-name">' + icon('CircleUserRound', 32) + esc(name) + '</div>' +
        preferences +
        btn(
          'voice-captions',
          '<span class="round">' + icon('MessageSquareText', 22) + '</span>' +
            '<strong>Voice captions</strong><span class="caption-switch" aria-hidden="true"></span>',
          'row',
          'role="switch" aria-checked="' + prefs.captions + '"',
        ) +
        link('sign-out', 'Sign out'),
    );
  }

  function screen() {
    switch (page) {
      case 'welcome':
      case 'create-account':
        return welcome();
      case 'supports':
        return supports(true);
      case 'account':
        return profileScreen();
      case 'support-settings':
        return supports(false);
      default:
        return circleAccess.screen();
    }
  }
  function handle(key) {
    if (page === 'account' && key === 'voice-captions') {
      setCaptions(!prefs.captions);
      return true;
    }
    if (page === 'welcome' && (key === 'setup-self' || key === 'setup-care')) {
      enter(key === 'setup-self' ? 'sam' : 'kit');
      return true;
    }
    const intro = page === 'welcome' || page === 'create-account';
    if (intro && key === 'supports') {
      go('supports');
      return true;
    }
    if (page === 'supports' && key === 'back') {
      const previous = trail.pop();
      render(previous.page, previous);
      return true;
    }
    if (intro || page === 'supports' || page === 'support-settings') {
      const choice = options.find(([id]) => key === 'support-' + id);
      if (choice) {
        const id = choice[0];
        prefs[id] = !prefs[id];
      } else if (prefs.scan && ['pace-up', 'pace-down'].includes(key)) {
        prefs.seconds = Math.max(1, Math.min(8, prefs.seconds + (key === 'pace-up' ? 1 : -1)));
      } else return intro || page === 'supports';
      render(page, { key }, true);
      apply();
      if (key.startsWith('pace-')) $('#announce').textContent = $('.scan-pace span').textContent;
      return true;
    }
    if (key === 'support-settings') {
      prefs.text = document.documentElement.classList.contains('large');
      prefs.still = document.documentElement.classList.contains('still');
    }
    return circleAccess.handle(key, enter, endAccess);
  }
  return {
    screen,
    welcome,
    handle,
    reset,
    loadCaptions,
    setCaptions,
    captions: () => prefs.captions,
    openKit: () => enter('kit'),
    subjects,
    phrases: () => prefs.phrases,
  };
})();
