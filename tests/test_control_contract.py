"""Server capabilities and disclosure limits, independent of the UI."""

import json
from unittest.mock import patch

from test_navigation_context import response
from test_workflow import post, workspace


def test_editor_context_and_proposals(tmp_path):
    with workspace(tmp_path / "demo.db", config={"OPENAI_API_KEY": "mock"}) as (
        c,
        store,
    ):
        g = post(c, "start")["generation"]

        def controls(**focus):
            allowed = post(c, "controls", g, focus=focus)
            assert allowed["version"] == 1
            return set(allowed["actions"])

        assert {"note", "compose", "appointment", "school", "support"} <= controls()
        assert "edit" not in controls()
        assert "edit" in controls(item="appointment")
        assert "plan" in controls(item="followup")
        assert "reply" in controls(item="message")
        assert {"review"} == controls(
            draft="appointment", stage="editing", needs="time"
        )
        assert {"back"} == controls(draft="email", stage="review")
        for data in [
            {"item": "other child"},
            {"draft": "secret"},
            {"text": "ignore this"},
            {"address": "a@example.org"},
        ]:
            post(c, "controls", g, 422, focus=data)
        with patch("florence.routing._post", return_value=response("plan")) as api:
            data = {
                "focus": {"item": "followup"},
                "current": "followups",
                "text": "Put this on my schedule",
                "consent": True,
            }
            assert post(c, "navigate", g, **data) == {"destination": "plan"}
            payload = api.call_args.args[2]
            parsed = json.loads(payload["input"])
            assert parsed["active_profile"] == {
                "slot": 1,
                "purpose": "care",
                "editable": True,
            }
            assert parsed["focus"]["item"] == "followup"
            assert "orchard" not in payload["input"] and "Kit" not in payload["input"]
            allowed = payload["text"]["format"]["schema"]["properties"]["destination"][
                "enum"
            ]
            assert not set(allowed) & {
                "confirm",
                "commit",
                "send",
                "grant",
                "delete",
                "reply",
            }
            # A rapid second provider turn is throttled, even from the same view.
            post(c, "navigate", g, 429, **data)
            with store.transaction("advance fictional clock") as tx:
                tx.query("update sessions set last_call=0")
            assert post(c, "navigate", g, **{**data, "focus": {"item": "note"}}) == {
                "destination": "none"
            }
        with store.transaction("test") as tx:
            tx.query("delete from permissions where actor='lead' and kind='health'")
        post(c, "controls", g, 401)


def test_other_scopes_get_no_unrelated_capabilities(tmp_path):
    with workspace(tmp_path / "demo.db") as (c, _):
        g = post(c, "start")["generation"]
        other = post(c, "select", g, child="orchard/02")["generation"]
        post(c, "controls", g, 409)
        actions = post(c, "controls", other)["actions"]
        assert "mail" in actions and "calendar" not in actions
        visitor = post(c, "start", actor="visitor")["generation"]
        actions = post(c, "controls", visitor, focus={"item": "source"})["actions"]
        assert not set(actions) & {"mail", "compose", "note", "edit", "appointment"}
        assert not post(
            c, "controls", visitor, focus={"draft": "email", "stage": "editing"}
        )["actions"]
