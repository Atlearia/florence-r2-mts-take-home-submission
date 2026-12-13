"""English time mentions for private drafts. No wall clock, locale or timezone defaults."""

from datetime import date, time
import re


_SMALL = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_WORDS = {word: i for i, word in enumerate(_SMALL)}
_WORDS.update({word: 10 * i for i, word in enumerate(_TENS, 2)})
_NUMBER = (
    # Keep twenty-five whole when the range parser also looks for a hyphen.
    rf"(?>(?:{'|'.join(_TENS)})(?:(?:\s+|-)(?:{'|'.join(_SMALL[1:10])})\b)?)"
    rf"|{'|'.join(_SMALL)}|(?:[0-9]{{1,6}}(?:[.,][0-9]{{1,6}})?|\.[0-9]{{1,6}})"
)
_N = f"(?:{_NUMBER})"
_UNIT = r"(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|years?|yrs?)"
_UNITS = {
    "sec": "second", "min": "minute", "hr": "hour", "wk": "week", "yr": "year",
}
_TYPO = r"(?:minuites?|minuets?|minues?|minites?|minuts?|mintues?|mi[nm]ss|mnis|mns|horus?|hurs?|seonds?)"
_FUZZY = r"(?:(?:a\s+)?(?:couple|coupla|coupl|cpl|cople|few|several|little|handful)(?:\s+(?:of|a))?|some|many|a|an)"
_FRACTION = r"(?:(?:a\s+)?half(?:\s+an?)?|(?:a\s+)?quarter(?:\s+of)?(?:\s+an?)?|[0-9]{1,4}/[0-9]{1,4})"
_DURATION = rf"""(?P<amount>(?:{_N}\s+and\s+)?{_FRACTION}|[-−]?{_N}|{_FUZZY})
    [\s-]*(?P<unit>{_UNIT}|{_TYPO})(?P<tail>\s+and\s+(?:a\s+)?half|\s+or\s+{_N})?"""
# Avoid clipping an unsupported compound down to just its final number.
_COMPOUND = rf"""(?:{_N}\s+(?:hundred|thousand)(?:\s+and)?\s+{_N}
    |{_N}\s+[0-9]{{1,4}}/[0-9]{{1,4}}|{_N}[-\s]?ish|fourty|tenn|twoo)\s*(?:{_UNIT}|{_TYPO})"""
_JOIN = r"(?:\s*[-–—]\s*|\s+(?:to|through|until|or)\s+)"
_DUR_RANGE = rf"(?:{_N}(?:\s*{_UNIT})?{_JOIN}|between\s+{_N}(?:\s*{_UNIT})?\s+and\s+){_N}\s*(?:{_UNIT}|{_TYPO})"

_MONTH_NAMES = "january february march april may june july august september october november december".split()
_MONTHS = {name: i for i, name in enumerate(_MONTH_NAMES, 1)}
_MONTHS.update({name[:3]: number for name, number in _MONTHS.items()})
_MONTHS["sept"] = 9
_MONTH = rf"(?:{'|'.join(_MONTHS)})\.?"
_DAY = r"[0-9]{1,2}(?:st|nd|rd|th)?"
_NAMED_DATE = rf"(?:{_MONTH}\s+{_DAY}|{_DAY}\s+(?:of\s+)?{_MONTH})(?:,?\s+[0-9]{{4}})?"
_NUM_DATE = r"(?:[0-9]{4}[-/][0-9]{1,2}[-/][0-9]{1,2}|[0-9]{1,2}[/.-][0-9]{1,2}[/.-](?:[0-9]{4}|[0-9]{2}))"

_MERIDIEM = r"(?:a|p)\.?\s*m(?:\.(?=\s|$))?"
_SPOKEN_MINUTE = rf"(?:oh\s+(?:{'|'.join(_SMALL[1:10])})|{'|'.join(_SMALL[10:])}|(?:twenty|thirty|forty|fifty)(?:(?:\s+|-)(?:{'|'.join(_SMALL[1:10])}))?|[0-9]{{2}})"
_SPOKEN = rf"""(?P<spoken_at>at\s+)?(?P<hour>[0-9]{{1,2}}|{'|'.join(_SMALL[1:13])})
   \s+(?P<minute>{_SPOKEN_MINUTE})(?P<meridiem>\s*{_MERIDIEM}|(?(spoken_at)(?=\b)|(?!)))"""
