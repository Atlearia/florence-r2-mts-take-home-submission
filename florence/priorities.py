"""Caregiver briefing. Keep the human handoff and machine suggestions distinct."""

import re

# Match the whole request. In particular "should I know" is a request for a
# briefing only in these forms, never an exception for a treatment question.
_REQUEST = re.compile(
    r"(?:(?:please |can you |could you |please can you )?(?:tell me |show me |give me )?)"
    r"(?:what (?:is |are |looks |seems )?(?:most )?(?:important|substantial|significant|"
    r"urgent|worth knowing|critical|the big stuff|the main thing)|"
    r"what (?:matters(?: most)?|stands out|needs? (?:my |our )?attention|"
    r"should (?:i|we) (?:know|focus on|be aware of|keep an eye on|pay attention to|look out for)|"
    r"do (?:i|we) need to (?:know|watch for|keep an eye on|be aware of|pay attention to|focus on)|"
    r"am i walking into|can(?:'t|not) (?:i|we) miss)|"
    r"(?:is there )?(?:anything|something|any(?:thing)? else) (?:important|urgent|i should know|"
    r"i need to know|i (?:can(?:'t|not) (?:afford to )?|shouldn't )miss|to flag|worth mentioning)|"
    r"(?:(?:what (?:are|is) )?(?:the |my |our |any )?(?:top |key |main )?"
    r"(?:priorities|highlights|concerns|takeaways|important notes|open items|"
    r"briefing|handoff|handover|shift (?:briefing|handoff|change)))|"
    r"catch me up(?: on the (?:important stuff|highlights))?|brief me|"
    r"(?:summarize|summarise) (?:all )?(?:the |my )?notes|"
    r"(?:what are )?(?:the )?(?:main|important|key) (?:things|points|updates)"
    r"(?: i (?:should|need to) know)?|"
    r"(?:is there )?anything (?:that )?needs? (?:my |our )?attention|"
    r"(?:give me )?(?:a )?(?:quick )?(?:summary|rundown|overview)(?: of (?:all )?(?:the )?notes)?)"
    r"(?: (?:in|from|across|on|out of) (?:all )?(?:of )?(?:the |these |my |our )?"
    r"(?:notes|records|care notes|file|chart))?"
    r"(?: (?:right now|for (?:my |the |our )?(?:next )?(?:shift|handoff|handover)|"
    r"before (?:my shift|(?:i|we) (?:take over|start (?:my |our |the )?shift))))?"
)


def requested(query, name=None):
    query = " ".join(query.strip(" ?.!,").replace("what's", "what is").split())
    query = re.sub(r"^(?:hey )?florence,? ", "", query)
    if name:
        query = re.sub(r" (?:for|about) " + re.escape(name) + r"$", "", query)
        query = query.replace(" " + name + "'s notes", " the notes")
    query = re.sub(
        r"^(?:i'm |i am )(?:taking over|starting my shift)"
        r"(?: in (?:\d+|a few|five|ten|fifteen|twenty|thirty) minutes?)?[,.!]? ",
        "",
        query,
    )
    return bool(_REQUEST.fullmatch(query))


