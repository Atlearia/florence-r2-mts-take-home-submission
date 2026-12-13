"""One server-bound voice turn. No recorder, persistent storage or playback."""
from dataclasses import dataclass
import asyncio
import math
from threading import RLock
from typing import Callable

from .extract import analyze


@dataclass(frozen=True, repr=False)
class Scope:
    caregiver: str
    organization: str
    subject: str
    purpose: str
    permission: str
    generation: str

    def __post_init__(self):
        if any(type(v) is not str or not v.strip() for v in vars(self).values()):
            raise ValueError("Incomplete session binding.")


def _allowed(scope, current):
    try:
        return type(scope) is Scope and current(scope) is True
    except Exception:
        return False


def _state(decision, reason):
    return {"decision": decision, "reason": reason}


def intake_text(scope: Scope, current: Callable, text: str, *, final=True, origin="typed"):
    """Use on a server with its own authorizer. Never treat interim text as a note."""
    if not _allowed(scope, current):
        return _state("discard", "inactive")
    if final is not True:
        return _state("wait", "partial")
    result = analyze(text, origin=origin)
    return result if _allowed(scope, current) else _state("discard", "inactive")


async def intake_transcript(scope: Scope, current: Callable, reply, *, final: bool):
    """Consume the host transcriber's final {"text": str} without blocking its event loop.

    current must be a synchronous, thread-safe server check bound to this turn.
    Extra provider fields cannot grant permission or turn a partial into a final.
    """
    if not _allowed(scope, current):
        return _state("discard", "inactive")
    if final is not True:
        return _state("wait", "partial")
    if type(reply) is not dict or type(reply.get("text")) is not str:
        return _state("clarify", "transcription_unavailable")
    result = await asyncio.to_thread(
        intake_text, scope, current, reply["text"], origin="voice")
    return result if _allowed(scope, current) else _state("discard", "inactive")


@dataclass(frozen=True)
class Policy:
    pause_ms: int = 1200
    ask_after_ms: int = 4000
    threshold: float = 0.85
    manual: bool = False

    def __post_init__(self):
        if (type(self.pause_ms) is not int or type(self.ask_after_ms) is not int or
                not 300 <= self.pause_ms < self.ask_after_ms < 30000 or
                type(self.threshold) not in (float, int) or not 0 < self.threshold <= 1 or
                type(self.manual) is not bool):
            raise ValueError("Invalid turn policy.")


class VoiceTurn:
    """Feed PCM on the capture path, check a pause on a worker. One result per turn."""

    def __init__(self, scope, current, detector, recognizer, *, policy=Policy()):
        if not _allowed(scope, current):
            raise PermissionError("Inactive session.")
        self._scope, self._current = scope, current
        self._detector, self._recognizer = detector, recognizer
        self._stream = detector.stream()
        self._policy = policy
        self._pcm = bytearray()
        self._lock = RLock()
        self._pause = None
        self._revision = 0
        self._checking = False
        self._held = self._pending = None

    def cancel(self):
        """Call immediately on interruption, scope change, expiry, revocation or logout."""
        with self._lock:
            if self._stream is not None:
                stream, self._stream = self._stream, None
                self._pcm.clear()
                self._pause = self._held = self._pending = None
                stream.close()
            return _state("discard", "inactive")

    def _active(self):
        if self._stream is not None and _allowed(self._scope, self._current):
            return True
        self.cancel()
        return False

    def _release(self, value):
        if not self._active():
            return self.cancel()
        self.cancel()
        if not _allowed(self._scope, self._current):
            return _state("discard", "inactive")
        return value

    def _tail(self):
        # Silero cannot yet classify a partial frame. Ignore only digital silence.
        n = len(self._pcm) % 1024
        return n > 0 and any(self._pcm[-n:])

    def feed(self, chunk: bytes):
        """Raw signed 16-bit little-endian mono 16 kHz. Never trim an overrun."""
        with self._lock:
            if not self._active():
                return self.cancel()
            if type(chunk) is not bytes or not chunk or len(chunk) % 2:
                return self._release(_state("clarify", "invalid_audio"))
            if len(chunk) + len(self._pcm) > 960000:
                return self._release(_state("clarify", "too_long"))
            try:
                pause = self._stream.feed(chunk)
            except Exception:
                return self._release(_state("clarify", "invalid_audio"))
            # Continuing silence need not invalidate an in-flight candidate.
            # A fresh voice frame or a restarted pause always does.
            previous = self._pause
            new_frames = (len(self._pcm) % 1024 + len(chunk)) // 1024
            if (not previous or not pause.silence_ms or
                    pause.silence_ms < previous.silence_ms + new_frames * 32):
                self._revision += 1
                self._held = self._pending = None
            self._pause = pause
            self._pcm.extend(chunk)
            return _state("wait", "check_pause" if self._ready() else "listening")

    def _ready(self):
        return (not self._policy.manual and not self._tail() and self._pause is not None
                and self._pause.ready(self._policy.pause_ms)
                and (not self._held or self._pause.ready(self._policy.ask_after_ms)))

    def check(self, *, finish=False):
        """Finish bypasses automatic endpointing only. It can never approve a write."""
        with self._lock:
            if not self._active():
                return self.cancel()
            if self._checking:
                return _state("wait", "checking")
            if finish is not True and not self._ready():
                return _state("wait", self._held or "listening")
            if not self._pause or not self._pause.has_speech:
                return self._release(_state("clarify", "no_speech"))
            if self._pending is not None and not self._tail():
                return self._release(self._pending)
            self._checking = True
            revision = self._revision
            audio = bytes(self._pcm)
            expired = self._pause.ready(self._policy.ask_after_ms)

        def current():
            with self._lock:
                return self._active() and self._revision == revision

        def result(value, *, hold=False):
            with self._lock:
                if not self._active():
                    return self.cancel()
                if revision != self._revision:
                    return _state("wait", "resumed")
                if not hold and len(self._pcm) != len(audio) and self._tail():
                    self._pending = value
                    return _state("wait", "pending_frame")
                if hold:
                    self._held = value
                    return _state("wait", value)
                return self._release(value)

        try:
            score = None
            if finish is not True:
                score = self._detector.predict(audio)
                if not math.isfinite(score) or not 0 <= score <= 1:
                    raise ValueError("Invalid turn score.")
                if score < self._policy.threshold and not expired:
                    return result("possible_pause", hold=True)
            if not current():
                return result(_state("discard", "inactive"))
            text = self._recognizer.transcribe(audio, current=current)
            if not current():
                return result(_state("discard", "inactive"))
            if not text:
                return result(_state("clarify", "transcription_unavailable"))
            draft = analyze(text, origin="voice")
            if finish is not True:
                pending = "unfinished" in draft["issues"] or score < self._policy.threshold
                if pending and not expired:
                    return result("unfinished", hold=True)
                if pending:
                    draft["decision"] = "clarify"
                    draft["issues"].insert(0, "turn_uncertain")
                    draft["questions"].insert(0, "Would you like to continue or review what was heard?")
                draft["checks"]["end_probability"] = score
            return result(draft)
        except Exception:
            return result(_state("clarify", "processing_unavailable"))
        finally:
            with self._lock:
                self._checking = False
