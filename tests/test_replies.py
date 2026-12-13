"""Synthetic reply checks. No model, device or service required."""

from florence.recall import recall
from florence.replies import BRIEF, brief_checks
from voice_intake.extract import analyze


def test_brief_prompts_only_ask_one_question_and_stop():
    for cue in BRIEF.values():
        assert cue.count("?") == int(cue.endswith("?"))
    assert "conflict" in BRIEF["conflict"]
    assert "verify" in BRIEF["abstain"]
    assert "missing" in BRIEF["incomplete"]


def test_ask_only_for_a_missing_search_detail():
    for question, field in [("What?", "topic"), ("What happened yesterday?", "date")]:
        result = recall([], question)
        assert result["decision"] == "abstain" and result["evidence"] == {}
        assert result["prompt"] == field
        assert result["text"] == BRIEF[field]
        assert "guidance" not in result
    missing = recall([], "Was there a library visit on March 6?")
    assert missing["decision"] == "abstain"
    assert "prompt" not in missing and "?" not in missing["text"]


def test_complete_observation_does_not_trigger_repetition():
    for text in ("Kit drank water.", "Kit folded a paper frog.", "Pickup is at 3 PM."):
        assert brief_checks(analyze(text, origin="voice")) == []


def test_multiple_issues_retain_warnings_and_exact_draft():
    text = "Kit maybe took 1/2 mg yesterday, sorry, 1 mg and"
    analysis = analyze(text, origin="voice")
    original = analysis["questions"].copy()
    assert len(original) > 4
    brief = brief_checks(analysis)
    assert brief[-1] == "Which wording or number is correct?"
    assert " ".join(brief).count("?") == 1
    for word in ("qualified", "units", "fractions", "uncertain", "time", "unfinished"):
        assert word in " ".join(brief)
    assert analysis["source"] == text and analysis["questions"] == original
