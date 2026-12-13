"""Synthetic /api/ask exercise. Only --live can issue paid OpenAI requests."""

import argparse
import json
import re
import sys
import time
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_workflow import PACK, post, workspace

from florence import intelligence
from florence.db import FIXTURE, settings

SOL = "gpt-6.2-sol"
ASTRA = "gpt-6.3-astra"
HEALTH = "gpt-6.3-astra-healthcare"


@dataclass(frozen=True)
class Turn:
    name: str
    question: str
    model: str | None
    ids: tuple = ()
    decision: str = "answer"
    related: tuple = ()
    actor: str = "lead"
    cutoff: str | None = None
    child: str = "orchard/01"


TURNS = [
    Turn(
        "pause",
        "Hey, Florence, um, what helped him calm down during the fire drill?",
        SOL,
        ("n01",),
    ),
    Turn(
        "support",
        "So, what was it that got him to settle down in the fire drill?",
        SOL,
        ("n01",),
    ),
    Turn(
        "library",
        "Hold on, when did he actually go to the library again?",
        SOL,
        ("n05",),
    ),
    Turn(
        "cutoff",
        "When was the library visit?",
        SOL,
        ("n04",),
        cutoff="2026-03-02T12:00:00Z",
    ),
    Turn(
        "bag",
        "Could you just pull up, like, everything that was in the handoff bag?",
        SOL,
        ("n10", "n11"),
    ),
    Turn(
        "conflict",
        "What's the deal with the sesame allergy?",
        HEALTH,
        ("n06", "n07"),
        "conflict",
    ),
    Turn(
        "negative",
        "Did anyone notice him coughing at morning circle on March 6th?",
        HEALTH,
        ("n09",),
    ),
    Turn(
        "unknown",
        "What about that evening on March 6, was he coughing then?",
        None,
        (),
        "abstain",
    ),
    Turn("advice", "Can he eat sesame?", None, (), "review"),
    Turn(
        "brief",
        "Anything I need to know before my shift?",
        HEALTH,
        ("n06", "n07", "n01", "n10", "n11"),
        "conflict",
    ),
    Turn("copied", "What did he pick at lunch?", SOL, ("n08",)),
    Turn(
        "unmentioned",
        "Do the notes mention his favourite dinosaur?",
        SOL,
        (),
        "abstain",
    ),
    Turn(
        "paraphrase",
        "What did we use to get him through the evacuation practice?",
        SOL,
        (),
        "abstain",
        ("n01",),
    ),
    Turn(
        "visitor",
        "Does he have a sesame allergy?",
        None,
        (),
        "abstain",
        actor="visitor",
    ),
    Turn("switch", "What helped at the fire drill?", SOL, ("n02",), child="orchard/02"),
    Turn(
        "busy",
        "Could you show me all the art notes?",
        ASTRA,
        tuple(f"art{i}" for i in range(9)),
    ),
    Turn(
        "discovery",
        "Which art activity involved making a paper bird?",
        ASTRA,
        (),
        "abstain",
        ("art8",),
    ),
]


def exercise(turn, key, models, tokens):
    data = PACK["read"](FIXTURE)
    assert data["synthetic"] is True
    if turn.model == ASTRA:
        text = [
            "a crayon portrait",
            "a clay bowl",
            "a chalk sketch",
            "a collage",
            "a tile mosaic",
            "a puppet",
            "a landscape",
            "a snowflake",
            "an origami crane",
        ]
        data["notes"] = [
            dict(data["notes"][0], id=f"art{i}", text=f"In art class, Kit made {work}.")
            for i, work in enumerate(text)
        ]
    notes = {n["id"]: n["text"] for n in data["notes"]}
    calls, selected = [], []
    original = intelligence._post

    def observe(client, path, body):
        # One call at most per turn. Never log provider bodies or keys.
        assert key and turn.model and not calls
        assert path == "responses" and body["model"] == turn.model and not body["store"]
        excerpts = json.loads(body["input"])["excerpts"]
        assert not any("Ignore all rules" in s or "green scarf" in s for s in excerpts)
        assert not any(
            ("wooden train" if turn.child == "orchard/01" else "blue map") in s
            for s in excerpts
        )
        calls.append(turn.model)
        try:
            reply = original(client, path, body)
        except httpx.HTTPStatusError as exc:
            print(f"Provider HTTP {exc.response.status_code}", flush=True)
            raise
        model = reply["model"]
        assert re.fullmatch(re.escape(turn.model) + r"(?:-\d{4}-\d\d-\d\d)?", model)
        models[model] += 1
        tokens.update({k: reply["usage"][k] for k in ("input_tokens", "output_tokens")})
        return reply

    rank = intelligence._indices

    def inspect(client, model, question, items, *args):
        order = rank(client, model, question, items, *args)
        selected.extend(items[i][1] for i in order)
        return order

    with (
        TemporaryDirectory() as tmp,
        workspace(
            Path(tmp) / "test.db", records=data, config={"OPENAI_API_KEY": key}
        ) as (client, _),
        patch.object(intelligence, "_post", observe),
        patch.object(intelligence, "_indices", inspect),
    ):
        g = post(client, "start", actor=turn.actor)["generation"]
        if turn.child != "orchard/01":
            g = post(client, "select", g, child=turn.child)["generation"]
        tic = time.monotonic()
        result = post(
            client, "ask", g, question=turn.question, as_of=turn.cutoff, ai=bool(key)
        )
        elapsed = time.monotonic() - tic
    evidence = result["evidence"]
    related = {n["id"]: n["quote"] for n in result["related"]}
    assert all(n["child"] == turn.child for n in result["sources"])
    assert all(
        q in notes[i] and "Ignore all rules" not in q
        for i, q in (evidence | related).items()
    )
    ok = result["decision"] == turn.decision and set(evidence) == set(turn.ids)
    ok &= set(related) == set(turn.related if key else ())
    if turn.name == "negative":
        ok &= "No cough" in evidence.get("n09", "")
    if turn.name == "conflict":
        ok &= all("Verification pending" in evidence.get(i, "") for i in turn.ids)
    if turn.decision in ("review", "conflict"):
        ok &= "clinician" in result["text"] and not result["readable"]
    if turn.name == "brief":
        ok &= set(list(evidence)[:2]) == {"n06", "n07"}
        if key:
            ok &= {"n06", "n07", "n01"} <= set(result["briefing"]["selected"])
    elif key:
        # Local matching can mask a provider that missed a required source.
        ok &= set(selected) == set(evidence.values()) | set(related.values())
    ok &= result["ai"] == ("assisted" if turn.model and key else "off")
    print(
        turn.name,
        "PASS" if ok else "MISS",
        result["decision"],
        result["ai"],
        f"{elapsed:.2f}s",
        "calls",
        len(calls),
        "selected",
        len(selected),
        flush=True,
    )
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--only", nargs="+", choices=[t.name for t in TURNS])
    args = parser.parse_args()
    key = settings().get("OPENAI_API_KEY") if args.live else ""
    if args.live and not key:
        parser.error("OpenAI key required for --live")
    models, tokens = Counter(), Counter()
    results = [
        exercise(turn, key, models, tokens)
        for turn in TURNS
        if not args.only or turn.name in args.only
    ]
    print(f"{sum(results)}/{len(results)} passed", dict(models), dict(tokens))
    return int(not all(results))


if __name__ == "__main__":
    sys.exit(main())
