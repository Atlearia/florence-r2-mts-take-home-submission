// A single conversation for voice and text, owned by the authorized notebook.
// Old messages are for reading only. Only questions, never note text or old
// actions, can supply context for a fresh, authorized lookup.
import {
  asksForSource,
  canSupplyDate,
  checkedPassages,
  choiceReply,
  dateReply,
  plan,
  scopeOf,
  toolsFor,
} from './assistant.js';
import { contextRequest, intent, recipient } from './intent.js';
import { cleanTurn } from './voice-ui.js';
import { followUp } from './followup.js';

const general = ['documents', 'notes', 'calendar', 'mail'];
const byPerson = new Set([...general, 'handoff', 'reminders']);
const vague =
  /^(?:(?:uh+|um+|hey|please|just|florence|can you|could you|would you|i mean|well|so|like|do|that|the|thing|something|you know|there|one|it|for me|pull up|show me|open|anything|what|huh|sorry|again|repeat|say|yeah|okay|no|yes)\b[\s,.?!]*)+$/i;
const reset =
  /^(?:new chat|start (?:a )?new (?:chat|conversation)|start over|clear (?:this |the )?(?:chat|conversation))[.!?]*$/i;
const stamp = (value) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const highlights = {
  review: 'Needs review',
  pinned: 'Pinned support',
  handoff: 'Next shift',
  conflict: 'Compare reports',
  change: 'Possible change',
  followup: 'Check follow-up',
  support: 'Possible support',
  suggested: 'AI suggestion',
};

function bubble({ text, scope }) {
  return (
    '<div class="talk-reply">' +
    (scope ? '<span class="talk-scope">' + esc(scope) + '</span>' : '') +
    esc(text) +
    '</div>'
  );
}
function said({ words, spoken }) {
  if (!words || (spoken && !account.captions())) return '';
  return '<p class="talk-question"><span class="sr">You </span>' + esc(words) + '</p>';
}

