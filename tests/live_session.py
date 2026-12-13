"""Opt-in live providers with a disposable fictional workspace and virtual microphone.

Run with --live. Browser interaction stays manual; the only substituted input is
Windows stock synthesized speech. No recognition, planner or output is mocked.
"""

import argparse
import asyncio
import base64
import hashlib
import json
import secrets
import subprocess
import sys
import time
from contextvars import ContextVar
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn
from starlette.responses import FileResponse, JSONResponse, Response

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from florence import dialogue, intelligence, personal, understand, voice
from florence.db import ROOT, Store, settings
from florence.server import create_app


def observe_words():
    # The ASGI context follows each call into the worker thread. A second
    # speech request can start before the previous clip finishes playing.
    words = ContextVar("words")
    model, perform = dialogue._request, voice._perform

    def response(*args, **kwargs):
        result = model(*args, **kwargs)
        words.get()["model_text"] = result.get("answer") or result.get("prompt")
        return result

    async def synthesis(client, *args, **kwargs):
        async def sent(request):
            if request.url.path.startswith("/v1/text-to-speech/"):
                words.get()["tts_text"] = json.loads(request.content)["text"]

        # Each voice action owns its own client. Ignore headers and audio.
        client.event_hooks["request"].append(sent)
        return await perform(client, *args, **kwargs)

    dialogue._request, voice._perform = response, synthesis
    return words


def isolated_session(app):
    """Cookies are shared across loopback ports. Keep the test login separate."""

    async def isolated(scope, receive, send):
        if scope["type"] != "http":
            return await app(scope, receive, send)
        headers = [(k, v) for k, v in scope["headers"] if k != b"cookie"]
        for key, value in scope["headers"]:
            if key == b"cookie":
                for cookie in value.split(b";"):
                    name, _, token = cookie.strip().partition(b"=")
                    if name == b"florence_live_test":
                        headers.append((b"cookie", b"florence_local=" + token))

        async def respond(message):
            if message["type"] == "http.response.start":
                message["headers"] = [
                    (k, v.replace(b"florence_local=", b"florence_live_test=", 1))
                    if k == b"set-cookie"
                    else (k, v)
                    for k, v in message["headers"]
                ]
            await send(message)

        await app({**scope, "headers": headers}, receive, respond)

    return isolated


