"""One bounded voice turn. Only the server may supply a checked routine excerpt."""

import asyncio
import base64
import hashlib
import hmac
import os
import re
import secrets
import struct
import time
import unicodedata
from collections.abc import Callable, Mapping

import httpx
import jwt

from .replies import BRIEF

_ELEVEN = "https://api.elevenlabs.io"
_LIVEKIT = re.compile(r"wss://[a-z0-9-]{1,63}\.livekit\.cloud")
_CLIP_LIMIT = 2 * 1024**2
_PACKET = 12 * 1024
_REPLY_PART = 650
# A clip with many short words can run over the MP3 budget even below
# the character limit, especially at the slowest playback speed.
_REPLY_WORDS = 80
_FORMATS = {
    "audio/webm": (0, b"\x1a\x45\xdf\xa3"),
    "audio/ogg": (0, b"OggS"),
    "audio/mp4": (4, b"ftyp"),
}
_VOICES = ("Sarah", "Alice", "Bella")
_TONES = {"steady": 0.75, "expressive": 0.42}
_FIELDS = {
    "options": {"answer_id"},
    "room": set(),
    "transcribe": {"audio", "mime"},
    "speak": {"room", "speed", "status", "tone", "voice", "verify_audio"},
    "reply": {"room", "speed", "tone", "voice"},
    "readback": {"room", "speed", "answer_id", "verify_audio", "tone", "voice"},
}


class VoiceError(Exception):
    def __init__(self, status: int, detail: str):
        self.status = status
        self.detail = detail
        super().__init__(detail)


def _require(condition):
    if not condition:
        raise VoiceError(400, "Please check the voice settings and try again.")


def _check_access(authorized):
    if authorized() is not True:
        raise VoiceError(403, "Select an active profile before using voice.")


def _voice_ready(config):
    return bool(
        config.get("ELEVEN_API_KEY")
        and re.fullmatch(r"[a-zA-Z0-9]{15,34}", config.get("ELEVENLABS_VOICE_ID") or "")
    )


def _room_ready(config):
    return bool(
        config.get("LIVEKIT_API_KEY")
        and config.get("LIVEKIT_API_SECRET")
        and _LIVEKIT.fullmatch(config.get("LIVEKIT_URL") or "")
    )


def _room_tag(secret, session, stamp):
    return hmac.new(
        secret.encode(), f"voice:{session}:{stamp}".encode(), hashlib.sha256
    ).hexdigest()[:32]


def _room_grant(config, session):
    # No child or caregiver identity in the room. Every playback gets a distinct room.
    now = int(time.time())
    stamp = f"{now + 45}-{secrets.token_hex(12)}"
    secret = config["LIVEKIT_API_SECRET"]
    room = stamp + "-" + _room_tag(secret, session, stamp)
    claim = {
        "iss": config["LIVEKIT_API_KEY"],
        "sub": "listener",
        "nbf": now - 5,
        "exp": now + 45,
        "video": {
            "room": room,
            "roomJoin": True,
            "canSubscribe": True,
            "canPublish": False,
            "canPublishData": False,
        },
    }
    return {
        "url": config["LIVEKIT_URL"],
        "room": room,
        "token": jwt.encode(claim, secret, algorithm="HS256"),
    }


def _verify_room(config, session, room):
    _require(
        _room_ready(config)
        and isinstance(room, str)
        and re.fullmatch(r"[0-9]{10}-[a-f0-9]{24}-[a-f0-9]{32}", room)
    )
    stamp, tag = room.rsplit("-", 1)
    expected = _room_tag(config["LIVEKIT_API_SECRET"], session, stamp)
    if (
        not hmac.compare_digest(tag, expected)
        or int(stamp.split("-")[0]) <= time.time()
    ):
        raise VoiceError(403, "The voice session expired. Try again.")


