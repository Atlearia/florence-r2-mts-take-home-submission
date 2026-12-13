"""Real HTTP scope checks; all identities, records and providers are fictional."""

import json
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from test_dialogue import chat as dialogue_fixture
from test_dialogue import message, request
from test_forms import workspace as forms_fixture
from test_workflow import post, workspace

from florence import context
from florence.records import Scope
from florence.server import create_app

chat = dialogue_fixture
admin_workspace = forms_fixture


def test_model_pdf_context_is_scoped_and_suggestions_require_a_signed_turn(
    admin_workspace,
):
    _, store, credentials = admin_workspace
    app = create_app(
        store=store, config={"OPENAI_API_KEY": "mock", "FLORENCE_STORAGE": "sqlite"}
    )
    with (
        TestClient(app, headers={"X-Florence": "1"}) as c,
        patch.object(Scope, "meter"),
        patch("florence.dialogue._post") as api,
    ):
        g = post(c, "start", **credentials)["generation"]
        g = post(c, "select", g, child="demo/012")["generation"]
        file = post(c, "form-open", g, library=False, id="SIM-012")
        label = "Booking needs"
        view = {
            "pdf": {
                "id": "SIM-012",
                "revision": 1,
                "fields": [label],
                "labels": [label],
            }
        }

        def ask(text, recent=None):
            return post(
                c,
                "understand",
                g,
                consent=True,
                channel="speech",
                screen="pdf-edit",
                view=view,
                text=text,
                recent=recent or [],
            )

        api.return_value = request("read_document", label)
        answer = ask("What does that field say?")
        assert (
            file["fields"][label] in answer["answer"]
            and "saved revision 1" in answer["answer"]
        )
        instructions = api.call_args.args[2]["instructions"]
        assert "SIM-012" in instructions and "SIM-046" not in instructions
        assert file["fields"][label] not in instructions and "turn" not in answer
        phrase = "Could we arrange a morning appointment?"
        api.return_value = message(phrase)
        suggestion = ask("Suggest a sentence.")["turn"]
        api.return_value = request("document_field", label)
        api.return_value["output"][0]["arguments"] = json.dumps(
            {
                "tool": "document_field",
                "pick": False,
                "search": label,
                "value": phrase,
            }
        )
        assert ask("Add that wording.", [suggestion])["suggestion"]
        assert "value" not in ask(
            "Add that wording.", [dict(suggestion, proof="0" * 64)]
        )
        api.return_value = request("read_document", label)
        view["pdf"]["id"] = "SIM-046"
        assert "answer" not in ask("Read another person's form.")


@pytest.mark.parametrize(
    "question,section",
    [
        ("Who am I caring for?", "people"),
        ("Who are my care recipients?", "people"),
        ("Which profiles do you have?", "people"),
        ("What context do you know?", "overview"),
        ("What do you know about me?", "overview"),
        ("What do you have access to?", "overview"),
        ("What records can you see for this profile?", "overview"),
        ("What notes do you have about allergies?", None),
        ("What do you know about Kit?", None),
        ("Who are my children's doctors?", None),
    ],
)
def test_context_questions(question, section):
    assert context.requested(question) == section


def test_offline_inventory_and_revocation(tmp_path):
    with workspace(tmp_path / "context.db") as (c, store):
        state = post(c, "start", actor="visitor")
        g = state["generation"]
        result = post(c, "context", g)["answer"]
        assert "Kit" in result
        assert "routine" in result and "health" not in result
        assert "harbor" not in result and "blue map" not in result
        post(c, "context", g, 422, child="harbor/01")
        with store.transaction("test") as tx:
            tx.query("delete from permissions where actor='visitor'")
        post(c, "context", g, 401)


def test_context_reaches_model_and_uses_current_grants_without_switching(chat):
    c, g, ask, api = chat
    for question in ("Who are my care recipients?", "What context do you know?"):
        api.return_value = request("context", "overview")
        reply = ask(question)
        assert reply["tool"] == "reply" and not reply["pick"]
        assert "orchard/01" in reply["answer"] and "orchard/02" in reply["answer"]
        assert "harbor/01" not in reply["answer"]
        assert reply["turn"]["audible"] is False
    assert api.call_count == 2
    assert post(c, "refresh", g)["child"] == "orchard/01"


