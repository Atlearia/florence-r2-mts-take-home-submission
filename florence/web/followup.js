// Interpret short replies from the current conversation only. The caller resolves
// people and sources first, then submits a fresh question under the current grant.
// Never accept a note, answer, transcript history or generated prose as a lookup.
import { intent } from './intent.js';

const update =
  /^(?:any(?:thing)? (?:new|different|updates?|news|changes?|changed|to report)|anything|what(?:'?s| is) (?:up|new|going on|changed|been happening|the latest)|what (?:has )?changed|what did i miss|(?:about|on) what|what about|updates?)$/i;
const more =
  /^(?:anything else|what else|tell me more|more (?:on that|about (?:that|it))|go on|keep going|same (?:thing|topic)|that (?:one|topic))$/i;
const overview =
  /^(?:everything|all of (?:it|them)|in general|overall|(?:a |an |the )?(?:quick |general |overall )?(?:overview|summary|briefing|rundown|highlights|big picture))$/i;
const day =
  /\b(?:today|yesterday|tomorrow|\d{4}-\d\d-\d\d|(?:january|february|march|april|may|june|july|august|september|october|november|december) (?:the )?\d\d?(?:st|nd|rd|th)?(?:,? \d{4})?)\b/gi;
const part = /\b(?:morning|afternoon|evening|night)\b/gi;
const tools = new Set(['calendar', 'mail', 'documents', 'notes']);
const command =
  /^(?:ask|text|message|e-?mail|contact|remind|take|make|get|move|remove|send|write|compose|schedule|book|bring|pull|add|start|create|update|save|confirm|record|choose|edit|go|set|change|read|play|call|allow|grant|open|show|give|tell|check|find|look|delete|approve|share|cancel|switch|draft|run|stop)\b/i;
const independent =
  /\b(?:i|we|you|what|when|where|why|who|how|which|do|did|can|could|would|should|is|are|was|were|all|every|everything|and|or|then|instead|yes|no|that|this|thing|source|another|other|someone|everyone)\b/i;

function ask(question) {
  return question.length <= 800 ? { kind: 'ask', question } : null;
}

// Change just one explicit time qualifier. Keep negation, units, the subject,
// and unrelated dates or clocks intact. The server validates event dates.
function changeTime(lookup, qualifier, pattern) {
  if (
    /\b(?:since|until|between|before|after|through|from|last|this|next|week|month|year|ago)\b|\d\/\d/i.test(
      lookup,
    ) ||
    (pattern === part && /\d:\d|\d\s*[ap]\.?m\b/i.test(lookup))
  )
    return null;
  const old = lookup.match(pattern) || [];
  if (old.length > 1) return null;
  if (old.length) {
    if (/\d{4}/.test(old[0]) && !/\d{4}/.test(qualifier)) return null;
    return ask(lookup.replace(pattern, () => qualifier));
  }
  const preposition =
    pattern === part
      ? qualifier === 'night'
        ? ' at '
        : ' in the '
      : /\d/.test(qualifier)
        ? ' on '
        : ' ';
  return ask(lookup.replace(/[?.!]+$/, '') + preposition + qualifier + '?');
}

export function followUp(text, state = {}) {
  if (typeof text !== 'string' || text.length > 800 || !text.trim()) return null;
  const turn = text
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(
      /^(?:(?:all right|alright|ok(?:ay)?|so|well|uh+|um+|hey|florence|please|just|and|actually|i mean)\b[, !?.…]+)+/i,
      '',
    )
    .replace(/[.!?…]+$/, '')
    .replace(/,? (?:please|thanks|thank you)$/i, '');
  const opener = turn
    .replace(
      /^(?:is there|are there|do (?:we|i|you) have|have there been|got|(?:could you |can you )?tell me) /i,
      '',
    )
    .replace(/ (?:at all|lately|recently|for me)$/i, '');
  if (update.test(opener)) return { kind: 'topic' };
  const topic = state?.topic === true;
  const lookup =
    typeof state?.lookup === 'string' && state.lookup.length <= 800 ? state.lookup.trim() : '';
  // Declining a suggested subject must release it, so a later “yes” cannot
  // inadvertently run the declined search.
  if (
    topic &&
    /^(?:no|nope|nah|not (?:that|that one)|(?:no[, ]+)?something else|a different topic|another topic)$/i.test(
      turn,
    )
  )
    return { kind: 'different' };
  if (
    topic &&
    /^(?:i (?:do not|don't) know|i'm not sure|not sure|no idea|like what|what do you mean)$/i.test(
      turn,
    )
  )
    return { kind: 'suggest' };
  if (more.test(turn)) {
    if (!lookup || intent(lookup) || /\b(?:all|every|everything)\b/i.test(lookup))
      return { kind: 'topic' };
    return ask(lookup.replace(/[?.!]+$/, '') + '? Show all related notes.');
  }
  const response =
    topic || lookup ? turn.replace(/^(?:(?:no|nope|sorry)[, ]+)?i (?:meant|mean) /i, '') : turn;
  if (topic && overview.test(response.replace(/^(?:i don't know[, ]+)?(?:maybe |just )*/i, '')))
    return { kind: 'priorities' };

  const subject = response.replace(
    /^(?:(?:what|how) about |(?:what(?:'?s| is) new|anything new|any (?:news|updates?|changes?)) (?:on|about|with) |about |regarding )/i,
    '',
  );
  if (lookup && !intent(lookup)) {
    const date = subject.replace(/^on /i, '');
    if (date.match(day)?.[0] === date) return changeTime(lookup, date, day);
    const time = subject.replace(/^(?:in |at )?(?:the |that )?/i, '').toLowerCase();
    if (time.match(part)?.[0] === time) return changeTime(lookup, time, part);
  }
  // A bare noun phrase is useful in response to "About what?" but must not
  // hijack a new question, command, multi-person request or quoted instruction.
  if (!topic && subject === turn) return null;
  if (!/^\p{L}[\p{L}\p{M}-]*(?: \p{L}[\p{L}\p{M}-]*){0,6}$/u.test(subject)) return null;
  const local = intent(subject);
  if (local) {
    if (response !== turn || local.pick || local.search || !topic || !tools.has(local.tool))
      return null;
    if (
      !/^(?:the |my )?(?:calendar|schedule|appointments|agenda|mail|emails?|inbox|messages|documents|files|forms|paperwork|pdfs|notes|care notes)$/i.test(
        subject,
      )
    )
      return null;
    return { kind: 'tool', tool: local.tool };
  }
  if (command.test(subject) || independent.test(subject)) return null;
  return ask('What do the notes say about ' + subject + '?');
}
