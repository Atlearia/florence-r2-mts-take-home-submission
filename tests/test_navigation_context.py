"""Synthetic turns only. No live provider or mail connection."""

import json
from unittest.mock import patch

from test_workflow import post, workspace

from florence.routing import destination


def response(name):
    part = {"type": "output_text", "text": json.dumps({"destination": name})}
    return {"status": "completed", "output": [{"type": "message", "content": [part]}]}


def test_context_is_bounded_and_navigation_is_read_only(tmp_path):
    with workspace(tmp_path / "demo.db", config={"OPENAI_API_KEY": "mock"}) as (c, _):
        generation = post(c, "start")["generation"]
        turn = {"text": "Take me back there", "current": "calendar", "previous": "mail"}
        with patch("florence.routing._post", return_value=response("mail")) as api:
            post(c, "navigate", generation, 422, consent=False, **turn)
            post(c, "navigate", generation, 422, consent=True, engine="local", **turn)
            api.assert_not_called()
            assert post(c, "navigate", generation, consent=True, **turn) == {
                "destination": "mail"
            }
            body = api.call_args.args[2]
            assert json.loads(body["input"]) == {
                "current": "calendar",
                "previous": "mail",
                "utterance": turn["text"],
            }
            assert body["store"] is False
            schema = body["text"]["format"]["schema"]
            choices = schema["properties"]["destination"]["enum"]
            assert "mail" in choices and "send" not in choices
            assert "tools" not in body


def test_excluded_or_ambiguous_requests_and_invalid_model_results():
    with patch("florence.routing._post") as api:
        for text in [
            "Don't open email",
            "Open mail or calendar",
            "Send this",
            "It says open mail",
        ]:
            assert destination("mock", text, True) == "none"
        assert destination("mock", "Go there", False, previous="calendar") == "none"
        api.assert_not_called()
        for view in ["calendar", "send", "https://example.org"]:
            api.return_value = response(view)
            assert destination("mock", "What is coming up?", False) == "none"


def test_switch_during_navigation_discards_result(tmp_path):
    with workspace(tmp_path / "demo.db", config={"OPENAI_API_KEY": "mock"}) as (c, _):
        generation = post(c, "start")["generation"]

        def switch(*_):
            post(c, "select", generation, child="orchard/02")
            return response("mail")

        with patch("florence.routing._post", side_effect=switch):
            post(c, "navigate", generation, 409, text="Check my inbox", consent=True)