def run(port):
    config = settings()
    keys = (
        "OPENAI_API_KEY",
        "ELEVEN_API_KEY",
        "ELEVENLABS_VOICE_ID",
        "LIVEKIT_URL",
        "LIVEKIT_API_KEY",
        "LIVEKIT_API_SECRET",
    )
    if not all(config.get(k) for k in keys):
        raise RuntimeError("Live model and voice configuration is incomplete.")
    config = {k: config[k] for k in keys} | {"FLORENCE_STORAGE": "sqlite"}
    trace = ROOT / ".local" / "florence" / "live-check.jsonl"
    trace.parent.mkdir(parents=True, exist_ok=True)
    password = secrets.token_urlsafe()

    def record(data):
        line = json.dumps(data, ensure_ascii=False)
        for secret in (password, *(config[k] for k in keys)):
            line = line.replace(
                json.dumps(secret, ensure_ascii=False)[1:-1], "[redacted]"
            )
        with trace.open("a", encoding="utf-8") as f:
            f.write(line + "\n")

    record({"run_started": int(time.time())})

    send = intelligence._post
    paid = 0

    def observe(client, path, body):
        nonlocal paid
        paid += 1
        if paid > 80:
            raise RuntimeError("Live test request budget reached.")
        started = time.monotonic()
        result = send(client, path, body)
        record(
            {
                "provider": "OpenAI",
                "model": result.get("model"),
                "status": result.get("status"),
                "seconds": round(time.monotonic() - started, 2),
                "usage": result.get("usage"),
            }
        )
        return result

    dialogue._post = understand._post = intelligence._post = observe
    transcribe = voice._transcript

    async def observe_transcription(client, headers, files, authorized):
        purpose = "output_check" if files["file"][0] == "verify.mp3" else "microphone"
        record({"provider": "ElevenLabs", "transcription": purpose})
        return await transcribe(client, headers, files, authorized)

    voice._transcript = observe_transcription
    observed = observe_words()
    answers, clips = {}, {}
    with TemporaryDirectory(prefix="florence-live-") as directory:
        store = Store(local=Path(directory) / "synthetic.sqlite", personal=True)
        personal.unlock(store, password, "Morgan")
        app = isolated_session(create_app(store=store, config=config))

        async def harness(scope, receive, send_response):
            if scope["type"] != "http":
                return await app(scope, receive, send_response)
            path = scope["path"]
            raw = b""
            if scope["method"] == "POST":
                while True:
                    event = await receive()
                    raw += event.get("body", b"")
                    if not event.get("more_body"):
                        break
                if len(raw) > 4 * 1024**2:
                    return await Response(status_code=413)(
                        scope, receive, send_response
                    )
            if path == "/test/driver.js":
                return await FileResponse(
                    ROOT / "tests/live-session.js", media_type="text/javascript"
                )(scope, receive, send_response)
            if path == "/test/playback":
                data = json.loads(raw)
                duration = data.get("duration")
                if (
                    data.get("ended") is not True
                    or type(duration) not in (int, float)
                    or not 0 <= duration <= 600
                    or not isinstance(data.get("sha256"), str)
                ):
                    return await JSONResponse({}, 422)(scope, receive, send_response)
                clip = clips.pop(data.get("sha256"), {"source": "unmatched"})
                record({"playback": {"ended": True, "duration": duration, **clip}})
                return await JSONResponse({})(scope, receive, send_response)
            if path == "/test/speech":
                text = json.loads(raw).get("text", "")
                if not 1 <= len(text) <= 400:
                    return await JSONResponse({}, 422)(scope, receive, send_response)
                result = await asyncio.to_thread(
                    subprocess.run,
                    [
                        "powershell.exe",
                        "-NoProfile",
                        "-File",
                        str(ROOT / "resources/windows.ps1"),
                    ],
                    input=text.encode(),
                    capture_output=True,
                    check=True,
                )
                record({"synthetic_input": text})
                return await Response(result.stdout, media_type="audio/wav")(
                    scope, receive, send_response
                )
            if path == "/api/start" and raw == b"{}":
                raw = json.dumps({"username": "admin", "password": password}).encode()
            incoming = json.loads(raw) if path.startswith("/api/") and raw else {}
            delivered = False

            async def request():
                nonlocal delivered
                if scope["method"] != "POST":
                    return await receive()
                if not delivered:
                    delivered = True
                    return {"type": "http.request", "body": raw}
                return await receive()

            messages = []
            started = time.monotonic()

            async def capture(message):
                messages.append(message)

            words = {}
            token = observed.set(words)
            try:
                await app(scope, request, capture)
            finally:
                observed.reset(token)
            if path == "/":
                for message in messages:
                    if message["type"] == "http.response.body":
                        message["body"] = message.get("body", b"").replace(
                            b"<head>", b'<head><script src="/test/driver.js"></script>'
                        )
                length = sum(len(m.get("body", b"")) for m in messages)
                messages[0]["headers"] = [
                    (k, v) for k, v in messages[0]["headers"] if k != b"content-length"
                ] + [(b"content-length", str(length).encode())]
            if path in (
                "/api/understand",
                "/api/voice",
                "/api/speech",
                "/api/context",
                "/api/select",
                "/api/form-open",
                "/api/form-pdf",
            ):
                body = b"".join(m.get("body", b"") for m in messages)
                data = json.loads(body)
                # Only correlate proof and MP3 digests in memory. Never log a
                # signed grant, request body, provider credentials or clip bytes.
                if path == "/api/understand":
                    words["source"] = (
                        "post_action"
                        if incoming.get("outcome") is not None
                        else "model"
                    )
                    for field in ("turn", "introduction"):
                        turn = data.get(field)
                        if turn:
                            answers[turn["proof"]] = {
                                **words,
                                "question": turn["question"],
                                "tool": data.get("tool"),
                                "response_text": data.get("answer")
                                or data.get("prompt"),
                                "narration": turn["answer"],
                                "field": field,
                            }
                if path == "/api/voice" and "tts_text" in words:
                    turn = incoming.get("turn") or {}
                    words.update(
                        answers.get(turn.get("proof"), {"source": incoming["action"]})
                    )
                    digest = data.get("sha256")
                    if data.get("audio"):
                        digest = hashlib.sha256(
                            base64.b64decode(data["audio"])
                        ).hexdigest()
                    if digest:
                        clip = {
                            **words,
                            "action": incoming["action"],
                            "cue": incoming.get("status"),
                            "part": incoming.get("part", 0),
                            "next_part": data.get("next_part"),
                        }
                        clips[digest] = (
                            clip
                            if clips.get(digest, clip) == clip
                            else {"source": "ambiguous"}
                        )
                record(
                    {
                        "path": path,
                        "action": incoming.get("action"),
                        "cue": incoming.get("status"),
                        "part": incoming.get("part"),
                        "question": incoming.get("text"),
                        "screen": incoming.get("screen"),
                        "controls": len(incoming.get("view", {}).get("controls", [])),
                        "status": messages[0]["status"],
                        "seconds": round(time.monotonic() - started, 2),
                        **words,
                        **{
                            k: data[k]
                            for k in (
                                "text",
                                "answer",
                                "prompt",
                                "tool",
                                "pick",
                                "child",
                                "detail",
                                "person",
                                "search",
                            )
                            if k in data
                        },
                    }
                )
            for message in messages:
                await send_response(message)

        print(f"Fictional live test ready at http://127.0.0.1:{port}/", flush=True)
        uvicorn.run(
            harness, host="127.0.0.1", port=port, access_log=False, log_level="warning"
        )
        store.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("--port", type=int, default=8749)
    args = parser.parse_args()
    run(args.port)
