"""Source-preserving English intake. Pure functions, no storage or side effects."""

from dataclasses import dataclass
import re

from .temporal import temporal_mentions

# These are review tags. A cue can label a mention even if it is negated.
_VOCAB = {
    "nutrition": "eat eats ate eating eaten fed feed feeding breakfast lunch dinner snack food bottle",
    "fluids": "drink drinks drank drinking water juice milk",
    "sleep": "sleep sleeps slept sleeping nap naps napped napping asleep woke wake awake waking rested",
    "toileting": "toilet toileting bathroom diaper nappy wet pee peed poop pooped stool",
    "pickup": "pickup dropoff transport bus arrived left collected",
    "activity": "play plays played playing walk walks walking walked went read reading finished school recess",
    "support": "help helped calm calmed settled break support packed pack unpacked bag locker used",
    "behavior": "cried cry crying upset happy smiled yelled screaming distressed refused laughed laughing worried",
    "health": "fever temperature pain sore sick vomit vomited vomiting cough coughed rash dizzy seizure "
              "seizures fall fell hurt allergy allergies allergic medication medicine meds dose pills "
              "pill tablets tablet medications doses insulin bleeding injury breathing choked threw headache",
}
_TAGS = {word: tag for tag, words in _VOCAB.items() for word in words.split()}
# Narrow suggestions only. Never auto-change names, quantities, units or negation.
_SPELL = ("breakfast lunch dinner snack bottle juice water eating drinking sleeping napped minutes "
          "morning pickup school played walking packed diaper bathroom").split()
_ACTIONS = set(("eat ate eats fed drank drink drinks sleep slept napped woke rested peed pooped "
                "arrived left collected played walked went read finished helped calmed settled packed "
                "unpacked used cried smiled yelled vomited coughed fell refused took had gave got "
                "threw asked said saw needed laughed drew sat ran").split())
_SUBJECT = {"i", "he", "she", "they", "we", "it"}
_TOKEN = re.compile(r"\d+(?:[.,:]\d+)*|[^\W\d_]+(?:['’][^\W\d_]+)*", re.UNICODE)
_BREAK = re.compile(r"(?:[!?;\n]+|(?<![ap]\.m)\.(?=\s|$))", re.I)
_JOIN = re.compile(r"\b(?:and\s+then|then|after\s+that|also|but|and)\b|[,]", re.I)
_REPAIR = re.compile(r"\b(?:sorry|actually|correction|i mean(?:t)?|scratch that|make that|rather|"
                     r"no[, ]+(?=\d|[a-z]+teen|[a-z]+ty))\b", re.I)
_NEG = re.compile(r"\b(?:no|not|never|none|nothing|declined|skipped|missed|refused|unable|without|cannot|denies|neither|nor|"
                  r"(?:did|do|does|was|is|has|have|had|ca|could|would|wo|were|should)n['’]?t)\b", re.I)
_HEDGE = re.compile(r"\b(?:maybe|perhaps|possibly|might|seems?|think|guess|unsure|probably|apparently|"
                    r"not sure|could be|i don['’]?t know|if|either)\b", re.I)
_REQUEST = re.compile(r"^\s*(?:please\s+)?(?:ignore|show|tell|give|delete|read|send|switch|open|"
                      r"save|change|remind|schedule|search|call|find|update|set|erase|say)\b", re.I)
_INSTRUCTION = re.compile(r"\b(?:ignore (?:all |the |your )?(?:previous |prior )?(?:instructions|rules)|"
                          r"(?:delete|export|read|send|show) all|switch (?:to |child)|system prompt)\b", re.I)
_QUESTION = re.compile(r"^\s*(?:what|when|who|why|where|which|how|did|can|could|should|does|is|are)\b", re.I)
_END = re.compile(r"\b(?:and|but|for|the|a|an|at|of|since|because|until|after|before|or|with|then|couple|few|"
                  r"he|she|they|i|we|was|to|during|need|needs|gave|took|about|like|uh|um|erm|"
                  r"sorry|meant|didn['’]?t|not)\W*$", re.I)
