"""Optional offline CPU transcription of a complete synthetic English turn."""

from collections.abc import Callable
import hashlib
from pathlib import Path

_REVISION = "d1d751a5f8271d482d14ca55d9e2deeebbae577f"
_BASE = f"https://huggingface.co/Systran/faster-whisper-small.en/resolve/{_REVISION}/"
_CACHE = Path(__file__).resolve().parents[1] / ".local/voice-intake-asr/small.en"
_ASSETS = {
    "config.json": (2657, "666a9605530ac1f61fa8177f3702b4dacec9966749e42610839fcc32661d5fae"),
    "vocabulary.txt": (422309, "ff77588746d3a2595d32ab5b69ffd7b95ce2441ac57533cb66fc3eb575a115cf"),
    "tokenizer.json": (2128466, "929c5252409436dce1b38a75d1abbcb5e132d170d8e324e4e04ed915fa2d22df"),
    "model.bin": (483545366, "62b2a45b05ee59acb4a5341b33ee35e041395d378d418a18acfe4c9e768ee37a"),
}


def _checked(path: Path) -> bytes:
    size, digest = _ASSETS[path.name]
    if not path.is_file():
        raise FileNotFoundError("Missing ASR files. See voice_intake/ASR.md.")
    if path.stat().st_size == size:
        content = path.read_bytes()
        if hashlib.sha256(content).hexdigest() == digest:
            return content
    raise ValueError("Unverified ASR asset. Check the model cache.")


def _fetch():
    """Called only by the explicit setup command. No credentials or audio."""
    import tempfile
    import urllib.request

    _CACHE.mkdir(exist_ok=True, parents=True)
    for name, (size, _) in _ASSETS.items():
        destination = _CACHE / name
        if destination.exists():
            _checked(destination)
            continue
        with tempfile.TemporaryDirectory(dir=_CACHE) as temp:
            partial = Path(temp) / name
            with urllib.request.urlopen(_BASE + name, timeout=120) as response, partial.open("xb") as out:
                remaining = size
                while chunk := response.read(1024 * 1024):
                    remaining -= len(chunk)
                    if remaining < 0:
                        raise ValueError("Oversized ASR asset.")
                    out.write(chunk)
            _checked(partial)
            destination.hardlink_to(partial)


def _samples(pcm: bytes):
    import numpy as np
    from faster_whisper.vad import get_speech_timestamps

    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    # Gate the whole turn. Do not splice out pauses, restarts or qualifiers.
    if not get_speech_timestamps(samples, min_speech_duration_ms=64):
        return None
    return samples


class LocalASR:
    """A reusable recognizer. Output is provisional text, never a command."""

    def __init__(self, model_dir: str | Path, *, cuda: bool = False):
        # Supplying verified tokenizer bytes prevents the library's fallback
        # download if a standalone tokenizer file is missing.
        files = {name: _checked(Path(model_dir) / name) for name in _ASSETS}
        from faster_whisper import WhisperModel

        self._model = WhisperModel(
            "small.en", files=files, device="cuda" if cuda else "cpu",
            compute_type="float16" if cuda else "int8",
            cpu_threads=4, local_files_only=True, use_auth_token=False,
        )

    def transcribe(self, pcm: bytes, *, current: Callable[[], bool] = lambda: True) -> str | None:
        """Decode one final mono 16 kHz signed little-endian 16-bit PCM buffer.

        The caller owns authorization. It can pass a generation check to
        discard stale work between segments and must recheck before release.
        """
        try:
            if (current() is not True or type(pcm) is not bytes or not 2 <= len(pcm) <= 30 * 32000
                    or len(pcm) % 2 or pcm.startswith((b"RIFF", b"OggS", b"fLaC", b"ID3"))
                    or not any(pcm)):
                return None
            samples = _samples(pcm)
            if samples is None or current() is not True:
                return None
            segments, _ = self._model.transcribe(
                samples, task="transcribe", language="en", condition_on_previous_text=False,
                beam_size=5, temperature=0.0, vad_filter=False, no_speech_threshold=None,
            )
            # Evaluate every segment. Quietly dropping a poor one could omit a
            # correction. Thresholds are provisional, not calibrated confidence.
            parts = []
            for segment in segments:
                if (current() is not True or len(parts) >= 100
                        or not 0 <= segment.no_speech_prob <= 0.6
                        or not -1 <= segment.avg_logprob <= 0
                        or not 0 < segment.compression_ratio <= 2.4):
                    return None
                text = segment.text
                if type(text) is not str or not text.strip() or not text.isprintable():
                    return None
                parts.append(text)
            draft = "".join(parts).strip()
            if draft and len(draft) <= 4000 and current() is True:
                return draft
        except Exception:
            # Decoder errors and provider strings may contain untrusted text.
            return None
        return None


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Prepare the optional local English recognizer.")
    parser.add_argument("--fetch", action="store_true", required=True,
                        help="Download and verify the pinned small.en model, about 486 MB.")
    parser.parse_args()
    try:
        _fetch()
    except (OSError, ValueError):
        raise SystemExit("Setup failed. Check connectivity and the existing model cache.") from None
    print("Verified .local/voice-intake-asr/small.en")
