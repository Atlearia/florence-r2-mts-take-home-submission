"""Offline unit checks and opt-in local model exercises using synthetic audio."""

import hashlib
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import wave

from voice_intake.acoustic import AcousticTurn, Pause, _checked, download_models


class GateTests(unittest.TestCase):
    def test_no_speech_no_endpoint_even_after_wait(self):
        detector = object.__new__(AcousticTurn)
        detector.inspect = Mock(return_value=Pause(False, 0))
        self.assertFalse(Pause(False, 5000).ready(200))
        self.assertEqual(detector.predict(bytes(32_000)), 0)

    def test_pause_boundary_and_denied_invalid_settings(self):
        pause = Pause(True, 640)
        self.assertTrue(pause.ready(640))
        self.assertFalse(pause.ready(641))
        for limit in (-1, 0, True, 0.5):
            with self.assertRaises(ValueError):
                pause.ready(limit)

    def test_reject_container_empty_partial_and_overlong_input(self):
        detector = object.__new__(AcousticTurn)
        for bad in (None, b"", b"x", b"RIFF" + bytes(64), b"OggS", b"ID3x", bytes(960002)):
            with self.assertRaises(ValueError):
                detector.predict(bad)

    def test_long_wait_keeps_last_speech_for_scoring(self):
        detector = object.__new__(AcousticTurn)
        detector.inspect = Mock(return_value=Pause(True, 10_000))
        detector._features = Mock()
        detector._turn = Mock()
        score = Mock()
        score.item.return_value = 0.88
        detector._turn.run.return_value = [score]
        signal = b"\x01\x00" * 16_000
        self.assertEqual(detector.predict(signal + bytes(320_000)), 0.88)
        detector._features.assert_called_once_with(signal + bytes(6400))
        for invalid in (float("nan"), float("inf"), -1.0, 1.01):
            score.item.return_value = invalid
            with self.assertRaises(ValueError):
                detector.predict(signal + bytes(320_000))

    def test_hash_and_size_checked_on_setup_and_reuse(self):
        asset = b"synthetic model"
        pins = {"demo.onnx": ("https://example.invalid", len(asset), hashlib.sha256(asset).hexdigest())}
        with patch("voice_intake.acoustic._ARTIFACTS", pins), tempfile.TemporaryDirectory() as base:
            with patch("urllib.request.urlopen", return_value=io.BytesIO(asset)) as fetch:
                download_models(base)
                download_models(base)
                fetch.assert_called_once()
                for bad in (asset[:-1], asset + b"more", b"x" * len(asset)):
                    with self.assertRaises(ValueError):
                        _checked("demo.onnx", io.BytesIO(bad))
                (Path(base) / "demo.onnx").write_bytes(b"invalid")
                with self.assertRaises(ValueError):
                    download_models(base)
                fetch.assert_called_once()


def _synthetic(text):
    """Render stock Windows TTS to memory only. No microphone, playback or files."""
    import numpy as np

    script = Path(__file__).resolve().parents[2] / "resources/windows.ps1"
    ps = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    allow = {"systemroot", "windir", "path", "userprofile", "temp", "tmp",
             "localappdata", "appdata", "programfiles"}
    result = subprocess.run(
        [str(ps), "-NoProfile", "-NonInteractive", "-File", str(script)],
        input=text.encode("ascii"), capture_output=True, timeout=20, check=True,
        env={k: v for k, v in os.environ.items() if k.lower() in allow},
    )
    with wave.open(io.BytesIO(result.stdout), "rb") as wav:
        if wav.getnchannels() != 1 or wav.getsampwidth() != 2:
            raise ValueError("Expected a mono PCM16 stock preview")
        values = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2")
        # Linear interpolation is sufficient for this synthetic wiring check.
        positions = np.arange(0, len(values), wav.getframerate() / 16000)
        return np.interp(positions, np.arange(len(values)), values).astype("<i2").tobytes()


MODELS = os.environ.get("FLORENCE_ACOUSTIC_MODEL_DIR")


@unittest.skipUnless(MODELS, "Opt in with FLORENCE_ACOUSTIC_MODEL_DIR")
class OnnxTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.detector = AcousticTurn(MODELS)

    def test_silence(self):
        self.assertEqual(self.detector.predict(bytes(64000)), 0)
        self.assertEqual(self.detector.inspect(bytes(64000)), Pause(False, 0))

    def test_stream_fails_closed(self):
        stream = self.detector.stream()
        self.assertFalse(stream.feed(bytes(640)).has_speech)
        with self.assertRaises(ValueError):
            stream.feed(b"x")
        with self.assertRaises(RuntimeError):
            stream.feed(bytes(640))
        split = self.detector.stream()
        split.feed(b"RI")
        with self.assertRaises(ValueError):
            split.feed(b"FF" + bytes(100))

    @unittest.skipUnless(sys.platform == "win32", "Requires installed Windows stock speech")
    def test_stock_speech_and_separate_turns(self):
        for phrase in ("This morning we packed the blue bag.", "This morning we packed the", "I need"):
            candidate = _synthetic(phrase) + bytes(32_000)
            pause = self.detector.inspect(candidate)
            self.assertTrue(pause.ready(500))
            stream = self.detector.stream()
            try:
                for i in range(0, len(candidate), 640):
                    current = stream.feed(candidate[i:i + 640])
                self.assertEqual(current, pause)
                self.assertFalse(stream.feed(_synthetic("And the cards.")[:6400]).ready(500))
            finally:
                stream.close()
            score = self.detector.predict(candidate)
            self.assertTrue(0 <= score <= 1)
            self.assertEqual(self.detector.predict(bytes(32_000)), 0)


if __name__ == "__main__":
    unittest.main()
