// The planner can name a tool. It never supplies a route, profile ID, record
// field, or text to speak. Keep all context inside this selection's notebook.
import { intent, recipient } from './intent.js';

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

// Resolve "the second one" against the last displayed choices only. A spoken
// or typed name still needs an explicit tap on the labelled profile.
export function choiceReply(text, choices, people) {
  if (!choices.length) return;
  const name = text
    .toLowerCase()
    .trim()
    .replace(/[.?!,]+$/, '')
    .replace(/^(?:for |what about |how about |let's do )?(?:the )?/, '')
    .replace(/,? please$/, '');
  const ordinal = /^(first|second|third|fourth|fifth)(?: one)?$/.exec(name);
  if (ordinal) return choices[['first', 'second', 'third', 'fourth', 'fifth'].indexOf(ordinal[1])];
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

export async function plan(text, session, tools, previous, api, signal) {
  const scope = scopeOf(session);
  const target = recipient(text, scope);
  const local = intent(text, scope);
  if (local?.tool === 'blocked') return local;
  // Never forward another person's name to the planner for disambiguation.
  if (target?.pick) return { tool: local?.tool || 'ask', ...target };
  if (local) return local;
  // The existing draft parsers work on literal, final user input only. Keep
  // draft words out of the model and stop at the same editor as Home.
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
    const p = await api('/api/understand', { text, previous, consent: true }, signal);
    if (
      (Object.hasOwn(tools, p.tool) || responses.has(p.tool)) &&
      typeof p.pick === 'boolean' &&
      typeof p.search === 'string' &&
      p.search.length <= 80 &&
      ['off', 'assisted', 'unavailable'].includes(p.ai)
    )
      return { tool: p.tool, pick: p.pick, search: p.search, ai: p.ai };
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

// Accept an explicit day, month and year. Never infer a timezone or replace
// ranges, relative cutoffs or multiple dates.
export function dateReply(question, reply) {
  if (!canSupplyDate(question)) return;
  reply = reply
    .toLowerCase()
    .replace(/^(?:on |check )/, '')
    .replace(/[.?!]$/, '');
  const spoken = /^([a-z]+) (?:the )?(\d\d?)(?:st|nd|rd|th)?,? (\d{4})$/.exec(reply);
  if (spoken) {
    const month = months.indexOf(spoken[1]) + 1;
    reply = [spoken[3], String(month).padStart(2, '0'), spoken[2].padStart(2, '0')].join('-');
  }
  if (!/^\d{4}-\d\d-\d\d$/.test(reply)) return;
  const d = new Date(reply);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== reply) return;
  const updated = question.replace(relative, () => reply);
  if (updated.length <= 800) return updated;
}