export function createConversation({
  api,
  member,
  session,
  label,
  current,
  openTool,
  voice,
  filters,
}) {
  const tools = toolsFor(session, member);
  const messages = [];
  let capture, draftOpen = () => false;
  let context = {},
    pending,
    revisionStamp,
    change = 0;
  const latest = () => messages.at(-1);
  const clear = (keepTurn = false) => {
    if (!keepTurn) change++;
    revisionStamp = null;
    messages.length = 0;
    context = {};
    pending = null;
  };
  const dismissOffer = () => {
    if (context.offer) context = {};
  };
  function redact() {
    for (const message of messages) {
      if (!message.hits?.length) continue;
      message.hits = [];
      message.record = null;
      message.scope = '';
      message.text = 'The record changed. Ask again to see the current sources.';
    }
    revisionStamp = null;
    if (page !== 'ask-record' && $('.fc-turn article'))
      $('.fc-turn').textContent = 'The record changed. Ask again to see the current sources.';
    draw();
  }
  async function check(signal) {
    const stamp = revisionStamp;
    const { kind, cutoff } = filters();
    const result = await api(
      '/api/check',
      stamp
        ? { revisionStamp: stamp, kind, as_of: cutoff ? new Date(cutoff).toISOString() : null }
        : {},
      signal,
    );
    if (
      stamp &&
      stamp === revisionStamp &&
      !signal?.aborted &&
      current() &&
      result.unchanged !== true
    )
      redact();
    return result;
  }
  function choices(names = general) {
    return (
      '<div class="ask-tools">' +
      names
        .filter((key) => Object.hasOwn(tools, key))
        .map((key) => link('assistant-' + key, tools[key][0], tools[key][1]))
        .join('') +
      '</div>'
    );
  }
  function sources(entry, interactive = false) {
    const { record, hits, expand } = entry;
    if (!hits?.length) return '';
    const brief = record.briefing;
    return hits
      .map(({ quote, n, related, continuation }, i) => {
        const name =
          session.username && n.author === session.actor
            ? session.displayName || session.username
            : n.author;
        const reason = brief?.reasons?.[n.id];
        const badge = related ? 'Related only' : continuation ? 'Same note' : highlights[reason];
        const pick =
          brief && !continuation && brief.selected.includes(n.id) && reason !== 'suggested';
        return (
          '<article>' +
          (badge ? '<b>' + esc(badge) + '</b>' : '') +
          (pick ? ' <small>AI pick</small>' : '') +
          '<blockquote>' +
          esc(quote) +
          '</blockquote>' +
          (!(interactive && page === 'ask-record') || expand
            ? '<details' +
              (expand && interactive ? ' open' : '') +
              '><summary>Source ' +
              (i + 1) +
              '</summary><small>' +
              esc(name) +
              '<br>Event · ' +
              esc(stamp(n.occurred)) +
              '<br>Entered · ' +
              esc(stamp(n.recorded)) +
              '<br>Revision · ' +
              esc(n.id) +
              '</small>' +
              '<p>' +
              esc(n.text) +
              '</p></details>'
            : '') +
          (interactive && page === 'ask-record'
            ? link('passage-' + i, 'View source ' + (i + 1), 'FileText')
            : '') +
          '</article>'
        );
      })
      .join('');
  }
  function history() {
    return messages
      .slice(0, -1)
      .map(
        (entry) =>
          '<section class="talk-past">' +
          said(entry) +
          bubble(entry) +
          sources(entry) +
          '</section>',
      )
      .join('');
  }
  function options(entry) {
    const { record } = entry;
    return (
      sources(entry, true) +
      entry.extra +
      (voice && record?.readable && page === 'ask-record'
        ? link('play-answer', 'Listen to this excerpt', 'Volume2')
        : '')
    );
  }
  // The transcript isn't a live region. Announce only a neutral completion
  // notice so a screen reader doesn't unexpectedly read a care record aloud.
  function draw() {
    if (!current() || document.hidden || page !== 'ask-record' || !$('#ask-log')) return;
    const entry = latest();
    $('#ask-start').hidden = !!entry;
    $('#ask-start').inert = !!entry;
    $('#ask-log').hidden = !entry;
    $('#ask-history').innerHTML = history();
    $('#ask-user').innerHTML = entry ? said(entry) : '';
    $('#ask-response').innerHTML = entry ? bubble(entry) : '';
    $('#ask-options').innerHTML = entry ? options(entry) : '';
    $('#ask-text').placeholder = entry ? 'Ask a follow-up…' : 'Message Florence…';
    if (entry) $('#ask-current').scrollIntoView({ block: 'nearest' });
  }
  async function resume() {
    if (!latest()) return;
    const view = generation,
      version = change;
    try {
      await check();
      if (view === generation && version === change) draw();
    } catch {
      if (current() && view === generation) clear();
    }
  }
  function action(key) {
    const entry = latest();
    if (!entry) return;
    if (/^person-\d+$/.test(key)) return pending?.choices[Number(key.slice(7))];
    if (context.offer === key) return { tool: key, search: context.search, draft: context.draft };
    if (Object.hasOwn(tools, key)) return { tool: key };
  }
  async function choose(key) {
    const item = action(key);
    if (!item || draftOpen()) return;
    const view = generation,
      version = change;
    await check();
    if (!current() || document.hidden || view !== generation || version !== change || draftOpen()) return;
    if (!item.draft) ledgerControl.stop();
    pending = null;
    context = {};
    if (latest()) latest().extra = '';
    draw();
    if (item.draft) return ledgerControl.dispatch(item.draft);
    await openTool(item.tool, item.person, item.search);
  }
  async function talk(input, signal, host = null, lookupOnly = false, command = null, spoken = !!host, approval = null, resumed = null) {
    const words = input.replace(
      /^(?:(?:hey|please|can you|could you)[, ]+)*ask florence(?:[, ]+(?:about|for))?[, ]+/i,
      '',
    );
    let view = generation;
    const version = ++change;
    const active = () =>
      current() &&
      !signal.aborted &&
      !document.hidden &&
      view === generation &&
      version === change &&
      (!host || host.isConnected);
    const prior = context;
    let scope = '';
    function reply(text, cue, extra = '', next = {}, data = {}) {
      if (!active()) return;
      context = next;
      const display = resumed || (spoken && !account.captions()) ? '' : input;
      const entry = { words: display, spoken, text, cue, scope,
        extra: draftOpen() ? '' : extra, question: next.lookup, ...data };
      // Only the latest message carries live controls or a note playback grant.
      if (latest()) {
        latest().extra = '';
        if (latest().record) latest().record = { briefing: latest().record.briefing };
      }
      messages.push(entry);
      if (messages.length > 32) messages.shift();
      for (const old of messages.filter(entry => entry.turn).slice(0, -6)) delete old.turn;
      if (page === 'ask-record') draw();
      else if (host) {
        const earlier =
          messages.length > 1
            ? '<details class="talk-history"><summary>Earlier messages · ' +
              (messages.length - 1) +
              '</summary><div></div></details>'
            : '';
        host.innerHTML =
          bubble(entry) + options(entry) + earlier + link('chat-reset', 'New chat', 'Plus');
        const previous = host.querySelector('.talk-history');
        if (previous)
          previous.ontoggle = () => {
            if (active()) previous.lastElementChild.innerHTML = previous.open ? history() : '';
          };
        host.scrollTop = 0;
      }
      $('#announce').textContent = 'Florence replied.';
      const narration = data.introduction?.audible ? data.introduction : data.turn;
      return { cue, ...(narration?.audible && spoken ? {turn:narration} : {}) };
    }
    // Use the same response path for every tool result. This request can
    // produce prose only. It has no controls to invoke or writes to approve.
    async function finish(outcome) {
      if (!active()) return;
      const {kind, cutoff} = filters();
      const state = capture({signal, spoken, input});
      const answer = await plan(input, session, tools, null, api, signal, [], {
        channel: spoken ? 'speech' : 'text',
        screen: page,
        view: {...state.view, note_kind:kind, as_of:cutoff || undefined},
        recent: messages.flatMap(entry => entry.turn ? [entry.turn] : []),
        outcome,
      });
      if (active() && answer.tool === 'reply') return answer.turn;
    }
    async function afterAction(tool, result, switched = false) {
      if (result?.cue === 'readback' || !current() || signal.aborted || document.hidden ||
          change !== version) return result;
      // A completed navigation can replace the rendering. Bind the answer to
      // the destination, then discard it if another change intervenes.
      view = generation;
      if (!active()) return result;
      const outcome = {
        tool, switched,
        status: tool === 'press' ? 'dispatched' : 'returned',
        feedback: typeof result === 'string' ? result.slice(0,400) : result?.cue,
      };
      const turn = await finish(outcome);
      if (!active()) return;
      if (!turn) return result;
      // A source remains the active evidence even when a control opens it.
      if (latest()?.hits?.length && tool === 'source') {
        if (host) host.innerHTML = bubble({text:turn.answer});
        return {cue:'screen', turn};
      }
      return reply(turn.answer, 'screen', '', {general:true}, {turn});
    }
    function pick(step, repeat = false) {
      const tool = step.ai === 'assisted' || step.tool === 'pdfEdit' || byPerson.has(step.tool) ? step.tool : 'talk';
      const people = session.children.filter(
        (p) => p.id !== session.selfId || p.id === step.person,
      );
      if (!people.length)
        return reply('Which tool would you like to use here?', 'topic', choices());
      if (step.person)
        people.sort((a, b) => Number(b.id === step.person) - Number(a.id === step.person));
      const search = tool === 'ask' ? input : step.search;
      pending = { tool, person: step.person, search, request: input,
        choices: people.map((p) => ({ person: p.id, tool, search })) };
      const prompt = repeat
        ? 'Which person? Say a name or a list position.'
        : step.person
          ? 'I put the matching name first. Say choose that person or another name.'
          : tool === 'documents'
            ? 'Whose documents would you like to see?'
            : tool === 'talk'
              ? 'Who are we talking about?'
              : 'Who should I look that up for?';
      return reply(
        step.prompt || prompt,
        repeat
          ? 'again'
          : step.person
            ? 'selectPerson'
            : tool === 'documents'
              ? 'whoseDocuments'
              : 'whose',
        '<div class="ask-people">' +
          people
            .map((person, i) =>
              row(
                (spoken && page !== 'ask-record' ? 'talk-' : 'assistant-') + 'person-' + i,
                'User',
                label(person),
              ),
            )
            .join('') +
          '</div>',
        {},
        {turn: step.turn},
      );
    }
    const topicOptions =
      page === 'ask-record' ? ['priorities', 'calendar', 'mail', 'documents'] : general;
    function topic() {
      const examples = [
        'the care notes',
        tools.calendar && 'your calendar',
        tools.mail && 'your inbox',
      ].filter(Boolean);
      const subject = /^What do the notes say about ([\p{L}\p{M} -]{1,50})\?$/u.exec(
        prior.lookup || '',
      )?.[1];
      const prompt = subject
        ? 'Do you mean ' + subject.replace(/^The /, 'the ') + ', or something else?'
        : prior.lookup
          ? 'Do you mean the same topic, or something else?'
          : examples.length > 1
            ? 'What would you like an update on? I can check ' +
              examples.slice(0, -1).join(', ') +
              ' or ' +
              examples.at(-1) +
              '.'
            : 'What would you like an update on? You can name a topic or ask for a quick overview.';
      return reply(prompt, prior.lookup ? 'sameTopic' : 'updates', choices(topicOptions), {
        ...prior,
        proposed: null,
        topic: true,
        offer: null,
      });
    }
    function retry() {
      const clue = [
        ['documents', /\b(?:files?|paperwork|docs?|forms?|pdfs?)\b/i],
        ['calendar', /\b(?:visit|appoint|calend|diary)/i],
        ['notes', /\b(?:note|record)/i],
        ['mail', /\b(?:e-?mail|mail|inbox)/i],
      ].find(([key, pattern]) => tools[key] && pattern.test(words));
      if (clue) return offer(clue[0]);
      return reply('Could you say that again?', 'again', choices(), { ...prior, offer: null });
    }
    function offer(tool, search, draft) {
      const text =
        tool === 'mail'
          ? 'Would you like to open Email?'
          : tool === 'calendar'
            ? 'Want me to open your calendar?'
            : 'Did you mean ' + tools[tool][0] + '?';
      return reply(
        text,
        tool === 'mail' ? 'offerMail' : tool === 'calendar' ? 'offerCalendar' : 'confirmTool',
        choices([tool]),
        { ...prior, topic: false, offer: tool, search, draft, previous: tool },
      );
    }

    await check(signal);
    if (!active()) return;
    if (session.features.ai && resumed)
      return afterAction(resumed.tool, resumed.result, true);
    if (session.features.ai && lookupOnly)
      return lookup({tool:'ask'}, words, {});
    if (session.features.ai) {
      // Speech, the Home keyboard and Ask share this path, even during a choice,
      // a document edit or a review. Capture the view before awaiting inference.
      const screen = capture({signal, spoken, approval, command, input});
      const previous = pending;
      const {kind, cutoff} = filters();
      const step = await plan(input, session, tools, prior.previous || null, api, signal, [], {
        channel: spoken ? 'speech' : 'text',
        screen: page,
        view: {
          ...screen.view,
          pending_request: previous?.request,
          choices: previous?.choices.map(c => c.person).slice(0, 100) || [],
          previous_lookup: prior.lookup || prior.date || undefined,
          note_kind: kind,
          as_of: cutoff || undefined,
          sources: latest()?.hits?.length || 0,
          readable: !!voice && !!latest()?.record?.readable,
        },
        recent: messages.flatMap(entry => entry.turn ? [entry.turn] : []),
        pending_tool: previous?.tool || null,
        pending_person: previous?.person || null,
      });
      if (!active()) return;
      pending = null;
      if (latest()) latest().extra = '';
      const decision = await screen.confirm();
      if (decision !== null || !active()) return decision;
      if (step.reason === 'invalid_response' || step.tool === 'withheld') {
        const turn = await finish({
          tool:step.tool, status:'failed',
          feedback:step.tool === 'withheld' ? 'No verified source could be displayed.' :
            'The proposed operation did not match the available controls. No change was made.',
        });
        if (turn) return reply(turn.answer, 'screen', '', prior, {turn});
      }
      if (step.tool === 'unavailable')
        return reply('I couldn’t reach the conversation service. Please try again.', 'unavailable', '', prior);
      if (step.tool === 'withheld')
        return reply('I couldn’t verify that. You can check the record here.', 'abstain', choices(['notes']));
      if (step.tool === 'reply') {
        if (!step.outcome) return reply(step.answer, 'screen', '', {general:true}, {turn:step.turn});
        // Only send result metadata. The authoritative listing or saved
        // excerpt stays local and never becomes conversational speech.
        const introduction = await finish(step.outcome);
        const text = introduction ? introduction.answer + '\n\n' + step.answer : step.answer;
        return reply(text, 'screen', '', {general:true}, {turn:step.turn, introduction});
      }
      if (step.tool === 'new_chat') {
        clear();
        draw();
        host?.replaceChildren();
        return {cue:'ready'};
      }
      if (step.pick) {
        if (!step.turn) {
          const turn = await finish({tool:step.tool, status:'needs_input', prompt:'person'});
          if (!active()) return;
          if (turn) return pick({...step, turn, prompt:turn.answer});
        }
        return pick(step);
      }
      const filtered = (cutoff || kind !== 'all') && ['notes', 'handoff'].includes(step.tool);
      if (step.tool === 'ask' || step.tool === 'priorities' || filtered) {
        const query = filtered ? (step.tool === 'notes' ? 'List all notes' : 'List handoff notes') :
          step.tool === 'priorities' ? 'What needs my attention?' :
          (step.search === 'pending' && previous?.tool === 'ask' && previous.request) ||
          (step.search === 'previous' && (prior.lookup || prior.date)) || step.search || input;
        if (step.person && step.person !== member.id) {
          return screen.execute({...step, tool:'ask', search:query});
        }
        return lookup(step, query, {revisit:step.search === 'previous'});
      }
      context = {};
      const result = await screen.execute(step);
      return afterAction(step.tool, result);
    }
    if (reset.test(words)) {
      clear();
      draw();
      if (host) host.replaceChildren();
      return { cue: 'ready' };
    }
    const section = contextRequest(words) || (asksAboutAccess(words) && 'overview');
    if (section) {
      const result = await api('/api/context', {section}, signal);
      if (!active()) return;
      pending = null;
      return reply(result.answer, 'screen', '', {general: true}, {turn: result.turn});
    }
    const target = recipient(words, scopeOf(session));
    const local = intent(words, scopeOf(session));
    if (!pending && spoken && session.features.pdfForms && /^edit (?:this |the |a )?(?:document|form|pdf|file)\b/i.test(cleanTurn(words)))
      return pick({tool:'pdfEdit', search:'edit document'});
    if (pending) {
      const pointed = /^(?:(?:yo|okay|hey|please|yeah)[, ]+)*(?:choose|pick|select|use) (?:that|this) (?:person|one|profile)[.!]?$/i.test(words);
      const choice = choiceReply(words, pending.choices, session.children) ||
        (pointed
          ? pending.choices.find(c => c.person === pending.person) ||
            (pending.choices.length === 1 ? pending.choices[0] : null) : null);
      const confirmed = choice || (/^(?:yes|yeah|yep|sure|that's (?:her|him|the one)|that is (?:her|him))[.!]?$/i.test(words.trim()) &&
        pending.choices.find(c => c.person === pending.person));
      if (confirmed) {
        pending = null;
        context = {};
        if (latest()) latest().extra = '';
        return openTool(confirmed.tool, confirmed.person, confirmed.search, spoken);
      }
      if (pointed) return pick(pending, true);
      pending = null;
      if (latest()) latest().extra = '';
      if (/^(?:cancel|never ?mind|forget (?:it|that)|stop asking|leave it)[.!]?$/i.test(words.trim()))
        return reply('Okay. What would you like to do?', 'unchanged', '', {general:true});
    }
    if (
      prior.offer &&
      /^(?:yes|yeah|yep|sure|that one|go ahead|open it),?(?: please)?[.!]?$/i.test(words)
    ) {
      if (spoken) {
        context = {};
        if (latest()) latest().extra = '';
        if (prior.draft) return ledgerControl.dispatch(prior.draft);
        return openTool(prior.offer, member.id, prior.search, true);
      }
      context = {};
      await openTool(prior.offer, member.id, prior.search);
      return 'Opened ' + tools[prior.offer][0];
    }
    if (prior.offer && /^(?:no|nope|nah)(?:,? (?:thanks|thank you))?[.!]?$/i.test(words))
      return reply('Okay, I’ll leave that closed.', 'unchanged');
    if (session.features.pdfForms && member.id !== session.selfId && !target?.pick &&
        /^(?:(?:hey|florence|please|can you|could you)[, ]+)*(?:change|edit|set|update|replace) (?:the )?(?:bus|appointment) date\b/i.test(words)) {
      if (spoken) return openTool('pdfChange', member.id, words, true);
      return openTool('pdfChange', member.id, words);
    }
    if (spoken && !target?.pick && ['note', 'appointment', 'compose'].includes(command?.type) &&
        Object.hasOwn(tools, command.type) && (local?.tool !== 'blocked' ||
          (command.type === 'compose' && /^send (?:an? )?email to /i.test(words))))
      return offer(command.type, '', command);
    const repeat =
      /^(?:(?:please|could you|can you|would you) )?(?:repeat(?: that| it)?|say (?:that|it) again|what did you say)(?:,? please)?[.!?]*$/i.test(
        words,
      );
    if (repeat && prior.date) return reply('Which date should I check?', 'date', '', prior);
    if (/^(?:hey|(?:(?:hey|hello|hi)[, ]+)?florence)[.!?]*$/i.test(words))
      return reply('I’m listening. What would you like to do?', 'ready', '', {
        ...prior,
        offer: null,
      });
    const revisit =
      prior.lookup && (repeat || asksForSource(words) || /^(?:the )?source[.!?]?$/i.test(words));
    const date = dateReply(prior.date, words);
    const same =
      prior.topic &&
      (prior.proposed || prior.lookup) &&
      /^(?:yes[, ]+)?(?:(?:the )?same(?: (?:one|topic|thing))?|that|it|yes|yeah|yep|sure|go ahead),?(?: please)?[.!?]*$/i.test(
        words,
      );
    const next =
      !(prior.general || revisit || date || same || lookupOnly || target?.pick || local?.tool === 'blocked') &&
      followUp(words, prior);
    if (next?.kind === 'topic') return topic();
    if (next?.kind === 'different' || next?.kind === 'suggest') {
      return reply(
        next.kind === 'different'
          ? 'Okay, what did you have in mind?'
          : 'We could start with a quick overview of the care notes. Want me to check?',
        next.kind === 'different' ? 'topic' : 'confirmTool',
        choices(topicOptions),
        next.kind === 'different'
          ? { topic: true }
          : { topic: true, proposed: 'What needs my attention?' },
      );
    }
    if (!session.features.ai && !next && !revisit && !same && vague.test(words)) return retry();
    const step =
      lookupOnly || revisit || same || date || next?.kind === 'ask'
        ? { tool: 'ask' }
        : next?.kind === 'priorities'
          ? { tool: 'priorities' }
          : next?.kind === 'tool'
            ? { tool: next.tool }
            : await plan(words, session, tools, prior.previous || null, api, signal);
    if (!active()) return;
    const tool = next?.kind === 'tool' && next.tool === 'notes' ? 'priorities' : step.tool;
    if (tool === 'reply')
      return reply(step.answer, 'screen', '', { general: true, previous: prior.previous }, { turn: step.turn });
    if (tool === 'unavailable')
      return reply('I can’t reach the conversation service right now. You can still use the app and search notes.', 'screen', '', prior);
    if (tool === 'withheld')
      return reply('I couldn’t verify that reply. Would you like to open the care notes?', 'abstain',
        choices(['notes']), {offer: 'notes'});
    if (tool === 'blocked') return reply('I haven’t made any changes.', 'unchanged', choices());
    if (
      step.pick ||
      tool === 'children' ||
      (!step.person && member.id === session.selfId &&
        session.children.length > 1 &&
        /\b(?:he|him|his|she|her|hers)\b/i.test(words))
    )
      return pick(step);
    if (tool === 'hello')
      return reply('I’m listening. What would you like to do?', 'ready', '', {
        ...prior,
        offer: null,
      });
    if (tool === 'help')
      return reply(
        'You can ask about a note, check your day or find a document.',
        'help',
        choices(),
      );
    if (tool === 'clarify' || !Object.hasOwn(tools, tool)) return retry();
    const { kind, cutoff } = filters();
    const filtered = (cutoff || kind !== 'all') && ['notes', 'handoff'].includes(tool);
    if (!filtered && !['ask', 'priorities'].includes(tool)) {
      context = { previous: tool };
      if (step.literal) return ledgerControl.dispatch({ type: tool, value: step.literal });
      const oneDocument = tool === 'documents' && session.features.pdfForms &&
        (/\b(?:document|form|file|pdf)\b/i.test(words) || !!step.search);
      return openTool(oneDocument ? 'pdfEdit' : tool, step.person || member.id,
        oneDocument ? 'open ' + (step.search || 'document') : step.search, spoken);
    }
    if (step.person && step.person !== member.id)
      return openTool('ask', step.person, words, spoken);
    const question =
      date ||
      (same && prior.proposed) ||
      ((revisit || same) && prior.lookup) ||
      next?.question ||
      (tool === 'priorities'
        ? 'What needs my attention?'
        : filtered
          ? tool === 'notes'
            ? 'List all notes'
            : 'List handoff notes'
          : words);
    return lookup(step, question, {next, revisit, same, repeat});

    async function lookup(step, question, {next, revisit, same, repeat}) {
      const {kind, cutoff} = filters();
      const tool = step.tool;
      if (!question || question.length > 800) return retry();
      const result = await api(
        '/api/ask',
        {
          question,
          kind,
          as_of: cutoff ? new Date(cutoff).toISOString() : null,
          ai: session.features.ai,
        },
        signal,
      );
      if (!active()) return;
      const hits = checkedPassages(result, member.id);
      if (hits.length) {
        if (revisionStamp && result.revisionStamp !== revisionStamp) redact();
        revisionStamp = result.revisionStamp;
      }
      const brief = result.briefing;
      scope = [
        label(member),
        kind !== 'all' && kind + ' notes',
        result.as_of && 'History through ' + stamp(result.as_of),
        brief && brief.checked + (brief.checked === 1 ? ' note checked' : ' notes checked'),
      ]
        .filter(Boolean)
        .join(' · ');
      const outage =
        result.ai === 'partial'
          ? 'AI checked only part of the record. '
          : result.ai === 'unavailable'
            ? 'AI search was unavailable. '
            : step.ai === 'unavailable'
              ? 'AI routing was unavailable. '
              : '';
      const ids = hits.map((hit) => hit.id).sort();
      const changed =
        revisit && prior.ids && (ids.length !== prior.ids.length || ids.some((id, i) => id !== prior.ids[i]));
      const prefix =
        (changed ? 'The matches changed. Please check the current sources. ' : '') + outage;
      const cue =
        result.prompt ||
        { conflict: 'conflict', review: 'review' }[result.decision] ||
        (brief?.incomplete
          ? 'incomplete'
          : result.decision === 'answer'
            ? 'found'
            : hits.length
              ? 'screen'
              : 'miss');
      const lookup = { lookup: question, ids, previous: tool };
      if (session.features.ai) {
        const turn = await finish({
          tool, status:result.prompt ? 'needs_input' : 'displayed',
          decision:result.decision, prompt:result.prompt || undefined,
          sources:hits.length, incomplete:!!(brief?.incomplete || outage),
        });
        if (!active()) return;
        if (hits.length) {
          await check(signal);
          if (!active() || revisionStamp !== result.revisionStamp) return;
        }
        if (turn) {
          const date = result.prompt === 'date' && canSupplyDate(question);
          const picker = date && page === 'ask-record'
            ? '<div class="fields"><label>Event date<input id="ask-day" type="date"></label></div>' +
              link('assistant-day', 'Check this date', 'CalendarDays') : '';
          const warning = ['review','conflict'].includes(result.decision) || brief?.incomplete
            ? result.text + '\n\n' : '';
          return reply(prefix + warning + turn.answer, 'screen', picker,
            {...lookup, date:date ? question : null},
            {turn, hits, record:result, expand:revisit && !changed});
        }
      }
      if (result.prompt === 'date') {
        const can = canSupplyDate(question);
        const prompt = can
          ? 'Which date should I check?'
          : 'Could you include the date and topic in your question?';
        const picker =
          can && page === 'ask-record'
            ? '<div class="fields"><label>Event date<input id="ask-day" type="date"></label></div>' +
              link('assistant-day', 'Check this date', 'CalendarDays')
            : '';
        return reply(outage + prompt, 'date', picker, { date: can ? question : null });
      }
      if (result.prompt === 'topic') return topic();
      if (brief && !hits.length && result.decision === 'abstain') {
        const prompt = brief.incomplete
          ? result.text
          : 'I didn’t find anything to highlight in these notes.';
        return reply(
          prefix + prompt + ' Was there a particular event you had in mind?',
          cue,
          choices(['notes', 'documents']),
          { topic: true },
        );
      }
      if (!hits.length && !brief && result.decision === 'abstain' && !result.prompt) {
        if (
          !outage &&
          !session.features.ai &&
          !next &&
          !revisit &&
          !/^(?:what|when|where|who|did|is|are|was|were|has|have|tell|show|find|search|how)\b/i.test(
            question,
          )
        )
          return retry();
        const suggest =
          step.search && step.search.toLowerCase() !== words.toLowerCase() ? step.search : '';
        const missing = result.text.includes('any notes for this profile')
          ? 'I couldn’t find any notes with these search options. Would you like to check somewhere else?'
          : 'I couldn’t find a match in these notes. Do you remember a date or another detail?';
        return reply(
          prefix + missing,
          'miss',
          (suggest ? link('assistant-search', 'Search notes for “' + suggest + '”', 'Search') : '') +
            choices(['notes', 'documents']),
          { ...lookup, miss: true },
          { suggest },
        );
      }
      const unchanged =
        prior.ids?.length &&
        prior.ids.length === ids.length &&
        ids.every((id, i) => id === prior.ids[i]);
      const intro =
        brief?.incomplete || result.prompt === 'incomplete'
          ? result.text
          : result.decision === 'abstain' && hits.length
            ? 'These might be related. I couldn’t confirm the answer.'
            : result.decision !== 'answer'
              ? result.text
              : brief
                ? 'Here’s what stood out. Check the notes for anything I missed.'
                : unchanged && (same || next?.kind === 'ask')
                  ? 'I found the same ' +
                    (hits.length === 1 ? 'note.' : 'notes.') +
                    ' Want to check a different day?'
                  : revisit && !repeat
                    ? 'Here’s the source information.'
                    : 'Here’s what I found.';
      const coverage = brief && result.ai === 'off' ? ' Local checks only.' : '';
      return reply(prefix + intro + coverage, cue, '', lookup, {
        hits,
        record: result,
        expand: revisit && !repeat && !changed,
      });
    }
  }
  return {
    connect: (adapter, editing) => { capture = adapter; draftOpen = editing; },
    resumeAction: (tool, result, signal, host, spoken) =>
      talk(tool, signal, host, false, null, spoken, null, {tool,result}),
    talk,
    clear,
    latest,
    draw,
    resume,
    check,
    choose,
    choices,
    dismissOffer,
    choosing: () => !!pending,
    general: () => !!context.general,
    awaitingReply: () =>
      !!context.offer || !!(context.topic && (context.lookup || context.proposed)),
    pendingDate: () => context.date,
    hasTopic: () => !!context.topic,
  };
}
