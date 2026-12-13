// Model proposals name scoped tools and controls, never executable selectors.
import { contextRequest, intent, recipient } from './intent.js';

export function scopeOf(session) {
  return { people: session.children, current: session.child, selfId: session.selfId };
}

export function toolsFor(session, member) {
  const f = session.features;
  const tools = {
    notes: ['Notes', 'NotebookPen', 'notes'],
    handoff: ['Handoff', 'HandHeart', 'handoff-notes'],
    priorities: ['What needs my attention?', 'Search'],
    ask: ['Ask Florence', 'MessageCircle', 'ask-record'],
    today: ['Home', 'House', 'today'],
  };
  if (f.pdfForms || f.ledger) tools.documents = ['Documents', 'FolderClosed', 'documents'];
  if (member.edit) tools.note = ['Add a note', 'PenLine', 'type'];
  if (f.voice) tools.settings = ['Voice settings', 'Settings2', 'services'];
  if (f.mail) {
    tools.mail = ['Email', 'Mail', 'mail'];
    tools.compose = ['Write email', 'PenLine', 'mail-write'];
  }
  if (f.ledger) {
    tools.calendar = ['Calendar', 'CalendarDays', 'calendar'];
    tools.appointment = ['Add appointment', 'Plus', 'calendar-new'];
    tools.reminders = ['Reminders', 'Clock3', 'followups'];
    tools.profile = ['Personal details', 'User', 'profile'];
    if (member.id !== session.selfId) tools.circle = ['Care circle', 'UsersRound', 'circle'];
  }
  return tools;
}

const responses = new Set(['help', 'hello', 'blocked', 'clarify', 'children']);

// Both typed and hands-free results use the same source and scope checks.
export function checkedPassages(result, child) {
  const evidence = result.evidence || {};
  if (result.decision === 'answer' && !Object.keys(evidence).length) throw Error();
  const sources = new Map(result.sources.map((n) => [n.id, n]));
  const ordered = result.briefing ? result.sources.map((n) => n.id) : Object.keys(evidence);
  return [
    ...ordered.flatMap((id) => [
      { id, quote: evidence[id] },
      ...(result.briefing?.more?.[id] || []).map((quote) => ({ id, quote, continuation: true })),
    ]),
    ...(result.related || []).map((r) => ({ ...r, related: true })),
  ].map((p) => {
    const n = sources.get(p.id);
    if (!n || n.child !== child || !p.quote || !n.text.includes(p.quote)) throw Error();
    return { ...p, n };
  });
}

