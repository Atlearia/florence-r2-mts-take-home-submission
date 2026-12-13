# What did the speaker actually say about time?

Given a final, authorized draft, [`temporal_mentions`](temporal.py) marks the speaker's original words. It uses local Python 3.11+ with no extra dependencies, network, reference clock or storage. Use the same function for a typed draft and a finished transcript.

```python
from voice_intake.temporal import temporal_mentions

draft = "this morning I waited a couple minutes then played at 3 PM"
mentions = temporal_mentions(draft)
assert [m["value"] for m in mentions] == [None, None, "15"]
assert all(draft[m["start"]:m["end"]] == m["text"] for m in mentions)
```

## Interpret a mention

Offsets are half-open Python Unicode code point indices, relative to the exact string passed in. Add the clause's starting offset if scanning slices. JavaScript string indices count UTF-16 code units and can differ after emoji. Match against the same revision before presenting an excerpt.

| Source text | Kind | Precision | Value |
| --- | --- | --- | --- |
| this morning | relative | vague | null |
| a couple minutes | duration | vague | null |
| about 20 mins | duration | approximate | null |
| at least 5 minutes | duration | bounded | null |
| three to five minutes | duration | range | null |
| 5 minutes ago | relative | relative | null |
| 5 minuites | duration | uncertain | null |
| at three thirty | time | ambiguous | null |
| 25:00 | time | invalid | null |
| at 3 PM | time | exact | `"15"` |
| at three thirty PM | time | exact | `"15:30"` |
| 29 February 2024 | date | exact | `"2024-02-29"` |
| half an hour | duration | exact | `{"amount":0.5,"unit":"hour"}` |

Only exact mentions have values. A clock hour stays an hour. No minute, calendar date or zone gets added. Full dates accept a four-digit year first or a spelled-out month and explicit day and year. Numeric month/day order stays unresolved. Durations keep the stated unit. No conversion from a month to a number of days occurs.

`needs_clarification` flags non-exact mentions. Keep vague language intact if it is sufficient for the intended use. When precision matters, ask a focused question such as “Did you mean 3 AM or 3 PM?” or “Should I keep ‘a couple minutes’ as written?” Avoid pressure to invent a time. An invalid date requires correction before use.

**Scope matters.** An exact mention identifies words, not a verified event. In “did not sleep for 10 minutes,” the ten-minute mention cannot establish sleep. Retain the original clause, negative wording and uncertainty. In a correction, show both expressions for review. Never turn a partial transcript, spoken agreement or matching time into an authorization, playback or write. Invalidate the draft when scope changes.

## Why keep unsupported times unresolved?

[Chrono's parsed results](https://github.com/wanasit/chrono#parsed-results-and-components) distinguish a component the speaker supplied from an implied one. [Dateparser's incomplete-date settings](https://dateparser.readthedocs.io/en/stable/settings.html#handling-incomplete-dates) show why accepting a default timestamp can silently introduce today's day or another calendar field. Florence instead matches a bounded English vocabulary and validates supported calendar and clock fields with Python's date and time constructors. [Duckling's English duration corpus](https://github.com/meta/duckling/blob/main/Duckling/Duration/EN/Corpus.hs) informed tests of fractional and spelled-out quantities. No third-party parser service is required.

The recognizer covers common English phrases, abbreviations and selected misspellings. It does not resolve geography, time zones, unspoken AM/PM, recurrence, general fractions, arbitrary spelling errors or all compound expressions. Multiple mentions do not by themselves indicate which event each modifies. A missed expression remains in the source. No matches do not prove the speaker gave no time. A host must preserve the raw draft and seek review when the intended time is unclear.

Run `python -B -m unittest discover -s voice_intake/tests -p test_temporal.py -v` from the repository root. [Synthetic regression tests](tests/test_temporal.py) exercise preserved offsets, malformed values, mixed input, corrections, and missing units. No user or clinical evaluation is implied.
