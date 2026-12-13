// Interpret a single final turn against the supplied authorized list or open draft.
// No state changes, network calls or approval operations live in this parser.
const clarify = (message = 'Choose a field and give one change at a time.') => ({
  type: 'clarify',
  message,
});
const label = (s) =>
  s
    .toLowerCase()
    .replace(/[-\s]+/g, ' ')
    .replace(/[.?!]+$/, '')
    .trim();

const units = 'one two three four five six seven eight nine'.split(' ');
const teens =
  'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const numbers = ['zero', ...units, ...teens];
for (const tens of ['twenty', 'thirty', 'forty', 'fifty']) {
  numbers.push(tens, ...units.map((u) => tens + ' ' + u));
}

function findForm(query, forms) {
  const bare = query.replace(/^(?:form|document|pdf|template) /, '').replace(/^(?:number |#)/, '');
  const hospital = /^(?:hospital (?:form|document|pdf|template)|hsp)\b/.test(bare);
  if (hospital && /\bsim\b/.test(bare)) return clarify('Choose one hospital form number.');
  const ref = bare
    .replace(/^hospital (?:form|document|pdf|template) /, '')
    .replace(/^(?:number |#)/, '')
    .replace(/^(?:sim|hsp) ?/, '');
  const number = /^\d{1,3}$/.test(ref) ? Number(ref) : numbers.indexOf(ref);
  const matches = forms.filter(
    ({ id, originalId, title, name, focus }) =>
      label(id) === bare ||
      (number > 0
        ? hospital
          ? (originalId || id) === 'HSP-' + String(number).padStart(3, '0')
          : id === 'SIM-' + String(number).padStart(3, '0')
        : [title, name, focus].some((s) => s && label(s) === query)),
  );
  if (matches.length === 1) return { type: 'open', id: matches[0].id };
  if (matches.length || hospital || /^(?:form|document|pdf|sim)\b/.test(query) || number > 0)
    return clarify('Choose one listed PDF by its form number.');
  return null;
}

const months =
  'January February March April May June July August September October November December'.split(
    ' ',
  );
const ordinal = (
  'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth ' +
  'fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'
).split(' ');
ordinal.push(...ordinal.slice(0, 9).map((s) => 'twenty ' + s), 'thirtieth', 'thirty first');
const monthPrefix = new RegExp('^(?:' + months.join('|') + ')\\b', 'i');

// The lift bus field is prose, so change only its explicit day and preserve every qualifier.
function dayOfMonth(value) {
  const m = /^(\w+) (?:the )?(.+)$/.exec(label(value));
  if (!m) return null;
  const month = months.findIndex((s) => s.toLowerCase() === m[1]);
  const d = /^(\d{1,2})(st|nd|rd|th)?$/.exec(m[2]);
  const day = d ? Number(d[1]) : ordinal.indexOf(m[2]) + 1 || numbers.indexOf(m[2]);
  // Without a year, don't resolve a leap day.
  if (month < 0 || day < 1 || day > [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month])
    return null;
  if (d?.[2] && !ordinal[day - 1].endsWith(d[2])) return null;
  return months[month] + ' ' + day;
}

function replaceOnce(fields, selected, from, to) {
  const keys = selected == null ? Object.keys(fields) : [selected];
  const literal = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('(?<![\\p{L}\\p{N}])' + literal + '(?![\\p{L}\\p{N}])', 'giu');
  const hits = [];
  for (const key of keys) {
    if (!Object.hasOwn(fields, key)) continue;
    for (const m of fields[key].matchAll(pattern))
      hits.push({ key, at: m.index, end: m.index + m[0].length });
  }
  if (hits.length !== 1) return clarify('Select a field and specify text that occurs once.');
  const { key, at, end } = hits[0];
  const old = fields[key];
  return { type: 'change', key, value: old.slice(0, at) + to + old.slice(end) };
}

export function formCommand(words, { forms = [], fields = {}, selected = null } = {}) {
  if (typeof words !== 'string' || words.length > 800) return null;
  let text = words.trim().replace(/^(?:(?:yo|yeah|yes|ok(?:ay)?|actually|hey|florence|please|can you|could you)[,.]?\s+)+/i, '');
  const open = /^(?:open|show(?: me)?|pull up|find) (?:the )?(.+)$/.exec(label(text));
  if (open) return findForm(open[1], forms);
  if (!Object.keys(fields).length) return null;
  const bus = 'Transport and trips';
  const dates = Object.keys(fields).filter(k => /\bdate\b/i.test(k));
  if (/^Lift bus booked for /i.test(fields[bus])) dates.push(bus);
  const dateKey = dates.includes(selected) ? selected : dates.length === 1 ? dates[0] : null;
  const generic = /^(?:change|set|update|edit|select|correct) (?:the |this )?date(?: to (.+?))?[.!?]?$/i.exec(text);
  if (generic) {
    if (!dateKey) return clarify('Which date? Say the field name.');
    if (!generic[1]) return { type: 'select', key: dateKey };
    text = 'change ' + (dateKey === bus ? 'bus date' : dateKey) + ' to ' + generic[1];
  }
  if (dates.includes(selected)) {
    const value = text.replace(/^(?:make it|change (?:it )?to|set it to|to|on) /i, '');
    if (monthPrefix.test(value)) text = 'change ' + (selected === bus ? 'bus date' : selected) + ' to ' + value;
  }
  if (/^(?:change|edit|select) (?:the )?(?:lift )?bus date[.!?]?$/i.test(text) && dates.includes(bus))
    return { type: 'select', key: bus };
  if (selected && /^(?:change it to|set it to|make it|replace it with) /i.test(text))
    text = text.replace(/^(?:change it to|set it to|make it|replace it with) /i, 'change to ');
  const keyFor = (s) => {
    const matches = Object.keys(fields).filter((key) => label(key) === label(s));
    return matches.length === 1 ? matches[0] : null;
  };
  const change =
    /^(?:change|correct|update|edit|set) (?:(?!to )(?:the )?(.+?) )?to (.+)$/i.exec(text) ||
    /^fill(?: in)? (?:the )?(.+?) with (.+)$/i.exec(text);
  if (change) {
    const [, target, value] = change;
    if (target && /^(?:lift )?bus date$/i.test(target)) {
      const key = 'Transport and trips';
      const day = dayOfMonth(value);
      const field = fields[key] || '';
      const found = /^Lift bus booked for (\w+ \d{1,2})(?=, leaving\b)/i.exec(field);
      if (!day || !found || !dayOfMonth(found[1]) || (field.match(/\bbus\b/gi) || []).length !== 1)
        return clarify('Select the bus date and give one month and day.');
      return replaceOnce(fields, key, found[1], day);
    }
    const key = target ? keyFor(target) : selected;
    if (!key || !Object.hasOwn(fields, key)) return clarify();
    if (/\bdate\b/i.test(key) && monthPrefix.test(value) && !/\b\d{4}\b/.test(value)) {
      const date = dayOfMonth(value);
      if (!date) return clarify('Give one month and day.');
      return { type: 'change', key, value: date };
    }
    return { type: 'change', key, value };
  }
  const select = /^(?:edit|change|update|select|choose|fill in|fill) (?:the )?(.+)$/i.exec(text);
  if (select) {
    const key = keyFor(select[1]);
    return key ? { type: 'select', key } : /^(?:change|update) /i.test(text) ? null : clarify();
  }
  const replace = /^replace (.+?) with (.+)$/i.exec(text);
  if (replace) {
    let [, from, to] = replace;
    if (/\swith\s/i.test(to)) return clarify();
    if (monthPrefix.test(from)) {
      from = dayOfMonth(from);
      to = dayOfMonth(to);
      if (!from || !to) return clarify('Give one current date and one new date.');
    }
    return replaceOnce(fields, selected, from, to);
  }
  return null;
}
