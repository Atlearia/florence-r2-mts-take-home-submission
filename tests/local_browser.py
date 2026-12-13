"""Disposable browser runs. Only conversation and speech_realism support paid --live."""

import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
from collections import Counter
from contextlib import contextmanager, nullcontext
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from florence import dialogue, intelligence, personal, records, understand
from florence.db import Store
from florence.server import create_app


def seed_admin(store):
    """Set up a single fictional profile in the disposable connected workspace."""
    personal.unlock(store, secrets.token_urlsafe(), "Morgan")
    with store.transaction("test") as tx:
        salt = tx.one("select salt from owner")["salt"]
    password = secrets.token_urlsafe(4)
    store.local.with_suffix(".admin.scrypt").write_bytes(
        personal.admin_verifier(password, salt)
    )
    return password.encode()


def seed_speech_notes(store):
    """Use ordinary draft + commit in the fictional owner's empty self profile."""
    notes = (
        ("routine", "During the fire drill, a folded blue map helped me settle."),
        ("health", "Parent reports a sesame allergy. Verification pending."),
        ("health", "Intake form states no sesame allergy. Verification pending."),
    )
    token = secrets.token_urlsafe()
    records.open_session(store, token, personal.OWNER, 60)
    try:
        with records.active(store, token, None) as scope:
            assert scope.child == personal.account_info(scope)["selfId"]
            assert not scope.current()
            generation = scope.session["generation"]
        for kind, text in notes:
            with records.active(store, token, generation) as scope:
                draft = scope.draft(
                    kind=kind, text=text, occurred="2026-02-03T17:30:00Z"
                )
            with records.active(store, token, generation) as scope:
                scope.commit(draft["draft_id"])
    finally:
        records.end_session(store, token)


@contextmanager
def observe_speech_models(live):
    """Count completed model responses without saving inputs or generated text."""
    sol, astra, health = "gpt-6.2-sol", "gpt-6.3-astra", "gpt-6.3-astra-healthcare"
    send = intelligence._post
    calls, models = [], Counter()

    def observe(client, path, body):
        model = body["model"]
        if (
            not live
            or path != "responses"
            or body["store"] is not False
            or model not in (sol, astra, health)
            or len(calls) >= 10
        ):
            raise RuntimeError("Unexpected model call in the speech suite.")
        calls.append(model)
        reply = send(client, path, body)
        if reply.get("status") != "completed" or not re.fullmatch(
            re.escape(model) + r"(?:-\d{4}-\d\d-\d\d)?", reply.get("model", "")
        ):
            raise RuntimeError("Unexpected model response.")
        models[reply["model"]] += 1
        return reply

    with (
        patch.object(understand, "_post", observe),
        patch.object(dialogue, "_post", observe),
        patch.object(intelligence, "_post", observe),
    ):
        try:
            yield
        finally:
            print("Model requests", len(calls), "completed", dict(models), flush=True)
    if live:
        assert astra in calls and health in calls and len(calls) == sum(models.values())


@contextmanager
def synthetic_dialogue():
    # Mock only the provider boundary. No parser, server or browser response stubs.
    import json

    turns = [
        ("Is there a way for you to, like, even think?", "I can reason through questions with you."),
        ("No. Okay, like, can you answer, like, 2 plus 2?", "Four."),
        ("Like, answer me, like, what is two plus two?", "Two plus two is four."),
        ("Can you answer me what is two plus two?", "It comes to four."),
        ("Turn that into a bedtime story.", "Four tiny stars sailed across the sky."),
        ("Who are my care recipients?", "people"),
        ("What context do you know?", "overview"),
        ("Can you help me plan around that?", "We can start by choosing one care recipient and reviewing their notes."),
        ("What do you have access to?", "overview"),
        ("Tell me something different.", "Here is a new idea."),
        ("Could we check my calendar?", "calendar"),
    ]
    past = []
    pending = []

    def prose(answer):
        return {"status": "completed", "output": [{
            "type": "message", "role": "assistant", "content": [{"type": "output_text", "text": answer}],
        }]}

    def simulate(client, path, body):
        assert path == "responses" and body["model"] == "gpt-6.3-astra"
        last = body["input"][-1]["content"]
        if last.startswith("{"):
            outcome = json.loads(last)["workspace_result"]
            assert "tools" not in body and "parallel_tool_calls" not in body
            messages, action = pending.pop()
            # Only append the result, never the planner's provisional prompt.
            assert body["input"][:-1] == messages
            if action == "calendar":
                assert outcome["tool"] == "calendar" and not outcome["switched"]
                assert outcome["status"] == "returned"
                assert "Current screen: calendar." in body["instructions"]
                assert "Add appointment" in body["instructions"]
                return prose("Your calendar is open. You can add an appointment here.")
            assert outcome["tool"] == "context" and outcome["status"] == "displayed"
            assert outcome["section"] == action
            return prose("Here is your care team." if action == "people" else "Here is what I can use.")
        assert not pending
        question, answer = turns.pop(0)
        assert body["input"][-1] == {"role":"user", "content":question}
        if answer in ("overview", "people", "calendar"):
            assert "Zoya Elmwell" in body["instructions"]
            pending.append((body["input"], answer))
            calendar = answer == "calendar"
            if calendar:
                assert "Current screen: today." in body["instructions"]
            command = {
                "tool": "calendar" if calendar else "context",
                "search": "" if calendar else answer,
                "pick": False, "person": None, "value": None, "prompt": "Let me check.",
            }
            return {"status":"completed", "output":[{"type":"function_call","name":"workspace",
                    "arguments": json.dumps(command)}]}
        if question == "Tell me something different.":
            past.clear()
        if question == "Can you help me plan around that?":
            assert body["input"][-5]["content"] == "Who are my care recipients?"
            assert "Odel Fennick" in body["input"][-4]["content"]
            assert body["input"][-3]["content"] == "What context do you know?"
            assert "50 saved PDFs" in body["input"][-2]["content"]
            assert "Here is your care team." not in body["input"][-4]["content"]
            assert "Here is what I can use." not in body["input"][-2]["content"]
            assert body["input"][:-5] == past[2:]
            past[:] = body["input"][:-1]
        past.append({"role": "user", "content": question})
        assert body["input"] == past
        past.append({"role": "assistant", "content": answer})
        return prose(answer)
    with patch.object(dialogue, "_post", simulate):
        yield
    assert not turns and not pending


