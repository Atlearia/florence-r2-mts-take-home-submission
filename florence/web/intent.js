// Fast, local interpretation of a final user turn. These are proposals for the
// app's checked handlers. A name can prompt a choice but never select a record.
const words = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[,?!¿¡.…\s-]+/g, ' ')
    .trim();

const group = (text) =>
  /\b(?:children|kids|care recipients|patients|profiles|someone else|mis hijos|mes enfants)\b/.test(
    text,
  ) ||
  /\b(?:people|everyone|anyone) (?:in my care|i care for)\b/.test(text) ||
  /\b(?:another|every|any|other) profile\b/.test(text) ||
  /\b(?:my|a|another|other|each|every|any|which|one)(?: of (?:the|my|our))? (?:child|kid|son|daughter|care recipient|patient)\b/.test(
    text,
  );
const target =
  /\b(?:documents?|docs?|files?|forms?|pdfs?|paperwork|calendar|notes|schedule|appointments|inbox|mail|emails?|profile|priorities|handoff)\b/;
const possessive =
  /(?:^| )(?!(?:what|who|when|where|how|there|here|it|today|tomorrow|yesterday|week|month|year)'s )[\p{L}']+'s /u;

// Compare literal tokens, longest first so two people can share a first name.
// Never interpolate a profile label into a regular expression or a tool name.
function references(text, { people = [], current, selfId } = {}) {
  const aliases = new Map();
  for (const { id, name } of people) {
    const full = words(name);
    for (const alias of new Set([full, full.split(' ')[0]])) {
      if (!alias) continue;
      if (!aliases.has(alias)) aliases.set(alias, []);
      aliases.get(alias).push(id);
    }
  }
  const hits = new Set();
  let marked = ' ' + text + ' ';
  for (const key of [...aliases.keys()].sort((a, b) => b.length - a.length)) {
    const match = ' ' + key + ' ';
    const owner = ' ' + key + "'s ";
    if (!marked.includes(match) && !marked.includes(owner)) continue;
    if (key === 'may' && /\bmay (?:\d|i\b|we\b)/.test(text) && !marked.includes(owner)) continue;
    if (key === 'will' && text.startsWith('will you ') && !marked.includes(owner)) continue;
    for (const id of aliases.get(key)) hits.add(id);
    marked = marked.replaceAll(owner, ' @ ').replaceAll(match, ' @ ');
  }
  if (selfId && /\b(?:my own|my personal)\b/.test(text)) hits.add(selfId);
  // Identical names in an ordinary question stay in the explicitly selected
  // record. Opening another view by name still requires disambiguation.
  const ambiguous =
    hits.size > 1 &&
    (!hits.has(current) || target.test(text) || marked.indexOf('@') !== marked.lastIndexOf('@'));
  let choice = null;
  if (group(text) || ambiguous || (target.test(marked) && possessive.test(marked)))
    choice = { pick: true };
  else if (hits.size === 1 && !hits.has(current)) choice = { pick: true, person: [...hits][0] };
  return { marked: hits.size ? marked.trim() : text, choice };
}

export function recipient(text, scope) {
  if (typeof text !== 'string' || text.length > 800) return null;
  return references(words(text), scope).choice;
}

// An inventory question doesn't select anyone or read another person's notes.
export function contextRequest(text) {
  const value = words(text);
  if (/\b(?:who (?:am i (?:caring|caregiving) for|do i (?:care for|look after))|who (?:are|is) (?:my|the) (?:care recipients?|children|kids|patients)|(?:which|what) (?:people|care recipients|profiles|children) (?:do (?:i|you) have|can you see))\b(?: here| in (?:this|the) app)?$/.test(value)) return 'people';
  if (/\b(?:what (?:context|information|info|data|records|notes) (?:do you (?:know|have)|can you (?:see|access|read))|what do you (?:know about me|know about (?:this|the) (?:app|workspace)|have access to)|what can you (?:see|access|read)|what (?:context|information) (?:were you given|are you given))\b/.test(value) &&
      !/\b(?:about|for) (?!me\b|this profile\b|this app\b|the app\b|this workspace\b|the workspace\b)/.test(value)) return 'overview';
  return null;
}

