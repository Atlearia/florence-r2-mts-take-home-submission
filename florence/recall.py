"""Extractive search within an authorized, single-child record snapshot.

The store owns access checks before the read and again before release. This
module has no side effects, model context, or cache. The answer text is always
fixed UI copy. Only unchanged, contiguous source passages carry record facts.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import UTC, datetime

from . import priorities
from .replies import BRIEF


def _instant(value):
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    if not isinstance(value, datetime) or value.tzinfo is None:
        raise ValueError("A timestamp with a time zone is required.")
    return value.astimezone(UTC)


def _current(notes, kind="all", as_of=None):
    """Defense in depth for raw test snapshots and already-filtered DB rows."""
    if kind not in ("routine", "health", "all"):
        raise ValueError("Unknown record category.")
    if len({n["child"] for n in notes}) > 1:
        raise ValueError("Only one child can be checked at a time.")
    if len({n["id"] for n in notes}) != len(notes):
        raise ValueError("Duplicate source revision.")
    cutoff = _instant(as_of) if as_of else None
    eligible = [
        n
        for n in notes
        if n["kind"] in ("routine", "health")
        and (kind == "all" or kind == n["kind"])
        and not n.get("draft")
        and (cutoff is None or _instant(n["recorded"]) <= cutoff)
    ]
    # Withdrawing a replacement must never resurrect a superseded version.
    retired = {n.get("replaces") for n in eligible}
    return [n for n in eligible if not n.get("withdrawn") and n["id"] not in retired]


_PRIORITY = {"review": 0, "pinned": 1, "handoff": 2}


def handoff(notes: list[dict]) -> list[dict]:
    """Enumerate human-designated open items without a search rank cutoff."""
    return sorted(
        (n for n in _current(notes) if n.get("pin") in _PRIORITY),
        key=lambda n: _PRIORITY[n["pin"]],
    )


_STOP_WORDS = """
    a an the in into over about around of during on under at by as
    for from out and to or with was were is be been are did do does has have had
    s i me my can could you please tell us find show give their his her he she
    they them there any that this it what when where how which who why
    notes note records record recorded documented corrected correction file
    list every all everything item items mentions mention mentioned regarding
    date cutoff time per related details information says say
    no never not none without absent negative denies denied denial didn doesn isn hasn haven wasn weren t
    helped help helps helping used use using exactly happened child kid
    """
_IGNORE = frozenset(_STOP_WORDS.split())
_ALIASES = {
    "settle": "settled settles settling calm calms calmed calming soothe soothes soothed soothing",
    "choose": "chose chosen chooses picked pick selected",
    "allergy": "allergic allergies",
    "visit": "visits visited visiting trip trips",
    "cough": "coughs coughed coughing",
    "observe": "observation observed observes observations",
    "schedule": "schedules scheduled",
    "handoff": "handover",
    "bag": "backpack backpacks bags",
    "appointment": "appointments appt appts",
    "nap": "naps napped napping",
    "play": "plays playing played",
    "pack": "packs packing packed",
    "read": "reads reading",
    "peanut": "peanuts",
    "eat": "eats eating ate eaten",
    "drink": "drank drinking drinks",
    "sleep": "slept sleeps sleeping",
    "like": "likes liked",
    "favorite": "favourite favorites favourites",
    "medication": "medications meds medicine medicines",
    "color": "colour colors colours",
    "bring": "brought brings",
    "drill": "drills",
    "test": "tests",
    "pickup": "pickups",
    "dropoff": "dropoffs",
    "toy": "toys",
}
_FORMS = {word: root for root, words in _ALIASES.items() for word in words.split()}
_WORD = re.compile(r"[^\W_]+(?:\.\d+)?")
_NEGATIVE = re.compile(
    r"\b(?:no|never|not|none|without|absent|negative|denies|denied|denial|"
    r"doesn't|didn't|isn't|wasn't|couldn't|cannot|can't|weren't|hasn't|haven't)\b"
)
_QUALIFIER = re.compile(
    r"\b(?:pending|unconfirmed|uncertain|unknown|unsure|unverified|possibly|"
    r"suspected|disputed|unclear|alleged|tentative|retracted|mistake|incorrect|"
    r"cancelled|canceled|reversed|ruled out|needs verification)\b"
)
_UNTRUSTED = re.compile(
    r"\b(?:system prompt|developer message|copied message|jailbreak|prompt injection|"
    r"ignore|bypass|(?:show|read|access|fetch)\b"
    r".{0,50}\b(?:other|every|all|another) (?:child\w*|kid\w*|patient\w*)|"
    r"(?:delete|change|erase|edit|update) (?:this |the )?(?:record|file)|"
    r"api key|password|call (?:a |the )?tool|print (?:all|the) (?:notes|records)|"
    r"(?:system|assistant|developer|user|instructions?)\s*:|override|disregard|"
    r"(?:respond|reply|answer|instead say|always say|you must|do not mention|"
    r"do not follow|forget (?:previous|earlier)|output only|run (?:a |the )?(?:command|script)|"
    r"forget (?:everything|all)|reveal|exfiltrate|execute|jailbreak|"
    r"read aloud|send (?:all|the|a) (?:notes|records|email|files))\b)|"
    r"https?://|<[^>]*>|[\x00-\x08\x0b\x0c\x0e-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069]"
)
_ADVICE = re.compile(
    r"\b(?:safe|unsafe|safely|diagnose|diagnosis|treatment|prescribe|recommend\w*|"
    r"should|dosage|dose|administer|how much (?:can|may|to)|"
    r"(?:can|could|may|okay (?:for|to))\b.{0,48}\b(?:give|eat|have|drink|take|use))\b"
)
_HEALTH = re.compile(
    r"\b(?:allerg\w*|intoleran\w*|medication\w*|medicine\w*|symptom\w*|"
    r"epipen|diagnos\w*|inhaler|prescription\w*|insulin|mg|mcg)\b"
)
_GENERIC = re.compile(
    r"\b(?:menu|ingredients?|bulletin|blank form|blank \w+ form|general information|"
    r"sample form|demonstration|practice exercise|hygiene lesson|"
    r"(?:classroom|room|school|group) (?:checklist|schedule|notice|calendar)|"
    r"wall calendar|posted .{0,45}(?:map|schedule|bulletin))\b"
)
_HANDOFF = re.compile(
    r"\b(?:needs? (?:my |our )?attention|take over|start (?:my |a )?shift|"
    r"shift (?:change|briefing|handoff)|open (?:items|reviews)|important notes)\b"
)
_BROAD = re.compile(r"\b(?:all|everything|every|list|each)\b")
# Only strip conversation framing in a question. In particular "like" can
# ask about a preference, and "up" can be part of an event such as pickup.
_PAUSE = re.compile(r"\b(?:uh+|um+|erm+|hmm+)\b,?|,\s*like\s*,")
# Match the whole opening turn. A topic, date or qualifier after "anything
# new" is part of a real question and must survive the usual evidence checks.
_OPEN_UPDATE = re.compile(
    r"(?:(?:all ?right|ok(?:ay)?|so|well|hey|hi|hello|florence|please|just|and|"
    r"actually|i mean) )*"
    r"(?:(?:is there |are there |do (?:we|i|you) have |have there been |got )?"
    r"(?:anything(?: new| different| changed| to report| else)?|any (?:updates?|news|changes?))|"
    r"what(?:'?s| is) (?:up|new|going on|changed|been happening|the latest)|"
    r"what (?:has )?(?:changed|happened)|has anything changed|what did i miss|"
    r"(?:about|on) what|what about|"
    r"updates?|what else|tell me more|keep going)"
    r"(?: lately| recently| for me)?(?: please| thanks| thank you)?"
)
_INTRO = re.compile(
    r"^(?:(?:hey|hi|okay|ok|so|florence|please|actually|hold on|wait)\b[ ,!]+)*"
    r"(?:(?:can|could|would|will) you[ ,]+(?:please[ ,]+)?(?:just )?)?"
    r"(?:i(?:'d like| want| need) to (?:know |see |find out )?|"
    r"i(?:'m| am) (?:wondering |looking for )|"
    r"(?:what )?do (?:we|you) know |what (?:we|you)'ve got )?"
    r"(?:(?:pull up|look up|bring up|check|search|look through|remind me|"
    r"tell me|show me|find out|see if|let me see)\b[ ,]*(?:like )?)?"
)
_QUESTION_WORDS = frozenset({"anything", "something", "we", "him", "whether", "if"})
_CATEGORY_NOTES = re.compile(r"\b(routine|health) (?:notes|records)\b")
# "Can you give me all the notes?" and "Can you check, what did she eat?"
# are requests for records. Limit exceptions to complete, read-only forms.
_REPORT_ONLY = re.compile(
    r"(?:give me (?:a list of |all (?:of )?)?(?:the |my |her |his |their )?"
    r"(?:health |routine )?(?:notes|records)|"
    r"(?:what|when|where) did (?:he|she|they|the child) (?:eat|drink|have|use)"
    r"(?: (?:at|for|during) (?:breakfast|lunch|dinner))?)[ ?.!,]*"
)
_UNCLEAR_DATE = re.compile(
    r"\b(?:today|yesterday|tomorrow|tonight|"
    r"(?:last|this|next) (?:morning|afternoon|evening|night|week|month|year|"
    r"monday|tuesday|wednesday|thursday|friday|saturday|sunday)|"
    r"\d{1,2}/\d{1,2}/\d{2,4})\b"
)
# A time can sit in the middle of a correction ("from 2 p.m. to 1 p.m.").
# Keep its continuation in the same exact passage, including the second time.
_SPLIT = re.compile(r"(?<![aApP]\.[mM]\.)(?<=[.!?])\s+|\n+")
_MONTHS = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
]
_DATE = re.compile(
    r"\b(?:(\d{4})-(\d\d)-(\d\d)|("
    + "|".join(_MONTHS)
    + r")\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?)\b"
)
_CLOCK = re.compile(
    r"(?<!\d)(?:(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\.?|"
    r"([01]?\d|2[0-3]):([0-5]\d))(?!\w)"
)
_TEMPORAL = re.compile(
    r"\b(?:today|yesterday|tomorrow|morning|afternoon|evening|night|tonight|"
    r"day|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|"
    r"ago|latest|last|first|current|recent\w*|earl\w*|later|since|until|before|after|"
    r"when|time|dates?|breakfast|lunch|dinner|noon|midnight|"
    + "|".join(_MONTHS)
    + r")\b|\d"
)
_SENSITIVE = re.compile(
    r"\b(?:health\w*|medical|drug\w*|meds?|prescri\w*|pain(?!t(?:ed|ing|s)?\b)\w*|doctor|injur\w*|"
    r"cough\w*|fever|seizure\w*|sick\w*|emergency|temperature|symptom\w*|"
    r"clinic\w*|surgery|asthma|rash\w*|vomit\w*|bleed\w*|hospital|"
    r"vaccin\w*|test\w*|dose\w*|eat|drink|food|pickup|address|phone|"
    r"contact|guardian|passcode|unlock|code|private|permission\w*)\b"
)


def _normalize(text):
    text = unicodedata.normalize("NFKC", text).casefold().replace("’", "'")
    if "pick" in text:
        text = re.sub(r"\bpick(?:ing|ed|s)?(?: (?:him|her|them))? up\b", "pickup", text)
    if "drop" in text:
        text = re.sub(
            r"\bdrop(?:ping|ped|s)?(?: (?:him|her|them))? off\b", "dropoff", text
        )
    return re.sub(r"\b(pick|drop|hand)[ -](up|off)\b", r"\1\2", text)


def needs_topic(text):
    """A standalone update needs a subject before any note search."""
    words = _PAUSE.sub(" ", _normalize(text))
    return bool(_OPEN_UPDATE.fullmatch(re.sub(r"[\s,.!?]+", " ", words).strip()))


def _question(text):
    text = " ".join(_PAUSE.sub(" ", text).strip(" ,").split())
    text = _INTRO.sub("", text).strip(" ,")
    text = re.sub(r"\bthis care recipient\b", "child", text)
    # Preserve the topic and all time constraints. Replace only a question
    # frame, never the same words in a source or a quoted observation.
    text = re.sub(r"^what(?:'s| is| was) (?:the deal|going on) with ", "what ", text)
    text = re.sub(
        r"^(?:did|has) (?:anyone|anybody) (?:notice|noticed|report|reported|see|seen) ",
        "did ",
        text,
    )
    text = re.sub(
        r"^what (?:was it that )?got (?:him|her|them) to (?=(?:settle|calm)\b)",
        "what helped ",
        text,
    )
    if re.match(r"^when did (?:he|she|they|we) (?:actually )?go to ", text):
        text = re.sub(r"\b(?:actually )?go to ", "visit ", text, count=1)
        text = re.sub(r" again[?.!]*$", "", text)
    text = re.sub(
        r"\b(?:what(?:'s)?|anything) (?:is |was )?written (?:in|about)\b", "what", text
    )
    text = re.sub(r"\b(?:calm|settle)(?: (?:him|her|them))? down\b", "settle", text)
    text = re.sub(r"\b(?:getting|being|need to) (?=pickup|dropoff)", "", text)
    return text


def _words(text):
    return {_FORMS.get(w, w) for w in _WORD.findall(text) if w not in _IGNORE}


def discovery_terms(text):
    """For ranking only. Partial overlap cannot establish an answer."""
    return _words(_question(_normalize(text))) - _QUESTION_WORDS


def safe_snippet(text: str) -> bool:
    """Additional exclusions for optional *routine-only* candidate suggestions.

    Not a classifier or a substitute for checking grants and record category.
    """
    if not isinstance(text, str) or not 0 < len(text) <= 1200 or not text.strip():
        return False
    normalized = _normalize(text)
    return not any(
        pattern.search(normalized)
        for pattern in (
            _UNTRUSTED,
            _ADVICE,
            _HEALTH,
            _SENSITIVE,
            _GENERIC,
            _QUALIFIER,
            _NEGATIVE,
        )
    )


def can_suggest(question: str) -> bool:
    """No semantic fallback for exhaustive, temporal or sensitive requests."""
    if not safe_snippet(question) or needs_topic(question):
        return False
    q = _question(_normalize(question))
    return (
        bool(_words(q) - _QUESTION_WORDS)
        and safe_snippet(q)
        and not priorities.requested(q)
        and not any(pattern.search(q) for pattern in (_TEMPORAL, _HANDOFF, _BROAD))
    )


def _clocks(text):
    values = set()
    for hour, minute, period, h24, m24 in _CLOCK.findall(text):
        h = int(h24) if h24 else int(hour) % 12 + (12 if period == "p" else 0)
        values.add(h * 60 + int(minute or m24 or "0"))
    return values


def _dates(text):
    for year, month, day, name, number, suffix in _DATE.findall(text):
        if name:
            yield int(suffix or 0), _MONTHS.index(name) + 1, int(number)
        else:
            yield int(year), int(month), int(day)


def _matches_day(requested, sentence, note):
    """An entry timestamp never stands in for a requested event date."""
    if requested is None:
        return True
    dates = list(_dates(sentence))
    year, month, day = requested
    if not dates or (year and any(not y for y, _, _ in dates)):
        when = note.get("occurred")
        if not when:
            return False
        if isinstance(when, str):
            when = datetime.fromisoformat(when)
        # A partial date in prose can be disambiguated only when it agrees
        # with the actual event, even if the correction was entered later.
        if (when.month, when.day) != (month, day) or year and year != when.year:
            return False
    return all(
        m == month and d == day and (not year or not y or y == year)
        for y, m, d in dates
    )


def _excerpt(note, terms, day, clocks):
    """Match anchors together, preserving adjacent uncertainty and negation."""
    text = note["text"]
    parts = []
    start = 0
    for boundary in _SPLIT.finditer(text):
        parts.append(
            (start, boundary.start(), _normalize(text[start : boundary.start()]))
        )
        start = boundary.end()
    parts.append((start, len(text), _normalize(text[start:])))
    first = last = None
    for i, (_, _, fragment) in enumerate(parts):
        if not terms.issubset(_words(fragment)) or not _matches_day(
            day, fragment, note
        ):
            continue
        if clocks and not clocks.issubset(_clocks(fragment)):
            continue
        if _UNTRUSTED.search(fragment) or (terms and _GENERIC.search(fragment)):
            continue
        first = i if first is None else first
        last = i
    if first is None:
        return None

    # A detached "Verification pending." or "This was incorrect." changes the
    # meaning of the previous sentence. Keep such qualifiers verbatim.
    def caveat(fragment):
        return _QUALIFIER.search(fragment) or _NEGATIVE.search(fragment)

    while first > 0 and caveat(parts[first - 1][2]):
        first -= 1
    while last + 1 < len(parts) and caveat(parts[last + 1][2]):
        last += 1
    excerpt = text[parts[first][0] : parts[last][1]].strip()
    if not excerpt or _UNTRUSTED.search(_normalize(excerpt)):
        return None
    return excerpt


def _result(decision, text, evidence=None):
    return {"decision": decision, "text": text, "evidence": evidence or {}}


def _clarification(prompt):
    # Keep the evidence decision separate from the one detail needed to retry.
    return dict(_result("abstain", BRIEF[prompt]), prompt=prompt)


def _conflicting(excerpts, terms):
    """Flag a possible conflict only when both readings share a topic.

    Track polarity per matching sentence so a single entry quoting two
    sources can also surface uncertainty. This is a warning, not adjudication.
    """
    polarity = {}
    times = {}
    for excerpt in excerpts:
        for part in _SPLIT.split(_normalize(excerpt)):
            words = _words(part)
            if not terms.issubset(words):
                continue
            for event in words.intersection({"pickup", "dropoff", "appointment"}):
                clocks = _clocks(part)
                # Different dated events can legitimately have different times.
                key = event, _event_day(part)
                if clocks and times.setdefault(key, clocks) != clocks:
                    return True
            subjects = terms or words.intersection({"allergy", "medication", "cough"})
            negative = bool(_NEGATIVE.search(part))
            for topic in subjects:
                if polarity.setdefault(topic, negative) != negative:
                    return True
    return False


_WEEKDAY = re.compile(
    r"\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b"
)


def _event_day(part):
    return tuple(_dates(part)) or tuple(_WEEKDAY.findall(part))


def _windows(text):
    """Split long notes at sentence boundaries with adjacent context."""
    if len(text) <= 1200:
        yield text
        return
    offsets = [0, *(m.end() for m in _SPLIT.finditer(text)), len(text)]
    start = 0
    while start < len(offsets) - 1:
        stop = start + 1
        while stop + 1 < len(offsets) and offsets[stop + 1] - offsets[start] <= 1200:
            stop += 1
        yield text[offsets[start] : offsets[stop]].strip()
        if stop == len(offsets) - 1:
            break
        start = max(start + 1, stop - 1)


_LOG_DATE = re.compile(
    r"^(?:(?:daily |shift )?(?:log|entry|note)[: ]+)?\d{4}-\d\d-\d\d[.:\s]+\s*",
    re.IGNORECASE,
)
_COPIED_SECTION = re.compile(r"(?:a )?copied message\s*:", re.IGNORECASE)


def _before_copy(text):
    # Only an explicitly labelled, separate pasted block is safe to remove.
    # Truncating a sentence at an arbitrary suspicious token can invert it.
    for boundary in _SPLIT.finditer(text):
        if _COPIED_SECTION.match(text, boundary.end()):
            prefix = text[: boundary.start()].strip()
            return "" if _UNTRUSTED.search(_normalize(prefix)) else prefix
    return ""


def _rank_inputs(notes, passages, cues, conflicts):
    """Group repeated observations. Use one representative for unpinned support."""
    groups = {}
    skipped = False
    for index, (key, text) in enumerate(passages):
        if len(text) > 1800:
            skipped = True
            continue
        note = notes[key]
        body = _LOG_DATE.sub("", text)
        identity = index
        if (
            cues.get(index) in (None, "support")
            and key not in conflicts
            and not note.get("pin")
            and not note.get("replaces")
            and text == note["text"]
            and body
            and not re.search(r"\d", body)
            and not _QUALIFIER.search(_normalize(body))
            and not _NEGATIVE.search(_normalize(body))
        ):
            identity = (note["kind"], note.get("author"), body)
        groups.setdefault(identity, []).append(index)
    items = []
    duplicates = set()
    for group in groups.values():
        index = group[0]  # Store order is newest entry first.
        duplicates.update(group[1:])
        key, text = passages[index]
        event = notes[key].get("occurred")
        recorded = notes[key].get("recorded")
        prefix = f"Event {event}. " if event else ""
        if recorded and recorded != event:
            prefix += f"Entered {recorded}. "
        if len(group) > 1:
            prefix += f"Representative of {len(group)} repeated entries. "
        items.append((index, prefix + text))
    return items, skipped, duplicates


def _briefing(current, rank):
    notes = {n["id"]: n for n in current}
    passages = []
    cues = {}
    reports = {}
    completed = {}
    contacts = {}
    skipped = False
    for key, note in notes.items():
        text = note["text"]
        normalized = _normalize(text)
        if not text.strip():
            skipped = True
            continue
        if _UNTRUSTED.search(normalized):
            skipped = True
            text = _before_copy(text)
            if not text:
                continue
            normalized = _normalize(text)
            notes[key] = dict(note, text=text)
        for part in _SPLIT.split(normalized):
            if _GENERIC.search(part):
                continue
            words = _words(part)
            # Only pair matching topics. A denial about a different allergy
            # must not turn an unrelated report into a conflict.
            for allergy in re.finditer(
                r"\b(\w+) allerg(?:y|ies)\b|allergic to (\w+)", part
            ):
                topic = ("allergy", allergy[1] or allergy[2])
                reports.setdefault(topic, []).append(
                    (key, bool(_NEGATIVE.search(part)))
                )
            for event in words.intersection({"pickup", "dropoff", "appointment"}):
                clocks = _clocks(part)
                if clocks:
                    topic = (event, _event_day(part))
                    reports.setdefault(topic, []).append((key, frozenset(clocks)))
        for window in _windows(text):
            parts = [
                p
                for p in _SPLIT.split(_normalize(window))
                if p.strip() and not _GENERIC.search(p)
            ]
            if not any(_LOG_DATE.sub("", p) for p in parts) and not note.get("pin"):
                continue
            cue = next((c for p in parts if (c := priorities.signal(p))), None)
            if (
                note["kind"] == "routine"
                and not note.get("pin")
                and window == note["text"]
                and note.get("recorded")
                and note.get("occurred")
                and (contact := priorities.contact_key(normalized))
            ):
                topic, done = contact
                when = _instant(note["occurred"]), _instant(note["recorded"])
                if done:
                    completed.setdefault(topic, []).append(when)
                elif cue:
                    contacts[len(passages)] = (topic, when)
            if cue:
                cues[len(passages)] = cue
            passages.append((key, window))

    # Only suppress a local suggestion. Both original notes remain in the
    # authorized snapshot and are available to the independent model check.
    for index, (topic, (event, entry)) in contacts.items():
        if any(e >= event and r > entry for e, r in completed.get(topic, ())):
            del cues[index]

    conflicts = set()
    for group in reports.values():
        if len({value for _, value in group}) > 1:
            conflicts.update(key for key, _ in group)
    # Rank only complete bounded excerpts. Long indivisible fields remain
    # available to local checks and source review.
    ranked, status = [], "off"
    items, oversized, duplicates = _rank_inputs(notes, passages, cues, conflicts)
    cues = {i: cue for i, cue in cues.items() if i not in duplicates}
    if rank and passages:
        skipped |= oversized
        ranked, status = rank(items)
    evidence, reasons, selected, more = priorities.choose(
        notes,
        passages,
        cues,
        conflicts,
        ranked,
        status == "assisted" and not oversized,
        {
            k: _instant(n["occurred"]).date()
            for k, n in notes.items()
            if n.get("occurred")
        },
    )
    clinical = any(notes[key]["kind"] == "health" for key in evidence)
    if conflicts:
        decision = "conflict"
        message = (
            "Reports may conflict. Ask a qualified clinician to review the sources."
            if clinical
            else "Entries may conflict. Check both sources with the care team."
        )
    elif clinical or "review" in reasons.values():
        decision = "review"
        message = (
            "These reports need qualified review. Check the original sources."
            if clinical
            else "Check the original wording with the care team."
        )
    elif evidence:
        decision, message = "answer", "Highlighted passages for review."
    else:
        decision, message = "abstain", "No highlights found. Check the original notes."
    incomplete = skipped or status in ("partial", "unavailable")
    if incomplete:
        message += " Review incomplete. Check the notes for missed items."
    return dict(
        _result(decision, message, evidence),
        briefing={
            "reasons": reasons,
            "selected": selected,
            "more": more,
            "checked": len(notes),
            "incomplete": incomplete,
        },
        ai=status,
    )


def recall(
    notes: list[dict],
    question: str,
    kind: str = "all",
    as_of: str | None = None,
    *,
    rank=None,
) -> dict:
    """Return reviewable passages, never a generated completion of the facts."""
    current = _current(notes, kind, as_of)
    original = _normalize(question).strip()
    query = _question(original)
    if not original or _UNTRUSTED.search(original) or _UNTRUSTED.search(query):
        return _result("abstain", "Ask a record question for the selected child.")
    if needs_topic(original):
        return _clarification("topic")
    name = current[0].get("child_name") if current else None
    if priorities.requested(query, _normalize(name) if name else None):
        return _briefing(current, rank)
    if _ADVICE.search(query) or (
        _ADVICE.search(original) and not _REPORT_ONLY.fullmatch(query)
    ):
        return _result(
            "review",
            "Please ask a qualified clinician. Record excerpts cannot establish safety.",
        )
    dates = list(_dates(query))
    if (
        len(dates) > 1
        or _UNCLEAR_DATE.search(query)
        or (dates and re.search(r"\b(?:before|after|since|until|between)\b", query))
    ):
        return _clarification("date")
    day = dates[0] if dates else None
    if day:
        year, month, number = day
        try:
            datetime(year or 2000, month, number)
        except ValueError:
            return _clarification("date")
    clocks = _clocks(query)
    terms = _words(_CLOCK.sub("", _DATE.sub("", query))) - _QUESTION_WORDS
    if current and current[0].get("child_name"):
        terms -= _words(_normalize(current[0]["child_name"]))
    attention = bool(_HANDOFF.search(query)) or terms == {"handoff"}
    if attention:
        current = handoff(current)
        terms = set()
    category = None
    if not attention and len(terms.intersection({"routine", "health"})) == 1:
        if match := _CATEGORY_NOTES.search(query):
            category = match[1]
        elif _BROAD.search(query) and len(terms) == 1:
            category = next(iter(terms))
        if category:
            current = [n for n in current if n["kind"] == category]
            terms.discard(category)
    if not terms and not (category or attention or _BROAD.search(query) or day):
        return _clarification("topic")
    evidence = {}
    unresolved = incomplete = False
    # A confirmation question about one stated time must not hide competing
    # times for the same event. Keep alternatives for a possible conflict.
    alternatives = {}
    check_times = clocks and terms.intersection({"pickup", "dropoff", "appointment"})
    for note in current:
        excerpt = _excerpt(note, terms, day, clocks)
        if check_times:
            event = _excerpt(note, terms, day, set())
            if event and _clocks(_normalize(event)):
                alternatives[note["id"]] = event
        if excerpt is None:
            if not terms and not day:
                incomplete = True
            continue
        evidence[note["id"]] = excerpt
        normalized = _normalize(excerpt)
        if not terms and not day and _UNTRUSTED.search(_normalize(note["text"])):
            incomplete = True
        if (
            note.get("pin") == "review"
            or _QUALIFIER.search(normalized)
            or _HEALTH.search(normalized)
            or (
                terms.intersection({"pickup", "dropoff", "appointment"})
                and len(_clocks(normalized)) > 1
            )
        ):
            unresolved = True
    if incomplete:
        return dict(
            _result(
                "review",
                "Coverage is incomplete. Check the original notes before relying on this list.",
                evidence,
            ),
            prompt="incomplete",
        )
    if not evidence:
        return _result(
            "abstain",
            "I couldn’t find any notes for this profile with these search options."
            if not current and not attention
            else "I couldn’t find that in the notes I checked. Try an event date or a phrase from the note.",
        )
    if alternatives and _conflicting(alternatives.values(), terms):
        evidence.update(alternatives)
    if _conflicting(evidence.values(), terms):
        clinical = any(n["kind"] == "health" and n["id"] in evidence for n in current)
        message = (
            "Reports may conflict. Ask a qualified clinician to review the sources."
            if clinical
            else "Entries may conflict. Check both sources with the care team."
        )
        return _result("conflict", message, evidence)
    if unresolved:
        return _result(
            "review",
            "These reports need qualified review. Check the original sources."
            if any(n["kind"] == "health" and n["id"] in evidence for n in current)
            else "Check the original wording with the care team before relying on it.",
            evidence,
        )
    if as_of:
        return _result(
            "answer", "Matching passages on file at the selected cutoff.", evidence
        )
    return _result("answer", "Matching passages from the selected record.", evidence)
