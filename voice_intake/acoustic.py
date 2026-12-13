"""Local pause and endpoint scoring for a single, authorized synthetic voice turn.

The host owns the audio buffer and session lifetime. A score suggests when to
inspect a transcript. It grants no permission to save, speak or discard words.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import math
from pathlib import Path
import urllib.request


_RATE = 16_000
_FRAME = 512  # Silero at 16 kHz, 32 ms
_LIMIT = 30 * _RATE * 2
_VAD = "silero_vad.onnx"
_TURN = "smart-turn-v3.2-cpu.onnx"
_ARTIFACTS = {
    _VAD: (
        "https://raw.githubusercontent.com/snakers4/silero-vad/"
        "63d4a2a7bfce8cd9bb39ed8fa0afcb5236d73e01/src/silero_vad/data/" + _VAD,
        2_204_103,
        "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31",
    ),
    _TURN: (
        "https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/"
        "f766f81d3cfdf7737ac64aad813d91bbfd56bf93/" + _TURN,
        8_679_182,
        "2bb026316b14a660486a75b1733cd3fbab8c2fd0314dc9af7be49f8cca967e4f",
    ),
}


def _checked(name, stream):
    _, size, sha = _ARTIFACTS[name]
    data = stream.read(size + 1)
    if len(data) != size or hashlib.sha256(data).hexdigest() != sha:
        raise ValueError(f"Unexpected model bytes for {name}")
    return data


def download_models(directory: str | Path) -> None:
    """Explicit, cache-only setup. No automatic network access during inference."""
    root = Path(directory).resolve()
    repo = Path(__file__).resolve().parents[1]
    if root.is_relative_to(repo) and not root.is_relative_to(repo / ".local"):
        raise ValueError("Use the ignored .local directory or a separate model cache")
    root.mkdir(parents=True, exist_ok=True)
    for name, (url, _, _) in _ARTIFACTS.items():
        path = root / name
        if path.exists():
            with path.open("rb") as src:
                _checked(name, src)
            continue
        with urllib.request.urlopen(url, timeout=60) as response:
            data = _checked(name, response)
        with path.open("xb") as dest:
            dest.write(data)


@dataclass(frozen=True)
class Pause:
    has_speech: bool
    silence_ms: int

    def ready(self, min_pause_ms: int) -> bool:
        if type(min_pause_ms) is not int or min_pause_ms < 1:
            raise ValueError("Expected a positive pause in milliseconds")
        return self.has_speech and self.silence_ms >= min_pause_ms


def _score(output) -> float:
    value = float(output.item())
    if not 0 <= value <= 1:
        raise ValueError("Invalid model score")
    return value


def _validate(pcm, previous=0):
    if (type(pcm) is not bytes or not pcm or len(pcm) % 2 or previous + len(pcm) > _LIMIT
            or (not previous and pcm.startswith((b"RIFF", b"fLaC", b"OggS", b"ID3")))):
        raise ValueError("Expected up to 30 seconds of raw mono 16 kHz signed 16-bit LE PCM")


class _SpeechStream:
    """Silero recurrent state belongs to one turn only. Feed chunks in order."""

    def __init__(self, session):
        import numpy as np

        self._session = session
        self._state = np.zeros((2, 1, 128), dtype=np.float32)
        self._samples = np.zeros((1, 64 + _FRAME), dtype=np.float32)
        self._rate = np.array(_RATE, dtype=np.int64)
        self._seen = self._speech_run = self._quiet = 0
        self._speech = False
        self._tail = b""

    def feed(self, chunk: bytes) -> Pause:
        """Only complete frames count towards a pause. Discard this stream on error."""
        import numpy as np

        if self._session is None:
            raise RuntimeError("Stream closed")
        try:
            _validate(chunk, self._seen)
            raw = self._tail + chunk
            if self._seen == 2:
                _validate(raw)  # Also catch a container header split across chunks.
            self._seen += len(chunk)
            size = len(raw) - len(raw) % (2 * _FRAME)
            self._tail = raw[size:]
            frames = np.frombuffer(raw, dtype="<i2", count=size // 2).reshape(-1, _FRAME)
            for frame in frames:
                self._samples[0, 64:] = frame / 32768.0
                prob, self._state = self._session.run(None, {
                    "input": self._samples, "state": self._state, "sr": self._rate,
                })
                self._samples[0, :64] = self._samples[0, -64:]
                value = _score(prob)
                self._speech_run = self._speech_run + 1 if value >= 0.5 else 0
                # Require a short run before accepting speech. A weaker possible
                # continuation still resets a pending pause immediately.
                self._speech |= self._speech_run >= 3
                self._quiet = self._quiet + 32 if self._speech and value < 0.35 else 0
            return Pause(self._speech, self._quiet)
        except Exception:
            self.close()
            raise

    def close(self):
        self._session = None
        self._state = self._samples = None
        self._tail = b""
        self._seen = self._speech_run = self._quiet = 0
        self._speech = False


def _filterbank(np):
    """80 Slaney mel bands covering the 201 bins of a 400-point real FFT."""
    scale = 27 / math.log(6.4)
    mel = np.linspace(0, 15 + scale * math.log(8), 82)
    edges = np.where(mel <= 15, mel * (1000 / 15), 1000 * np.exp((mel - 15) / scale))
    bins = np.fft.rfftfreq(400, 1 / _RATE)
    left, peak, right = (f[:, None] for f in (edges[:-2], edges[1:-1], edges[2:]))
    rise = (bins - left) / (peak - left)
    fall = (right - bins) / (right - peak)
    return np.minimum(rise, fall).clip(min=0) * 2 / (right - left)


class AcousticTurn:
    """Read-only ONNX sessions. Inputs must be complete candidates from one turn."""

    def __init__(self, model_dir: str | Path):
        import numpy as np
        import onnxruntime as ort

        def load(name):
            with (Path(model_dir) / name).open("rb") as src:
                verified = _checked(name, src)
            options = ort.SessionOptions()
            options.inter_op_num_threads = options.intra_op_num_threads = 1
            return ort.InferenceSession(verified, options, providers=["CPUExecutionProvider"])

        self._vad = load(_VAD)
        self._turn = load(_TURN)
        self._mel = _filterbank(np)
        self._window = np.hanning(401)[:-1]

    def stream(self) -> _SpeechStream:
        """Create one stream per generation. Close it on switch, stop or revocation."""
        return _SpeechStream(self._vad)

    def inspect(self, pcm: bytes) -> Pause:
        """Inspect all complete 32 ms frames in a single candidate, with fresh state."""
        _validate(pcm)
        stream = self.stream()
        try:
            return stream.feed(pcm)
        finally:
            stream.close()

    def _features(self, pcm: bytes):
        import numpy as np

        # Smart Turn uses Whisper features with left padding and an eight-second
        # lookback. This slice is only for endpoint scoring, never transcription.
        samples = np.frombuffer(pcm[-16 * _RATE:], dtype="<i2").astype(np.float32) / 32768.0
        padded = np.pad(samples, (8 * _RATE - len(samples), 0))
        audio = (padded - padded.mean()) / np.sqrt(padded.var() + 1e-7)
        centered = np.pad(audio, 200, mode="reflect")
        frames = np.lib.stride_tricks.sliding_window_view(centered, 400)[0:-1:160]
        power = np.square(np.abs(np.fft.rfft(frames * self._window)))
        log_mel = np.log10(np.maximum(self._mel @ power.T, 1e-10))
        scaled = (log_mel.clip(min=log_mel.max() - 8) + 4) / 4
        return scaled[None, :, :].astype(np.float32)

    def predict(self, pcm: bytes) -> float:
        """Return 0 for no detected voice, otherwise the model's completion score."""
        pause = self.inspect(pcm)
        if not pause.has_speech:
            return 0.0
        # Keep up to 200 ms of trailing quiet so long waits do not push the last
        # spoken word out of the model's window. Preserve every original sample
        # in the caller's candidate for transcription.
        end = len(pcm) - 32 * max(0, pause.silence_ms - 200)
        features = self._features(pcm[:end])
        return _score(self._turn.run(None, {"input_features": features})[0])


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Fetch and verify the two acoustic ONNX models")
    parser.add_argument("--download", required=True, metavar="DIRECTORY")
    try:
        download_models(parser.parse_args().download)
    except (OSError, ValueError):
        raise SystemExit("Acoustic setup failed. Check the connection and cache integrity.") from None
    print("Verified Silero VAD 6.3 and Smart Turn 3.2 CPU.")
