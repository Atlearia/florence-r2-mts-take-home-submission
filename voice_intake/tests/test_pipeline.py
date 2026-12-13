"""Exercise the host transcript boundary plus an optional real local CPU run."""
import os
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

from voice_intake import Scope, VoiceTurn, intake_transcript

SCOPE = Scope("g", "orchard", "01", "testing", "draft", "1")
CACHE = Path(__file__).resolve().parents[2] / ".local"


class AdapterTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_final_text(self):
        reply = {"text": "Ate lunch", "final": True, "save": True, "child": "other"}
        with patch("voice_intake.turn.analyze") as extract:
            result = await intake_transcript(SCOPE, lambda _: True, reply, final=False)
            self.assertEqual(result["decision"], "wait")
            extract.assert_not_called()
        draft = await intake_transcript(SCOPE, lambda _: True, reply, final=True)
        self.assertEqual(draft["origin"], "voice")
        self.assertEqual(draft["source"], "Ate lunch")
        self.assertNotIn("save", draft)
        self.assertNotIn("child", draft)

    async def test_revoked_after_extraction(self):
        current = Mock(side_effect=[True, True, False, False])
        result = await intake_transcript(SCOPE, current, {"text": "private"}, final=True)
        self.assertEqual(result, {"decision": "discard", "reason": "inactive"})

    async def test_unknown_provider_shape(self):
        result = await intake_transcript(SCOPE, lambda _: True, {"text": ["invalid"]}, final=True)
        self.assertEqual(result["reason"], "transcription_unavailable")


@unittest.skipUnless(os.getenv("FLORENCE_INTAKE_SMOKE") == "1", "Requires the pinned local models")
class FullTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from voice_intake.acoustic import AcousticTurn
        from voice_intake.transcribe import LocalASR
        cls.detector = AcousticTurn(CACHE / "voice-intake-acoustic/models")
        cls.asr = LocalASR(CACHE / "voice-intake-asr/small.en")

    def _run(self, words):
        from voice_intake.tests.test_acoustic import _synthetic
        turn = VoiceTurn(SCOPE, lambda s: s == SCOPE, self.detector, self.asr)
        self.addCleanup(turn.cancel)
        pcm = _synthetic(words) + bytes(48000)
        for start in range(0, len(pcm), 1024):
            turn.feed(pcm[start:start+1024])
        return turn.check()

    @unittest.skipUnless(sys.platform == "win32", "Requires a trusted Windows stock voice")
    def test_spoken_run_on(self):
        draft = self._run("This morning he slept for a couple of minutes and then ate an apple.")
        self.assertEqual(draft["decision"], "clarify")
        first, second = draft["events"]
        self.assertIn("sleep", first["tags"])
        self.assertIn("nutrition", second["tags"])
        self.assertEqual([t["value"] for t in first["times"]], [None, None])

    @unittest.skipUnless(sys.platform == "win32", "Requires a trusted Windows stock voice")
    def test_waits_for_unfinished_audio(self):
        self.assertEqual(self._run("I need")["decision"], "wait")

    @unittest.skipUnless(sys.platform == "win32", "Requires a trusted Windows stock voice")
    def test_unknown_activity_audio(self):
        draft = self._run("She painted a garden.")
        self.assertEqual(draft["decision"], "clarify")
        self.assertIn("unclear", draft["issues"])

@unittest.skipUnless(os.getenv("FLORENCE_INTAKE_SMOKE") == "1", "Requires jsonschema")
class SchemaTests(unittest.TestCase):
    def test_contract(self):
        from jsonschema import Draft202012Validator, ValidationError
        from voice_intake import analyze
        schema = json.loads((CACHE.parent / "voice_intake/response.schema.json").read_text())
        Draft202012Validator.check_schema(schema)
        validate = Draft202012Validator(schema).validate
        for output in (
            {"decision": "wait", "reason": "partial"},
            {"decision": "discard", "reason": "inactive"},
            {"decision": "clarify", "reason": "no_speech"},
            analyze("pick up at 3:45 pm"),
            analyze("He drank half a bottle and napped for 5 minutes."),
            analyze("Didnt eat brekfast. Slept for a couple minutes this morning."),
        ):
            validate(output)
        draft = analyze("slept for a couple minutes")
        draft["events"][0]["times"][0]["value"] = {"amount": 2, "unit": "minute"}
        with self.assertRaises(ValidationError):
            validate(draft)