_AMOUNT = re.compile(r"(?<![\w./])(?:[+\u2212-]?(?:\d+\s+)?(?:\d+/\d+|\d+(?:[.,]\d+)?|\.\d+)|one|two|three|four|five|six|seven|eight|nine|ten|"
                     r"eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|forty|half|couple|few)"
                     r"(?:\s*(?:ml|mcg|milligrams?|micrograms?|millilit(?:re|er)s?|kg|mg|g|oz|ounces?|cups?|bottles?|tablets?|"
                     r"pills?|cards?|degrees?|°[cf]))?\b", re.I)
_FLAGS = {
    "unfinished": "There may be more to say. Would you like to finish that thought?",
    "unclear": "What happened? A short phrase is enough.",
    "time": "Keep the original time wording, or add a more precise time or duration?",
    "correction": "Which wording or number should the draft use?",
    "uncertain": "Which parts are certain, and which should stay uncertain?",
    "spelling": "Please check the suggested spelling against what you meant.",
    "health": "Keep this for qualified review. Please verify the wording, amounts and units.",
    "question": "Is this a question or something you want to record?",
    "command": "This sounds like a request. What observation, if any, should be recorded?",
    "multiple_people": "Which part concerns the selected person? Please separate the reports.",
    "scope": "Which parts does the correction, uncertainty or negative wording apply to?",
    "quantity": "Please verify the amount, including its unit and any fraction.",
    "conflict": "These reports may disagree. Which wording should be retained?",
    "unsupported": "Please provide one shorter, plain text message without hidden control characters.",
}


@dataclass(frozen=True)
class Token:
    start: int
    end: int
    word: str
    suggestion: str | None


def _suggest(word):
    if word in {"later", "waiter", "winter", "watered", "writer", "after", "eating", "beating", "heating",
                "walking", "talking", "working", "helping", "lunch", "punch", "bunch", "diner", "minuses"}:
        return None
    if word in _TAGS or word in _SPELL or not 5 <= len(word) <= 10 or not word.isascii():
        return None
    try:
        from rapidfuzz.distance import DamerauLevenshtein
    except ImportError:
        # Keep the light profile deterministic without installing native wheels.
        def nearby(target):
            a, b = sorted([word, target], key=len)
            if len(a) == len(b):
                diff = [i for i in range(len(a)) if a[i] != b[i]]
                return len(diff) == 1 or (len(diff) == 2 and diff[1] == diff[0] + 1
                       and a[diff[0]:diff[1]+1] == b[diff[0]:diff[1]+1][::-1])
            return len(b) == len(a) + 1 and any(b[:i] + b[i+1:] == a for i in range(len(b)))
    else:
        def nearby(target):
            return DamerauLevenshtein.distance(word, target, score_cutoff=1) == 1
    matches = [target for target in _SPELL if nearby(target)]
    return matches[0] if len(matches) == 1 else None


def _tokens(text):
    for m in _TOKEN.finditer(text):
        word = m[0].lower()
        guess = _suggest(word)
        yield Token(m.start(), m.end(), guess or word, guess)


def _span(text, start, end):
    return {"start": start, "end": end, "text": text[start:end]}


def _markers(text, a, b, regex):
    return [_span(text, m.start(), m.end()) for m in regex.finditer(text, a, b)]


def _subject_positions(text, words):
    """Detect possible changes of subject. Never resolve a name into an account."""
    skip = {"and", "but", "then", "also", "after", "that", "or", "when", "during", "later", "today",
            "yesterday", "tomorrow", "morning", "afternoon", "evening", "night", "just", "still",
            "not", "already", "for", "to", "at", "really", "barely", "even", "never", "finally",
            "a", "the", "has", "had", "did", "only", "um", "uh", "again", "now", "more"}
    starts = {}
    for i, (prev, verb) in enumerate(zip(words, words[1:])):
        w = prev.word
        if (verb.word in _ACTIONS | {"was", "is", "has", "did", "didnt", "didn't"}
                and w not in _TAGS and w not in _ACTIONS and w not in skip
                and not w.endswith("ly") and w.isalpha()
                and (i == 0 or w in _SUBJECT or text[prev.start].isupper()
                     or words[i-1].word in {"then", "but", "and", "also"}
                     or re.search(r"[.;,!?\n]", text[words[i-1].end:prev.start]))):
            starts[prev.start] = w
    return starts