# Editorial cues for offline discovery. These do not establish urgency, a
# diagnosis, whether a task remains due, or that anything is safe.
_FOLLOWUP = re.compile(
    r"\b(?:still needs?|awaiting|pending|unconfirmed|unresolved|not yet|not (?:booked|arranged)|"
    r"on hold|postponed|needs? clarification|(?:paused|held|delayed|waiting) (?:until|for)|"
    r"(?:is|are|remain|remains) (?:incomplete|outstanding|unverified|unavailable)|"
    r"(?:has|have|is|are) yet to|(?:requires?|needs?) (?:verification|confirmation)|"
    r"(?:reports?|sources?|records?|accounts?) (?:disagree|conflict|differ)|"
    r"needs? (?:a |to )?(?:call|confirm\w*|arrang\w*|review|check|follow[ -]?up)|"
    r"call back|deadline|due (?:by|on|before|next|this|today|tomorrow|tonight)|"
    r"needs? (?:a |your |our )?signature|(?:by|before) (?:noon|midnight|\d+)|"
    r"(?:unless|until) (?:someone|we|they|i|you|staff)\b.{0,32}\b(?:call\w*|ring\w*|phone\w*|confirm\w*|sign\w*)|"
    r"(?:pickup|dropoff|appointment|ride|transport) .{0,48}\b(?:\d{1,2}:\d\d|\d{1,2}\s*[ap]\.?m)|"
    r"(?:only|no|without (?:a|an)) (?:driver|escort|aide|replacement|backup|interpreter)|"
    r"(?:replacement|delivery|equipment|loaner|transport) (?:is |has )?(?:still|delayed|unavailable|missing)|"
    r"please (?:call|bring|check|confirm|arrange|return|pack|send|record|verify|obtain))\b"
)
_CHANGE = re.compile(
    r"\b(?:no longer|cancelled|canceled|rescheduled|moved (?:from|to)|"
    r"changed (?:from|to)|unusual for|unlike (?:her|him|them|usual)|"
    r"(?:stopped|sat down|had to stop|needed) (?:to |a )?(?:rest|break)|"
    r"(?:more|less|worse|harder|longer) than (?:usual|normal)|"
    r"(?:new|worse|worsening) (?:symptom|concern|pain|rash|cough)|"
    r"missed (?:a |the )?(?:dose|appointment|ride))\b"
)
_BENEFIT = re.compile(
    r"\b(?:helped (?:\w+ )?(?:settle|calm|cope|relax|communicate)|"
    r"(?:settled|calmed down) (?:with|after)|"
    r"(?:helped|worked well) (?:at|during|with|for)|"
    r"(?:helped|enabled|made it possible) (?:\w+ )?(?:to )?(?:communicate|tell|express|participate|join))\b"
)
_UNCERTAIN_SUPPORT = re.compile(
    r"\b(?:not|never|no|unsure|uncertain|unclear|possibly|might|maybe|"
    r"seemed|doubt|whether|without|failed|incorrect|retracted|\w+n't)\b|\?"
)
_CLOSED = re.compile(
    r"\b(?:no (?:further )?(?:follow[ -]?up|action|changes?|concerns?)|"
    r"already (?:done|completed|returned)|issue resolved|no need to|"
    r"(?:no|without) (?:new|worsening)|not (?:been )?(?:cancelled|canceled|rescheduled|due)|"
    r"(?:does not|doesn't|no longer) need|no signature (?:needed|required)|"
    r"(?:call[ -]?back|follow[ -]?up|request) (?:was |is |has been )?(?:completed|closed))\b"
)
_NEAR_TERM = re.compile(
    r"\b(?:this (?:morning|afternoon|evening|shift)|today|tonight|before noon|right now)\b",
    re.IGNORECASE,
)
_OPEN_REVIEW = re.compile(
    r"\b(?:(?:is|are|remain|remains) (?:incomplete|outstanding|unresolved|unconfirmed)|"
    r"still needs?|pending|awaiting|has yet to confirm|on hold|paused for clarification)\b",
    re.IGNORECASE,
)


def signal(text):
    if _CLOSED.search(text):
        return None
    if _FOLLOWUP.search(text):
        return "followup"
    if _CHANGE.search(text):
        return "change"
    if reported_benefit(text) or re.search(r"\bto (?:settle|calm down)\b", text):
        return "support"
    return None


def reported_benefit(text):
    return bool(_BENEFIT.search(text) and not _UNCERTAIN_SUPPORT.search(text))


def mandatory_cue(text):
    # Keep an explicit outstanding need even on an empty ranking. Ordinary
    # keywords alone are too noisy when a later entry has resolved the task.
    return bool(
        re.search(
            r"\bstill needs? (?:to be |a |an )|"
            r"\b(?:asked|needs?|please|must|required|deadline)\b[^.!?\n]{0,90}"
            r"\b(?:by|before) (?:noon|midnight|\d+|today|tomorrow|tonight)\b|"
            r"\b(?:pickup|drop[ -]?off|ride|transport|bus|van|appointment|visit|session) "
            r"(?:(?:was|is|has been) )?cancel(?:l)?ed\b",
            text,
            re.IGNORECASE,
        )
    )


_CONTACT = re.compile(
    r"\b(call|email|contact)(ed)? ([\w' -]{2,64}?)"
    r"(?: (?:by|before) (?:noon|midnight|\d{1,2}(?::\d\d)?(?: [ap]m)?))?"
    r" (?:about|regarding) ([\w' -]{3,80})(?:[.!?]|$)"
)
_COMPLETION = re.compile(
    r"\b(?:closed the (?:request|case)|(?:case|request|task) (?:is |was )?"
    r"(?:closed|completed)|no (?:further )?action (?:is )?(?:needed|required))\b"
)


