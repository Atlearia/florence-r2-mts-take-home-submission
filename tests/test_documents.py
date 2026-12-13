"""Offline source-fidelity checks on structured fictional records, not PDF or clinical QA."""

import json
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from florence.db import Store
from florence.recall import recall
from florence.records import Problem, active, open_session

DOCUMENTS = Path(__file__).resolve().parents[1] / "test data" / "records.json"
# Independent topical search probes, grouped by template in document-ID order.
# Neither the search terms nor the README's simulated answers enter the store.
PROBES = (
    "print shop",
    "spastic diplegia",
    "shoulder aches",
    "vibrating watch",
    "definite seizure",
    "reception desk",
    "expressive aphasia",
    "allergy history",
    "talking meter",
    "picture strip",
    "knee prosthesis",
    "background noise",
    "left thumb",
    "childhood assessment",
    "grocery labels",
    "communication during play",
    "sensor patch",
    "bathroom layout",
    "vendor quote",
    "choir rehearsals",
    "flank pain",
    "dehydration",
    "physiotherapy confirmed",
    "acute appendicitis",
    "hip reconstruction",
    "daytime sleepiness",
    "depressive episode",
    "wrist fracture",
    "staring spells",
    "bowel resection",
    "studio shift",
    "toy bakery",
    "first bench",
    "four square",
    "family calendar",
    "lighting board",
    "morning requested",
    "library book group",
    "bus connection",
    "small bowls",
    "crowded coat room",
    "classroom interpreter",
    "paved loop",
    "late arrivals",
    "contracted braille",
    "viral fatigue",
    "speech device",
    "oral quizzes",
    "sorting book returns",
    "secondary school",
)


def subject(doc):
    return f"{doc['organization_id']}/{doc['subject_id']}"


def source(doc):
    return f"{doc['document_id']}@{doc['revision']}"


def instant(value):
    when = datetime.fromisoformat(value)
    assert when.utcoffset() is not None
    return when.astimezone(UTC)


def stamp(when):
    return when.isoformat(timespec="microseconds").replace("+00:00", "Z")


@pytest.fixture
def documents(tmp_path):
    docs = json.loads(DOCUMENTS.read_text(encoding="utf-8-sig"))
    assert len(docs) == len(PROBES) == 50
    assert all(d["synthetic"] is True for d in docs)
    children = {subject(d): d["given_name"] for d in docs}
    assert len(children) == len({source(d) for d in docs}) == 50
    grants = {"reviewer": {child: ["health"] for child in children}}
    notes = []
    for doc in docs:
        grants[doc["document_id"]] = {subject(doc): ["health"]}
        notes.append(
            {
                "id": source(doc),
                "child": subject(doc),
                "author": doc["author_id"],
                "kind": "health",
                "occurred": stamp(instant(doc["event_at"])),
                "recorded": stamp(instant(doc["recorded_at"])),
                "text": "\n".join(f"{k}: {v}" for k, v in doc["fields"].items()),
            }
        )
    path = tmp_path / "fictional.sqlite"
    seed = {"synthetic": True, "children": children, "grants": grants, "notes": notes}
    Store(local=path, records=seed).close()
    # Read from the persisted store with no in-memory seed available.
    store = Store(local=path)
    try:
        yield store, docs
    finally:
        store.close()


def test_fifty_documents_are_isolated_and_quotable_after_reopen(documents):
    store, docs = documents
    for i, (doc, probe) in enumerate(zip(docs, PROBES, strict=True)):
        assert doc["document_id"] == f"SIM-{i + 1:03d}"
        token = f"reader-{i}"
        open_session(store, token, doc["document_id"], 300)
        with active(store, token, None) as scope:
            assert set(scope.choices) == {subject(doc)}
            entered = instant(doc["recorded_at"])
            assert (
                scope.current("health", stamp(entered - timedelta(microseconds=1)))
                == []
            )
            rows = scope.current("health", stamp(entered))
            assert len(rows) == 1
            row = rows[0]
            assert (row["child"], row["id"], row["author"]) == (
                subject(doc),
                source(doc),
                doc["author_id"],
            )
            assert row["occurred"] == stamp(instant(doc["event_at"]))
            assert row["recorded"] == stamp(entered)
            assert row["text"].splitlines() == [
                f"{k}: {v}" for k, v in doc["fields"].items()
            ]
            assert scope.history(source(doc))["notes"] == rows
            result = recall(
                rows, f"What was recorded about {probe}?", "health", stamp(entered)
            )
            assert set(result["evidence"]) == {source(doc)}, source(doc)
            quote = result["evidence"][source(doc)]
            assert quote in row["text"] and probe in quote.casefold()
            assert (
                recall(rows, "Unlisted turquoise spaceship?", "health")["decision"]
                == "abstain"
            )
            for action, arg in (
                (scope.select, subject(docs[i - 1])),
                (scope.history, source(docs[i - 1])),
                (scope.current, "routine"),
            ):
                with pytest.raises(Problem) as denied:
                    action(arg)
                assert denied.value.status == 403


def test_duplicate_given_names_require_explicit_selection_and_reject_replay(documents):
    store, docs = documents
    names = Counter(doc["given_name"] for doc in docs)
    assert {name for name, n in names.items() if n > 1} == {"Anouk", "Oren"}
    for name in ("Anouk", "Oren"):
        first, second = [d for d in docs if d["given_name"] == name]
        assert first["organization_id"] != second["organization_id"]
        token = "picker-" + name
        open_session(store, token, "reviewer", 300)
        with pytest.raises(Problem) as missing, active(store, token, None) as scope:
            scope.current()
        assert missing.value.status == 403
        with active(store, token, None, allow_picker=True) as scope:
            assert scope.state()["child"] is None and "notes" not in scope.state()
            scope.select(subject(first))
            old = scope.session["generation"]
            assert [
                r["id"]
                for r in scope.current(cutoff=stamp(instant(first["recorded_at"])))
            ] == [source(first)]
        with active(store, token, old) as scope:
            scope.select(subject(second))
            rows = scope.current(cutoff=stamp(instant(second["recorded_at"])))
            assert [r["id"] for r in rows] == [source(second)]
            with pytest.raises(Problem) as denied:
                scope.history(source(first))
            assert denied.value.status == 403
        with pytest.raises(Problem) as stale, active(store, token, old):
            pytest.fail("A generation from a different subject was accepted")
        assert stale.value.status == 409
