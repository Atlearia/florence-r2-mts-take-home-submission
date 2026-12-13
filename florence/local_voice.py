"""Loopback only. No microphone audio, transcripts or record content on disk."""

import base64
import hashlib
import json
import sys
from importlib.util import find_spec
from pathlib import Path
from threading import Lock

from voice_intake.transcribe import LocalASR

from .db import ROOT
from .replies import BRIEF
from .voice import VoiceError

MODEL = ROOT / ".local/voice-intake-asr/small.en"
CUES = ROOT / ".local/florence/navigation"
_lock = Lock()
_engine = None


def available():
    return (MODEL / "model.bin").is_file() and find_spec("faster_whisper") is not None


def _load():
    # Use only the app environment's optional NVIDIA runtime. Standalone
    # intake and machines without the libraries retain the CPU recognizer.
    if sys.platform == "win32":
        import ctypes

        import ctranslate2

        folder = Path(sys.prefix) / "Lib/site-packages/nvidia/cublas/bin"
        try:
            if ctranslate2.get_cuda_device_count() and folder.is_dir():
                ctypes.WinDLL(str(folder / "cublas64_12.dll"))
                return LocalASR(MODEL, cuda=True)
        except (RuntimeError, OSError):
            pass
    return LocalASR(MODEL)


def warm():
    global _engine
    with _lock:
        if _engine is None:
            _engine = _load()


def recognize(audio, valid):
    pcm = base64.b64decode(audio, validate=True)
    if not 2 <= len(pcm) <= 30 * 32000 or len(pcm) % 2:
        raise VoiceError(422, "Invalid clip.")
    warm()
    with _lock:
        if not valid():
            raise VoiceError(403, "Select an active profile.")
        return _engine.transcribe(pcm, current=valid)


def digest(key, data):
    return hashlib.sha256(BRIEF[key].encode() + b"\0" + data).hexdigest()


def cue(key):
    if key not in BRIEF:
        raise VoiceError(422, "Unknown cue.")
    try:
        data = (CUES / (key + ".mp3")).read_bytes()
        manifest = json.loads((CUES / "verified.json").read_text())
        if manifest.get(key) == digest(key, data):
            return base64.b64encode(data).decode()
    except (OSError, ValueError, AttributeError):
        pass
    raise VoiceError(503, "Prepare the local voice cues.")


# Older installs may have a verified general prompt but no specific clip yet.
# Preparation still checks the exact clip, so a fallback never prevents an update.
_FALLBACK = {
    "manual": "draft", "newDate": "date", "approveChange": "draft",
    "updates": "topic", "sameTopic": "topic", "earlier": "topic",
    "whoseDocuments": "whose", "selectPerson": "whose",
    "found": "answer", "miss": "topic", "confirmTool": "again",
}


def playback(key):
    try:
        return cue(key)
    except VoiceError as error:
        if error.status != 503 or key not in _FALLBACK:
            raise
        return cue(_FALLBACK[key])


def prepare():
    """Explicit paid setup, through an authenticated running local server."""
    import time
    from getpass import getpass

    import httpx

    CUES.mkdir(parents=True, exist_ok=True)
    with httpx.Client(
        base_url="http://127.0.0.1:8748/api/",
        trust_env=False,
        timeout=35,
        headers={"X-Florence": "1"},
    ) as client:
        phrase = getpass("Local passphrase: ") if sys.stdin.isatty() else input()
        auth = client.post("start", json={"username": "admin", "password": phrase})
        auth.raise_for_status()
        session = {"generation": auth.json()["generation"]}
        try:
            for key in BRIEF:
                try:
                    cue(key)
                    continue
                except VoiceError:
                    pass
                time.sleep(0.9)
                reply = client.post(
                    "voice",
                    json=dict(session, action="speak", status=key, consent=True, verify_audio=True),
                )
                if reply.status_code == 422:
                    print("Verification failed", key, flush=True)
                    continue
                reply.raise_for_status()
                data = base64.b64decode(reply.json()["audio"], validate=True)
                path = CUES / "verified.json"
                manifest = json.loads(path.read_text()) if path.is_file() else {}
                manifest[key] = digest(key, data)
                (CUES / (key + ".mp3")).write_bytes(data)
                temp = path.with_suffix(".tmp")
                temp.write_text(json.dumps(manifest))
                temp.replace(path)
                print("Verified", key, flush=True)
        finally:
            client.post("lock", json=session)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Prepare checked ElevenLabs navigation clips."
    )
    parser.add_argument("--prepare-paid-cues", action="store_true", required=True)
    parser.parse_args()
    prepare()
