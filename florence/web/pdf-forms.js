// The database owns PDF bytes. Only the visible form has an editable working copy.
import { cleanTurn } from './voice-ui.js';
import { formCommand } from './form-commands.js';
import { inkChange, inkExcerpt, alignInk } from './pdf-ink.js';

const bytes = (data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
const equalFields = (a, b) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => a[key] === b[key]);

function comparison(label, before, after) {
  const a = Array.from(before),
    b = Array.from(after);
  let left = 0,
    end = 0;
  while (left < a.length && a[left] === b[left]) left++;
  while (end < Math.min(a.length, b.length) - left && a.at(-1 - end) === b.at(-1 - end)) end++;
  function line(chars, side, tag) {
    const stop = chars.length - end;
    return (
      '<div class="pdf-pair"><b>' +
      side +
      '</b><p>' +
      esc(chars.slice(0, left).join('')) +
      '<' +
      tag +
      '>' +
      esc(chars.slice(left, stop).join('')) +
      '</' +
      tag +
      '>' +
      esc(chars.slice(stop).join('')) +
      '</p></div>'
    );
  }
  return (
    '<article class="pdf-compare"><h2>' +
    esc(label) +
    '</h2>' +
    line(a, 'Before', 'del') +
    line(b, 'After', 'ins') +
    '</article>'
  );
}

