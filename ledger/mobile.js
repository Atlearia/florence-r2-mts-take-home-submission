// The phone uses the same interruptible speech session as the workspace.
// Only final user input enters this adapter. All changes stop at an editable draft.
const mobileAssistant = (() => {
  function bloom() {
    const petals = Array.from({ length: 12 }, (_, i) => {
      const lines = Array.from(
        { length: 11 },
        (_, j) =>
          '<ellipse cx="120" cy="67" rx="' +
          (36 - j * 2.4) +
          '" ry="' +
          (58 - j * 1.4) +
          '" transform="rotate(' +
          j * 1.7 +
          ' 120 120)"/>',
      ).join('');
      return (
        '<g transform="rotate(' +
        i * 30 +
        ' 120 120)">' +
        '<ellipse cx="120" cy="67" rx="36" ry="58" fill="url(#petal)" stroke="none"/>' +
        lines +
        '</g>'
      );
    }).join('');
    return (
      '<span class="bloom" aria-hidden="true"><svg class="petals" viewBox="0 0 240 240">' +
      '<defs><linearGradient id="petal" x2="0" y2="1"><stop stop-color="var(--tip)" stop-opacity=".29"/>' +
      '<stop offset=".7" stop-color="var(--core)" stop-opacity=".56"/></linearGradient></defs>' +
      '<g fill="none" stroke="var(--core)" stroke-opacity=".45" stroke-width=".8">' +
      petals +
      '</g></svg><span class="mic">' +
      icon('MicOff', 34) +
      icon('Square', 28) +
      '</span></span>'
    );
  }
  const controls =
    '<div class="fc-line"><button type="button" class="fc-start" aria-label="Talk to Florence">' +
    bloom() +
    '</button><button type="button" class="fc-toggle" aria-label="Type" aria-expanded="false">' +
    icon('Keyboard', 23) + icon('X', 22) +
    '</button><small class="fc-caption"></small></div>' +
    '<small class="fc-activity sr" role="status"></small><small class="fc-status" role="status"></small>' +
    '<small class="fc-hint"></small><button type="button" class="fc-install" hidden>Download English</button>' +
    '<div class="fc-panel" hidden><div class="fc-input">' +
    '<input type="text" maxlength="800" autocomplete="off" enterkeyhint="send" aria-label="Florence command" placeholder="Ask Florence…">' +
    '<button type="button" class="fc-go" aria-label="Send command">' +
    icon('SendHorizontal', 22) +
    '</button></div></div>';

  function command(raw, parse) {
    const action = parse(raw);
    // A common recognition error in the note editor. Only open the reversible
    // review step, never append the command or approve the draft.
    if (page === 'editor' && action.type === 'context' &&
        /^review (?:my|the|this) (?:node|note|draft)[.!?]*$/i.test(action.value))
      return { type: 'review' };
    if (['blocked', 'cancel', 'stop', 'review', 'back'].includes(action.type)) return action;
    const text = raw
      .trim()
      .replace(
        /^(?:(?:hey|ok(?:ay)?|florence|please|can you|could you|would you|i need to|i want to|i['’]d like to)[,.]?\s+)+/i,
        '',
      );
    if (
      page === 'calendar-form' ||
      page === 'calendar-check' ||
      page === 'mail-editor' ||
      page === 'mail-preview'
    ) {
      return { type: 'context', value: text };
    }
    const request =
      /^(?:book|schedule|arrange|plan|make|set up|add|create)\s+(?:(?:me|us)\s+)?(?:(?:an?|my|the)\s+)?(?:new\s+)?(.+)$/i.exec(
        text,
      );
    if (
      request &&
      (/\b(appointment|visit|meeting|checkup)\b/i.test(request[1]) ||
        /^(book|schedule|arrange)\b/i.test(text)) &&
      !/^(?:note|email|form)\b/i.test(request[1])
    ) {
      return { type: 'appointment', value: request[1] };
    }
    if (
      /^(?:draft|write|compose|prepare|start|create) (?:me )?(?:an? |the )?(?:e-?mail|message)\b/i.test(
        text,
      )
    )
      return { type: 'compose', value: text.replace(/^\w+ (?:me )?/i, 'draft ') };
    if (/^ask florence\b/i.test(text)) return {type: 'ask', value: text};
    if (/^ask .+ (?:for|about) .+/i.test(text))
      return { type: 'compose', value: text.replace(/^ask /i, 'email ') };
    if (/^(?:show |open )?(?:my )?(?:shortcuts|more|menu)[.!?]?$/i.test(text))
      return { type: 'florence' };
    if (/^(?:show |open )?(?:my )?(?:day|schedule|agenda)[.!?]?$/i.test(text))
      return { type: 'calendar' };
    if (/^(?:show |open )?(?:the )?care circle[.!?]?$/i.test(text)) return { type: 'circle' };
    return parse(text);
  }

  // Use the same clock as the calendar and follow-up suggestions.
  function parts(text) {
    const normalized = text.replace(/\b([ap])\.m\.?/gi, '$1m').replace(/[.?!]$/, '');
    const when = parseWhen(normalized);
    const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(normalized);
    const clock = /\b(?:[01]\d|2[0-3]):[0-5]\d\b(?!\s*[ap]m)/i.exec(normalized);
    const title = when.title
      .replace(iso?.[0] || '', '')
      .replace(clock?.[0] || '', '')
      .replace(/^(?:appointment|visit)(?:\s+(?:with|at|for|to see))?\s*/i, '')
      .replace(/(?:\s+(?:at|on|by|for|with))+$/i, '')
      .trim();
    return { title, date: iso?.[0] || when.date, time: clock?.[0] || when.time };
  }
  const uncertain = (text) =>
    /\b(or|not|cancel|instead|maybe|unless|except|next week|next month)\b/i.test(text) ||
    (
      text.match(
        /\b(today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|mar(?:ch)? \d+|\d{4}-\d\d-\d\d)\b/gi,
      ) || []
    ).length > 1 ||
    (text.match(/\b\d{1,2}(?::\d\d)?\s*[ap]\.?m\b/gi) || []).length > 1;
  function prompt() {
    if (!$('#event-title').value.trim()) return 'What’s the appointment for?';
    if (!$('#event-date').value) return 'Which day?';
    if (!$('#event-time').value) return 'What time, including am or pm?';
    return 'Say “Review appointment” to check it.';
  }
  function appointment(value) {
    if (uncertain(value)) return 'Give one appointment, date and time.';
    const draft = parts(value);
    if (draft.title.length > 100) return 'Use a shorter appointment name.';
    calendar.propose(draft);
    return prompt();
  }
  function changeAppointment(text) {
    if (uncertain(text)) return 'Which date and time should I use?';
    const [, label, value] =
      /^(?:(?:change |set )?(?:the )?(appointment|title|date|time)(?: to| is)?\s+)?(.+)$/i.exec(
        text,
      ) || [];
    if (!value) return 'Try “Time 3 pm”.';
    const { title, date, time } = parts(value);
    const name = label?.toLowerCase();
    const fields = {};
    if (name === 'title' || name === 'appointment') fields.title = value;
    else if (name === 'date' && date) fields.date = date;
    else if (name === 'time' && time) fields.time = time;
    else if (!name) {
      if (date) fields.date = date;
      if (time) fields.time = time;
      if (title && page === 'calendar-form' && !$('#event-title').value) fields.title = title;
    }
    if (!Object.keys(fields).length || fields.title?.length > 100)
      return 'Try “Title Dentist”, “Tomorrow” or “3 pm”.';
    if (page === 'calendar-check') {
      state.calendar.review = null;
      handle('back');
    }
    for (const [key, next] of Object.entries(fields)) {
      const el = $('#event-' + key);
      el.value = next;
      el.setCustomValidity('');
      FlorenceControl.mark(el);
    }
    return prompt();
  }
  return { controls, command, appointment, changeAppointment };
})();
