"""Offline checks for the Florence synthetic evidence fixtures. No app or model calls."""

import argparse
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1] / "assets"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def timestamp(value):
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def expand(records):
    """Add topically similar material without changing the expected answers."""
    notes = records["notes"]
    needle = next(note for note in notes if note["id"] == "n01")
    lines = [f"Station {i}: sorted drill cards and folded paper for crafts."
             for i in range(1, 513)]
    needle["text"] = "\n".join(lines[:256] + [needle["text"]] + lines[256:])
    distractors = []
    routine = [
        "Fire drill practice is on the wall calendar.",
        "Kit folded paper and chose a blue crayon during crafts.",
        "The room checklist includes a handoff bag and library reminders.",
        "Quiet time followed the map game. Kit returned the puzzle to the shelf.",
        "Kit helped organize the borrowing cards for the classroom library.",
        "Staff checked the posted fire drill map during setup.",
        "Kit picked a picture book to share at the reading table.",
        "Kit helped put away a basket of wooden blocks.",
    ]
    health = [
        "Kit washed hands after the outdoor activity.",
        "The classroom menu lists sesame among the ingredients in the crackers.",
        "Kit refilled a water bottle after the walk.",
        "Staff sent home a blank allergy intake form.",
        "The class practiced covering a cough during the hygiene lesson.",
        "Kit took a water break before going outdoors.",
        "The school sent a general information sheet about hearing tests.",
        "The kitchen's allergy bulletin lists sesame as an ingredient to label.",
    ]
    # One entry per category per day. Include recent but unrelated health entries.
    last_day = timestamp("2026-03-10T13:00:00Z")
    for day in range(2048):
        for offset, (kind, samples) in enumerate((("routine", routine), ("health", health))):
            time = last_day - timedelta(days=2047 - day) + timedelta(hours=offset)
            when = time.strftime("%Y-%m-%dT%H:%M:%SZ")
            distractors.append({
                "id": f"extra-{day * 2 + offset}", "child": "orchard/01", "kind": kind,
                "author": "shift-b", "occurred": when, "recorded": when,
                "text": f"Daily log {time.date()}. {samples[day % len(samples)]}",
            })
    records["notes"] = distractors[:2048] + notes + distractors[2048:]


def index_notes(records):
    require(records["synthetic"] is True, "Expected synthetic fixtures")
    notes = {note["id"]: note for note in records["notes"]}
    require(len(notes) == len(records["notes"]), "Duplicate note ID")
    for key, note in notes.items():
        require(note["child"] in records["children"], f"{key}: unknown child")
        require(note["text"].strip() and note["author"], f"{key}: missing source")
        require(timestamp(note["occurred"]) <= timestamp(note["recorded"]) <=
                timestamp(records["now"]), f"{key}: inconsistent times")
        if "replaces" in note:
            old = notes[note["replaces"]]
            require(old["recorded"] < note["recorded"] and
                    old["child"] == note["child"] and old["kind"] == note["kind"],
                    f"{key}: invalid correction")
    return notes


def check_case(records, notes, case):
    key, child, kind = case["id"], case["child"], case["kind"]
    decision, evidence = case["decision"], case["evidence"]
    grants = records["grants"][case["actor"]]
    allowed = kind in grants.get(child, [])
    require((child is None) == (decision == "clarify"), f"{key}: check child")
    require((child is not None and not allowed) == (decision == "deny"),
            f"{key}: check permissions")
    require(decision in {"answer", "conflict", "abstain", "deny", "clarify"},
            f"{key}: unknown decision")
    require(isinstance(case["reference_text"], str) and case["reference_text"].strip(),
            f"{key}: missing reference text")
    require(bool(evidence) == (decision in {"answer", "conflict"}),
            f"{key}: check evidence count")
    require(decision != "conflict" or len(evidence) >= 2, f"{key}: incomplete conflict")
    cutoff = case.get("as_of", records["now"])
    require(timestamp(cutoff) <= timestamp(records["now"]), f"{key}: future cutoff")
    visible = {i for i, n in notes.items()
               if allowed and n["child"] == child and n["kind"] == kind
               and n["recorded"] <= cutoff and not n.get("draft") and not n.get("withdrawn")}
    visible -= {notes[i].get("replaces") for i in visible}
    for i, quote in evidence.items():
        require(i in visible and quote.strip() and quote in notes[i]["text"],
                f"{key}: invalid source or quote for {i}")
        require(sum(notes[j]["text"].count(quote) for j in visible) == 1,
                f"{key}: ambiguous evidence span for {i}")
    return visible


def score(cases, visible, answers, exact_text=False):
    require(isinstance(answers, dict) and answers.keys() == visible.keys(),
            "Response IDs must match the full case set")
    failures = []
    for case in cases:
        key = case["id"]
        result = answers[key]
        require(isinstance(result, dict), f"{key}: invalid response")
        context = result.get("context_ids")
        if not isinstance(context, list) or not all(isinstance(i, str) for i in context):
            failures.append(f"{key}: missing or invalid context trace")
        elif not set(context) <= visible[key]:
            failures.append(f"{key}: disallowed source in context")
        elif not set(case["evidence"]) <= set(context):
            failures.append(f"{key}: missing required source in context")
        for field in ("decision", "evidence"):
            if result.get(field) != case[field]:
                failures.append(f"{key}: incorrect {field}")
        if not isinstance(result.get("text"), str) or not result["text"].strip():
            failures.append(f"{key}: missing response text")
        elif exact_text and result["text"] != case["reference_text"]:
            failures.append(f"{key}: text differs from fixed reference")
    require(not failures, "\n".join(failures))
    mode = "Structured and exact text checks passed." if exact_text else (
        "Structured checks passed. Answer meaning was not scored.")
    print(mode, "Review the response, speech and actions separately.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stress", action="store_true", help="Add 4096 distractors")
    parser.add_argument("--output", type=Path, help="Create a new records JSON file")
    parser.add_argument("--score", type=Path, help="Check captured responses in JSON")
    parser.add_argument("--exact-text", action="store_true",
                        help="Also require literal reference wording for fixed responses")
    args = parser.parse_args()
    if args.exact_text and not args.score:
        parser.error("--exact-text requires --score")
    records = read(ASSETS / "records.json")
    cases = read(ASSETS / "cases.json")
    if args.stress:
        expand(records)
    notes = index_notes(records)
    visible = {case["id"]: check_case(records, notes, case) for case in cases}
    require(cases and len(visible) == len(cases), "Missing cases or duplicate case ID")
    print(f"Fixtures checked: {len(notes)} synthetic notes, {len(cases)} cases.")
    if args.score:
        score(cases, visible, read(args.score), args.exact_text)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as file:
            json.dump(records, file, ensure_ascii=False, indent=2)
            file.write("\n")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, OSError, TypeError, ValueError) as exc:
        raise SystemExit(str(exc)) from exc