_CLOCK = rf"(?:[0-9]{{1,2}}:[0-9]{{1,2}}(?::[0-9]{{1,2}})?(?:\s*{_MERIDIEM})?|{_N}\s*(?:{_MERIDIEM}|o['’]?clock)|noon|midnight)"
_BARE_END = r"(?=\s*(?:$|[.,!?;]|(?:and|but|then|or|today|yesterday|tomorrow|this|last|next|when)\b))"
_CLOCK_RANGE = rf"""(?:
    (?:(?:from|at)\s+)?(?:{_CLOCK}|{_N}){_JOIN}{_CLOCK}
    |(?:from|at)\s+(?:{_CLOCK}|{_N}){_JOIN}{_N}{_BARE_END}
    |between\s+(?:{_CLOCK}|{_N})\s+and\s+(?:{_CLOCK}|{_N}{_BARE_END})
)"""
_CLOCK_PARTS = re.compile(
    rf"(?P<h>{_N})(?P<min>:[0-9]{{1,2}})?(?P<sec>:[0-9]{{1,2}})?\s*(?P<marker>{_MERIDIEM}|o['’]?clock)?"
)
_WEEKDAY = r"(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)"
_PERIOD = r"(?:morning|mornin|mornng|moring|morining|mrng|afternoon|evening|night|overnight|midday)"
_MEAL = r"(?:breakfast|lunch|dinner|supper|bedtime|recess|school)"
_RELATIVE = rf"""
    (?:(?:today|yesterday|tomorrow|(?:last|next|this)\s+{_WEEKDAY}|{_WEEKDAY})(?:\s+{_PERIOD})?
      |(?:this|thsi|last|next|early|late|all)\s+{_PERIOD}
      |(?:last|next|this)\s+(?:week|weekend|month|year)
      |(?:earlier|later)\s+(?:today|tonight|this\s+{_PERIOD})
      |(?:before|after|since|around|during|at)\s+{_MEAL}
      |(?:just|right)\s+now|(?:a\s+(?:while|bit)|some\s+time)\s+ago
      |(?:in|over|for)\s+the\s+last\s+{_UNIT}
      |tonight|today|yesterday|yesturday|tomorrow|now|earlier|later|recently|soon|{_PERIOD})"""
_APPROX = r"(?:about|approximately|approx\.?|around|roughly|nearly|almost|maybe|probably|like|abt|abotu|aroud|arnd|~)"
_BOUND = r"(?:up\s+to|at\s+(?:least|most)|(?:less|more|longer|shorter)\s+than|no\s+(?:more|less)\s+than|under|over|before|after|by|since|until|past|within)"
_MENTIONS = re.compile(
    rf"""(?<![\w:/])(?<![0-9][.,-])
    (?P<qual>(?:{_APPROX}|{_BOUND}|in|not|for\s+the\s+last)\s+|~)?
    (?:
       (?P<dur_range>{_DUR_RANGE})
      |(?P<compound>{_COMPOUND})
      |(?P<duration>{_DURATION})
      |(?P<date>{_NUM_DATE}|{_NAMED_DATE})
      |(?P<short_date>on\s+[0-9]{{1,2}}/[0-9]{{1,2}})
      |(?P<range>{_CLOCK_RANGE})
      |(?P<spoken>{_SPOKEN})
      |(?P<time>(?:at\s+)?{_CLOCK})
      |(?P<ish>(?:at\s+)?{_N}[-\s]?ish\s*{_MERIDIEM}|at\s+{_N}[-\s]?ish)
      |(?P<bare>(?:at\s+|@\s*|around\s+|by\s+|pickup(?:\s+is)?\s+){_N}{_BARE_END})
      |(?P<relative>{_RELATIVE})
    )
    (?P<suffix>[-\s]?ish|\s+or\s+so|\s+approximately)?
    (?P<ago>\s+(?:ago|later|earlier|from\s+now))?
    (?!\w|[.,:/][0-9])""",
    re.IGNORECASE | re.VERBOSE,
)


def _number(raw):
    if raw[0].isalpha():
        return sum(_WORDS[part] for part in raw.replace("-", " ").split())
    return float(raw) if "." in raw else int(raw)


def _duration_value(match):
    # Fold whitespace only in the parsed copy. The source and offsets stay unchanged.
    raw = " ".join(match["amount"].lower().split())
    unit = match["unit"].lower().removesuffix("s")
    tail = (match["tail"] or "").lower()
    if re.fullmatch(_TYPO, match["unit"], re.IGNORECASE):
        return "uncertain", None
    if raw.startswith(("-", "−")):
        return "invalid", None
    if "," in raw or "or" in tail:
        return "ambiguous", None
    whole, _, part = raw.rpartition(" and ")
    if part in {"a", "an"} and tail:
        amount = 1
    elif re.fullmatch(_FUZZY, part):
        return "vague", None
    elif "half" in part or part == "1/2":
        amount = 0.5
    elif "quarter" in part or part == "1/4":
        amount = 0.25
    elif "/" in part:
        return ("invalid" if int(part.split("/")[1]) == 0 else "uncertain"), None
    else:
        amount = _number(part)
    if whole:
        amount += _number(whole)
    if tail:
        amount += 0.5
    return "exact", {"amount": amount, "unit": _UNITS.get(unit, unit)}