def _audio_file(payload):
    mime, encoded = payload.get("mime"), payload.get("audio")
    _require(
        isinstance(mime, str)
        and mime in _FORMATS
        and isinstance(encoded, str)
        and 0 < len(encoded) <= ((_CLIP_LIMIT + 2) // 3) * 4
    )
    try:
        raw = base64.b64decode(encoded, validate=True)
    except ValueError:
        raise VoiceError(400, "Record a new voice note.") from None
    offset, marker = _FORMATS[mime]
    _require(100 <= len(raw) <= _CLIP_LIMIT and raw.startswith(marker, offset))
    return {"file": ("turn." + mime.split("/")[1], raw, mime)}


def _available(response):
    if response.status_code == 429:
        raise VoiceError(429, "Voice limit reached. You can still type.")
    if response.status_code != 200:
        raise VoiceError(502, "Voice service unavailable. You can still type.")
    return response


async def _stock_voice(client, headers, name, default):
    if name == "Sarah":
        return default
    # Select only premade voices returned by this account. No client-supplied IDs,
    # voice enrollment or access to a caregiver's cloned voices.
    response = await client.get(
        _ELEVEN + "/v2/voices",
        headers=headers,
        params={"category": "premade", "page_size": 50, "search": name},
    )
    catalog = _available(response).json()["voices"]
    candidates = [
        item["voice_id"]
        for item in catalog
        if item.get("category") == "premade"
        and item.get("name", "").split(" - ")[0] == name
        and re.fullmatch(r"[a-zA-Z0-9]{15,34}", item.get("voice_id", ""))
    ]
    if len(candidates) != 1:
        raise VoiceError(503, "Choose a different voice.")
    return candidates[0]


async def _send_packets(client, config, session, authorized, room, audio):
    """The browser needs a matching HTTPS digest before playback."""
    now = int(time.time())
    claim = {
        "iss": config["LIVEKIT_API_KEY"],
        "nbf": now - 5,
        "exp": now + 30,
        "video": {"roomAdmin": True, "room": room},
    }
    bearer = jwt.encode(claim, config["LIVEKIT_API_SECRET"], algorithm="HS256")
    endpoint = (
        "https://" + config["LIVEKIT_URL"][6:] + "/twirp/livekit.RoomService/SendData"
    )
    parts = range(0, len(audio), _PACKET)
    for index, offset in enumerate(parts):
        _verify_room(config, session, room)
        _check_access(authorized)
        packet = struct.pack(">H", index) + audio[offset : offset + _PACKET]
        response = await client.post(
            endpoint,
            headers={"Authorization": "Bearer " + bearer},
            json={
                "room": room,
                "kind": "RELIABLE",
                "topic": "florence.status",
                "nonce": base64.b64encode(secrets.token_bytes(16)).decode(),
                "destinationIdentities": ["listener"],
                "data": base64.b64encode(packet).decode(),
            },
        )
        _available(response)
    return {"packets": len(parts), "sha256": hashlib.sha256(audio).hexdigest()}


async def _transcript(client, headers, file, authorized):
    _check_access(authorized)
    reply = await client.post(
        _ELEVEN + "/v1/speech-to-text",
        headers=headers,
        files=file,
        data={
            "model_id": "scribe_v3",
            "tag_audio_events": "false",
            "no_verbatim": "false",
            "webhook": "false",
        },
    )
    _check_access(authorized)
    text = _available(reply).json()["text"]
    if not isinstance(text, str) or not text.strip() or len(text) > 8000:
        raise VoiceError(422, "No usable transcript. Please use the text on screen.")
    return text.strip()


def _words(text):
    # Compare every word in sequence, preserving repeated words and negations.
    # Number conversion or an uncertain reading must fail the comparison.
    return "".join(
        " " if unicodedata.category(c).startswith("P") else c for c in text.casefold()
    ).split()


def reply_parts(text):
    """Keep each MP3 under the transport budget, splitting at natural pauses."""
    parts = []
    text = text.strip()
    while text:
        window = text[:_REPLY_PART]
        words = list(re.finditer(r"\S+", window))
        if len(words) > _REPLY_WORDS:
            window = window[:words[_REPLY_WORDS].start()]
        elif len(window) == len(text):
            parts.append(text)
            break
        end = max(window.rfind(p) for p in (". ", "! ", "? ", "\n"))
        if end < len(window) // 2:
            end = max(window.rfind(p) for p in (" ", "\n", "\t"))
        cut = end + 1 if end > 0 else len(window)
        parts.append(window[:cut].strip())
        text = text[cut:].lstrip()
    return parts


async def _perform(client, action, data, authorized, session, cfg, trusted_text):
    headers = {"xi-api-key": cfg["ELEVEN_API_KEY"]}
    if action == "transcribe":
        return {
            "text": await _transcript(client, headers, _audio_file(data), authorized)
        }

    status = data.get("status")
    if action in ("readback", "reply"):
        if action == "readback":
            _require(data.get("verify_audio") is True)
        spoken = trusted_text
    else:
        _require(isinstance(status, str) and status in BRIEF)
        spoken = BRIEF[status]
    name, tone, speed = (
        data.get("voice", "Sarah"),
        data.get("tone", "steady"),
        data.get("speed", 1),
    )
    _require(
        name in _VOICES
        and isinstance(tone, str)
        and tone in _TONES
        and type(speed) in (int, float)
        and 0.75 <= speed <= 1.2
    )
    if "room" in data:
        _verify_room(cfg, session, data["room"])
    voice_id = await _stock_voice(client, headers, name, cfg["ELEVENLABS_VOICE_ID"])
    _check_access(authorized)
    response = await client.post(
        _ELEVEN + "/v1/text-to-speech/" + voice_id,
        headers=headers,
        params={"output_format": "mp3_44100_128"},
        json={
            "text": spoken,
            "model_id": "eleven_flash_v2_5",
            "voice_settings": {
                "stability": _TONES[tone],
                "similarity_boost": 0.75,
                "speed": speed,
            },
        },
    )
    audio = _available(response).content
    if not (
        response.headers.get("content-type", "").startswith("audio/mpeg")
        and 100 < len(audio) <= 1024 * 1024
        and (audio.startswith(b"ID3") or (audio[0] == 255 and audio[1] & 0xE0 == 0xE0))
    ):
        raise VoiceError(502, "No playable audio. Please use the text on screen.")
    if "room" in data:
        _verify_room(cfg, session, data["room"])
    # Only literal record readback and offline cue preparation need the
    # independent word comparison. Live conversation goes straight to playback.
    if data.get("verify_audio") is True:
        actual = await _transcript(
            client, headers, {"file": ("verify.mp3", audio, "audio/mpeg")}, authorized
        )
        if _words(spoken) != _words(actual):
            raise VoiceError(422, "Audio verification failed. Please use the text.")
    if "room" in data:
        return await _send_packets(
            client, cfg, session, authorized, data["room"], audio
        )
    return {"audio": base64.b64encode(audio).decode()}


async def voice_action(
    payload: dict,
    *,
    authorized: Callable[[], bool],
    session: str,
    config: Mapping[str, str] | None = None,
    trusted_text: str | None = None,
) -> dict:
    """Call only after the server has resolved the actor, child, purpose and session."""
    cfg = os.environ if config is None else config
    _check_access(authorized)
    _require(bool(session) and payload.get("generation", session) == session)
    action = payload.get("action")
    _require(isinstance(action, str) and action in _FIELDS)
    _require(payload.keys() <= _FIELDS[action] | {"generation", "action", "consent"})
    if action == "reply":
        # The HTTP handler resolves the exact text from a signed exchange.
        # Neither an arbitrary text argument nor a source grant is accepted.
        _require(
            isinstance(trusted_text, str)
            and 0 < len(trusted_text.strip()) <= _REPLY_PART
        )
    elif action == "readback" or "answer_id" in payload:
        answer_id = payload.get("answer_id")
        _require(isinstance(answer_id, str) and 0 < len(answer_id.strip()) <= 256)
        if (
            not isinstance(trusted_text, str)
            or len(trusted_text) > 220
            or not _words(trusted_text)
            or re.search(r"[\x00-\x1f<>\[\]]", trusted_text)
        ):
            raise VoiceError(
                409, "Check the source on screen. This answer cannot be read aloud."
            )
    if action == "options":
        return {"enabled": _voice_ready(cfg), "livekit": _room_ready(cfg)}
    if payload.get("consent") is not True:
        raise VoiceError(
            403, "Choose whether to enable external voice processing first."
        )
    if not _voice_ready(cfg) or (action == "room" and not _room_ready(cfg)):
        raise VoiceError(503, "Voice is unavailable. You can still type.")
    if action == "room":
        result = _room_grant(cfg, session)
    else:
        try:
            async with (
                asyncio.timeout(28),
                httpx.AsyncClient(timeout=16, trust_env=False) as client,
            ):
                result = await _perform(
                    client, action, payload, authorized, session, cfg, trusted_text
                )
        except (
            TimeoutError,
            httpx.HTTPError,
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
        ):
            raise VoiceError(
                502, "Voice processing failed. You can still type."
            ) from None
    _check_access(authorized)
    return result