def simulate_controls(client, path, body):
    """Mock only the provider. Resolve a spoken label against its current inventory."""
    import json

    assert path == "responses" and body["store"] is False
    inventory = json.loads(body["instructions"].rsplit("\n", 1)[1])
    view = inventory["view"]
    words = body["input"][-1]["content"]
    if words.startswith("{"):
        assert "tools" not in body
        outcome = json.loads(words)["workspace_result"]
        answer = f"{outcome['tool']} {outcome['status']}"
    else:
        command, _, label = words.partition(" ")
        args = {
            "person": None,
            "value": None,
            "search": "",
            "pick": False,
            "prompt": None,
        }
        if command == "Press":
            matches = [
                c
                for c in view["controls"]
                if re.sub(r" \((on|off)\)$", "", c["label"]) == label
            ]
            if len(matches) == 1:
                args.update(
                    tool="press",
                    search=matches[0]["id"],
                    person=matches[0].get("profile"),
                )
            else:
                answer = f"{len(matches)} enabled matches for {label}"
        elif command == "Set":
            field, _, value = label.partition(" to ")
            (target,) = [
                f for f in view["fields"] if f["label"] == field and not f["disabled"]
            ]
            args.update(tool="fill_field", search=target["id"], value=value)
        elif command == "Type":
            args.update(tool="draft_input", value=label)
        elif words == "Can we talk about something else?":
            answer = "Would you like a story?"
        elif words == "Yes":
            answer = "There was once a lantern."
        elif words == "Show the full conversation":
            args.update(tool="talk")
        elif "appointment for " in words:
            name = words.rsplit(" for ", 1)[1]
            (recipient,) = [
                p for p in inventory["people"] if p["name"].split()[0] == name
            ]
            args.update(tool="appointment", person=recipient["profile"])
        else:
            raise AssertionError("Unexpected simulated command")
        if "tool" in args:
            return {
                "status": "completed",
                "output": [
                    {
                        "type": "function_call",
                        "name": "workspace",
                        "arguments": json.dumps(args),
                    }
                ],
            }
    return {
        "status": "completed",
        "output": [
            {
                "type": "message",
                "role": "assistant",
                "content": [{"type": "output_text", "text": answer}],
            }
        ],
    }


def run(script, *args):
    if script not in (
        "interface",
        "resident",
        "mobile",
        "switch",
        "connected",
        "acoustic",
        "forms",
        "handsfree",
        "assistant",
        "dialogue",
        "control_access",
        "speech_realism",
        "conversation",
    ):
        raise ValueError("Choose a mobile browser suite.")
    fixtures = script not in (
        "connected",
        "acoustic",
        "forms",
        "handsfree",
        "assistant",
        "dialogue",
        "control_access",
        "speech_realism",
    )
    with TemporaryDirectory() as directory, socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        store = Store(local=Path(directory) / "check.sqlite", personal=not fixtures)
        admin = seed_admin(store) if not fixtures else None
        if (
            script in ("forms", "acoustic")
            and os.getenv("FLORENCE_TEST_HOSPITAL_FORMS") == "1"
        ):
            from florence import forms

            forms.install_hospitals(store)
        config = {"FLORENCE_STORAGE": "sqlite"}
        if script in ("dialogue", "control_access"):
            config["OPENAI_API_KEY"] = "synthetic"
        if script == "speech_realism":
            seed_speech_notes(store)
        live = script in ("conversation", "speech_realism") and args == ("--live",)
        if live:
            from florence.db import settings

            key = settings().get("OPENAI_API_KEY")
            if not key:
                raise RuntimeError("Live tests need OpenAI configuration.")
            config["OPENAI_API_KEY"] = key
        app = create_app(store=store, config=config, demo=fixtures)
        server = uvicorn.Server(
            uvicorn.Config(
                app, access_log=False, proxy_headers=False, log_level="warning"
            )
        )
        thread = threading.Thread(
            target=server.run, kwargs={"sockets": [sock]}, daemon=True
        )
        thread.start()
        try:
            while not server.started:
                if not thread.is_alive():
                    raise RuntimeError("Test server failed")
                time.sleep(0.05)
            url = f"http://127.0.0.1:{sock.getsockname()[1]}/"
            with (
                observe_speech_models(live)
                if script == "speech_realism"
                else patch.object(dialogue, "_post", simulate_controls)
                if script == "control_access"
                else synthetic_dialogue() if script == "dialogue" else nullcontext()
            ):
                subprocess.run(
                    ["node", f"tests/{script}.cjs", url, directory, *args],
                    input=admin,
                    check=True,
                )
        finally:
            server.should_exit = True
            thread.join(timeout=4)
            store.close()


if __name__ == "__main__":
    run(*sys.argv[1:])