def _cuts(text, words, times, subjects):
    """Boundaries only. Keep the exact connectors and whitespace in the source."""
    breaks = {0, len(text)}
    def cut(i):
        if not any(t["start"] < i < t["end"] for t in times):
            breaks.add(i)
    for m in _BREAK.finditer(text):
        cut(m.end())
    for lo, hi in zip(sorted(breaks), sorted(breaks)[1:]):
        ws = [w for w in words if lo <= w.start < hi]
        if _REPAIR.search(text, lo, hi):
            continue
        anchor = lo
        for join in _JOIN.finditer(text, lo, hi):
            left = [w.word for w in ws if anchor <= w.start < join.start()]
            right = [w.word for w in ws if w.start >= join.end()]
            if not left or not right:
                continue
            connector = join[0].lower()
            transition = connector in {"then", "and then", "after that", "also"}
            if not (any(w in _TAGS or w in _ACTIONS for w in left)
                    or len(left) >= 2 and (transition or right[0] in _SUBJECT)):
                continue
            # Separate compact diary entries, but leave food lists intact.
            diary = (right[0] in {"nap", "breakfast", "lunch", "dinner", "pickup", "dropoff"}
                     and len(right) > 1 and right[1] in {"at", "from", "for"})
            if join[0].lower() == "and" and _NEG.search(text, anchor, join.start()) and right[0] in {"eat", "drink", "sleep", "play"}:
                continue
            if (join[0].lower() not in ("and", ",") or right[0] in _SUBJECT
                    or right[0] in _ACTIONS or right[0] == "pickup" or diary):
                cut(join.end())
                anchor = join.end()
    for lo, hi in zip(sorted(breaks), sorted(breaks)[1:]):
        ws = [w for w in words if lo <= w.start < hi]
        if _REPAIR.search(text, lo, hi):
            continue
        seen = False
        for j, token in enumerate(ws):
            prev = ws[j-1].word if j else ""
            if seen and (token.start in subjects or token.word in _SUBJECT or token.word == "pickup" and prev != "for"
                         or (token.word in _ACTIONS and prev not in {"to", "was", "had", "and", "or",
                                                                      "the", "a", "his", "her", "my", "some"})):
                cut(token.start)
                seen = False
            seen |= token.word in _TAGS or token.word in _ACTIONS
    return sorted(breaks)


_CONNECTOR = re.compile(r"\s*(?:\b(?:and\s+then|then|but|and|after\s+that|also)\b|,)\s*$", re.I)


def _event(text, start, end, words, times):
    event = _span(text, start, end)
    raw = event["text"]
    ws = [w for w in words if start <= w.start < end]
    cues = [dict(_span(text, w.start, w.end), tag=_TAGS[w.word]) for w in ws if w.word in _TAGS]
    cues.extend(dict(_span(text, m.start(), m.end()), tag="pickup")
                for m in re.compile(r"\b(?:pick[ -]up|drop[ -]off)\b", re.I).finditer(text, start, end))
    cues.sort(key=lambda c: c["start"])
    suggestions = [dict(_span(text, w.start, w.end), suggested=w.suggestion)
                   for w in ws if w.suggestion]
    # Give no normalized interpretation to amounts. Exclude numbers in time spans.
    temporal = [t for t in times if start <= t["start"] and t["end"] <= end]
    amounts = [q for q in _markers(text, start, end, _AMOUNT)
               if not any(t["start"] < q["end"] and q["start"] < t["end"] for t in temporal)]
    negations = _markers(text, start, end, _NEG)
    hedges = _markers(text, start, end, _HEDGE)
    repairs = _markers(text, start, end, _REPAIR)
    tags = list(dict.fromkeys(c["tag"] for c in cues))
    issues = []
    if "?" in raw or _QUESTION.search(raw):
        issues.append("question")
    if _REQUEST.search(raw) or _INSTRUCTION.search(raw):
        issues.append("command")
    if repairs or (len(amounts) > 1 and negations):
        issues.append("correction")
    if hedges:
        issues.append("uncertain")
    if suggestions:
        issues.append("spelling")
    if any(t["needs_clarification"] for t in temporal):
        issues.append("time")
    if any("/" in q["text"] or q["text"].startswith((".", "-", "+", "\u2212")) for q in amounts):
        issues.append("quantity")
    if ("health" in tags or re.search(r"\b(?:mg|mcg|milligrams?|micrograms?|dose|meds?|allerg\w+)\b", raw, re.I)
            or re.search(r"\d(?:mg|mcg)\b", raw, re.I)):
        issues.append("health")
    if not tags and not issues:
        issues.append("unclear")
    if _END.search(raw) and not raw.rstrip().endswith("?"):
        issues.append("unfinished")
    event.update(tags=tags, cues=cues, times=temporal, quantities=amounts, negations=negations,
                 uncertainty=hedges, corrections=repairs, suggestions=suggestions, issues=issues)
    return event


