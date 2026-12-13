// Use the device's local calendar in a personal workspace. The offline
// walkthrough and demo records have a fixed fictional clock.
function calendarNow() {
  if (!window.careWorkspace?.personalCalendar?.()) return '2026-03-10T09:41';
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
}
function calendarDay(offset = 0) {
  const date = new Date(calendarNow().slice(0,10));
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0,10);
}
const calendar = (() => {
  const reminders = { 0: 'Off', 15: '15 minutes before', 60: '1 hour before', 1440: '1 day before' };
  const setup = () => ({
    events: [{ title: 'Elm Centre', date: '2026-03-11', time: '10:00', reminder: 1440 }],
    copies: [],
    draft: null,
    review: null,
    message: '',
  });
  const at = (e) => Date.parse(e.date + 'T' + e.time + 'Z');
  const day = (date) =>
    new Date(date).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
      year: date.slice(0,4) === calendarDay().slice(0,4) ? undefined : 'numeric',
    });
  const clock = (time) => {
    const [hour, minutes] = time.split(':');
    return (+hour % 12 || 12) + ':' + minutes + (+hour < 12 ? ' am' : ' pm');
  };
  const due = (e) => {
    const now = Date.parse(calendarNow() + 'Z');
    return e.reminder && at(e) - e.reminder * 60000 <= now && now < at(e);
  };
  const fields = ({ title, date, time }) => ({ title, date, time });
  function items() {
    const [hour, minute, period] = latest().time.split(/[: ]/);
    const time = String((+hour % 12) + (period === 'pm' ? 12 : 0)).padStart(2, '0') + ':' + minute;
    const appointments = state.calendar.events.map((e, i) => ({
      ...fields(e),
      key: 'calendar-event-' + i,
    }));
    if (state.care.blankRide) return appointments.sort((a,b) => at(a) - at(b));
    return [...appointments, { title: 'Pickup', date: calendarDay(), time, key: 'trip' }].sort(
      (a, b) => at(a) - at(b),
    );
  }
  function next() {
    const event = state.calendar.events.filter(due).sort((a, b) => at(a) - at(b))[0];
    if (!event) return '';
    const when = event.date === calendarDay() ? clock(event.time) : 'Tomorrow';
    return row('calendar-event-' + state.calendar.events.indexOf(event), 'Bell', event.title, when);
  }
  function agenda() {
    let prev;
    const rows = items().map((event) => {
      const heading = prev === event.date ? '' : `<h2>${day(event.date)}</h2>`;
      prev = event.date;
      const symbol = event.key === 'trip' ? 'BusFront' : 'CalendarDays';
      return heading + row(event.key, symbol, event.title, clock(event.time));
    });
    const editable = window.careWorkspace?.editable() ?? true;
    const reminders = window.careWorkspace && editable
      ? row('followups', 'Bell', 'Reminders', pendingCount())
      : '';
    return wrap(
      title('Calendar') + reminders + (rows.join('') || '<p class="empty-list">No appointments yet.</p>'),
      editable ? action('calendar-new', 'Add appointment', 'Plus') : '',
    );
  }
  function summary(event, before) {
    const field = (key, label, format = String) => {
      const value = format(event[key]);
      if (!before || before[key] === event[key])
        return key === 'title' ? phrase(value) : line(label, value);
      return `<div class="change">
        <div><span>Before · ${label}</span><del>${esc(format(before[key]))}</del></div>
        ${key === 'time' || key === 'date' ? icon('ArrowRight', 20) : ''}
        <div><span>After · ${label}</span><ins>${esc(value)}</ins></div>
      </div>`;
    };
    return (
      (event.recipient ? line('Care recipient', event.recipient) : '') +
      field('title', 'Name') +
      field('date', 'Date', day) +
      field('time', 'Time', clock) +
      (event.reminder == null ? '' : field('reminder', 'Reminder', (n) => reminders[n]))
    );
  }
  const sameCopy = (a, b) => a && a.date === b.date && a.time === b.time && a.title === b.title;
  function appointment(id) {
    const event = state.calendar.events[id];
    const copy = state.calendar.copies[id];
    const label = sameCopy(copy, event) ? 'Added' : copy ? 'Update' : 'Add';
    const source = event.source ? row(esc(event.source), 'FileText', 'View source') : '';
    const previous = event.previous ? details('Before', summary(event.previous)) : '';
    return wrap(
      title(state.calendar.message || 'Appointment') +
        card(summary(event) + previous) +
        source +
        row(
          'calendar-copy-' + id,
          'CalendarCheck',
          'Calendar copy',
          label,
          label === 'Added' ? 'ok' : '',
        ),
      action('calendar-edit-' + id, 'Edit appointment', 'PenLine') + link('calendar', 'Calendar'),
    );
  }
  function propose({ title = '', date = '', time = '', source = '', suggestion }, id) {
    const before = state.calendar.events[id];
    state.calendar.draft = {
      title,
      date,
      time,
      source,
      suggestion,
      recipient: window.careWorkspace ? state.care.label : '',
      reminder: before?.reminder ?? 0,
      id,
      before,
    };
    state.calendar.review = null;
    go('calendar-form');
  }
  function form() {
    const d = state.calendar.draft;
    const people = window.careWorkspace?.appointmentPeople() || [];
    const recipient = people.length
      ? '<label>Care recipient<select id="event-recipient"' +
        (d.before || d.source || people.length === 1 ? ' disabled' : '') + '>' +
        people.map(person => '<option value="' + esc(person.id) + '"' +
          (person.id === state.care.id ? ' selected' : '') + '>' + esc(person.name) + '</option>').join('') +
        '</select></label>'
      : '';
    const options = Object.entries(reminders)
      .map(([n, text]) => `<option value="${n}" ${+n === d.reminder ? 'selected' : ''}>${text}</option>`)
      .join('');
    return wrap(
      title(d.before ? 'Edit appointment' : 'New appointment') +
        `<div class="fields">
        ${recipient}<label>Appointment<input id="event-title" autocomplete="off" required maxlength="100" value="${esc(d.title)}"></label>
        <label>Date<input id="event-date" type="date" min="${calendarDay()}" max="9999-12-31" required value="${esc(d.date)}"></label>
        <label>Time<input id="event-time" type="time" required value="${esc(d.time)}"></label>
        <label>Reminder<select id="event-reminder">${options}</select></label>
      </div>`,
      '<p role="status" id="connection-message"></p>' + action('calendar-review', 'Review'),
    );
  }
  async function review() {
    const d = state.calendar.draft;
    const name = $('#event-title'),
      date = $('#event-date'),
      time = $('#event-time');
    name.setCustomValidity(name.value.trim() ? '' : 'Enter an appointment.');
    time.setCustomValidity(
      date.value && time.value && date.value + 'T' + time.value <= calendarNow() ? 'Choose a later time.' : '',
    );
    if (![name, date, time].every((field) => field.reportValidity())) return;
    Object.assign(d, {
      title: name.value.trim(),
      date: date.value,
      time: time.value,
      reminder: +$('#event-reminder').value,
    });
    const api = window.careWorkspace?.workspaceApi();
    if (api) {
      const payload = { ...fields(d), reminder: d.reminder };
      const button = $('[data-do=calendar-review]');
      if (button.disabled) return;
      button.disabled = true;
      const view = generation;
      try {
        const result = await api('/api/appointment-review', { ...payload, replaces: d.before?.revision });
        if (view !== generation || !button.isConnected) return;
        if (result.child !== state.care.id || !result.draft_id ||
            !Object.keys(payload).every(k => result.payload[k] === payload[k])) throw Error();
        if (name.value.trim() !== d.title || date.value !== d.date || time.value !== d.time ||
            +$('#event-reminder').value !== d.reminder) return;
        d.operation = result.draft_id;
      } catch {
        if (button.isConnected) $('#connection-message').textContent = 'Couldn’t review the appointment. Check the fields and retry.';
        return;
      } finally {
        button.disabled = false;
      }
    }
    state.calendar.review = { ...d };
    go('calendar-check');
  }
  function check() {
    const d = state.calendar.review;
    return wrap(
      title('Review appointment') + card(summary(d, d.before)),
      '<p role="status" id="connection-message"></p>' +
      action('calendar-confirm', recordConfirmation(), 'Check') + link('back', 'Edit'),
    );
  }
  async function save() {
    const data = state.calendar;
    const d = data.review;
    if (!d || page !== 'calendar-check' || d.before !== data.events[d.id]) return;
    const api = window.careWorkspace?.workspaceApi();
    if (api) {
      const button = $('[data-do=calendar-confirm]');
      if (button.disabled || !d.operation) return;
      button.disabled = true;
      button.textContent = 'Saving…';
      try {
        const result = await api('/api/appointment-save', { draft_id: d.operation });
        if (!button.isConnected || data.review !== d) return;
        if (result.saved_id !== d.operation || result.status !== 'saved') throw Error();
      } catch (err) {
        if (!button.isConnected) return;
        $('#connection-message').textContent = err.status === 409
          ? 'Review expired. Open the latest appointment before editing.'
          : 'Save unconfirmed. Check the same save again.';
        button.textContent = 'Check save';
        button.disabled = err.status === 409;
        return;
      }
    }
    const id = d.id ?? data.events.length;
    data.events[id] = { ...fields(d), recipient: d.recipient, revision: d.operation, reminder: d.reminder, source: d.source, previous: d.before };
    data.review = data.draft = null;
    if (d.suggestion != null && !d.before) resolveSuggestion(d.suggestion);
    data.message = d.before ? 'Appointment updated' : 'Appointment added';
    logChange(data.message, d.title);
    go('calendar-event-' + id, true);
    return true;
  }
  function copyPreview(id) {
    const { review, copies } = state.calendar;
    const already = sameCopy(copies[id], review);
    const verb = copies[id] ? 'Update' : 'Add';
    return wrap(
      title(already ? 'Calendar copy' : verb + ' appointment') +
        card(line('To', 'Local calendar') + summary(fields(review), copies[id])) +
        (already ? stamp('Saved locally') : ''),
      already
        ? action('back', 'Back', 'ArrowLeft')
        : action('calendar-approve-' + id, verb + ' local copy', 'CalendarCheck') +
            link('back', 'Cancel'),
    );
  }
  function screen() {
    const [, kind, id] = page.split('-');
    if (kind === 'form') return form();
    if (kind === 'check') return check();
    if (kind === 'event') return appointment(id);
    if (kind === 'copy') return copyPreview(id);
    return agenda();
  }
  function handle(key) {
    const data = state.calendar;
    data.message = '';
    const [, kind, id] = key.split('-');
    if (key === 'calendar') return go('calendar', page.startsWith('calendar-event-'));
    if (key === 'calendar-new') return propose({ date: calendarDay() });
    if (key === 'calendar-review' && page === 'calendar-form') return review();
    if (key === 'calendar-confirm') return save();
    const event = data.events[id];
    if (!event) return;
    if (kind === 'event') return go(key);
    if (kind === 'edit') return propose(event, +id);
    if (kind === 'copy') {
      data.review = event;
      return go(key);
    }
    if (
      kind === 'approve' &&
      page === 'calendar-copy-' + id &&
      data.review === event &&
      !sameCopy(data.copies[id], event)
    ) {
      data.copies[id] = fields(event);
      logChange('Calendar copy saved', event.title);
      render(page);
    }
  }
  return {
    setup,
    screen,
    handle,
    propose,
    items,
    next,
    status() {
      const appointment = items().find((e) => e.key !== 'trip');
      return appointment ? day(appointment.date) : '';
    },
  };
})();
