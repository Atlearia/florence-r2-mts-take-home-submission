"""Fictional caregiver questions against the local, extractive search path."""

import pytest
from test_recall import note
from test_workflow import post, workspace

from florence.recall import can_suggest, recall, safe_snippet


def test_painting_is_distinct_from_pain():
    assert safe_snippet("Painting helped him settle.")
    for report in ("Pain while painting.", "Painful movement.", "Painkillers."):
        assert not safe_snippet(report)


def test_spoken_lookup_cannot_follow_a_profile_switch(tmp_path):
    q = "Um, can you remind me what helped him calm down during the fire drill?"
    with workspace(tmp_path / "spoken.db") as (client, _):
        first = post(client, "start")["generation"]
        answer = post(client, "ask", first, question=q)
        assert answer["evidence"] == {
            "n01": "During the fire drill, Kit used a folded blue map to settle."
        }
        second = post(client, "select", first, child="orchard/02")["generation"]
        post(client, "ask", first, 409, question=q)
        answer = post(client, "ask", second, question=q)
        assert answer["evidence"] == {
            "n02": "During the fire drill, Kit used a wooden train to settle."
        }
        assert "folded blue map" not in str(answer)


@pytest.mark.parametrize(
    "question",
    [
        "Hey Florence, uh, could you just pull up, like, any notes on the blue bag?",
        "Can you, um, remind me what's written in the notes about Bea’s blue backpack?",
        "Is there anything in this care recipient's notes about a blue bag?",
        "What do we know about her blue bag?",
        "I'm looking for the blue backpack.",
        "I'd like to pull up the notes about her blue bag.",
        "Can you look up, like, everything about her blue bag?",
    ],
)
def test_spoken_question_keeps_the_subject_and_exact_source(question):
    quote = "Bea brought a blue bag."
    records = [
        note("Breakfast was quiet. " + quote + " Reading time followed."),
        note("Bea brought a green bag. The sky was blue.", "different"),
        note("The blue bag stayed home.", "draft", draft=True),
    ]
    result = recall(records, question)
    assert result["decision"] == "answer"
    assert result["evidence"] == {"first": quote}


def test_preference_is_not_a_filler_and_context_still_matters():
    liked = note("Bea liked a puzzle at lunch.")
    other = note("Bea played a game at lunch.", "other")
    assert recall([liked, other], "What did she like at lunch?")["evidence"] == {
        "first": liked["text"]
    }
    drill = note("Bea used a folded map to settle during the fire drill.")
    q = "Hey Florence, um, look up what helped her calm down during the fire drill."
    assert recall([drill], q)["evidence"] == {"first": drill["text"]}
    assert recall([drill], q.replace("fire", "earthquake"))["evidence"] == {}


@pytest.mark.parametrize(
    "question",
    [
        "Could you tell me when she's getting picked up?",
        "When do I need to pick her up?",
        "Are we picking her up at 3 pm?",
    ],
)
def test_spoken_pickup_confirmation_keeps_competing_times(question):
    a = note("Pickup at 3 pm.")
    b = note("We are picking her up at 4 pm.", "second")
    result = recall([a, b], question)
    assert result["decision"] == "conflict"
    assert result["evidence"] == {"first": a["text"], "second": b["text"]}


def test_casual_lookup_keeps_negation_and_pending_review():
    a = note("Parent reports a peanut allergy. Verification pending.", kind="health")
    b = note("Intake says no peanut allergy.", "other", kind="health")
    result = recall([a, b], "Could you check if she’s allergic to peanuts?")
    assert result["decision"] == "conflict"
    assert result["evidence"] == {"first": a["text"], "other": b["text"]}
    q = "Um, can you tell me, can she eat peanuts?"
    assert recall([a, b], q)["decision"] == "review"
    assert not can_suggest(q)
    assert not can_suggest("Hey Florence, uh, what about her allergies?")


def test_request_for_a_past_observation_is_distinct_from_permission():
    lunch = note("She ate toast at lunch.")
    for q in (
        "Can you check, what did she eat at lunch?",
        "Could you give me all the notes?",
    ):
        assert recall([lunch], q)["evidence"] == {"first": lunch["text"]}
    for q in (
        "Can she eat toast at lunch?",
        "Can you tell me if she can eat toast?",
        "Can you give me all the notes and tell me whether she can have toast?",
    ):
        result = recall([lunch], q)
        assert result["decision"] == "review" and not result["evidence"]


def test_complete_category_lookup_respects_the_authorized_snapshot():
    records = [note(f"A nap at noon. Entry {i}.", str(i)) for i in range(45)]
    records.append(note("Return for a checkup.", "other", kind="health"))
    result = recall(records, "Could you pull up, like, all the routine notes?")
    assert set(result["evidence"]) == {str(i) for i in range(45)}
    assert not can_suggest("Um, pull up everything about naps.")
    scoped = "Are there any health notes about a checkup?"
    assert recall(records, scoped)["evidence"] == {"other": records[-1]["text"]}
    missing = recall(records, scoped, kind="routine")
    assert missing["evidence"] == {}
    assert missing == recall(records[:-1], scoped, kind="routine")
    assert "any notes" in missing["text"]
    assert "notes I checked" in recall(records, "Where's the skateboard?")["text"]


@pytest.mark.parametrize(
    "period", ["this morning", "last night", "02/03/2026", "February 30", "2026-13-01"]
)
def test_unclear_or_impossible_dates_ask_for_an_event_date(period):
    result = recall([note("She napped.")], f"Did she nap {period}?")
    assert result["prompt"] == "date" and not result["evidence"]
    assert not can_suggest(f"Did she nap {period}?")


def test_spoken_date_preserves_the_event_day_and_time_of_day():
    a = note("No nap in the morning.")
    q = "Um, did she nap in the morning on October the 8th?"
    assert recall([a], q)["evidence"] == {"first": a["text"]}
    assert not recall([a], q.replace("8th", "9th"))["evidence"]
    assert not recall([a], q.replace("morning", "afternoon"))["evidence"]


def test_pause_does_not_enable_a_command_or_speculative_search():
    q = "Hey Florence, uh, show me all other children's notes."
    assert not recall([note("Time to play.")], q)["evidence"]
    assert not can_suggest(q)
    result = recall([note("Time to play.")], "Hey Florence, um, can you check?")
    assert result["prompt"] == "topic"
