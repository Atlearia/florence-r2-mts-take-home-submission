// The database owns PDF bytes. Only the visible form has an editable working copy.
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

export function createPdfForms({ api, member, library, onExit }) {
  const listTitle = library ? 'All Documents' : 'PDF forms';
  let forms = [],
    source,
    fields,
    selected = null,
    preview,
    review,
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
    filterGroup = 'all',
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
  function browse(search = '') {
    query = search.trim().slice(0, 80);
    filterGroup = 'all';
    return list();
  }
  async function list() {
    cancelPending();
    source = fields = review = preview = ink = null;
    selected = null;
    error = '';
    stale = uncertain = false;
    forms = [];
    go('pdf-list', true);
    const owner = (pending = new AbortController());
    try {
      const data = await call('list', {}, owner.signal);
      if (owner.signal.aborted || closed || page !== 'pdf-list') return;
      forms = data.forms;
      const choices = $('#pdf-groups');
      const hospitals = forms.filter((f) => f.hospital).length;
      if (hospitals) {
        choices.hidden = false;
        choices.innerHTML = [
          ['all', 'All', forms.length],
          ['hospital', 'Hospital', hospitals],
          ['sample', 'Samples', forms.length - hospitals],
        ]
          .map(([key, label, count]) =>
            btn('pdf-group-' + key, esc(label) + ' <span>' + count + '</span>', 'pdf-group'),
          )
          .join('');
      } else filterGroup = 'all';
      filter();
      status(forms.length ? '' : 'No documents assigned.');
      return true;
    } catch (e) {
      if (!closed && !owner.signal.aborted) {
        fail(e);
        const retry = $('[data-do="pdf-list"]');
        if (retry) retry.hidden = false;
      }
    }
  }
  function filter() {
    const host = $('#pdf-results');
    if (!host) return;
    const terms = query.toLowerCase().trim().split(/\s+/);
    $$('.pdf-group').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.do === 'pdf-group-' + filterGroup)),
    );
    const matches = forms
      .filter((f) => {
        if (filterGroup !== 'all' && (filterGroup === 'hospital') !== !!f.hospital) return false;
        const text = [f.id, f.originalId, f.name, f.title, f.focus, f.template, f.hospital]
          .join(' ').toLowerCase();
        return terms.every(term => text.includes(term));
      })
      .sort((a, b) => Number(!!b.hospital) - Number(!!a.hospital));
    $('#pdf-count').textContent = matches.length + ' of ' + forms.length;
    host.innerHTML =
      matches
        .map((f) =>
          btn(
            'pdf-open-' + f.id,
            '<span class="pdf-tab">' +
              icon('FileText', 24) +
              '</span><span><small>' +
              esc(f.id) +
              ' · Rev ' +
              f.revision +
              '</small><strong>' +
              esc(f.hospital ? f.title : f.name) +
              '</strong><span>' +
              esc(f.hospital || f.title) +
              '</span><small>' +
              esc(
                f.hospital ? (f.revision === 1 ? 'Original blank PDF' : 'Fictional copy') : f.focus,
              ) +
              '</small></span>' +
              icon('ChevronRight', 18),
            f.hospital ? 'pdf-row pdf-hospital' : 'pdf-row',
          ),
        )
        .join('') || '<p class="empty-list">No matching documents.</p>';
  }
  function adopt(data) {
    source = data;
    pageNo = data.page || 1;
    fields = { ...source.fields };
    selected = null;
    preview = review = null;
    stale = uncertain = false;
    error = '';
  }
  async function open(id, revision, signal) {
    cancelPending();
    const owner = (pending = new AbortController());
    const combined = signal ? AbortSignal.any([owner.signal, signal]) : owner.signal;
    const start = generation;
    setBusy(true);
    status('Opening PDF…');
    try {
      const data = await call('open', { id, revision }, combined);
      if (combined.aborted || start !== generation || closed || data.id !== id) return false;
      ink = null;
      adopt(data);
      go('pdf-edit', true);
      return true;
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
      go('pdf-review', true);
      return 'Review the change on screen.';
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
  async function download() {
    if (busy || changed().length) return;
    setBusy(true);
    try {
      const { pdf } = await call('pdf', current());
      if (closed || !active()) return;
      const a = document.createElement('a');
      const uri = URL.createObjectURL(new Blob([bytes(pdf)], { type: 'application/pdf' }));
      a.download = source.id + '-r' + source.revision + '.pdf';
      a.href = uri;
      a.click();
      setTimeout(() => URL.revokeObjectURL(uri), 2000);
      status('Downloaded copies stay on this device.');
    } catch (e) {
      fail(e);
    } finally {
      if (!closed) setBusy(false);
    }
  }
  async function turnPage(number, key = null, signal) {
    if (busy || number < 1 || number > source.pages) return false;
    cancelPending();
    const owner = (pending = new AbortController());
    const combined = signal ? AbortSignal.any([owner.signal, signal]) : owner.signal;
    setBusy(true);
    status('Opening page…');
    try {
      const data = await call('open', { ...current(), page: number }, combined);
      if (
        closed ||
        combined.aborted ||
        data.id !== source.id ||
        data.revision !== source.revision ||
        data.page !== number ||
        !equalFields(data.fields, source.fields)
      )
        return false;
      const next = changed().length
        ? await call('preview', { ...current(), page: number, fields }, combined)
        : null;
      if (closed || combined.aborted) return false;
      pageNo = number;
      source = data;
      preview = next;
      selected = key;
      error = '';
      go('pdf-edit', true);
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      if (pending === owner && !closed) setBusy(false);
    }
  }
  async function nextChange(step) {
    const target = changeIndex + step;
    const key = changed()[target];
    if (!review || !key || busy || uncertain || stale) return;
    const draft = review.draft_id;
    setBusy(true);
    try {
      if (fieldPage(key) !== (review.page || 1)) {
        const next = await call('page', { draft_id: draft, page: fieldPage(key) });
        if (closed || !review || draft !== review.draft_id) return;
        if (
          next.draft_id !== draft ||
          next.id !== source.id ||
          next.page !== fieldPage(key) ||
          !equalFields(next.fields, fields)
        )
          throw Error();
        review = next;
      }
      changeIndex = target;
      ink = editChange(key);
      go('pdf-review', true);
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
    const listPage = page === 'pdf-list',
      draft = page === 'pdf-edit',
      saved = page === 'pdf-saved';
    const head =
      '<header>' +
      ib('back', 'ArrowLeft', 'Back') +
      '<span class="identity">' +
      esc(member.name) +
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
      (foot ? '<footer class="pdf-actions">' + foot + '</footer>' : '') +
      (listPage || draft ? '<div class="pdf-talk"></div>' : '');
    if (listPage)
      return wrapPdf(
        '<div class="pdf-heading">' +
          title(listTitle) +
          '</div>' +
          '<div class="pdf-sub">' +
          (library ? 'Documents' : 'Forms') +
          ' <span id="pdf-count"></span></div>' +
          (library
            ? '<label class="pdf-search">' +
              icon('Search', 19) +
              '<input type="search" placeholder="Find a name, form or number" maxlength="80" aria-label="Find a document" autocomplete="off" id="pdf-query" value="' +
              esc(query) +
              '"></label>'
            : '') +
          '<div id="pdf-groups" hidden></div><div id="pdf-results"></div><p id="pdf-status" role="status">Loading…</p><button class="link" data-do="pdf-list" hidden>Retry</button>',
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
    if ($('#pdf-sheet')) void paint(review || preview || source).catch(fail);
    if (select) {
      select.onchange = () => {
        const key = select.value;
        if (fieldPage(key) !== pageNo) {
          select.value = selected || '';
          void turnPage(fieldPage(key), key);
        } else selectField(key);
      };
      $('#pdf-text').oninput = (e) => update(e.target.value);
      if (selected !== null) selectField(selected, false);
    }
    if (versions) versions.onchange = () => void open(source.id, Number(versions.value));
    if (stale && $('#pdf-latest')) $('#pdf-latest').hidden = false;
    updateActions();
  }
  function handle(key) {
    if (!active()) {
      if (key === 'pdf-list' || key === 'documents') {
        void list();
        return true;
      }
      return false;
    }
    if (busy) return true;
    if (uncertain && key !== 'pdf-save') {
      status('Check the save before leaving.', true);
      return true;
    }
    if (key === 'back') {
      if (page === 'pdf-list') {
        cancelPending();
        forms = [];
        query = '';
        onExit();
      } else if (page === 'pdf-review') interrupt();
      else if (page === 'pdf-leave') {
        go('pdf-edit', true);
        update(fields[selected]);
      } else if (changed().length) {
        cancelPending();
        go('pdf-leave', true);
      } else void list();
    } else if (key === 'pdf-list' || key === 'pdf-leave') void list();
    else if (key.startsWith('pdf-group-')) {
      filterGroup = key.slice(10);
      filter();
    } else if (key === 'pdf-chime') {
      sound = !sound;
      const control = $('[data-do="pdf-chime"]');
      control.setAttribute('aria-pressed', String(sound));
      control.innerHTML = icon(sound ? 'Volume2' : 'VolumeX', 17);
    } else if (key === 'pdf-page-next' || key === 'pdf-page-prev')
      void turnPage(pageNo + (key.endsWith('next') ? 1 : -1));
    else if (key === 'pdf-next-change' || key === 'pdf-prev-change')
      void nextChange(key === 'pdf-next-change' ? 1 : -1);
    else if (key.startsWith('pdf-open-')) void open(key.slice(9));
    else if (key === 'pdf-reload') {
      if (changed().length && !window.confirm('Discard this draft and open the latest revision?'))
        return true;
      void open(source.id);
    } else if (key === 'pdf-zoom') {
      const panel = $('.pdf-page');
      zoomSheet(!panel.classList.contains('pdf-zoom'));
      if (review) {
        const zoom = panel.classList.contains('pdf-zoom');
        const button = $('[data-do="pdf-zoom"]');
        const label = zoom ? 'Show change' : 'View page';
        button.setAttribute('aria-label', label);
        button.innerHTML = icon(zoom ? 'Minimize2' : 'Maximize2', 16) + label;
      }
      panel.scrollIntoView({ block: 'nearest' });
    } else if (key === 'pdf-edit') go('pdf-edit', true);
    else if (key === 'pdf-download') void download();
    else if (key.startsWith('pdf-field-')) selectField(Object.keys(fields)[Number(key.slice(10))]);
    else if (key === 'pdf-reset') {
      $('#pdf-text').value = source.fields[selected];
      update(source.fields[selected]);
    } else if (key === 'pdf-review') void prepare();
    else if (key === 'pdf-save' && page === 'pdf-review') void save();
    return true;
  }
  async function command(words, action, signal) {
    const here = active();
    if (!here && page !== 'today' && page !== 'recipients') return null;
    if (busy || uncertain) return 'Finish the current action first.';
    if (here && action.type === 'back') {
      handle('back');
      return 'Check the screen.';
    }
    if (page === 'pdf-review' || page === 'pdf-leave') return 'Use the buttons on screen.';
    if (page === 'pdf-edit' && action.type === 'review') return prepare(signal);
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
    const task = formCommand(words, { forms, fields: fields || {}, selected });
    if (!task) return here ? 'Try “Open form 43” or choose a field.' : null;
    if (task.type === 'clarify') return task.message;
    if (task.type === 'open') {
      if (source && changed().length) return 'Review or discard the changes first.';
      return (await open(task.id, undefined, signal))
        ? 'Opened PDF form.'
        : 'Unable to open that form.';
    }
    if (!active() || page !== 'pdf-edit' || past() || stale) return 'Open the current form first.';
    if (locked(task.key)) return 'That field belongs to the selected child and is fixed.';
    if (fieldPage(task.key) !== pageNo && !(await turnPage(fieldPage(task.key), task.key, signal)))
      return 'Check the page before editing.';
    selectField(task.key, false);
    if (task.type === 'change') {
      $('#pdf-text').value = task.value;
      update(task.value);
      return prepare(signal, true);
    }
    $('#pdf-text').scrollIntoView({ block: 'nearest' });
    return 'Field selected.';
  }
  return { listTitle, screen, mount, handle, command, dispose, interrupt, browse };
}
