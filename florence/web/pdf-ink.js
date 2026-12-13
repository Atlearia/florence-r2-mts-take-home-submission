// Ink on paper. Every excerpt and coordinate comes from the current form and its revision.
const dateToken =
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December) (?:[12]?\d|3[01])\b/g;

export function inkChange(key, before, after, index) {
  let from = before,
    to = after,
    pre = '',
    post = '',
    date = /\bdate\b/i.test(key);
  // Only abbreviate the surrounding sentence if the entire change is a single date.
  // In particular, never hide a changed negation, year, time or unit.
  const original = Array.from(before.matchAll(dateToken));
  const proposed = Array.from(after.matchAll(dateToken));
  for (const old of original) {
    const next = proposed.find((d) => d.index === old.index);
    if (!next || next[0] === old[0]) continue;
    const left = before.slice(0, old.index);
    const right = before.slice(old.index + old[0].length);
    if (left + next[0] + right !== after) continue;
    from = old[0];
    to = next[0];
    date = true;
    pre = left
      .split(/(?<=[.!?])\s+/)
      .at(-1)
      .trim();
    post = right
      .split(/(?<=[.!?])\s+/)[0]
      .replace(/^,\s*/, '')
      .trim();
    break;
  }
  return { key, index, pre, from, to, post, date };
}

function path(type) {
  const line = type === 'strike' ? 'M2 10 Q49 4 153 5' : 'M2 6 Q71 0 153 6';
  return (
    '<svg aria-hidden="true" class="ink-' +
    type +
    '" viewBox="0 0 155 14" preserveAspectRatio="none"><path pathLength="1" d="' +
    line +
    '"/></svg>'
  );
}

export function inkExcerpt(change, saved, section) {
  const { key, pre, post, from, to } = change;
  const stacked = Math.max(from.length, to.length) > 13;
  return (
    '<div class="ink-card' +
    (stacked ? ' ink-stack' : '') +
    '" aria-hidden="true">' +
    '<div class="ink-caption"><span class="ink-num">' +
    esc(section) +
    '</span><b>' +
    esc(key) +
    '</b><span class="ink-tag">' +
    (saved ? 'Saved' : 'Proposed') +
    '</span></div>' +
    '<div class="ink-passage">' +
    (pre ? '<span>' + esc(pre) + '</span>' : '') +
    '<div class="ink-values"><span class="ink-wash"></span>' +
    '<span class="ink-before">' +
    (from ? esc(from) + (!stacked ? path('strike') : '') : '<i>Blank</i>') +
    '</span>' +
    '<span class="ink-arrow">' +
    icon('ArrowRight', 20) +
    '</span>' +
    '<span class="ink-after">' +
    (to ? esc(to) + (!stacked ? path('underline') : '') : '<i>Blank</i>') +
    '</span>' +
    (saved ? '<span class="ink-tick">' + icon('CircleCheck', 19) + '</span>' : '') +
    '</div>' +
    (post ? '<span>' + esc(post) + '</span>' : '') +
    '</div></div>'
  );
}

// Wait for the approved or reviewed page to be painted before starting any transition.
export function alignInk(stage, data, change) {
  const dates = (data.dateAreas || []).filter(
    (d) => d.index === change.index && d.text === change.to,
  );
  const box = dates.length === 1 ? dates[0].box : data.boxes[change.index];
  const marker = stage.querySelector('.ink-marker');
  marker.hidden = !box;
  const [x, y, w, h] = box || [0, 0.5, 1, 0];
  for (const [name, value] of Object.entries({ left: x, top: y, width: w, height: h }))
    marker.style[name] = value * 100 + '%';
  const card = stage.querySelector('.ink-card');
  const top = Math.min(0.7, Math.max(0.3, y + h / 2));
  card.style.top = top * 100 + '%';
  card.style.transformOrigin = (x + w / 2) * 100 + '% ' + (50 + (y + h / 2 - top) * 100) + '%';
  stage.classList.add('ink-ready');
}