def contact_key(text):
    """Identify a narrow, explicit contact request or its reported completion."""
    matches = list(_CONTACT.finditer(text))
    if len(matches) != 1:
        return None
    match = matches[0]
    action, completed, recipient, subject = match.groups()
    if len(subject.split()) < 2 or re.search(r"\b(?:and|or|but|if|unless)\b", subject):
        return None
    if completed:
        if not _COMPLETION.search(text) or re.search(
            r"\b(?:not|never|unsure|unknown|unconfirmed|possibly|pending|if|unless|disputed)\b",
            text,
        ):
            return None
    elif (
        match.end() != len(text.strip())
        or match.start()
        and text[: match.start()] != "please "
    ):
        return None
    return (action, recipient, subject), bool(completed)


def choose(notes, passages, cues, conflicts, ranked, assisted, event_days):
    """Return source-bound labels and spans. A rank can never remove a pin."""
    # Passages may overlap. Use the most relevant one for each revision.
    first = {}
    for index in ranked:
        first.setdefault(passages[index][0], index)
    fallback = {}
    for index, (key, _) in enumerate(passages):
        if key not in fallback or (index in cues and fallback[key] not in cues):
            fallback[key] = index

    rows = []
    positions = {i: pos for pos, i in enumerate(ranked)}
    # Give one reported benefit the lead among routine items. Other supports
    # keep their ordinary rank so they cannot displace all the changed plans.
    benefit = next(
        (
            key
            for key in dict.fromkeys([*first, *fallback])
            if key not in conflicts
            and notes[key]["kind"] == "routine"
            and notes[key].get("pin") != "review"
            and cues.get(index := first.get(key, fallback[key])) == "support"
            and reported_benefit(passages[index][1].casefold().replace("’", "'"))
        ),
        None,
    )
    for key, index in fallback.items():
        note = notes[key]
        pin = note.get("pin")
        index = first.get(key, index)
        if key in conflicts:
            reason, group = "conflict", 0
        elif pin == "review" and (key in first or not assisted):
            reason, group = pin, 1
        elif (
            note["kind"] == "health"
            and not pin
            and (key in first or (not assisted and index in cues))
        ):
            reason, group = cues.get(index, "suggested"), 1
        elif key == benefit:
            # In a routine handoff lead with what was reported to work.
            # A strategy someone merely attempted has no such priority boost.
            reason, group = pin or "support", 2
        elif key in first and not pin:
            reason, group = cues.get(index, "suggested"), 3
        elif pin == "review":
            reason, group = pin, 4
        elif pin in ("pinned", "handoff"):
            reason, group = pin, 5 if pin == "pinned" else 6
        elif index in cues and (not assisted or mandatory_cue(passages[index][1])):
            reason, group = cues[index], 3
        else:
            continue
        quote = passages[index][1]
        if key in conflicts:
            quote = note["text"]
        rows.append((group, positions.get(index, len(ranked)), key, quote, reason))

    latest = max(event_days.values(), default=None)

    def priority(row):
        group, position, key, quote, _ = row
        # Preserve a visible place for explicit gaps among the health and
        # review passages. An activity description can otherwise bury them.
        if group == 1 and _OPEN_REVIEW.search(quote):
            return group, -1, position
        if group not in (1, 3) or position < len(ranked):
            return group, position, 0
        # Within an unranked tier, put concrete changes and commitments
        # before recurring supports and undifferentiated flags.
        signal = cues.get(fallback[key])
        local = {"followup": 0, "change": 0, "support": 1}.get(signal, 2)
        # A past note's "today" must not outrank a newer event.
        if (
            latest
            and event_days.get(key) == latest
            and signal == "followup"
            and _NEAR_TERM.search(quote)
        ):
            local = -1
        return group, position, local

    rows.sort(key=priority)
    evidence = {key: quote for _, _, key, quote, _ in rows}
    reasons = {key: reason for _, _, key, _, reason in rows}
    # Separate distant passages in a long note instead of joining them with
    # invented prose or silently losing the second issue.
    more = {}
    for index in dict.fromkeys([*ranked, *cues]):
        key, quote = passages[index]
        if assisted and index not in positions and not mandatory_cue(quote):
            continue
        if (
            key in evidence
            and quote not in evidence[key]
            and quote not in more.get(key, [])
        ):
            more.setdefault(key, []).append(quote)
    return evidence, reasons, [key for key in evidence if key in first], more