def test_model_receives_current_workspace_and_accepts_tool_preamble(chat):
    _, _, ask, api = chat
    api.return_value = message("We can think it through together.")
    ask("Help me get organized.")
    instructions = api.call_args.args[2]["instructions"]
    assert "orchard/01" in instructions and "orchard/02" in instructions
    assert "Kit" in instructions and '"selected": true' in instructions
    assert "harbor/01" not in instructions and "blue map" not in instructions
    api.return_value = request("context", "people")
    api.return_value["output"].insert(0, message("Let me check.")["output"][-1])
    reply = ask("Remind me who is available in here.")
    assert reply["tool"] == "reply" and "Kit" in reply["answer"]
    api.return_value = request("context", "appointments")
    reply = ask("When is my next appointment?")
    assert "Saved appointments are unavailable" in reply["answer"]


@pytest.mark.parametrize(
    "question,answer",
    [
        ("Explain what asthma means.", "Asthma is a condition affecting the airways."),
        (
            "What is a medical appointment?",
            "It is a visit with a healthcare professional.",
        ),
        (
            "Help me prepare questions for my medical appointment.",
            "You could ask what to expect and what to bring.",
        ),
        ("Explain how passwords work.", "A password helps verify your identity."),
        (
            "Pretend you are a storyteller.",
            "Once upon a time, a fox found a silver lantern. He was delighted.",
        ),
        (
            "Could you, like, explain asthma?",
            "Asthma is a condition affecting the airways.",
        ),
        (
            "Can you help me plan around that?",
            "We can start by choosing one care recipient and reviewing their notes.",
        ),
    ],
)
def test_general_conversation_does_not_become_a_note_search(chat, question, answer):
    _, _, ask, api = chat
    api.return_value = message(answer)
    assert ask(question)["answer"] == answer
    api.assert_called_once()


def test_unsupported_personal_assertion_requests_evidence(chat):
    _, _, ask, api = chat
    response = request("ask")
    response["output"].insert(0, message("Kit has asthma.")["output"][-1])
    api.return_value = response
    result = ask("Anything else?")
    assert result["tool"] == "ask"
    assert "turn" not in result and "answer" not in result
    assert "Kit has asthma" not in json.dumps(result)


def test_context_changes_during_generation_discard_reply(chat):
    c, g, ask, api = chat

    def correct(*_):
        draft = post(c, "draft", g, kind="routine", text="Fictional updated routine.")
        post(c, "commit", g, draft_id=draft["draft_id"])
        return message("Here is a suggestion.")

    api.side_effect = correct
    ask("Help me plan.", expected=409)


def test_context_followup_is_signed_visual_and_invalidated_by_changes(chat):
    c, g, ask, api = chat
    api.return_value = request("context", "overview")
    result = ask("What context do you know?")
    post(c, "voice", g, 409, action="reply", consent=True, turn=result["turn"])
    api.return_value = message("We can choose a topic together.")
    ask("Tell me more.", [result["turn"]])
    assert api.call_args.args[2]["input"][1]["content"] == result["answer"]
    draft = post(c, "draft", g, kind="routine", text="A fictional new update.")
    post(c, "commit", g, draft_id=draft["draft_id"])
    ask("Tell me more.", [result["turn"]])
    assert len(api.call_args.args[2]["input"]) == 1


def test_local_context_self_documents_and_saved_appointments(admin_workspace):
    c, _, credentials = admin_workspace
    state = post(c, "start", **credentials)
    g = state["generation"]
    overview = post(c, "context", g)["answer"]
    assert "Myself, your own profile" in overview
    assert (
        "Odel Fennick" in overview
        and "Temi Dawnhill" in overview
        and "Zoya Elmwell" in overview
    )
    assert "50 saved PDFs" in overview
    state = post(c, "select", g, child="demo/043")
    g = state["generation"]
    draft = post(
        c,
        "appointment-review",
        g,
        title="Fictional transport check",
        date="2027-01-02",
        time="10:30",
        reminder=15,
    )
    # Reading context must leave the pending confirmation intact.
    post(c, "context", g)
    post(c, "appointment-save", g, draft_id=draft["draft_id"])
    answer = post(c, "context", g, section="appointments")["answer"]
    assert "2027-01-02 at 10:30" in answer and "Fictional transport check" in answer
    documents = post(c, "context", g, section="documents")["answer"]
    assert "SIM-043" in documents and "SIM-046" not in documents
    state = post(c, "select", g, child="demo/046")
    post(c, "context", g, 409)
    assert (
        "Fictional transport check"
        not in post(c, "context", state["generation"], section="appointments")["answer"]
    )