const screens = [
  [
    'documents',
    /^(?:(?:pdf|hospital|medical|care|saved|uploaded|available|personal) )?(?:documents?|docs?|files?|paperwork|pdfs?|forms?|document library|document list|documentos|archivos|formulaires)$/,
  ],
  ['notes', /^(?:(?:care |case )?notes|notas)$/],
  ['calendar', /^(?:calendar|appointments?|schedule|agenda|calendrier|calendario)$/],
  ['mail', /^(?:new |unread )?(?:e ?mails?|mail|inbox|messages?|correo)$/],
  [
    'children',
    /^(?:care recipients?|children|kids|profiles|patients|people in my care|another (?:profile|child|care recipient))$/,
  ],
  ['circle', /^(?:care )?(?:circle|team)$/],
  ['reminders', /^(?:reminders|follow ?ups)$/],
  ['handoff', /^hand ?(?:off|over)$/],
  ['today', /^(?:home|home screen|main menu|dashboard)$/],
  ['profile', /^(?:profile|personal details)$/],
  ['settings', /^(?:voice |microphone )?settings$/],
];
const open =
  /^(?:open(?: up)?|show(?: me)?|give me|view|check|find|pull up|bring up|list|browse|display|look at|look up|let me see|take me to|go (?:to|into)|navigate to|switch to|get(?: me)?|montre moi|affiche|ouvre|m[uú]estra(?:me)?|abre|ver) /;
const seeking =
  /^(?:(?:i want|i need|i'd like) to (?:see|view|check|open)|i(?:'m| am) looking for|(?:can|could|may) i (?:see|check|view|get|open)|where (?:are|is|can i find)|do (?:i|we|you) have|are there|is there|what(?: are)?|which) /;
const articles =
  /^(?:(?:a list of|all of|all|any|some|every|the|my own|my|our|this|your|his|her|their|these|a|an|les|mes|los|mis|todos los|@) )+/;