export function createPdfForms({ api, member, library, onExit, people, openPerson }) {
  const listTitle = library ? 'All Documents' : 'Documents';
  let choosingEdit = false;
  let forms = [],
    source,
    fields,
    selected = null,
    preview,
    review,
    painting,
    timer,
    pending,
    audio;
  let closed = false,
    busy = false,
    uncertain = false,
    query = '',
    error = '',
    sound = true,
    stale = false;
  let pageNo = 1,
    returnPoint,
    changeIndex = 0,
    ink = null;
  const isHospital = () => source?.template === 'hospital';
  const locked = (key) => source.lockedFields?.includes(key);
  const invalid = () => !isHospital() && Object.values(fields).some((v) => !v.trim());
  const pageParam = () => (isHospital() ? { page: pageNo } : {});
  const fieldPage = (key) => source.fieldPages?.[Object.keys(fields).indexOf(key)] || 1;
  const editChange = (key) =>
    inkChange(key, source.fields[key], fields[key], Object.keys(fields).indexOf(key));
  const active = () => !closed && page.startsWith('pdf-');
  const call = (action, args = {}, signal) =>
    api('/api/form-' + action, { library, ...args }, signal);
  const current = () => ({ id: source.id, revision: source.revision });
  const past = () => source.revision !== source.latest;
  const changed = () => Object.keys(fields).filter((k) => fields[k] !== source.fields[k]);
  const status = (message, bad = false) => {
    const node = $('#pdf-status');
    if (node) {
      node.textContent = message;
      node.classList.toggle('pdf-error', bad);
    }
  };
  function cancelPending() {
    clearTimeout(timer);
    pending?.abort();
    pending = null;
    busy = false;
  }
  function dispose() {
    closed = true;
    cancelPending();
    stopSound();
    source = fields = preview = review = ink = null;
    forms = [];
  }
  function stopSound() {
    if (audio) void audio.close().catch(() => {});
    audio = null;
  }
  function chime() {
    if (!audio || audio.state !== 'running' || document.hidden) return;
    // No words, recordings or network. This only runs after the commit receipt.
    for (const [delay, hz] of [
      [0, 659.25],
      [0.085, 987.77],
    ]) {
      const tone = audio.createOscillator(),
        gain = audio.createGain(),
        start = audio.currentTime + delay;
      tone.frequency.value = hz;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.075, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.78);
      tone.connect(gain).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.82);
    }
  }
  function fail(e) {
    if (closed || e.name === 'AbortError') return;
    if (e.status === 409) stale = true;
    error = stale
      ? 'The form or session changed. Reopen the latest revision to review it.'
      : e.status === 422
        ? isHospital()
          ? 'Check that your text fits the highlighted field.'
          : 'Check that each field fits the page. Use YYYY-MM-DD for Admission.'
        : 'Could not load the PDF. Try again.';
    status(error, true);
    if (stale && $('#pdf-latest')) $('#pdf-latest').hidden = false;
  }
  function setBusy(value) {
    busy = value;
    for (const el of $$(
      '.pdf-body input, .pdf-body textarea, .pdf-body button, .pdf-body select, .pdf-actions button',
    ))
      el.disabled = value || el.dataset.fixed === 'true';
    updateActions();
  }
  function updateActions() {
    const btn = $('[data-do="pdf-review"]');
    if (btn)
      btn.disabled =
        busy || stale || !preview || !!$('.pdf-paper.pdf-wait') || !changed().length || invalid();
    const download = $('[data-do="pdf-download"]');
    if (download) download.disabled = busy || !!changed().length;
    const save = $('[data-do="pdf-save"]');
    if (save)
      save.disabled =
        busy || stale || !!$('.pdf-paper.pdf-wait') || changeIndex !== changed().length - 1;
    for (const el of $$('.pdf-nav button')) el.disabled = busy || el.dataset.fixed === 'true';
    const versions = $('#pdf-history');
    if (versions) versions.disabled = busy || !!changed().length;
    const undo = $('[data-do="pdf-reset"]');
    if (undo) undo.hidden = selected === null || fields[selected] === source.fields[selected];
  }
  function browse(search = '', signal) {
    if (closed || signal?.aborted || uncertain || (source && changed().length)) return;
    choosingEdit = false;
    query = search.trim().slice(0, 80);
    returnPoint = null;
    return list(signal);
  }
  async function list(signal) {
    cancelPending();
    source = fields = review = preview = ink = null;
    selected = null;
    error = '';
    stale = uncertain = false;
    forms = [];
    go('pdf-list', true);
    const owner = (pending = new AbortController());
    const combined = signal ? AbortSignal.any([owner.signal, signal]) : owner.signal;
    const start = generation;
    try {
      const data = await call('list', {}, combined);
      if (combined.aborted || closed || page !== 'pdf-list' || start !== generation) return;
      forms = data.forms;
      filter();
      if (returnPoint) {
        const button = document.querySelector('[data-do="pdf-open-' + returnPoint.id + '"]');
        const group = button?.closest('details');
        if (group) group.open = true;
        scrollContainer().scrollTop = returnPoint.y;
        button?.focus({ preventScroll: true });
        returnPoint = null;
      }
      status(forms.length ? '' : 'No documents assigned.');
      return true;
    } catch (e) {
      if (!closed && !owner.signal.aborted && start === generation) {
        if (combined.aborted) status('Loading stopped.');
        else fail(e);
        const retry = $('[data-do="pdf-list"]');
        if (retry) retry.hidden = false;
      }
    }
  }
  function filter() {
    const host = $('#pdf-results');
    if (!host) return;
    const terms = query.toLowerCase().trim().split(/\s+/);
    const matches = forms.filter(f => {
      const text = [f.id, f.originalId, f.name, f.title, f.focus, f.template, f.hospital]
        .join(' ').toLowerCase();
      return terms.every(term => text.includes(term));
    });
    const documentRow = f => row('pdf-open-' + f.id, 'FileText', f.title, '', 'pdf-row');
    const byTitle = (a, b) => a.title.localeCompare(b.title);
    let content = '';
    if (library) {
      // Only the authorized assignment links a file to a profile. Several people
      // can have the same name, and some library subjects have no profile.
      const folders = people.map((p, i) =>
        matches.some(f => f.child === p.id)
          ? row('pdf-person-' + i, 'FolderClosed', p.label)
          : '').join('');
      if (folders) content += '<nav class="destinations" aria-label="Care recipients">' + folders + '</nav>';
      const templates = matches.filter(f => f.hospital).sort(byTitle);
      const others = matches.filter(f => !f.hospital && !f.child)
        .sort((a, b) => a.name.localeCompare(b.name));
      function group(name, items, render) {
        if (!items.length) return '';
        const rows = items.map(render).join('');
        return query.trim() ? rows : details(name, rows);
      }
      content += group('Templates', templates, documentRow);
      content += group('Other documents', others, f =>
        '<h2>' + esc(f.name) + '</h2>' + documentRow(f));
    } else content = matches.sort(byTitle).map(documentRow).join('');
    host.innerHTML = content || (forms.length ? '<p class="empty-list">No matching documents.</p>' : '');
  }
  function adopt(data) {
    source = data;
    pageNo = data.page || 1;
    choosingEdit = false;
    fields = { ...source.fields };
    selected = null;
    preview = review = null;
    stale = uncertain = false;
    error = '';
  }
  async function open(id, revision, signal, edit = page === 'pdf-edit' || page === 'pdf-saved') {
    cancelPending();
    const owner = (pending = new AbortController());
    const combined = signal ? AbortSignal.any([owner.signal, signal]) : owner.signal;
    const start = generation;
    setBusy(true);
    status('Opening PDF…');
    try {
      const data = await call('open', { id, revision }, combined);
      if (combined.aborted || start !== generation || closed || data.id !== id ||
          (revision != null && data.revision !== revision)) return false;
      ink = null;
      adopt(data);
      // The field model is ready. A new utterance can edit it while the
      // preview bitmap decodes. show still waits for the image before replying.
      setBusy(false);
      return await show(edit ? 'pdf-edit' : 'pdf-view', signal);
    } catch (e) {
      fail(e);
      return false;
    } finally {
      if (pending === owner && !closed) setBusy(false);
    }
  }
  function zoomSheet(zoom) {
    const panel = $('.pdf-page');
    panel.classList.toggle('pdf-zoom', zoom);
    const button = $('[data-do="pdf-zoom"]');
    button.setAttribute('aria-label', zoom ? 'Fit page' : 'Zoom PDF');
    button.title = zoom ? 'Fit page' : 'Zoom PDF';
    button.innerHTML = icon(zoom ? 'Minimize2' : 'Maximize2', 20);
    const area = $('.pdf-hit[aria-pressed="true"]');
    // Keep the label and beginning of the selected text in view while typing.
    if (zoom && area) {
      panel.scrollLeft = area.offsetLeft - 18;
      panel.scrollTop = area.offsetTop - Math.max(32, (panel.clientHeight - area.offsetHeight) / 2);
    } else panel.scrollTo(0, 0);
  }
  function selectField(key, focus = true) {
    const sheet = $('.pdf-paper');
    const animate = !focus && ledgerControl.listening() && !document.documentElement.classList.contains('still') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const before = animate && sheet.getBoundingClientRect();
    if (!Object.hasOwn(fields, key) || locked(key)) return;
    selected = key;
    $('#pdf-field').value = key;
    const box = $('#pdf-text');
    box.value = fields[key];
    box.setAttribute('aria-label', key);
    $('#pdf-input').hidden = false;
    const activeIndex = Object.keys(fields).indexOf(key);
    $$('.pdf-hit').forEach((el) =>
      el.setAttribute('aria-pressed', String(el.dataset.do === 'pdf-field-' + activeIndex)),
    );
    zoomSheet(true);
    if (before) {
      const after = sheet.getBoundingClientRect();
      const offset = 'translate(' + (before.left - after.left) + 'px,' + (before.top - after.top) + 'px)';
      sheet.animate([
        { transformOrigin:'0 0', transform: offset + ' scale(' + before.width / after.width + ')' },
        { transformOrigin:'0 0', transform: 'none' },
      ], { duration: 510, easing: 'cubic-bezier(.18,.8,.2,1)' });
    }
    if (focus) {
      box.focus({ preventScroll: true });
      box.scrollIntoView({ block: 'nearest' });
    }
    updateActions();
  }
  function areas(data) {
    const host = $('#pdf-hits');
    if (!host) return;
    const keys = Object.keys(fields);
    host.replaceChildren();
    data.boxes.forEach((rect, i) => {
      if (!rect || locked(keys[i])) return;
      const [x, y, w, h] = rect;
      const key = keys[i],
        el = document.createElement('button');
      el.type = 'button';
      el.dataset.do = 'pdf-field-' + i;
      el.className = 'pdf-hit';
      el.classList.toggle('pdf-edited', fields[key] !== source.fields[key]);
      el.title = key;
      el.setAttribute('aria-label', 'Edit ' + key);
      el.setAttribute('aria-pressed', String(key === selected));
      for (const [prop, value] of Object.entries({ left: x, top: y, width: w, height: h }))
        el.style[prop] = value * 100 + '%';
      host.append(el);
    });
  }
  async function paint(data) {
    const canvas = $('#pdf-sheet');
    if (!canvas) return;
    const decode = (item) =>
      createImageBitmap(new Blob([bytes(item.image)], { type: 'image/png' }));
    const original =
      data === review &&
      (review.page || 1) === (source.page || 1) &&
      !document.documentElement.classList.contains('still') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const [image, prior] = await Promise.all([decode(data), original ? decode(source) : null]);
    if (
      !closed &&
      canvas.isConnected &&
      data === (review || preview || source) &&
      (data !== source || !changed().length)
    ) {
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.closest('.pdf-paper').style.aspectRatio = image.width + '/' + image.height;
      canvas.getContext('2d').drawImage(image, 0, 0);
      const initial = !$('#pdf-hits')?.childElementCount;
      areas(data);
      canvas.closest('.pdf-paper').classList.remove('pdf-wait');
      const stage = canvas.closest('.ink-stage');
      if (stage && prior) {
        const layer = document.createElement('canvas');
        layer.className = 'ink-original';
        layer.width = prior.width;
        layer.height = prior.height;
        layer.setAttribute('aria-hidden', 'true');
        layer.getContext('2d').drawImage(prior, 0, 0);
        canvas.after(layer);
      }
      if (stage && ink) alignInk(stage, data, ink);
      if (initial && selected !== null && $('#pdf-hits')) zoomSheet(true);
      updateActions();
    }
    image.close();
    prior?.close();
  }
  function update(value) {
    cancelPending();
    // A page without the previously edited field has no current selection.
    if (selected !== null) fields[selected] = value;
    const changes = changed();
    preview = null;
    error = '';
    updateActions();
    const count = $('#pdf-draft');
    count.textContent = changes.length
      ? 'Draft · ' + changes.length + ' edited'
      : 'Rev ' + source.revision;
    const report = $('#pdf-diff');
    report.innerHTML = changes
      .map((key) => comparison(key, source.fields[key], fields[key]))
      .join('');
    if (!changes.length) {
      status('');
      void paint(source).catch(fail);
      return;
    }
    $('.pdf-paper').classList.add('pdf-wait');
    const owner = (pending = new AbortController());
    status('Updating PDF…');
    timer = setTimeout(async () => {
      try {
        const result = await call(
          'preview',
          { ...current(), ...pageParam(), fields },
          owner.signal,
        );
        if (closed || owner.signal.aborted || page !== 'pdf-edit') return;
        preview = result;
        await paint(result);
        if (!owner.signal.aborted && !closed) status('Unsaved changes');
      } catch (e) {
        if (!owner.signal.aborted) fail(e);
      }
    }, 155);
  }
  async function prepare(signal, fromCommand = false) {
    if (busy || past() || stale || !changed().length || invalid())
      return 'Complete the fields and make a change first.';
    if (!fromCommand && (!preview || $('.pdf-paper.pdf-wait')))
      return 'Check the PDF preview before review.';
    cancelPending();
    const owner = (pending = new AbortController());
    const combined = signal ? AbortSignal.any([owner.signal, signal]) : owner.signal;
    setBusy(true);
    status('Checking the edited PDF…');
    try {
      const first = changed()[0];
      const result = await call(
        'review',
        { ...current(), fields, ...(isHospital() ? { page: fieldPage(first) } : {}) },
        combined,
      );
      if (closed || combined.aborted || page !== 'pdf-edit') return;
      if (
        result.id !== source.id ||
        result.revision !== source.revision + 1 ||
        !equalFields(result.fields, fields)
      )
        throw Error();
      review = result;
      changeIndex = 0;
      ink = editChange(first);
      if (!await show('pdf-review', signal)) return 'Check the PDF on screen.';
      return fromCommand ? {cue: 'approveChange'} : 'Review the change on screen.';
    } catch (e) {
      fail(e);
      return 'Check the form on screen.';
    } finally {
      if (pending === owner && !closed) {
        setBusy(false);
        if (fromCommand && page === 'pdf-edit' && !review && !stale) update(fields[selected]);
      }
    }
  }
  function interrupt() {
    if (!active()) return false;
    if (page === 'pdf-review' && !busy && !uncertain) {
      const { draft_id } = review;
      review = null;
      ink = null;
      void call('discard', { draft_id }).catch(() => {});
      go('pdf-edit', true);
      update(fields[selected]);
    }
    return true;
  }
  async function save() {
    if (
      !review ||
      busy ||
      stale ||
      $('.pdf-paper.pdf-wait') ||
      changeIndex !== changed().length - 1
    )
      return;
    if (sound && !audio && window.AudioContext) {
      try {
        audio = new AudioContext();
        void audio.resume().catch(() => {});
      } catch {}
    }
    setBusy(true);
    $('[data-do="pdf-save"]').textContent = uncertain ? 'Checking…' : 'Saving…';
    status(uncertain ? 'Checking save…' : 'Saving…');
    try {
      const result = await call('save', {
        draft_id: review.draft_id,
        ...(isHospital() ? { page: review.page } : {}),
      });
      if (closed || !review) return;
      if (
        result.saved_id !== review.draft_id ||
        result.id !== review.id ||
        result.revision !== review.revision ||
        !equalFields(result.fields, review.fields)
      )
        throw Error();
      adopt(result);
      go('pdf-saved', true);
      $('#announce').textContent = 'Approved and saved.';
      if (sound) chime();
      return true;
    } catch (e) {
      if (closed) return;
      if (e.status === 409) {
        uncertain = false;
        fail(e);
      } else {
        uncertain = true;
        status('Save unconfirmed. Check the same operation before leaving.', true);
        $('[data-do="pdf-save"]').textContent = 'Check save';
      }
    } finally {
      if (!closed) setBusy(false);
    }
  }
  async function download(signal) {
    if (closed || signal?.aborted || document.hidden) return;
    if (!source || !['pdf-view','pdf-edit','pdf-saved'].includes(page))
      return 'Open the document first.';
    if (busy || uncertain || changed().length) return 'Review the changes first.';
    const version = current(), start = generation;
    setBusy(true);
    try {
      const { pdf } = await call('pdf', version, signal);
      if (closed || signal?.aborted || document.hidden || !active() || start !== generation ||
          source?.id !== version.id || source.revision !== version.revision) return;
      const a = document.createElement('a');
      const uri = URL.createObjectURL(new Blob([bytes(pdf)], { type: 'application/pdf' }));
      a.download = version.id + '-r' + version.revision + '.pdf';
      a.href = uri;
      a.click();
      setTimeout(() => URL.revokeObjectURL(uri), 2000);
      status('Downloaded copies stay on this device.');
      return 'Check your downloads.';
    } catch (e) {
      fail(e);
      return 'Unable to download that document.';
    } finally {
      if (!closed) setBusy(false);
    }
  }
  async function turnPage(number, key = null, signal) {
    if (busy || !Number.isInteger(number) || number < 1 || number > (source.pages || 1)) return false;
    cancelPending();
    const owner = (pending = new AbortController());
    const combined = signal ? AbortSignal.any([owner.signal, signal]) : owner.signal;
    const start = generation;
    setBusy(true);
    status('Opening page…');
    try {
      const data = await call('open', { ...current(), page: number }, combined);
      if (
        closed ||
        combined.aborted ||
        start !== generation ||
        data.id !== source.id ||
        data.revision !== source.revision ||
        data.page !== number ||
        !equalFields(data.fields, source.fields)
      )
        return false;
      const next = changed().length
        ? await call('preview', { ...current(), page: number, fields }, combined)
        : null;
      if (closed || combined.aborted || start !== generation) return false;
      pageNo = number;
      source = data;
      preview = next;
      selected = key;
      error = '';
      return await show(page === 'pdf-edit' || page === 'pdf-saved' ? 'pdf-edit' : 'pdf-view', signal);
    } catch (e) {
      fail(e);
      return false;
    } finally {
      if (pending === owner && !closed) setBusy(false);
    }
  }
  async function nextChange(step, signal) {
    const target = changeIndex + step;
    const key = changed()[target];
    if (!review || !key || busy || uncertain || stale) return;
    const draft = review.draft_id, start = generation;
    setBusy(true);
    try {
      if (fieldPage(key) !== (review.page || 1)) {
        const next = await call('page', { draft_id: draft, page: fieldPage(key) }, signal);
        if (closed || signal?.aborted || start !== generation || !review || draft !== review.draft_id) return;
        if (
          next.draft_id !== draft ||
          next.revision !== review.revision ||
          next.id !== source.id ||
          next.page !== fieldPage(key) ||
          !equalFields(next.fields, fields)
        )
          throw Error();
        review = next;
      }
      changeIndex = target;
      ink = editChange(key);
      return await show('pdf-review', signal);
    } catch (e) {
      fail(e);
    } finally {
      if (!closed) setBusy(false);
    }
  }
  function pageControls() {
    if (!isHospital() || source.pages < 2) return '';
    const arrow = (direction, label, off) =>
      btn(
        'pdf-page-' + direction,
        icon(direction === 'prev' ? 'ChevronLeft' : 'ChevronRight', 19),
        'iconbtn',
        'aria-label="' + label + '"' + (off ? ' disabled data-fixed="true"' : ''),
      );
    return (
      '<div class="pdf-nav">' +
      arrow('prev', 'Previous page', pageNo === 1) +
      '<span>Page ' +
      pageNo +
      ' of ' +
      source.pages +
      '</span>' +
      arrow('next', 'Next page', pageNo === source.pages) +
      '</div>'
    );
  }
  function inkScreen(saved, sheet, tools, message, diffs) {
    const data = saved ? source : review;
    const count = changed().length;
    const last = changeIndex === count - 1;
    const section = isHospital()
      ? 'p.' + (data.page || 1)
      : String(Math.max(ink.index - 1, 1)).padStart(2, '0');
    const titleText = source.hospital && !library ? member.name : source.name;
    const context = source.hospital
      ? '<div class="ink-meta">' + esc(source.hospital) + ' · Fictional copy</div>'
      : '';
    const soundControl = btn(
      'pdf-chime',
      icon(sound ? 'Volume2' : 'VolumeX', 17),
      'iconbtn',
      'aria-label="Play a chime after saving" aria-pressed="' + sound + '"',
    );
    const head =
      '<header class="ink-head">' +
      ib('back', 'ArrowLeft', 'Back') +
      brand +
      '<span class="identity">' +
      esc(titleText) +
      '</span>' +
      (saved ? '' : soundControl) +
      '</header>';
    const summary =
      '<div class="ink-line">' +
      icon('FileText', 17) +
      '<h1 tabindex="-1">' +
      esc(source.title) +
      '</h1>' +
      '<small>' +
      esc(source.id) +
      ' · Rev ' +
      source.revision +
      '</small></div>' +
      context;
    const spoken = saved
      ? ''
      : '<p class="sr">' +
        esc(ink.key) +
        '. Before, ' +
        esc(ink.from || 'Blank') +
        '. After, ' +
        esc(ink.to || 'Blank') +
        '.</p>';
    const stage =
      '<div class="ink-stage ' +
      (saved ? 'ink-saved' : 'ink-review') +
      '">' +
      sheet.replace('</canvas>', '</canvas><span class="ink-marker" hidden></span>') +
      inkExcerpt(ink, saved, section) +
      '</div>';
    const countText = count > 1 ? 'Change ' + (changeIndex + 1) + ' of ' + count : '';
    const question =
      count > 1
        ? last
          ? 'Approve all ' + count + ' changes?'
          : 'Check this change'
        : ink.date
          ? 'Approve this date change?'
          : 'Approve this change?';
    const reviewTools =
      '<div class="ink-links">' +
      (changeIndex ? link('pdf-prev-change', 'Previous', 'ChevronLeft') : '') +
      '<span>' +
      countText +
      '</span>' +
      link('pdf-zoom', 'View page', 'Maximize2') +
      '</div>';
    const dock = saved
      ? '<div class="pdf-success" role="status">' +
        stamp('Approved') +
        '<p>' +
        (ink.to && ink.to.length <= 23 ? esc(ink.to) + ' · ' : '') +
        'Revision ' +
        source.revision +
        ' saved. Original kept.</p></div>'
      : '<p class="ink-question">' +
        question +
        '</p><div class="ink-buttons">' +
        btn('back', 'Cancel', 'ink-cancel') +
        (last
          ? btn(
              'pdf-save',
              icon('Check', 20) + 'Approve',
              'primary',
              'disabled aria-label="Approve and save"',
            )
          : action('pdf-next-change', 'Next change')) +
        '</div>';
    const more = saved
      ? tools + link('pdf-edit', 'Return to form', 'FileText')
      : details('Full wording', diffs());
    return (
      head +
      '<section tabindex="0" class="scroll ink-scroll"><div class="pdf-body ink-body">' +
      summary +
      spoken +
      stage +
      (saved ? '' : reviewTools) +
      '<div class="ink-more">' +
      more +
      '</div></div></section>' +
      '<footer class="pdf-actions ink-foot">' +
      message +
      dock +
      '</footer>'
    );
  }
  function screen() {
    if (!active()) return;
    const viewing = page === 'pdf-view',
      listPage = page === 'pdf-list',
      draft = page === 'pdf-edit',
      saved = page === 'pdf-saved';
    const head =
      '<header>' +
      ib('back', 'ArrowLeft', 'Back') +
      '<span class="identity">' +
      esc(viewing && library && !source.hospital ? source.name : member.name) +
      '</span></header>';
    const message =
      '<p role="status" id="pdf-status">' +
      esc(error) +
      '</p>' +
      '<div id="pdf-latest" hidden>' +
      link('pdf-reload', 'Reopen latest revision', 'RefreshCw') +
      '</div>';
    const wrapPdf = (body, foot = '') =>
      head +
      '<section tabindex="0" class="scroll"><div class="pdf-body">' +
      body +
      '</div></section>' +
      (foot ? '<footer class="pdf-actions">' + foot + '</footer>' : '');
    if (listPage)
      return wrapPdf(
        '<div class="pdf-heading">' +
          title(listTitle) +
          '</div>' +
          (library
            ? '<label class="pdf-search">' +
              icon('Search', 19) +
              '<input type="search" placeholder="Search documents" maxlength="80" aria-label="Find a document" autocomplete="off" id="pdf-query" value="' +
              esc(query) +
              '"></label>'
            : '') +
          '<div id="pdf-results"></div><p id="pdf-status" role="status">Loading…</p><button class="link" data-do="pdf-list" hidden>Retry</button>',
      );
    const identity = '<div class="pdf-ref">' + esc(source.id) + ' · ' + esc(source.name) + '</div>';
    if (page === 'pdf-leave')
      return wrapPdf(
        title('Discard edits?') + identity + '<p>Only the edits in this draft will be lost.</p>',
        action('back', 'Keep editing', 'PenLine') + link('pdf-leave', 'Discard edits', 'X'),
      );
    const editable = draft && !past();
    const heading =
      '<div class="pdf-heading"><h1 tabindex="-1">' +
      esc(review ? 'Review changes' : source.title) +
      '</h1>' +
      ib('pdf-zoom', 'Maximize2', 'Zoom PDF') +
      '</div>';
    const sheet =
      '<div class="pdf-page"><div class="pdf-paper pdf-wait"><canvas width="612" height="792" id="pdf-sheet" role="img" aria-label="PDF page"></canvas>' +
      (editable ? '<div id="pdf-hits"></div>' : '') +
      '</div></div>';
    if (viewing)
      return wrapPdf(
        heading + pageControls() + sheet,
        message + '<div class="pdf-view-actions">' +
          (past() ? link('pdf-reload', 'Latest', 'RefreshCw') : link('pdf-edit', 'Edit', 'PenLine')) +
          action('pdf-download', 'Download PDF', 'ArrowDown') +
        '</div>',
      );
    const rev =
      '<div class="pdf-meta">' +
      identity +
      '<span id="pdf-draft">' +
      (review
        ? 'Draft ' + review.revision
        : changed().length
          ? 'Draft · ' + changed().length + ' edited'
          : 'Rev ' + source.revision) +
      '</span></div>';
    const diffs = () =>
      changed()
        .map((k) => comparison(k, source.fields[k], (review || { fields }).fields[k]))
        .join('');
    const tools =
      '<div class="pdf-tools">' +
      link('pdf-download', 'Download PDF', 'ArrowDown') +
      (source.latest > 1
        ? '<label>Revision <select id="pdf-history">' +
          Array.from({ length: source.latest }, (_, i) => source.latest - i)
            .map(
              (n) => '<option ' + (source.revision === n ? 'selected' : '') + '>' + n + '</option>',
            )
            .join('') +
          '</select></label>'
        : '') +
      '</div>';
    if (review || saved) return inkScreen(saved, sheet, tools, message, diffs);
    const origin = isHospital()
      ? '<div class="pdf-origin"><b>' +
        esc(source.hospital) +
        '</b>' +
        '<p>Fictional details only. Saves locally.</p>' +
        '<a href="' +
        esc(source.url) +
        '" target="_blank" rel="noopener noreferrer">Hospital original ' +
        icon('ArrowUpRight', 14) +
        '</a></div>'
      : '';
    const select =
      '<label class="pdf-select"><span>Edit a field</span><select id="pdf-field"><option disabled selected value="">Select on the PDF or here</option>' +
      Object.keys(fields)
        .map(
          (k) =>
            '<option value="' +
            esc(k) +
            '"' +
            (locked(k) ? ' disabled' : '') +
            '>' +
            esc(k) +
            (locked(k) ? ' · fixed' : '') +
            '</option>',
        )
        .join('') +
      '</select></label>' +
      '<div id="pdf-input" hidden><textarea autocomplete="off" spellcheck="false" id="pdf-text" rows="4" maxlength="2500"></textarea>' +
      link('pdf-reset', 'Undo field edit', 'Undo2') +
      '</div>';
    return wrapPdf(
      heading +
        rev +
        origin +
        pageControls() +
        sheet +
        (editable
          ? select
          : '<p>Earlier revision · Read only</p>' +
            Object.keys(fields)
              .map((k) => details(esc(k), phrase(fields[k])))
              .join('')) +
        '<div id="pdf-diff">' +
        diffs() +
        '</div>' +
        tools,
      message +
        (editable
          ? action('pdf-review', 'Review changes', 'Check', !changed().length)
          : action('pdf-reload', 'Open current revision', 'FileText')),
    );
  }
  // The page buttons, field targets and review controls settle after image
  // decode. Wait for that render before returning the result to Florence.
  async function show(target, signal) {
    go(target, true);
    const view = generation;
    await painting;
    return !closed && !signal?.aborted && view === generation && !$('.pdf-paper.pdf-wait');
  }
  function mount() {
    if (!active()) return;
    const input = $('#pdf-query'),
      select = $('#pdf-field'),
      versions = $('#pdf-history');
    if (input)
      input.oninput = () => {
        query = input.value;
        filter();
      };
    painting = $('#pdf-sheet') ? paint(review || preview || source).catch(fail) : undefined;
    if (select) {
      select.onchange = () => {
        const key = select.value;
        if (fieldPage(key) !== pageNo) select.value = selected || '';
        void dispatch('pdf-field', key, undefined, true);
      };
      $('#pdf-text').oninput = (e) => update(e.target.value);
      if (selected !== null) selectField(selected, false);
    }
    if (versions) versions.onchange = () => void dispatch('pdf-history', versions.value, undefined, true);
    if (stale && $('#pdf-latest')) $('#pdf-latest').hidden = false;
    updateActions();
  }
  function handle(key) {
    if (!active() && !['pdf-list','documents'].includes(key)) return false;
    void dispatch(key, null, undefined, true);
    return true;
  }
  // Touch and Florence use the same controls. Save, discard and undo retain
  // their separate confirmation or manual paths.
  async function dispatch(key, value, signal, manual = false) {
    if (closed || signal?.aborted || document.hidden) return;
    const unavailable = 'That control is no longer available.';
    if (busy) return 'Finish the current action first.';
    if (uncertain && key !== 'pdf-save') {
      status('Check the save before leaving.', true);
      return 'Check the save before leaving.';
    }
    if (!active()) {
      if (!['pdf-list','documents'].includes(key)) return unavailable;
      return await browse('', signal) ? 'Opened documents.' : 'Unable to load the document list.';
    }
    if (key === 'back') {
      if (page === 'pdf-list') {
        cancelPending();
        forms = [];
        query = '';
        await onExit();
        return 'Closed documents.';
      }
      if (page === 'pdf-review') {
        interrupt();
        return 'Returned to the draft.';
      }
      if (page === 'pdf-leave') {
        go('pdf-edit', true);
        update(fields[selected]);
        return 'Returned to the draft.';
      }
      if (changed().length) {
        cancelPending();
        go('pdf-leave', true);
        return 'Choose whether to keep editing or discard the edits.';
      }
      return await list(signal) ? 'Opened documents.' : 'Unable to load the document list.';
    }
    if (page === 'pdf-list') {
      if (key === 'pdf-list')
        return await list(signal) ? 'Opened documents.' : 'Unable to load the document list.';
      if (manual && library && key.startsWith('pdf-person-')) {
        const person = people[Number(key.slice(11))];
        if (person && forms.some(f => f.child === person.id)) return openPerson(person.id);
      }
      if (key.startsWith('pdf-open-')) {
        const id = key.slice(9);
        if (visibleForms().some(doc => doc.id === id)) return openDocument(id, choosingEdit, signal);
      }
      return unavailable;
    }
    if (!source) return unavailable;
    if (manual && key === 'pdf-leave' && page === 'pdf-leave') return list();
    if (page === 'pdf-review' && key === 'pdf-chime') {
      sound = !sound;
      const control = $('[data-do="pdf-chime"]');
      control.setAttribute('aria-pressed', String(sound));
      control.innerHTML = icon(sound ? 'Volume2' : 'VolumeX', 17);
      return sound ? 'Save chime on.' : 'Save chime off.';
    }
    if (key === 'pdf-page-next' || key === 'pdf-page-prev') {
      if (!['pdf-view','pdf-edit'].includes(page)) return unavailable;
      return await turnPage(pageNo + (key.endsWith('next') ? 1 : -1), null, signal)
        ? 'Opened page ' + pageNo + '.' : 'Unable to open that page.';
    }
    if (page === 'pdf-review' && (key === 'pdf-next-change' || key === 'pdf-prev-change'))
      return await nextChange(key === 'pdf-next-change' ? 1 : -1, signal)
        ? 'Reviewing change ' + (changeIndex + 1) + ' of ' + changed().length + '.'
        : 'Unable to show that change.';
    if (key === 'pdf-reload' || key === 'pdf-history') {
      const history = key === 'pdf-history';
      if (history && !['pdf-edit','pdf-saved'].includes(page)) return unavailable;
      if (changed().length && (history || !manual ||
          !window.confirm('Discard this draft and open the latest revision?')))
        return 'Review or discard the changes first.';
      const revision = history ? Number(value) : undefined;
      if (history && (!Number.isInteger(revision) || revision < 1 || revision > source.latest))
        return 'Choose a listed revision.';
      return await open(source.id, revision, signal)
        ? 'Opened revision ' + source.revision + '.' : 'Unable to open that revision.';
    }
    if (key === 'pdf-zoom' && $('[data-do="pdf-zoom"]')) {
      const panel = $('.pdf-page');
      zoomSheet(!panel.classList.contains('pdf-zoom'));
      const zoom = panel.classList.contains('pdf-zoom');
      if (review) {
        const button = $('[data-do="pdf-zoom"]');
        const label = zoom ? 'Show change' : 'View page';
        button.setAttribute('aria-label', label);
        button.title = label;
        button.innerHTML = icon(zoom ? 'Minimize2' : 'Maximize2', 16) + label;
      }
      panel.scrollIntoView({ block: 'nearest' });
      if (review) return zoom ? 'Showing full page.' : 'Showing change.';
      return zoom ? 'Zoomed in.' : 'Fit page.';
    }
    if (key === 'pdf-edit' && ['pdf-view','pdf-saved'].includes(page))
      return openDocument(source.id, true, signal);
    if (key === 'pdf-download') return download(signal);
    if (manual && key === 'pdf-save' && page === 'pdf-review') return save();
    if (page !== 'pdf-edit') return unavailable;
    if (key === 'pdf-field' || /^pdf-field-\d+$/.test(key)) {
      const field = key === 'pdf-field' ? value : Object.keys(fields)[Number(key.slice(10))];
      if (manual && fieldPage(field) === pageNo) return selectField(field);
      return editField(field, null, signal);
    }
    if (manual && key === 'pdf-reset' && selected !== null) {
      $('#pdf-text').value = source.fields[selected];
      update(source.fields[selected]);
      return;
    }
    if (key === 'pdf-review') return prepare(signal);
    return unavailable;
  }
  // An assignment in the library is a profile folder, never a document row.
  const availableForms = () => library ? forms.filter(f => !f.child) : forms;
  // Keep the same order as the displayed results. Collapsed groups, filtered
  // items and profile folders are not selectable document rows.
  function visibleForms() {
    if (closed || page !== 'pdf-list') return [];
    const authorized = new Map(availableForms().map(f => [f.id, f]));
    return $$('[data-do^="pdf-open-"]')
      .filter(button => !button.disabled && button.getClientRects().length)
      .map(button => authorized.get(button.dataset.do.slice(9))).filter(Boolean);
  }
  function describe() {
    if (!active()) return {};
    if (page === 'pdf-list') return {
      documents: visibleForms().map(({id, title}) => ({id, title})),
      ...(choosingEdit ? {pending: 'Choose a document to edit'} : {}),
    };
    if (!source) return {};
    const pending = uncertain ? 'Check save'
      : stale || past() ? 'Reopen the latest revision before editing'
      : page === 'pdf-review' ? 'Review changes to ' + changed()[changeIndex]
      : page === 'pdf-leave' ? 'Keep editing or discard changes'
      : page === 'pdf-edit' ? (selected ? 'Editing ' + selected : 'Choose a field')
      : '';
    return {
      id: source.id,
      title: source.title,
      revision: source.revision,
      page: review?.page || pageNo,
      pages: source.pages || 1,
      zoomed: !!$('.pdf-page')?.classList.contains('pdf-zoom'),
      chime: sound,
      labels: Object.keys(fields),
      fields: stale || past() ? [] : Object.keys(fields).filter(key => !locked(key)),
      ...(pending ? {pending} : {}),
    };
  }
  async function openDocument(id, edit, signal) {
    if (closed || signal?.aborted) return;
    if (id != null && (typeof id !== 'string' || !id || id.length > 80))
      return 'Choose a listed document.';
    if (busy || uncertain) return 'Finish the current action first.';
    if (source && changed().length) return 'Review or discard the changes first.';
    if (active() && source && (id == null || id === source.id)) {
      if (edit && (past() || stale)) return 'Open the latest revision before editing.';
      const target = edit ? 'pdf-edit' : 'pdf-view';
      if (page !== target && !await show(target, signal)) return 'Check the PDF on screen.';
    } else {
      if (page !== 'pdf-list' || !forms.length) {
        if (!await browse(library && id != null ? id : '', signal)) return 'Unable to load the document list.';
        if (closed || signal?.aborted || page !== 'pdf-list') return;
      }
      // An explicit ID can come from the authorized directory even when the
      // search or a collapsed section hides its row. Profile folders still
      // require that profile to be selected first.
      const visible = visibleForms();
      const match = id == null
        ? visible.length === 1 && visible[0]
        : availableForms().find(doc => doc.id === id);
      if (!match) {
        choosingEdit = edit;
        return id == null ? 'Which document would you like?' : 'That document isn’t in this list.';
      }
      returnPoint = { id: match.id, y: scrollContainer().scrollTop };
      if (!await open(match.id, undefined, signal, edit)) return 'Unable to open that document.';
    }
    return edit ? 'Which field would you like to change?' : 'Opened PDF.';
  }
  // Resolve a title or an ordinal only within the authorized, displayed list.
  async function findDocument(request, signal) {
    if (source && changed().length) return 'Review or discard the changes first.';
    const text = cleanTurn(request).toLowerCase();
    const edit = /^edit\b/.test(text) || (page === 'pdf-list' && choosingEdit);
    const name = text.replace(/^(?:open|choose|select|pick|show(?: me)?|pull up|bring up|view|edit|find) /, '')
      .replace(/^(?:my |the |this |that |a )+/, '');
    const ordinal = /^(first|second|third|fourth|fifth|last)(?: one| document| file| form| pdf)?$/.exec(name);
    const generic = /^(?:documents?|forms?|files?|pdf|it|one)$/.test(name);
    if (!active() || page !== 'pdf-list') {
      if (!await browse('', signal) || signal?.aborted || closed) return;
    }
    const visible = visibleForms();
    const choice = ordinal && visible.at(['first','second','third','fourth','fifth'].indexOf(ordinal[1]));
    const available = availableForms();
    const task = !generic && !ordinal && formCommand('open ' + name, {forms: available});
    let match = choice || (task?.type === 'open' && available.find(f => f.id === task.id));
    if (!ordinal && !match && !generic) {
      const title = name.replace(/^(?:document|file|form|pdf) /, '');
      const candidates = visible.filter(f => f.title.toLowerCase().includes(title));
      if (candidates.length === 1) match = candidates[0];
    }
    if (generic && visible.length === 1 && !library) match = visible[0];
    if (!match) {
      choosingEdit = edit;
      return 'Which document? Say its title or position.';
    }
    return await open(match.id, undefined, signal, edit)
      ? edit ? 'Which field would you like to change?' : 'Opened PDF.'
      : 'Unable to open that document.';
  }
  async function command(words, action, signal) {
    words = cleanTurn(words).replace(/^(?:yeah|yes)[, ]+(?:actually[, ]+)?(?=change|edit|replace|update|set)/i, '');

    const here = active();
    if (!here && !['today', 'recipients', 'ask-record'].includes(page)) return null;
    if (busy || uncertain) return 'Finish the current action first.';
    if (here && action.type === 'back') {
      handle('back');
      return page === 'pdf-leave' ? 'Say keep editing or discard edits.' : 'Opened previous screen.';
    }
    if (page === 'pdf-leave') {
      if (/^(?:discard (?:the )?(?:draft|edits|changes)|keep editing)$/i.test(words)) {
        handle(/^discard/i.test(words) ? 'pdf-leave' : 'back');
        return 'Opened documents.';
      }
      return 'Say keep editing or discard edits.';
    }
    if (page === 'pdf-review') {
      if (/^(?:no|nope|cancel|go back|keep editing|edit again)$/i.test(words)) {
        interrupt();
        return 'Back to editing.';
      }
      if (!/^(?:change|edit|update|set|replace|correct|make it|actually)\b/i.test(words))
        return 'Say approve, or tell me what to change.';
      interrupt();
    }
    const revision = /^(?:(?:open|view|show) )?(?:revision|version) (latest|original|\d+)$/i.exec(words);
    if (here && source && revision && !changed().length) {
      const index = {latest:source.latest, original:1}[revision[1].toLowerCase()] || Number(revision[1]);
      if (index < 1 || index > source.latest) return 'Choose a listed revision.';
      return await open(source.id, index, signal) ? 'Opened revision.' : 'Unable to open that revision.';
    }
    if (here && source && /^(?:zoom in|zoom out|fit page|zoom pdf)$/i.test(words)) {
      zoomSheet(/zoom in|zoom pdf/i.test(words));
      return 'Opened page.';
    }
    if (here && source && /^(?:download|download (?:this |the )?(?:document|file|pdf))$/i.test(words)) {
      if (changed().length) return 'Review the changes first.';
      return download(signal);
    }
    if (source && ['pdf-view','pdf-saved'].includes(page) &&
        /^(?:edit|edit (?:it|(?:this |the )?(?:document|pdf|file|form)))$/i.test(words) && !past()) {
      go('pdf-edit', true);
      return 'Which field would you like to change?';
    }
    if (page === 'pdf-saved' && /^(?:change|edit|set|update|replace|correct)\b/i.test(words))
      go('pdf-edit', true);
    if (page === 'pdf-list' && /^search (?:for )?(.+)$/i.test(words) && library) {
      query = words.replace(/^search (?:for )?/i, '').slice(0, 80);
      $('#pdf-query').value = query;
      filter();
      return 'Opened matching documents.';
    }
    if (page === 'pdf-list' && forms.length && !/\b(?:bus|appointment) date\b/i.test(words) &&
        !['documents', 'forms'].includes(action.type) &&
        (/^(?:(?:open|choose|select|pick|show|view|edit) )?(?:the )?(?:first|second|third|fourth|fifth|last|\d+)(?: one| document| form| file| pdf)?[.!]?$/i.test(words) ||
         forms.some(f => words.toLowerCase().includes(f.title.toLowerCase())))) return findDocument(words, signal);
    if (page === 'pdf-edit' && (action.type === 'review' || /^review (?:the )?changes$/i.test(words))) return prepare(signal, true);
    if (
      ['documents', 'forms'].includes(action.type) ||
      /^(?:show|open) (?:all )?(?:my |the )?(?:demo )?(?:pdfs?|documents)[.!]?$/i.test(words)
    ) {
      if (source && changed().length) return 'Review or discard the changes first.';
      return (await list()) ? 'Opened ' + listTitle + '.' : 'Check the document list on screen.';
    }
    const explicit =
      /^(?:(?:hey|florence|please|can you|could you)[,.]?\s+)*(?:open|show(?: me)?|pull up|find) (?:the )?(?:hospital|hsp|form|document|sim|pdf|student care plan|referral|therapy plan|office visit|discharge plan)\b/i.test(
        words,
      );
    const direct =
      !library &&
      /\b(?:replace|change|edit|update|fill|set)\b/i.test(words) &&
      (here || /bus date|appointment date/i.test(words));
    if (!here && !explicit && !direct) return null;
    const snapshot = generation;
    if (explicit || (direct && !source)) {
      const data = await call('list', {}, signal);
      if (signal.aborted || closed || generation !== snapshot) return;
      forms = data.forms;
    } else await api('/api/check', {}, signal);
    if (signal.aborted || closed || generation !== snapshot) return;
    if (direct && !source) {
      const matches = /bus date/i.test(words)
        ? forms.filter((f) => f.template === 'school')
        : /appointment date/i.test(words)
          ? forms.filter((f) => f.editableFields?.includes('Appointment date'))
          : forms;
      if (matches.length !== 1) return 'Open the form you want to change first.';
      if (!(await open(matches[0].id, undefined, signal))) return 'Open the form first.';
    }
    const editable = Object.fromEntries(Object.entries(fields || {}).filter(([key]) => !locked(key)));
    const task = formCommand(words, { forms: availableForms(), fields: editable, selected });
    if (!task) return here && ['pdf-edit','pdf-review'].includes(page) ? 'Which field would you like to change?' : null;
    if (task.type === 'clarify') return task.message;
    if (task.type === 'open') {
      if (source && changed().length) return 'Review or discard the changes first.';
      return (await open(task.id, undefined, signal))
        ? 'Opened PDF form.'
        : 'Unable to open that form.';
    }
    return editField(task.key, task.type === 'change' ? task.value : null, signal, words);
  }
  // A requested prior suggestion is added to the field, preserving its current
  // wording. The resulting draft uses the same review as a manual edit.
  async function editField(key, value, signal, words = '', append = false) {
    if (closed || signal?.aborted) return;
    const correcting = page === 'pdf-review' && review && value !== null;
    if (!source || (!correcting && !['pdf-view','pdf-edit','pdf-saved'].includes(page)) || past() || stale)
      return 'Open the current form first.';
    if (busy || uncertain || (review && !correcting)) return 'Finish the current action first.';
    if (typeof key !== 'string' || !Object.hasOwn(fields, key)) return 'Choose a listed field.';
    if (locked(key)) return 'That field belongs to the selected child and is fixed.';
    if (append && value && fields[key]) value = fields[key].trimEnd() + ' ' + value;
    if (value !== null && (typeof value !== 'string' || !value.trim() || value.length > 2500 ||
        /[\x00-\x08\x0b-\x1f\u202a-\u202e]/u.test(value))) return 'Check the new wording.';
    // Keep every staged field. Retire the old approval only after validating
    // the correction, then prepare a fresh comparison of the proposed changes.
    if (correcting) interrupt();
    if (page !== 'pdf-edit') go('pdf-edit', true);
    if (fieldPage(key) !== pageNo && !(await turnPage(fieldPage(key), key, signal)))
      return 'Check the page before editing.';
    if (closed || signal?.aborted || page !== 'pdf-edit') return;
    selectField(key, false);
    if (value !== null) {
      $('#pdf-text').value = value;
      update(value);
      return prepare(signal, true);
    }
    $('.pdf-page').scrollIntoView({ block: 'nearest' });
    return /\bdate\b/i.test(key) || (key === 'Transport and trips' && /date/i.test(words))
      ? 'What is the new date?' : 'What would you like this field to say?';
  }
  return {
    listTitle, screen, mount, handle, command, dispose, interrupt, browse, findDocument,
    describe, openDocument, selectField: editField, download,
    press: (key, value, signal) => dispatch(key, value, signal),
    operation: () => !busy && !stale && $('.ink-review.ink-ready') && review?.draft_id,
    checking: () => uncertain,
    dirty: () => !!source && (busy || uncertain || !!changed().length),
    save,
  };
}
