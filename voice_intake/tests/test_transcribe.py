"""Dependency-free ASR boundary tests plus an explicit Windows CPU smoke run."""

from hashlib import sha256
import io
from itertools import chain
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from voice_intake import transcribe as asr


PCM = b"\x01\x00\xff\xff" * 8000


def segment(text, **overrides):
    values = dict(text=text, no_speech_prob=0.005, avg_logprob=-0.2, compression_ratio=1.0)
    return SimpleNamespace(**{**values, **overrides})


class Transcription(unittest.TestCase):
    def setUp(self):
        self.engine = object.__new__(asr.LocalASR)
        self.engine._model = Mock()
        self.decode = self.engine._model.transcribe
        self.samples = self.enterContext(patch.object(asr, "_samples"))

    def test_preserves_correction_and_timing_words(self):
        self.decode.return_value = (iter([
            segment(" This morning I packed 14 cards."),
            segment(" No, sorry, 40 cards."),
        ]), None)
        self.assertEqual(self.engine.transcribe(PCM), "This morning I packed 14 cards. No, sorry, 40 cards.")
        self.decode.assert_called_once()
        self.assertIs(self.decode.call_args.args[0], self.samples.return_value)
        options = self.decode.call_args.kwargs
        self.assertFalse(options["condition_on_previous_text"])
        self.assertFalse(options["vad_filter"])
        self.assertIsNone(options["no_speech_threshold"])

    def test_invalid_audio_never_reaches_inference(self):
        for bad in (b"", b"x", None, bytearray(PCM), bytes(32000), b"RIFF" + PCM,
                    b"ID3a" + PCM, b"OggS" + PCM, b"fLaC" + PCM, PCM * 30 + b"xx"):
            self.assertIsNone(self.engine.transcribe(bad))
        self.samples.assert_not_called()
        self.decode.assert_not_called()

    def test_silent_turn_gate_and_inclusive_duration_limit(self):
        self.samples.return_value = None
        self.assertIsNone(self.engine.transcribe(PCM * 30))
        self.samples.assert_called_once()
        self.decode.assert_not_called()

    def test_rejects_unreliable_tail_in_full(self):
        for bad in (segment(" 40.", no_speech_prob=0.9), segment(" no", avg_logprob=-2),
                    segment(" no", compression_ratio=3), segment(" no", avg_logprob=float("nan")),
                    segment(" "), segment(" no\x00"), segment("x" * 4001)):
            self.decode.return_value = (iter([segment("14."), bad]), None)
            self.assertIsNone(self.engine.transcribe(PCM))

    def test_decoder_failure_discards_partial(self):
        def failed():
            yield segment("Yes.")
            raise RuntimeError("private")
        self.decode.return_value = (failed(), None)
        self.assertIsNone(self.engine.transcribe(PCM))

    def test_denied_or_unavailable_check_blocks_processing(self):
        for checker in (lambda: False, lambda: 1, Mock(side_effect=OSError)):
            self.assertIsNone(self.engine.transcribe(PCM, current=checker))
        self.samples.assert_not_called()
        self.decode.assert_not_called()

    def test_generation_invalidated_before_final_release(self):
        valid = True

        def delayed():
            nonlocal valid
            yield segment("I packed 40 cards.")
            valid = False
        self.decode.return_value = (delayed(), None)
        self.assertIsNone(self.engine.transcribe(PCM, current=lambda: valid))

    def test_missing_or_corrupt_model_never_fetches(self):
        with TemporaryDirectory() as folder, patch("urllib.request.urlopen") as network:
            with self.assertRaises(FileNotFoundError):
                asr.LocalASR(folder)
            (Path(folder) / "config.json").write_bytes(b"bad")
            with self.assertRaises(ValueError):
                asr.LocalASR(folder)
            network.assert_not_called()

    def test_explicit_setup_pins_content_and_reuses_cache(self):
        original = b"sample bytes"
        assets = {"model.bin": (len(original), sha256(original).hexdigest())}
        with TemporaryDirectory() as folder, patch.object(asr, "_CACHE", Path(folder)), \
                patch.object(asr, "_ASSETS", assets), patch("urllib.request.urlopen") as network:
            path = Path(folder) / "model.bin"
            network.return_value = io.BytesIO(b"x" * len(original))
            with self.assertRaises(ValueError):
                asr._fetch()
            self.assertFalse(path.exists())
            network.return_value = io.BytesIO(original)
            asr._fetch()
            asr._fetch()
            self.assertEqual(path.read_bytes(), original)
            self.assertEqual(network.call_count, 2)
            self.assertIn(asr._REVISION, network.call_args.args[0])


def windows_smoke():
    """Optional integration run in a dedicated interpreter. No recorded speech."""
    attempts = []

    def no_network(event, _args):
        if event in ("socket.connect", "socket.getaddrinfo"):
            attempts.append(event)
            raise RuntimeError("Unexpected socket attempt")

    sys.addaudithook(no_network)
    import av

    root = Path(__file__).resolve().parents[2]
    ps = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    script = root / "resources/windows.ps1"
    allowed = {"systemroot", "windir", "path", "temp", "tmp", "userprofile", "appdata",
               "localappdata", "programfiles", "home"}
    env = {k: v for k, v in os.environ.items() if k.lower() in allowed}
    engine = asr.LocalASR(asr._CACHE)
    for phrase, expected in (
        ("This morning he slept for a couple of minutes and then ate an apple.",
         ("this morning", "slept", "couple", "minutes", "ate", "apple")),
        ("No, I meant fourteen, not forty. Please say that again.",
         ("no", "14", "not", "40", "please", "again")),
    ):
        result = subprocess.run(
            [str(ps), "-NoProfile", "-NonInteractive", "-File", str(script)],
            input=phrase.encode("ascii"), env=env, capture_output=True, check=True, timeout=30,
        )
        with av.open(io.BytesIO(result.stdout)) as wav:
            resample = av.AudioResampler(format="s16", layout="mono", rate=16000)
            pcm = b"".join(
                out.to_ndarray().astype("<i2").tobytes()
                for frame in chain(wav.decode(audio=0), [None])
                for out in resample.resample(frame)
            )
        draft = (engine.transcribe(pcm) or "").lower().replace("fourteen", "14").replace("forty", "40")
        for word in expected:
            _, found, draft = draft.partition(word)
            if not found:
                raise RuntimeError("Synthetic transcript omitted or reordered expected words.")
    if engine.transcribe(bytes(32000)) is not None or attempts:
        raise RuntimeError("Unexpected silence or socket behavior.")
    print("Two CPU speech checks and one silence check passed. No Python socket attempts.")


if __name__ == "__main__":
    if sys.argv[1:] == ["--windows-smoke"]:
        windows_smoke()
    else:
        unittest.main()