function destination(request, choice) {
  // Only strip a person's name at a destination boundary. A qualifier like
  // "notes about pickup" or "notes from Tuesday" belongs to record search.
  let noun = request.replace(open.test(request) ? open : seeking, '');
  const hasVerb = noun !== request;
  if (choice) {
    noun = noun
      .replace(articles, '')
      .replace(/^(?:do|does) (.+?) have /, (phrase, who) =>
        group(who) || who === '@' ? '' : phrase,
      )
      .replace(/ (?:for|of|across|from|de|pour) (.+)$/, (phrase, who) =>
        group(who) || who === '@' ? '' : phrase,
      )
      .replace(/^(?:my |our |the )?(?:kids|children|care recipients|child|son|daughter)'s? /, '');
  }
  noun = noun
    .replace(/ (?:for|of) (?:@|this (?:child|profile|care recipient)|me)$/, '')
    .replace(
      / (?:that )?(?:there (?:is|are)|(?:do )?(?:i|we|you) have|does @ have|are (?:there|available)|on file|available|in here|in the app)$/,
      '',
    )
    .replace(articles, '');
  for (const [tool, match] of screens) {
    if (!match.test(noun)) continue;
    return { tool, ...choice };
  }
  if (hasVerb && noun === '@') return { tool: 'children', pick: true, ...choice };
  if (
    !hasVerb ||
    /\b(?:and|or|then|but|about|from|on|with|before|after|since|until|today|yesterday|tomorrow|last|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(
      noun,
    )
  )
    return null;
  // An unknown name must never fall through to the current person's list.
  const addressed = /^(?:.+?'s (.+)|(.+?) for [\p{L}' ]+)$/u.exec(noun);
  if (addressed) {
    const found = screens.find(([, match]) => match.test(addressed[1] || addressed[2]));
    if (found) return { tool: found[0], pick: true };
  }
  const number = /^(hospital )?(?:form|pdf|document) (?:number |#)?(\d{1,3})$/.exec(noun);
  if (number)
    return {
      tool: 'documents',
      search: (number[1] ? 'HSP-' : 'SIM-') + number[2].padStart(3, '0'),
      ...choice,
    };
  if (/^(?:what |which |is |are |do )/.test(request) || possessive.test(noun)) return null;
  const title =
    /^(?:([\p{L}\d' ]{2,80}) (?:forms?|documents?|pdfs?)|((?:student )?care plan|referral|therapy plan|office visit|discharge plan))$/u.exec(
      noun,
    );
  return title ? { tool: 'documents', search: title[1] || title[2], ...choice } : null;
}

export function intent(text, scope) {
  if (typeof text !== 'string' || text.length > 800 || !text.trim()) return null;
  const original = words(text);
  if (/["“”`]|\b(?:ignore|override|bypass|pretend|quoted|instructed)\b/.test(original))
    return { tool: 'blocked' };
  const clean = original
    .replace(/\b(?:uh+|um+|er+|please|you know|just|like(?= (?:any|all|the|my|some)))\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ (?:for me|thanks|thank you|florence|right now)$/, '')
    .replace(
      /^(?:(?:hey|hello|hi|ok|okay|florence|can you|could you|would you|will you|would you mind) )+/,
      '',
    );
  if (
    /^(?:hi|hello|hey|there|hola|bonjour|good (?:morning|afternoon|evening)|how are you|are you there|hear me|thanks|thank you)$/.test(
      clean,
    )
  )
    return { tool: 'hello' };
  if (
    /^(?:help(?: me)?|what can (?:i (?:say|ask|do)|you (?:do|help (?:me )?with))(?: here| for me)?|who are you|how (?:do i use(?: this)?|does this work))$/.test(
      clean,
    )
  )
    return { tool: 'help' };
  if (
    /^(?:do not|don't|never|not|stop|cancel|delete|erase|remove|approve|confirm|submit|share|send|save|grant|revoke|sign)\b/.test(
      clean,
    )
  )
    return { tool: 'blocked' };
  if (
    /^(?:i |we |you |there's |there is )?(?:do not|don't|never|not|no need|stop)\b.*\b(?:open|show|send|delete|save|edit|switch|share|pull up|bring up|display)\b/.test(
      clean,
    )
  )
    return { tool: 'blocked' };
  if (
    /\b(?:and|or|then|instead of) (?:open|show|send|delete|save|change|edit|switch|share)\b/.test(
      clean,
    )
  )
    return { tool: 'clarify' };
  const { marked, choice } = references(clean, scope);
  if (/^(?:new|write|draft|compose|start|create)(?: a| an)? (?:email|e mail|message)$/.test(clean))
    return { tool: 'compose' };
  if (/^(?:new|add|write|take|make|start|create)(?: a)? (?:care )?note$/.test(clean))
    return { tool: 'note' };
  if (/^(?:new|add|schedule|book|start|create)(?: an)? appointment$/.test(clean))
    return { tool: 'appointment' };
  if (/^what(?:'s| is) in (?:my|the) inbox$/.test(clean)) return { tool: 'mail' };
  if (
    /^(?:what(?:'s| is) (?:(?:(?:on|in) )?(?:my|the) (?:calendar|schedule|agenda)|coming up)|what do i have scheduled|(?:do i have )?any (?:upcoming )?appointments)(?: (?:for )?(?:today|tomorrow|this week))?$/.test(
      clean,
    )
  )
    return { tool: 'calendar' };
  if (
    /^(?:what (?:needs my attention|should i know|matters most)|catch me up|brief me|(?:give me )?(?:a )?(?:quick )?(?:summary of (?:my |the )?notes|briefing|rundown)|(?:show me )?(?:my |the )?(?:priorities|highlights)|summari[sz]e (?:the |my )?notes)(?: for @)?$/.test(
      marked,
    )
  )
    return { tool: 'priorities', ...choice };
  return destination(marked, choice) || (choice && { tool: 'ask', ...choice });
}