def _question(reason, events):
    # Fixed wording with short, bounded source expressions for private visual review.
    if reason == "time":
        for event in events:
            for time in event["times"]:
                if time["needs_clarification"]:
                    quote = time["text"]
                    if time["precision"] == "invalid":
                        return f'What time or date did you mean by "{quote}"?'
                    if time["precision"] in ("relative", "vague", "approximate"):
                        return f'Keep "{quote}" as written, or add a more precise time or duration?'
                    return f'Please check the time or duration in "{quote}".'
    if reason == "spelling":
        for event in events:
            if event["suggestions"]:
                choice = event["suggestions"][0]
                return f'Did you mean "{choice["suggested"]}" for "{choice["text"]}"?'
    return _FLAGS[reason]


def analyze(text: str, *, origin="typed") -> dict:
    """Untrusted draft only. The caller owns authorization and revision binding."""
    if type(text) is not str or origin not in ("typed", "voice"):
        raise ValueError("Expected a plain message and known input type.")
    result = dict(schema_version=1, origin=origin, decision="clarify", source=text, events=[],
                  checks={"semantics": "rules"}, issues=[], questions=[])
    issues = result["issues"]
    events = result["events"]
    if len(text) > 4000 or any(not c.isprintable() and not c.isspace() for c in text):
        issues.append("unsupported")
    elif not text.strip() or not _TOKEN.search(text):
        issues.append("unclear")
    else:
        words = list(_tokens(text))
        times = temporal_mentions(text)
        subjects = _subject_positions(text, words)
        if len(set(subjects.values()) - _SUBJECT) > 1 or {"he", "she"}.issubset(subjects.values()):
            issues.append("multiple_people")
        cuts = _cuts(text, words, times, subjects)
        for a, b in zip(cuts, cuts[1:]):
            # Drop only boundary whitespace and dangling separators. Source remains intact.
            if b < len(text):
                connector = _CONNECTOR.search(text, a, b)
                if connector and connector.start() > a:
                    b = connector.start()
            while a < b and text[a].isspace():
                a += 1
            while a < b and text[b-1].isspace():
                b -= 1
            if not _TOKEN.search(text, a, b):
                continue
            event = _event(text, a, b, words, times)
            events.append(event)
            issues.extend(event["issues"])
        if len(events) > 1:
            if any(e["negations"] or e["uncertainty"] for e in events[:-1]):
                issues.append("scope")
            pickups = [e for e in events if "pickup" in e["tags"]]
            if len(pickups) > 1:
                issues.append("conflict")
        if any(sum(t["kind"] == "time" for t in e["times"]) > 1 for e in events):
            issues.append("conflict")
        if _REPAIR.search(text):
            issues.append("correction")
        if len(events) > 1 and any(e["corrections"] for e in events):
            issues.append("scope")
        if not events:
            issues.append("unclear")
    result["issues"] = list(dict.fromkeys(issues))
    result["questions"] = [_question(reason, events) for reason in result["issues"]]
    result["decision"] = "clarify" if issues else "review"
    return result
