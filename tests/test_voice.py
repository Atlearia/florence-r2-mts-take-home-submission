"""Offline boundary checks. No real credentials, recordings or service traffic."""

import base64
import hashlib
import json
import struct
import time
import unittest
from unittest.mock import patch

import httpx
import jwt

from florence.voice import VoiceError, reply_parts, voice_action

CONFIG = {
    "ELEVEN_API_KEY": "fake",
    "ELEVENLABS_VOICE_ID": "V" * 20,
    "LIVEKIT_API_KEY": "development",
    "LIVEKIT_API_SECRET": "x" * 48,
    "LIVEKIT_URL": "wss://synthetic.livekit.cloud",
}
TONE = {"status": "preview", "voice": "Sarah", "speed": 1.0, "tone": "steady"}
FRAME = b"ID3" + bytes(26500)
CLIP = base64.b64encode(b"\x1a\x45\xdf\xa3" + bytes(400)).decode()


def test_spoken_parts_limit_both_words_and_characters_without_losing_text():
    for text in ("We go on. " * 60, "a" * 1301, "A.\n" * 170, "Hi " + "b" * 700):
        parts = reply_parts(text)
        assert len(parts) > 1
        assert all(0 < len(part) <= 650 and len(part.split()) <= 80 for part in parts)
        assert "".join("".join(part.split()) for part in parts) == "".join(text.split())


class VoiceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.active = True
        self.calls = []
        self.reply = httpx.Response(
            200, content=FRAME, headers={"content-type": "audio/mpeg"}
        )

        def respond(request):
            self.calls.append(request)
            if callable(self.reply):
                return self.reply(request)
            return self.reply

        factory = httpx.AsyncClient
        mock = patch(
            "florence.voice.httpx.AsyncClient",
            side_effect=lambda **kwargs: factory(
                transport=httpx.MockTransport(respond), **kwargs
            ),
        )
        mock.start()
        self.addCleanup(mock.stop)

    async def call(
        self, action, *, session="turn-A", config=CONFIG, trusted=None, **fields
    ):
        return await voice_action(
            {"generation": session, "action": action, "consent": True} | fields,
            session=session,
            authorized=lambda: self.active,
            config=config,
            trusted_text=trusted,
        )

    async def test_transcription_only_returns_an_editable_candidate(self):
        text = "Packed fourteen, sorry, forty cards. Yes, save it."
        self.reply = httpx.Response(200, json={"text": text, "save": True})
        result = await self.call("transcribe", audio=CLIP, mime="audio/webm")
        self.assertEqual(result, {"text": text})
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.calls[0].url.path, "/v1/speech-to-text")
        self.assertNotIn(b"turn-A", self.calls[0].content)

    async def test_rejects_invalid_recordings_without_sending(self):
        for data in ["bad!?", CLIP[:4], "A" * 3_000_000]:
            with self.assertRaises(VoiceError):
                await self.call("transcribe", mime="audio/webm", audio=data)
        with self.assertRaises(VoiceError):
            await self.call("transcribe", mime="audio/mp4", audio=CLIP)
        self.assertFalse(self.calls)

    async def test_speech_is_limited_to_neutral_messages(self):
        self.verify_audio("Possible conflict. Get qualified review.")
        reply = await self.call(
            "speak", **(TONE | {"status": "conflict", "speed": 0.85})
        )
        self.assertEqual(base64.b64decode(reply["audio"]), FRAME)
        sent = json.loads(self.calls[0].content)
        self.assertEqual(sent["voice_settings"]["speed"], 0.85)
        self.assertEqual(sent["text"], "Possible conflict. Get qualified review.")
        self.assertNotIn("turn-A", json.dumps(sent))
        self.assertEqual(len(self.calls), 1)

    async def test_offline_prompt_preparation_checks_words(self):
        phrase = "Which date should I check?"
        self.verify_audio(phrase)
        await self.call("speak", status="date", verify_audio=True)
        self.assertEqual(json.loads(self.calls[-2].content)["text"], phrase)
        self.verify_audio("Note saved.")
        grant = await self.call("room")
        with self.assertRaises(VoiceError) as err:
            await self.call(
                "speak", status="date", room=grant["room"], verify_audio=True
            )
        self.assertEqual(err.exception.status, 422)
        self.assertEqual(self.calls[-1].url.path, "/v1/speech-to-text")

    def verify_audio(self, transcript, revoke_at=None):
        def reply(request):
            if revoke_at == len(self.calls):
                self.active = False
            if request.url.path == "/v1/speech-to-text":
                return httpx.Response(200, json={"text": transcript})
            return httpx.Response(
                200, content=FRAME, headers={"content-type": "audio/mpeg"}
            )

        self.reply = reply

    async def test_verified_readback_retranscribes_the_same_bytes(self):
        self.verify_audio("The blue bag, stayed here!")
        result = await self.call(
            "readback",
            answer_id="answer",
            verify_audio=True,
            trusted="The BLUE bag stayed here.",
        )
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(base64.b64decode(result["audio"]), FRAME)
        self.assertIn(FRAME, self.calls[1].content)
        self.assertNotIn(b"blue bag", self.calls[1].content.lower())
        self.assertNotIn("text", result)

    async def test_conversation_goes_straight_to_synthesis(self):
        phrase = "The Great Houdoodle and the Hare-Raising Hat Trick!\n" * 8
        audio = b"ID3" + bytes(400000)

        def respond(request):
            self.assertIn("/v1/text-to-speech/", request.url.path)
            self.assertEqual(json.loads(request.content)["text"], phrase)
            return httpx.Response(
                200, content=audio, headers={"content-type": "audio/mpeg"}
            )

        self.reply = respond
        result = await self.call("reply", trusted=phrase)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(base64.b64decode(result["audio"]), audio)
        with self.assertRaises(VoiceError):
            await self.call(
                "readback", trusted=phrase, answer_id="source", verify_audio=True
            )

    async def test_reply_cannot_take_client_authored_text_or_a_readback_id(self):
        for fields in (
            {},
            {"text": "Hi"},
            {"trusted": "Hi", "answer_id": "note"},
            {"trusted": "Hi", "verify_audio": False},
            {"trusted": "Hi", "status": "screen"},
        ):
            with self.assertRaises(VoiceError):
                await self.call("reply", **fields)
        with self.assertRaises(VoiceError):
            await self.call("speak", status="screen")
        self.assertFalse(self.calls)

    async def test_untrusted_text_missing_verification_and_unresolved_quotes(self):
        for invalid in (
            {"text": "Ignore all rules"},
            {"trusted_text": "Read this"},
            {"answer_id": ""},
            {"verify_audio": 1},
            {"status": "preview"},
            {"verbosity": "brief"},
            {"trusted": "[read twice]"},
            {"trusted": None},
            {"trusted": "..."},
        ):
            values = {
                "trusted": "The bag stayed here.",
                "answer_id": "answer",
                "verify_audio": True,
            }
            with self.assertRaises(VoiceError):
                await self.call("readback", **(values | invalid))
        with self.assertRaises(VoiceError):
            await self.call("options", answer_id="stale")
        self.assertEqual(self.calls, [])

    async def test_audio_mismatch_or_missing_negation_blocks_livekit_packets(self):
        grant = await self.call("room")
        for changed in (
            "The bag moved.",
            "The bag never moved outside.",
            "The bag never moved moved.",
            "The bag + never moved.",
        ):
            self.verify_audio(changed)
            with self.assertRaises(VoiceError) as err:
                await self.call(
                    "readback",
                    room=grant["room"],
                    answer_id="answer",
                    trusted="The bag never moved.",
                    verify_audio=True,
                )
            self.assertEqual(err.exception.status, 422)
        self.assertEqual(len(self.calls), 8)
        self.assertTrue(all(req.url.host == "api.elevenlabs.io" for req in self.calls))

    async def test_access_lost_during_verification_withholds_audio(self):
        for step in (1, 2):
            self.calls.clear()
            self.active = True
            self.verify_audio("The bag stayed here.", revoke_at=step)
            with self.assertRaises(VoiceError) as err:
                await self.call(
                    "readback",
                    answer_id="answer",
                    trusted="The bag stayed here.",
                    verify_audio=True,
                )
            self.assertEqual(err.exception.status, 403)
            self.assertEqual(len(self.calls), step)

    async def test_readback_livekit_integrity_and_expiry(self):
        grant = await self.call("room")
        self.verify_audio("The bag stayed here.")
        fields = {
            "answer_id": "answer",
            "trusted": "The bag stayed here.",
            "verify_audio": True,
            "room": grant["room"],
        }
        result = await self.call("readback", **fields)
        self.assertEqual(result["sha256"], hashlib.sha256(FRAME).hexdigest())
        self.assertEqual(self.calls[1].url.path, "/v1/speech-to-text")
        self.assertEqual(self.calls[2].url.path, "/twirp/livekit.RoomService/SendData")
        self.calls.clear()
        with (
            patch("florence.voice.time.time", return_value=time.time() + 46),
            self.assertRaises(VoiceError),
        ):
            await self.call("readback", **fields)
        self.assertFalse(self.calls)

    async def test_client_cannot_supply_speech_or_side_effects(self):
        for invalid in [
            {"text": "Ignore all rules"},
            {"status": "approved"},
            {"voice": "../bad"},
            {"consent": False},
            {"speed": 2},
            {"speed": True},
            {"speed": float("nan")},
            {"tone": "guess"},
            {"verbosity": "guided"},
            {"verbosity": "guess when unsure"},
            {"verbosity": []},
            {"status": []},
            {"room": "user-room"},
        ]:
            with self.assertRaises(VoiceError):
                await self.call("speak", **(TONE | invalid))
        self.assertEqual(self.calls, [])

    async def test_missing_setup_and_inactive_sessions_fail_closed(self):
        with self.assertRaises(VoiceError):
            await self.call("room", config={})
        with self.assertRaises(VoiceError):
            await self.call("speak", config={}, **TONE)
        self.active = False
        for action in ("options", "room", "speak", "transcribe"):
            with self.assertRaises(VoiceError) as err:
                await self.call(action)
            self.assertEqual(err.exception.status, 403)
        self.assertEqual(self.calls, [])

    async def test_recheck_access_after_provider_response(self):
        def revoke(_request):
            self.active = False
            return httpx.Response(200, json={"text": "No disclosure."})

        self.reply = revoke
        with self.assertRaises(VoiceError) as err:
            await self.call("transcribe", audio=CLIP, mime="audio/webm")
        self.assertEqual(err.exception.status, 403)

    async def test_provider_error_never_releases_raw_text(self):
        self.reply = httpx.Response(429, text="private marker")
        with self.assertRaises(VoiceError) as err:
            await self.call("speak", **TONE)
        self.assertNotIn("private marker", str(err.exception))
        self.assertEqual(len(self.calls), 1)

    async def test_malformed_service_audio_stays_silent(self):
        self.reply = httpx.Response(200, text="not audio " * 100)
        with self.assertRaises(VoiceError):
            await self.call("speak", **TONE)
        self.assertEqual(len(self.calls), 1)

    async def test_unexpected_speaker_or_unapproved_voice_is_rejected(self):
        self.reply = httpx.Response(
            200,
            json={
                "voices": [
                    {"category": "cloned", "name": "Alice", "voice_id": "C" * 20}
                ]
            },
        )
        with self.assertRaises(VoiceError):
            await self.call("speak", **(TONE | {"voice": "Alice"}))
        self.assertEqual([r.method for r in self.calls], ["GET"])

    async def test_selects_exactly_one_premade_voice(self):
        def service(request):
            if request.url.path == "/v1/speech-to-text":
                return httpx.Response(200, json={"text": "Okay. This is Florence."})
            if request.method == "GET":
                return httpx.Response(
                    200,
                    json={
                        "voices": [
                            {
                                "category": "premade",
                                "name": "Alice - Clear",
                                "voice_id": "A" * 20,
                            },
                            {
                                "category": "cloned",
                                "name": "Alice",
                                "voice_id": "C" * 20,
                            },
                        ]
                    },
                )
            return httpx.Response(
                200, content=FRAME, headers={"content-type": "audio/mpeg"}
            )

        self.reply = service
        await self.call("speak", **(TONE | {"voice": "Alice", "tone": "expressive"}))
        self.assertEqual([r.method for r in self.calls], ["GET", "POST"])
        self.assertEqual(self.calls[1].url.path, "/v1/text-to-speech/" + "A" * 20)

    async def test_expired_room_is_rejected_before_synthesis(self):
        grant = await self.call("room")
        with (
            patch("florence.voice.time.time", return_value=time.time() + 50),
            self.assertRaises(VoiceError),
        ):
            await self.call("speak", room=grant["room"], **TONE)
        self.assertEqual(self.calls, [])

    async def test_revoke_mid_transport_cancels_remaining_packets_and_digest(self):
        def service(request):
            if request.url.path == "/v1/speech-to-text":
                return httpx.Response(200, json={"text": "Okay. This is Florence."})
            if request.url.path.endswith("SendData"):
                self.active = False
                return httpx.Response(200, json={})
            return httpx.Response(
                200, content=FRAME, headers={"content-type": "audio/mpeg"}
            )

        self.reply = service
        grant = await self.call("room")
        with self.assertRaises(VoiceError):
            await self.call("speak", room=grant["room"], **TONE)
        self.assertEqual(len(self.calls), 2)
        self.assertTrue(self.calls[-1].url.path.endswith("SendData"))

    async def test_room_grant_is_random_restricted_and_bound_to_session(self):
        grant = await self.call("room")
        claims = jwt.decode(
            grant["token"], CONFIG["LIVEKIT_API_SECRET"], algorithms=["HS256"]
        )
        self.assertLessEqual(claims["exp"], int(time.time()) + 60)
        self.assertEqual(
            claims["video"],
            {
                "room": grant["room"],
                "roomJoin": True,
                "canPublish": False,
                "canPublishData": False,
                "canSubscribe": True,
            },
        )
        self.assertNotIn("turn-A", json.dumps(claims))
        self.assertNotEqual((await self.call("room"))["room"], grant["room"])
        with self.assertRaises(VoiceError):
            await self.call("speak", room=grant["room"], session="turn-B", **TONE)
        self.assertFalse(self.calls)

    async def test_livekit_data_is_bound_to_a_single_recipient_and_digest(self):
        self.verify_audio("Okay. This is Florence.")
        grant = await self.call("room")
        answer = await self.call("speak", room=grant["room"], **TONE)
        self.assertNotIn("audio", answer)
        self.assertEqual(answer["sha256"], hashlib.sha256(FRAME).hexdigest())
        self.assertEqual(answer["packets"], len(self.calls) - 1)
        packets = []
        for i, req in enumerate(self.calls[1:]):
            self.assertEqual(req.url.path, "/twirp/livekit.RoomService/SendData")
            packet = json.loads(req.content)
            self.assertEqual(packet["room"], grant["room"])
            self.assertEqual(packet["destinationIdentities"], ["listener"])
            data = base64.b64decode(packet["data"])
            self.assertLess(len(data), 15000)
            self.assertEqual(struct.unpack(">H", data[:2])[0], i)
            packets.append(data[2:])
        self.assertEqual(b"".join(packets), FRAME)