// Resolve names and positions against this turn's authorized list only.
export function choiceReply(text, choices, people) {
  if (!choices.length) return;
  const name = text
    .toLowerCase()
    .trim()
    .replace(/[.?!,]+$/, '')
    .replace(/^(?:(?:yo|hey|okay|ok|florence|please|yeah)[, ]+)+/, '')
    .replace(/^(?:(?:choose|select|pick|open|go with|switch to|for|what about|how about|let's do) )?(?:the )?/, '')
    .replace(/,? please$/, '');
  const ordinal = /^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?: one| person| profile| care recipient)?$/.exec(name);
  if (ordinal) return choices['first second third fourth fifth sixth seventh eighth ninth tenth'.split(' ').indexOf(ordinal[1])];
  const index = /^(?:(?:person|profile|number) )?(\d+)$/.exec(name);
  if (index) return choices[Number(index[1]) - 1];
  const matches = choices.filter(({ person }) => {
    const full = people.find((p) => p.id === person)?.name.toLowerCase();
    return full && (name === full || name === full.split(' ')[0]);
  });
  if (matches.length === 1) return matches[0];
}

export function asksForSource(text) {
  const question = text
    .toLowerCase()
    .replace(/[?.!]+$/, '')
    .replace(/^(?:can you |please )/, '');
  return (
    /^(?:show|open|view)(?: me)? (?:the |that |its )?(?:original|source|source note)$/.test(
      question,
    ) ||
    /^(?:who (?:wrote|recorded|said|entered)|when was|when did) (?:that|it|this)(?: recorded| entered| happen)?$/.test(
      question,
    ) ||
    /^where did (?:you find (?:that|it)|that come from)$/.test(question)
  );
}

export async function plan(text, session, tools, previous, api, signal, topics = [], chat = null) {
  if (session.features.ai && chat) {
    try {
      const step = await api('/api/understand', {text, previous, consent:true, ...chat}, signal);
      if (step.person != null && !session.children.some(p => p.id === step.person))
        return {tool:'unavailable'};
      if (step.turn && step.turn.answer !== (step.answer || step.prompt)) delete step.turn;
      return step;
    } catch (error) {
      if (signal.aborted || [401,403,409].includes(error.status)) throw error;
      return {tool:'unavailable'};
    }
  }
  const section = contextRequest(text);
  if (section) {
    const result = await api('/api/context', {section}, signal);
    return {tool: 'reply', answer: result.answer, ...(result.turn ? {turn: result.turn} : {})};
  }
  const scope = scopeOf(session);
  const target = recipient(text, scope);
  const local = intent(text, scope);
  // Offline and older non-conversation callers still use the local parser.
  if (local?.tool === 'blocked') return local;
  if (target?.pick) return { tool: local?.tool || 'ask', ...target };
  if (local) return target?.person ? {...local, person: target.person, pick: false} : local;
  if (
    /^(?:(?:please|could you|can you|would you)[, ]+)*(?:add|take|make|write|draft|compose|new|create|start|record|book|schedule|arrange|plan|set up)\b/i.test(
      text,
    )
  ) {
    const draft = mobileAssistant.command(text, FlorenceControl.parse);
    if (['note', 'compose', 'appointment'].includes(draft.type) && draft.value)
      return { tool: draft.type, literal: draft.value };
  }
  if (!session.features.ai) return { tool: 'ask' };
  try {
    const p = await api(
      '/api/understand',
      { text, previous, consent: true, ...(topics.length ? { topics } : {}) },
      signal,
    );
    if (
      (Object.hasOwn(tools, p.tool) || responses.has(p.tool)) &&
      typeof p.pick === 'boolean' &&
      typeof p.search === 'string' &&
      p.search.length <= 80 &&
      ['off', 'assisted', 'unavailable'].includes(p.ai)
    ) {
      const step = { tool: p.tool, pick: p.pick, search: p.search, ai: p.ai };
      if (p.person != null) {
        if (!session.children.some(person => person.id === p.person)) return {tool:'unavailable'};
        step.person = p.person;
      }
      if (
        p.ai === 'assisted' &&
        !p.pick &&
        p.tool === 'ask' &&
        Number.isInteger(p.reference) &&
        p.reference >= 0 &&
        p.reference < topics.length
      )
        step.reference = p.reference;
      return step;
    }
  } catch (error) {
    if (signal.aborted || [401, 403, 409].includes(error.status)) throw error;
  }
  return { tool: 'ask', ai: 'unavailable' };
}

const relative = /\b(?:today|tomorrow|yesterday)\b/gi;
const months =
  'january february march april may june july august september october november december'.split(
    ' ',
  );

export function canSupplyDate(question) {
  if (!question || question.match(relative)?.length !== 1) return false;
  const withoutClock = question.replace(/\b(?:\d{1,2}(?::\d\d)?\s*[ap]\.?m|\d\d:\d\d)\b/gi, '');
  return !/\d|\b(?:since|before|after|until|between|last|week|month|year)\b/i.test(withoutClock);
}

const ordinals = (
  'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth ' +
  'thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'
).split(' ');
ordinals.push(...ordinals.slice(0, 9).map((day) => 'twenty-' + day), 'thirtieth', 'thirty-first');

// Accept an explicit day, month and year. Never infer a timezone or replace
// ranges, relative cutoffs or multiple dates.
export function dateReply(question, reply) {
  if (!canSupplyDate(question)) return;
  reply = reply
    .toLowerCase()
    .replace(/^(?:on |check )/, '')
    .replace(/[.?!]$/, '');
  const spoken = /^([a-z]+) (?:the )?(\d\d?(?:st|nd|rd|th)?|[a-z]+(?:[ -][a-z]+)?),? (\d{4})$/.exec(
    reply,
  );
  if (spoken) {
    const month = months.indexOf(spoken[1]) + 1;
    const day = parseInt(spoken[2], 10) || ordinals.indexOf(spoken[2].replace(' ', '-')) + 1;
    reply = [spoken[3], String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
  }
  if (!/^\d{4}-\d\d-\d\d$/.test(reply)) return;
  const d = new Date(reply);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== reply) return;
  const updated = question.replace(relative, () => reply);
  if (updated.length <= 800) return updated;
}
