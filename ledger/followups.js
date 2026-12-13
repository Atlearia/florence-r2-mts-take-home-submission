// Use the same local day for spoken drafts, suggested follow-ups and Calendar.
function parseWhen(text) {
  const relative = /\b(today|tomorrow|wednesday|thursday|friday|saturday|sunday|monday|tuesday)\b/i.exec(
    text,
  );
  const day = /\bmar(?:ch)? (\d{1,2})(?:st|nd|rd|th)?\b/i.exec(text);
  const times = /\b(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i.exec(text);
  const today = calendarDay();
  const weekday = new Date(today).getUTCDay();
  const weekdays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const token = relative?.[0].toLowerCase();
  const offset = token === 'today' ? 0 : token === 'tomorrow' ? 1 :
    (weekdays.indexOf(token) - weekday + 7) % 7 || 7;
  const year = /\b(\d{4})\b/.exec(text)?.[1] || today.slice(0,4);
  const march = day && +day[1] >= 1 && +day[1] <= 31
    ? year + '-03-' + day[1].padStart(2,'0') : '';
  const date = day ? (march >= today ? march : '') : relative ? calendarDay(offset) : '';
  const hour = times && (+times[1] % 12) + (times[3].toLowerCase() === 'pm' ? 12 : 0);
  const time = times ? String(hour).padStart(2, '0') + ':' + (times[2] || '00') : '';
  const title = text
    .replace(/^(?:(?:please )?(?:schedule|add|book) (?:an? )?)?(?:appointment (?:at|with) )?/i, '')
    .replace(day?.[0] || relative?.[0] || '', '')
    .replace(times?.[0] || '', '')
    .replace(/[\s.,!]+$/, '')
    .replace(/(?:\s+(?:at|on|by|for))+$/i, '')
    .trim();
  return { title, date, time };
}
function detect(text, source) {
  const suggestions = [];
  for (const part of text.split(/(?<!\bDr|\bMr|\bMrs|\bMs|\bSt)\.(?=\s|$)|[!?\n]+/i)) {
    const task = part.trim().replace(/^(?:please |(?:we|i) (?:need|have) to |remind me to )/i, '');
    if (
      !task ||
      /\b(?:not|no|never|cancel\w*|don['’]t|stop|already|might|maybe|if|unless|medicine|medication|dose|mg)\b/i.test(
        task,
      )
    )
      continue;
    const when = parseWhen(task);
    let type = 'task';
    if (source === 'document-0' && /^send the school form\b/i.test(task)) type = 'school';
    else if (
      when.date &&
      when.time &&
      /\b(visit|appointment|meeting|checkup|dentist|therapy)\b/i.test(task)
    )
      type = 'appointment';
    else if (
      !/^(call|contact|follow up|send|book|collect|bring|return|email|check|pick up|submit|renew|schedule|request|pack|ask)\b/i.test(
        task,
      ) &&
      !/^remind me to /i.test(part.trim()) &&
      !/\bdue (?:on )?/i.test(task)
    )
      continue;
    const name = type === 'school' ? 'School form' : task[0].toUpperCase() + task.slice(1);
    suggestions.push({ name, type, when, done: false });
  }
  return suggestions;
}
function suggestionPreview(text) {
  return detect(text)
    .map((item) =>
      line(item.type === 'appointment' ? 'Appointment' : 'Follow-up', dueLabel(item) || 'To review'),
    )
    .join('');
}
function collectSuggestions(source, text, revision) {
  // Keep previously accepted calendar entries tied to their original revision.
  for (const item of state.followUps) if (item.source === source) item.replaced = true;
  const citation = revision || (source.startsWith('note-')
    ? 'revision-' + source.slice(5) + '-' + state.notes[+source.slice(5)].length
    : source);
  for (const item of detect(text, source)) state.followUps.push({ ...item, source, citation });
}
function resolveSuggestion(index) {
  const item = state.followUps[index];
  if (item && !item.replaced) item.done = true;
}
const openFollowUps = () =>
  state.followUps
    .filter((item) => !item.done && !item.replaced)
    .sort((a, b) => (a.when.date || 'z').localeCompare(b.when.date || 'z'));
function pendingCount() {
  const n = openFollowUps().length;
  return n ? String(n) : '';
}
function dueLabel(item) {
  const date = item.when.date;
  return date === calendarDay() ? 'Due today' : date ? new Date(date).toLocaleDateString(
    'en-US', {month:'short', day:'numeric', timeZone:'UTC'}) : '';
}
function followUpRow(item) {
  const due = dueLabel(item);
  const name = due && item.type !== 'school' ? item.when.title || item.name : item.name;
  const symbol = { school: 'ClipboardList', appointment: 'CalendarDays', task: 'Bell' }[item.type];
  return row(
    'followup-' + state.followUps.indexOf(item),
    item.done ? 'Check' : symbol,
    short(name.charAt(0).toUpperCase() + name.slice(1), 44),
    item.done ? 'Done' : due,
    item.done ? 'ok' : '',
  );
}
function nextFollowUp() {
  const item = openFollowUps()[0];
  if (!item || item.when.date > calendarDay(1)) return '';
  return item.type === 'school'
    ? row('form-school', 'ClipboardList', 'School form', 'Due today')
    : followUpRow(item);
}
function suggestedRows(source) {
  return openFollowUps()
    .filter((item) => item.source === source)
    .map(followUpRow)
    .join('');
}
function followUpScreen() {
  if (page === 'followups') {
    const done = state.followUps.filter((item) => item.done && !item.replaced);
    return wrap(
      title('Follow-ups') +
        (openFollowUps().map(followUpRow).join('') || stamp('Caught up')) +
        (done.length ? details('Completed', done.map(followUpRow).join('')) : ''),
      action('remind', 'Add follow-up', 'Plus'),
    );
  }
  if (!page.startsWith('followup-')) return;
  const item = state.followUps[+page.split('-')[1]];
  const form = item.type === 'school';
  const primary = form
    ? action('form-school', 'Review form', 'ClipboardList')
    : item.type === 'appointment'
      ? action('plan', 'Review appointment', 'CalendarDays')
      : action('finish', 'Mark done', 'Check');
  return wrap(
    title(item.done ? 'Completed' : 'Follow-up') +
      card(phrase(item.name)) +
      row(item.citation, 'FileText', item.source.startsWith('note') ? 'View note' : 'View document'),
    item.done
      ? action('reopen', 'Reopen', 'RotateCcw')
      : primary + (item.type === 'task' ? link('plan', 'Add to calendar') : link('finish', 'Mark done')),
  );
}
function handleFollowUp(key) {
  if (key === 'remind') {
    startDraft('Remind me to ');
    $('#draft').setSelectionRange(state.draft.length, state.draft.length);
    return true;
  }
  if (!page.startsWith('followup-')) return false;
  const item = state.followUps[+page.split('-')[1]];
  if (key === 'plan')
    calendar.propose({
      ...item.when,
      source: item.citation,
      suggestion: item.type === 'appointment' ? state.followUps.indexOf(item) : undefined,
    });
  else if (key === 'finish' || key === 'reopen') {
    item.done = key === 'finish';
    logChange(item.done ? 'Follow-up completed' : 'Follow-up reopened', item.name);
    render(page);
  } else return false;
  return true;
}
