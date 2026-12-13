// Input aids for the current session. The ordinary editor still owns review and submission.
window.accessTools = (() => {
  const app = document.getElementById('app');
  const common = ['I need more time.', 'I need a break.', 'Please say that again.', 'Thank you.'];
  const questions = ['What time is pickup?', 'Show my calendar.'];
  const correspondence = ['Hello.', 'Please reply in writing.', ...common];
  const supports = ['More time to respond', 'Written instructions', 'Large print', 'A quiet space'];
  function phrasesFor(field) {
    if (field.id === 'query') return ['Pickup', 'Appointment', 'Form', 'Note'];
    if (field.id === 'draft') {
      if (field.closest('.voice') || state.editing === 'trip') return [];
      return state.editing ? common : [...questions, ...common];
    }
    if (field.id === 'doc-input') {
      const key = state.formDraft?.edit?.key;
      if (['support', 'prefers'].includes(key)) return supports;
      if (!['body', 'letter'].includes(key)) return [];
    }
    return correspondence;
  }

  function addBoard(field, anchor, phrases) {
    const board = document.createElement('div');
    board.className = 'access-board';
    board.innerHTML = `<div class="access-options">
      <button type="button" aria-expanded="false">${icon('MessageCircleMore', 20)}Phrases${icon('ChevronDown', 16)}</button>
      <button type="button" hidden>${icon('Undo2', 18)}Undo phrase</button>
    </div><div class="access-choices" role="group" aria-label="Add a phrase" hidden></div>
    <p role="status"></p>`;
    const [toggle, undo] = board.querySelectorAll('button');
    const choices = board.querySelector('.access-choices');
    const status = board.querySelector('p');
    toggle.onclick = () => {
      choices.hidden = !choices.hidden;
      toggle.setAttribute('aria-expanded', String(!choices.hidden));
    };
    // Keep only the added suffixes. Editing the draft directly ends the undo sequence.
    const suffixes = [];
    let inserting = false;
    function edit(phrase) {
      if (!board.isConnected || !field.isConnected || field.disabled || field.readOnly) return;
      const text = field.value;
      if (phrase) {
        const suffix = (/\S$/.test(text) ? ' ' : '') + phrase;
        if (field.maxLength >= 0 && text.length + suffix.length > field.maxLength) {
          status.textContent = 'Phrase too long. Shorten the draft and try again.';
          return;
        }
        field.value = text + suffix;
        suffixes.push(suffix);
      } else {
        const last = suffixes.at(-1);
        if (!last || !text.endsWith(last)) return;
        field.value = text.slice(0, -suffixes.pop().length);
      }
      inserting = true;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      inserting = false;
      field.scrollTop = field.scrollHeight;
      undo.hidden = !suffixes.length;
      if (undo.hidden && !running) toggle.focus({ preventScroll: true });
      status.textContent = '';
      // Search announces its own result count.
      if (field.id !== 'query')
        $('#announce').textContent = phrase ? 'Phrase added' : 'Phrase removed';
    }
    undo.onclick = () => edit();
    field.addEventListener('input', () => {
      if (!inserting) {
        suffixes.length = 0;
        undo.hidden = true;
        status.textContent = '';
      }
    });
    for (const phrase of phrases) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = phrase;
      button.onclick = () => edit(phrase);
      choices.append(button);
    }
    anchor.after(board);
  }

  let phrasesEnabled = false;
  function boards() {
    if (!phrasesEnabled) return;
    for (const field of app.querySelectorAll(
      '#draft, input#query, textarea#doc-input, textarea[name="body"]',
    )) {
      const anchor = field.closest('.editbox, label') || field;
      if (anchor.nextElementSibling?.matches('.access-board')) continue;
      const phrases = phrasesFor(field);
      if (phrases.length) addBoard(field, anchor, phrases);
    }
  }
  function open() {
    boards();
    const toggle = app.querySelector('.access-board [aria-expanded]');
    if (!toggle) return;
    if (toggle.getAttribute('aria-expanded') === 'false') toggle.click();
    const first = app.querySelector('.access-choices button');
    if (running) mark(first);
    else first.focus();
  }

  // The moving outline is visual. Only Space on the selector or a deliberate click activates it.
  const bar = document.createElement('div');
  bar.className = 'access-switch';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Switch scanning');
  bar.innerHTML = `<button type="button" aria-keyshortcuts="Space">${icon('Keyboard', 19)}Space selects</button>
    <button type="button"></button>`;
  const [pick, toggleScan] = bar.querySelectorAll('button');
  let running = false,
    current,
    timer,
    interval;
  function candidates() {
    const controls = app.querySelectorAll(
      'button, summary, input[type="checkbox"], input[type="radio"]',
    );
    return [...controls]
      .filter(
        (el) =>
          !el.matches(':disabled') &&
          !el.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]') &&
          el.getClientRects().length &&
          getComputedStyle(el).visibility === 'visible',
      )
      .concat(toggleScan);
  }
  function mark(next) {
    clearTimeout(timer);
    current?.classList.remove('access-current');
    current = next;
    if (!current) return;
    current.classList.add('access-current');
    current.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    timer = setTimeout(advance, interval);
  }
  function advance(from = current) {
    if (!running) return;
    const buttons = candidates();
    mark(buttons[(buttons.indexOf(from) + 1) % buttons.length]);
  }
  function restart() {
    // Setup restores focus to the setting just changed. Continue from there after a redraw.
    const from = app.contains(document.activeElement) ? document.activeElement : null;
    pick.focus({ preventScroll: true });
    advance(from);
  }
  function scan(on) {
    running = on;
    mark(null);
    pick.hidden = !on;
    toggleScan.innerHTML = on ? icon('Pause', 17) + 'Pause scan' : icon('Play', 17) + 'Resume scan';
    if (on) restart();
  }
  function select() {
    if (!running || document.hidden || !candidates().includes(current)) return;
    const selected = current;
    // A scroll or a new overlay can hide the highlighted action before the switch is pressed.
    const rect = selected.getBoundingClientRect();
    const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    if (!selected.contains(center)) {
      mark(selected);
      selected.scrollIntoView({ block: 'center', behavior: 'instant' });
      return;
    }
    selected.click();
    if (!running) return;
    pick.focus({ preventScroll: true });
    if (current === selected) advance();
  }
  pick.onclick = select;
  toggleScan.onclick = () => {
    scan(!running);
    if (!running) toggleScan.focus();
  };
  document.addEventListener(
    'keydown',
    (event) => {
      if (!running) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        scan(false);
        toggleScan.focus();
      } else if (event.key === 'Tab' || event.target !== pick) {
        scan(false);
      } else if (event.code === 'Space' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat) select();
      }
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (running && !bar.contains(e.target)) scan(false);
    },
    true,
  );
  function pauseAway() {
    if (!running) return;
    const selecting = document.activeElement === pick;
    scan(false);
    // Hiding the selector drops keyboard focus. Leave a one-switch path back in.
    if (selecting) toggleScan.focus({ preventScroll: true });
  }
  window.addEventListener('blur', pauseAway);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseAway();
  });

  function sync() {
    boards();
    if (running && !current?.isConnected) restart();
  }
  const observer = new MutationObserver(sync);
  function set({ phrases = false, large = false, scan: enabled = false, seconds = 2 }) {
    document.documentElement.classList.toggle('access-large', large);
    observer.disconnect();
    phrasesEnabled = phrases;
    if (!phrases) app.querySelectorAll('.access-board').forEach((el) => el.remove());
    if (!enabled) {
      if (running) scan(false);
      bar.remove();
    } else {
      interval = Math.max(1, Math.min(Number(seconds) || 2, 8)) * 1000;
      if (!bar.isConnected) {
        app.before(bar);
        scan(!document.hidden);
      }
    }
    sync();
    if (phrases || enabled) observer.observe(app, { childList: true, subtree: true });
  }
  const clear = () => set({});
  window.addEventListener('pagehide', clear);
  return { set, open, clear };
})();
