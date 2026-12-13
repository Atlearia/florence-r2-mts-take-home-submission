// Optional send-only connection. The offline file and hosted demos never contact a provider.
const gmail = (() => {
  const local = location.origin === 'http://127.0.0.1:8765';
  const channel =
    local && typeof BroadcastChannel === 'function' ? new BroadcastChannel('florence-mail') : null;
  if (local && location.pathname === '/gmail/return') {
    channel?.postMessage('return');
    window.close();
    return;
  }
  let current = null,
    view = null,
    connected = false;
  const sentDate = (email) => new Date(email.dateISO).toLocaleString();
  const option = () => (local && state.care.id === 'kit' ? row('gmail-review', 'Mail', 'Use Gmail', 'Live') : '');
  const history = (onlyForms = false) =>
    state.gmailSent
      .map((item, i) =>
        onlyForms && !item.form
          ? ''
          : row('gmail-copy-' + i, 'MailOpen', item.email.subject, 'Gmail'),
      )
      .reverse()
      .join('') + (connected && !onlyForms ? link('gmail-disconnect', 'Disconnect Gmail') : '');
  function payload(item) {
    const { email, form } = item;
    return (
      card(
        line('From', email.from) +
          line('To', email.address) +
          line('Subject', email.subject) +
          '<p class="paperwork">' +
          esc(email.body) +
          '</p>',
      ) + (form ? paperwork.sheet(form) : '')
    );
  }
  function screen() {
    if (page === 'gmail') {
      const { status, form } = current;
      const edit = link('back', 'Back to draft', 'ArrowLeft');
      if (status === 'ready')
        return wrap(
          title('Review Gmail') + line('Profile', current.care.label) +
            payload(current) +
            '<div class="doc-approve">' +
            action('gmail-send', 'Send via Gmail', 'Send', !current.canSend) +
            edit +
            link('gmail-disconnect', 'Disconnect Gmail') +
            '</div>',
          '',
          false,
          'doc-view',
        );
      if (status === 'sending') return wrap(title('Sending…'));
      if (status === 'checking') return wrap(title('Checking Gmail…'), edit);
      if (status === 'pending')
        return wrap(
          title('Waiting for Google'),
          action('gmail-check', 'Check connection', 'RefreshCw') + edit,
        );
      if (status === 'disconnected' || status === 'consent' || status === 'blocked')
        return wrap(
          title('Connect Gmail') +
            (status === 'consent' ? '<p role="alert">Permission missing or expired.</p>' : '') +
            (status === 'blocked' ? '<p role="alert">Allow the Google sign-in window.</p>' : '') +
            card(
              line('Gmail', 'Send only') +
                line('Inbox access', 'None') +
                line('Account', 'This session'),
            ),
          action('gmail-connect', 'Connect Gmail', 'Mail') + edit,
        );
      if (status === 'unknown')
        return wrap(
          title('Send unconfirmed') +
            '<p role="alert">Check Sent in Gmail before sending again.</p>',
          (current.id ? action('gmail-result', 'Check status', 'RefreshCw') : '') +
            edit +
            link('gmail-disconnect', 'Disconnect Gmail'),
        );
      if (status === 'unconfigured')
        return wrap(
          title('Gmail unavailable') + '<p>Google sign-in hasn’t been set up on this device.</p>',
          edit,
        );
      if (status === 'invalid' || status === 'example')
        return wrap(
          title('Check email') +
            (status === 'example'
              ? '<p role="alert">Enter a valid recipient address for Gmail.</p>'
              : '<p role="alert">Check the recipient and message.</p>'),
          action('gmail-edit', form ? 'Edit recipient' : 'Edit email', 'PenLine') + edit,
        );
      return wrap(
        title('Email not sent') + '<p role="alert">Check your connection or sign in again.</p>',
        edit,
      );
    }
    const match = /^gmail-(copy|sent)-(\d+)$/.exec(page);
    if (!match) return;
    const item = state.gmailSent[match[2]];
    if (match[1] === 'sent')
      return wrap(
        paperwork.flight() +
          title('Sent via Gmail') +
          card(
            line('From', item.email.from) +
              line('To', item.email.address) +
              line('Sent', sentDate(item.email)),
          ) +
          row('gmail-copy-' + match[2], 'MailOpen', 'View sent email'),
        action('today', 'Today', 'House') + link('gmail-disconnect', 'Disconnect Gmail'),
      );
    return wrap(
      title('Sent email') + line('Gmail', sentDate(item.email)) + payload(item),
      '<p class="doc-status" role="status"></p>' +
        action('gmail-eml', 'Outlook copy (.eml)', 'ArrowDown') +
        (item.form ? link('gmail-download', 'Download Word', 'ArrowDown') : ''),
    );
  }
  async function post(action, data = {}) {
    const result = await fetch('/gmail/' + action, {
      method: 'POST',
      headers: { 'X-Florence': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ view, ...data }),
      cache: 'no-store',
      keepalive: action === 'disconnect',
      signal: AbortSignal.timeout(30000),
    });
    return result.json();
  }
  function clearCopies() {
    state.gmailSent = [];
    state.activity = state.activity.filter((entry) => entry.action !== 'Email sent · Gmail');
    connected = false;
  }
  function reset() {
    if (view) post('disconnect').catch(() => {});
    view = current = null;
    clearCopies();
  }
  if (local) {
    // Back/forward cache must never restore a reviewed Gmail draft or account.
    window.addEventListener('pagehide', () => handle('lock'));
    if (channel)
      channel.onmessage = () => {
        if (page === 'gmail' && current?.status === 'pending') prepare(current);
      };
  }
  function change(job, status) {
    if (current === job) {
      job.status = status;
      render('gmail');
    }
  }
  async function connect(job) {
    const popup = window.open('about:blank', '_blank');
    if (!popup) return change(job, 'blocked');
    popup.opener = null;
    job.authorizing = true;
    change(job, 'checking');
    try {
      const result = await post('connect');
      if (current !== job || !result.url) {
        popup.close();
        return change(job, result.status);
      }
      popup.location.replace(result.url);
      change(job, 'pending');
    } catch {
      popup.close();
      change(job, 'failed');
    }
  }
  function valid(job) {
    if (job.care !== state?.care || job.care.id !== 'kit' || !circleAccess.approved(job.care.id)) return false;
    return job.form
      ? paperwork.reviewed() === job.form
      : state.mail.preview === job.origin && state.mail.draft === job.origin;
  }
  async function prepare(job) {
    if (/\.example$/i.test(job.email.address)) return change(job, 'example');
    change(job, 'checking');
    try {
      const result = await post('status');
      if (current !== job) return;
      if (result.status !== 'connected') {
        if (result.status !== 'pending') clearCopies();
        return change(job, result.status);
      }
      job.authorizing = false;
      if (state.gmailSent.some((item) => item.email.from !== result.from)) clearCopies();
      connected = true;
      if (!valid(job)) return change(job, 'invalid');
      const data = { address: job.email.address, subject: job.email.subject, body: job.email.body };
      if (job.form) {
        const doc = paperwork.attachment(job.form);
        data.document = { ...doc, base64: documentBase64(doc) };
      }
      const prepared = await post('prepare', data);
      if (current !== job) {
        if (prepared.id) post('cancel', { id: prepared.id }).catch(() => {});
        return;
      }
      if (prepared.status !== 'ready')
        return change(job, prepared.status === 'sending' ? 'unknown' : prepared.status);
      job.email = Object.freeze({
        address: data.address,
        subject: data.subject,
        body: data.body,
        from: prepared.from,
      });
      job.id = prepared.id;
      change(job, 'ready');
      // A second tap on Use Gmail can land in the same place on the next screen.
      // Leave focus on the review heading and absorb the rest of that gesture.
      const send = $('[data-do="gmail-send"]');
      setTimeout(() => {
        if (current !== job || job.status !== 'ready' || !send.isConnected) return;
        job.canSend = true;
        send.disabled = false;
      }, 650);
    } catch {
      change(job, 'failed');
    }
  }
  function begin() {
    if (state.care.id !== 'kit' || !circleAccess.approved('kit')) return;
    const form = page === 'document-review' ? paperwork.reviewed() : null;
    const origin = form ? form.email : page === 'mail-preview' && state.mail.preview;
    if (!origin) return;
    view ||= crypto.randomUUID();
    current = { form, origin, email: origin, care:state.care, status: 'checking' };
    go('gmail');
    prepare(current);
  }
  async function submit(job, action) {
    if (!valid(job)) return change(job, 'invalid');
    change(job, 'sending');
    try {
      const result = await post(action, { id: job.id });
      if (current !== job) return;
      if (result.status !== 'sent') {
        if (result.status === 'consent') clearCopies();
        const known = ['consent', 'failed', 'invalid'];
        return change(job, known.includes(result.status) ? result.status : 'unknown');
      }
      const email = Object.freeze({ ...job.email, doctor:!!job.origin.doctor, dateISO: result.date });
      const i = state.gmailSent.push({ email, form: job.form }) - 1;
      current = null;
      clearReview();
      state.mail.preview = state.mail.draft = null;
      logChange('Email sent · Gmail', email.subject);
      go('gmail-sent-' + i, true);
    } catch {
      change(job, 'unknown');
    }
  }
  function route(key) {
    if (!local) return false;
    if (key === 'gmail-review') {
      begin();
      return true;
    }
    if (key === 'gmail-disconnect') {
      const editing = page === 'gmail';
      reset();
      if (editing) {
        const prev = trail.pop();
        render(prev.page, prev);
      } else navTo('today');
      return true;
    }
    if (key === 'gmail-eml' || key === 'gmail-download') {
      const item = state.gmailSent[page.split('-')[2]];
      const form = item.form && paperwork.attachment(item.form);
      const ok = key === 'gmail-eml' ? downloadEmail(item.email, form) : downloadDocument(form);
      $('.doc-status').textContent = ok ? 'Download started' : 'Couldn’t download this copy.';
      return true;
    }
    if (page !== 'gmail') return false;
    const job = current;
    if (job.status === 'sending') return true;
    if (key === 'back') {
      if (job.authorizing) reset();
      if (job.id && job.status === 'ready') post('cancel', { id: job.id }).catch(() => {});
      current = null;
      return false;
    }
    if (key === 'gmail-edit') {
      handle('back');
      handle(job.form ? 'doc-edit-address' : 'back');
    } else if (key === 'gmail-connect') connect(job);
    else if (key === 'gmail-check') prepare(job);
    else if (key === 'gmail-send' && job.status === 'ready' && job.canSend) submit(job, 'send');
    else if (key === 'gmail-result' && job.status === 'unknown' && job.id) submit(job, 'check');
    return true;
  }
  return { screen, option, history, handle: route, reset };
})();
