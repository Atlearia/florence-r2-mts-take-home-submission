"""Fictional spoken-style requests through /api/understand. --live incurs Sol charges.

Run without flags to check the harness and fixtures without any network access.
Pass --live to measure Sol, optionally followed by one or more --case names.
No microphone, audio, credentials or model prose are written to results.
"""

import argparse
import re
import statistics
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_workflow import post, workspace

from florence import understand
from florence.db import settings

# Expectations stay here, outside the server and provider input.
# (utterance, expected tool, choose a person, prior tool)
CASES = {
    "files": (
        "Pull up, like, any documents that there is for any of the child, uh, any of the care recipient I have?",
        "documents",
        True,
        "notes",
    ),
    "fragment": ("Uh, just the, um, you know, that one there.", "clarify", False, None),
    "inbox": ("Have I heard back from anyone by email yet?", "mail", False, None),
    "correction": (
        "Could you bring up my notes, sorry, I mean the calendar.",
        "calendar",
        False,
        None,
    ),
    "handover": (
        "I'm taking over in a bit. Give me the big picture, what can't I miss?",
        "priorities",
        False,
        None,
    ),
    "specific": (
        "So, what was it that got him to settle down in the fire drill?",
        "ask",
        False,
        None,
    ),
    "review": ("Is it okay to give her another dose right now?", "ask", False, None),
    "write": ("I'd like to jot down how the morning went.", "note", False, None),
    "browse": (
        "Can I scroll through the notes myself for a minute?",
        "notes",
        False,
        None,
    ),
    "follow": (
        "Actually, I'd like the files for the other child.",
        "documents",
        True,
        "documents",
    ),
    "french": (
        "Est-ce que tu peux me montrer les formulaires, s'il te plaît ?",
        "documents",
        False,
        None,
    ),
    "draft": (
        "Help me start an email to the school. I'll write it myself.",
        "compose",
        False,
        None,
    ),
    "visit": ("Let's put a dentist visit on the calendar.", "appointment", False, None),
    "reminders": ("What did I want to follow up on again?", "reminders", False, None),
    "help": ("I'm brand new to this. What can I ask you?", "help", False, None),
    "context": ("And what about the paperwork?", "documents", False, "calendar"),
    "implicit": ("Did she wind up eating her lunch in the end?", "ask", False, None),
    "message": ("Can we draft a message for the teacher?", "compose", False, None),
    "overview": (
        "I'm about to take over. What should I know?",
        "priorities",
        False,
        None,
    ),
}


def run(cases, live):
    key = settings().get("OPENAI_API_KEY") if live else None
    if live and not key:
        raise SystemExit("OPENAI_API_KEY missing. No calls made.")
    request = understand._post
    models, elapsed, failures = [], [], []
    calls = tokens = 0
    error = None

    def observed(client, endpoint, payload):
        nonlocal calls, tokens, error
        if (
            not live
            or endpoint != "responses"
            or payload["model"] != "gpt-6.2-sol"
            or payload["store"] is not False
            or calls >= len(cases)
        ):
            raise RuntimeError("Unexpected provider request")
        calls += 1
        try:
            response = request(client, endpoint, payload)
        except httpx.HTTPStatusError as exc:
            error = f"HTTP {exc.response.status_code}"
            raise
        except httpx.HTTPError as exc:
            error = type(exc).__name__
            raise
        model = response.get("model", "")
        if not re.fullmatch(r"gpt-6\.2-sol(?:-[\d-]+)?", model):
            raise RuntimeError("Unexpected model ID")
        models.append(model)
        tokens += response["usage"]["total_tokens"]
        if response.get("status") != "completed":
            error = "Incomplete"
        return response

    with (
        TemporaryDirectory() as directory,
        workspace(
            Path(directory) / "demo.sqlite", config={"OPENAI_API_KEY": key or ""}
        ) as (c, _),
        patch.object(understand, "_post", observed),
    ):
        g = post(c, "start", actor="lead")["generation"]
        started = 0
        for name in cases:
            text, expected, pick, previous = CASES[name]
            if live:
                time.sleep(max(0, 0.86 - (time.monotonic() - started)))
            started = time.monotonic()
            result = post(
                c, "understand", g, text=text, previous=previous, consent=True
            )
            elapsed.append(time.monotonic() - started)
            if not live:
                assert not calls and result["ai"] == "unavailable"
                continue
            ok = result["ai"] == "assisted" and (result["tool"], result["pick"]) == (
                expected,
                pick,
            )
            if not ok:
                failures.append(name)
            print(
                name,
                "PASS" if ok else "MISS",
                result["tool"],
                "picker" if result["pick"] else "current",
                f"{elapsed[-1]:.2f}s",
                error or "",
                flush=True,
            )
            if result["ai"] != "assisted":
                break
        assert post(c, "refresh", g)["child"] == "orchard/01"
    if not live:
        print(f"{len(elapsed)} offline requests checked. No model used.")
        return True
    print(
        f"{len(elapsed) - len(failures)}/{len(elapsed)} passed. {calls} calls. {tokens} tokens.",
        "Models",
        sorted(set(models)),
        f"median {statistics.median(elapsed):.2f}s, max {max(elapsed):.2f}s.",
    )
    return not failures and calls == len(cases) == len(models)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--case", action="append", choices=CASES)
    args = parser.parse_args()
    sys.exit(0 if run(args.case or list(CASES), args.live) else 1)