def _date_value(raw):
    parts = re.findall(r"[a-z]+|[0-9]+", re.sub(r"(?<=\d)(?:st|nd|rd|th)\b", "", raw))
    if parts[0].isalpha() or parts[1].isalpha() or "of" in parts:
        month = next((_MONTHS[p] for p in parts if p in _MONTHS), 0)
        numbers = [int(p) for p in parts if p.isdigit()]
        if len(numbers) == 1:
            date(2000, month, numbers[0])  # Validate Feb 29 without filling in a year.
            return "ambiguous", None
        return "exact", date(numbers[1], month, numbers[0]).isoformat()
    if len(parts[0]) == 4:
        if "-" in raw and "/" in raw:
            return "uncertain", None
        return "exact", date(*map(int, parts)).isoformat()
    first, second = map(int, parts[:2])
    year = int(parts[2]) if len(parts) == 3 and len(parts[2]) == 4 else 2000
    date(year, min(first, second), max(first, second))
    return "ambiguous", None  # No default date order or century.


def _time_value(raw):
    raw = raw.removeprefix("at").strip()
    if raw in ("noon", "midnight"):
        return "exact", "12" if raw == "noon" else "00"
    parts = _CLOCK_PARTS.fullmatch(raw)
    if not parts or "," in parts["h"] or "." in parts["h"]:
        return "ambiguous", None
    hour = _number(parts["h"])
    marker = (parts["marker"] or "")[:1]
    if marker in ("a", "p"):
        if not 1 <= hour <= 12:
            return "invalid", None
        hour = hour % 12 + (12 if marker == "p" else 0)
    mm, ss = parts["min"] or "", parts["sec"] or ""
    if any(v and len(v) != 3 for v in [mm, ss]):
        return "uncertain", None
    time(hour, int(mm[1:] or 0), int(ss[1:] or 0))
    if marker not in ("a", "p") and 1 <= hour <= 12:
        return "ambiguous", None
    return "exact", f"{hour:02d}{mm}{ss}"


def _classify(m):
    if m["dur_range"] or m["range"]:
        precision = "ambiguous" if re.search(r"\bor\b", m[0], re.I) else "range"
        return ("duration" if m["dur_range"] else "time"), precision, None
    if m["compound"]:
        return "duration", "uncertain", None
    if m["ish"]:
        return "time", "approximate", None
    if m["relative"]:
        raw = m["relative"].lower()
        precision = "vague" if re.search(_PERIOD, raw) else "relative"
        return "relative", precision, None
    if m["bare"]:
        return "time", "ambiguous", None
    kind = "duration" if m["duration"] else "date" if m["date"] or m["short_date"] else "time"
    try:
        if kind == "duration":
            precision, value = _duration_value(m)
        elif kind == "date":
            date_text = m["date"] or m["short_date"].split()[1]
            precision, value = _date_value(date_text.lower())
        elif m["spoken"]:
            hour = _number(m["hour"].lower())
            minute = _number(m["minute"].lower().removeprefix("oh").strip())
            precision, value = _time_value(f"{hour}:{minute:02d}{m['meridiem'].lower().strip()}")
        else:
            precision, value = _time_value(m[kind].lower())
    except (ValueError, OverflowError, KeyError):
        return kind, "invalid", None
    prefix = " ".join((m["qual"] or "").lower().split())
    if precision == "invalid":
        return kind, precision, None
    if m["ago"] or prefix in ("in", "for the last"):
        return "relative", "relative", None
    if prefix == "not":
        return kind, "uncertain", None
    if re.fullmatch(_BOUND, prefix):
        return kind, "bounded", None
    if prefix or m["suffix"]:
        return kind, "approximate", None
    return kind, precision, value


def temporal_mentions(text: str) -> list[dict]:
    """Return source-ordered, non-overlapping mentions with half-open codepoint offsets."""
    results = []
    for match in _MENTIONS.finditer(text):
        kind, precision, value = _classify(match)
        results.append({
            "text": match[0], "start": match.start(), "end": match.end(),
            "kind": kind, "precision": precision, "value": value,
            "needs_clarification": precision != "exact",
        })
    return results
