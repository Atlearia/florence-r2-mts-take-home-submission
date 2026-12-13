"""Run with python -m ledger.gmail_server. Single-process, loopback-only Ledger preview."""
from dataclasses import dataclass
from datetime import datetime, timezone
from email.message import EmailMessage
from email.policy import SMTP
import json
import os
from pathlib import Path
import re
import secrets
from threading import Lock
import time

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool

from .gmail_attachment import checked_attachment
from .gmail_provider import GmailProvider, ProviderError

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1:8765"
ORIGIN = "http://" + HOST
CALLBACK = ORIGIN + "/gmail/callback"
COOKIE = "florence_mail"
TEMPLATES = {
    "School form": ["Name", "Caregiver", "Mobility", "Prefers"],
    "Intake form": ["Name", "Date of birth", "Caregiver", "Mobility"],
    "Support application": ["Name", "Caregiver", "Prefers", "Support requested"],
    "Letter to doctor": ["Name", "Caregiver", "Letter"],
}
ADDRESS = re.compile(
    r"[a-z0-9_+%'-]+(?:\.[a-z0-9_+%'-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    r"(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+", re.I | re.ASCII)
FILES = {p.name for p in ROOT.iterdir() if p.suffix in {".js", ".css"}} | {"index.html"}


def text(value, limit, single=False):
    if (not isinstance(value, str) or not value.strip() or value != value.strip()
            or len(value) > limit or re.search(r"[\x00-\x08\x0b-\x1f\x7f\ud800-\udfff]", value)
            or (single and ("\n" in value or "\t" in value))):
        raise ValueError
    return value


def make_message(data, sender):
    """Build the single permitted MIME payload before issuing an approval ID."""
    if set(data) - {"view", "address", "subject", "body", "document"}:
        raise ValueError
    recipient = text(data.get("address"), 254, True)
    if not ADDRESS.fullmatch(recipient) or len(recipient.split("@")[0]) > 64:
        raise ValueError
    message = EmailMessage(policy=SMTP)
    message["From"] = sender
    message["To"] = recipient
    subject = text(data.get("subject"), 300, True)
    message["Subject"] = subject
    if str(message["Subject"]) != subject:
        raise ValueError
    body = text(data.get("body"), 20000).replace("\n", "\r\n").encode()
    message.set_content(body, maintype="text", subtype="plain", cte="base64", params={"charset": "utf-8"})
    form = data.get("document")
    if form is not None:
        if (not isinstance(form, dict) or not isinstance(form.get("fields"), list)
                or not isinstance(form.get("title"), str)):
            raise ValueError
        pairs = form["fields"]
        if any(not isinstance(p, list) or len(p) != 2 for p in pairs):
            raise ValueError
        if [p[0] for p in pairs] != TEMPLATES.get(form.get("title")):
            raise ValueError
        values = {k: text(v, 1500) for k, v in pairs}
        # This isolated preview has one fictional profile. It has no route to the care database.
        if values.get("Name") != "Kit Rowan" or values.get("Caregiver") != "Sam Rowan":
            raise ValueError
        message.add_attachment(checked_attachment(form), maintype="application",
            subtype="vnd.openxmlformats-officedocument.wordprocessingml.document",
            filename="florence-document.docx")
    return message.as_bytes()


@dataclass(repr=False)
class Session:
    view: str
    state: str
    verifier: str
    expires: float
    account: object = None
    status: str = "pending"
    operation: str = ""
    payload: bytes = b""
    date: str = ""


class Mailbox:
    """One authorized sender and at most one pending review per session. No refresh grants."""
    def __init__(self, provider):
        self.provider = provider
        self.sessions = {}
        self.lock = Lock()

    def clean(self):
        self.sessions = {k: v for k, v in self.sessions.items() if v.expires > time.time()}

    def callback(self, cookie, state, code):
        with self.lock:
            self.clean()
            s = self.sessions.get(cookie)
            if not s or not s.state or not state or not state.isascii() or not secrets.compare_digest(s.state, state):
                return
            s.state, verifier, s.verifier = "", s.verifier, ""
        try:
            account = self.provider.exchange(code, verifier) if code else None
        except ProviderError:
            account = None
        with self.lock:
            if self.sessions.get(cookie) is s:
                s.status = "connected" if account else "consent"
                s.account = account
                if account:
                    s.expires = min(account.expires_at - 15, time.time() + 1800)

    def dispatch(self, action, cookie, data):
        if not self.provider:
            return {"status": "unconfigured"}
        view = text(data.get("view"), 90, True)
        with self.lock:
            self.clean()
            s = self.sessions.get(cookie)
            if action == "connect":
                if s and s.status == "sending":
                    return {"status": "sending"}
                self.sessions.pop(cookie, None)
                cookie = secrets.token_urlsafe(36)
                s = Session(view, secrets.token_urlsafe(36), secrets.token_urlsafe(48), time.time()+300)
                self.sessions[cookie] = s
                response = JSONResponse({"url": self.provider.authorize(s.state, s.verifier)})
                response.set_cookie(COOKIE, cookie, max_age=2100, path="/gmail",
                                    httponly=True, samesite="lax")
                return response
            if not s or s.view != view:
                return {"status": "disconnected"}
            if action == "disconnect":
                del self.sessions[cookie]
                return {"status": "disconnected"}
            if action == "status":
                if not s.account:
                    return {"status": s.status}
                return {"status": "connected", "from": s.account.address}
            if action == "prepare":
                if not s.account:
                    return {"status": "consent"}
                if s.status in {"sending", "unknown"}:
                    return {"status": s.status}
                s.operation, s.payload = "", b""
                s.payload = make_message(data, s.account.address)
                s.operation, s.status, s.date = secrets.token_urlsafe(32), "ready", ""
                return {"status": "ready", "from": s.account.address, "id": s.operation}
            if not s.operation or s.operation != data.get("id"):
                return {"status": "expired"}
            if action == "cancel" and s.status == "ready":
                s.operation, s.payload, s.status = "", b"", "connected"
            if action != "send" or s.status != "ready":
                return {"status": s.status, "date": s.date}
            if not s.account or set(data) != {"view", "id"}:
                raise ValueError
            # Consume the capability before I/O. Repeated Send and Check only see status.
            s.status, payload, s.payload = "sending", s.payload, b""
        try:
            result = "sent" if self.provider.send(s.account.access_token, payload) else "unknown"
        except ProviderError as error:
            result = error.reason
        except Exception:
            result = "unknown"
        with self.lock:
            if self.sessions.get(cookie) is not s:
                return {"status": "disconnected"}
            s.status = result
            if result == "sent":
                s.date = datetime.now(timezone.utc).isoformat()
            elif result == "consent":
                s.account = None
            return {"status": result, "date": s.date}


def create_app(provider=None):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mailbox = Mailbox(provider)

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        if request.headers.get("host") != HOST or request.client.host != "127.0.0.1":
            return JSONResponse({}, 403)
        if request.method == "POST" and (
            request.headers.get("origin") != ORIGIN or request.headers.get("x-florence") != "1"
            or request.headers.get("content-type") != "application/json"
        ):
            return JSONResponse({}, 403)
        try:
            response = await call_next(request)
        except Exception:
            response = JSONResponse({"status": "unknown"}, 503)
        response.headers.update({
            "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; "
                                       "form-action 'none'; object-src 'none'",
        })
        return response

    @app.get("/gmail/callback")
    def callback(request: Request):
        params = request.query_params
        mailbox.callback(request.cookies.get(COOKIE), params.get("state"), params.get("code"))
        return RedirectResponse("/gmail/return", 303)

    @app.get("/gmail/return")
    def complete():
        return HTMLResponse('<!doctype html><html lang="en"><title>Florence</title>'
                            '<p>Return to Florence to check the connection.</p>'
                            '<script src="/gmail.js"></script></html>')

    @app.post("/gmail/{action}")
    async def api(action: str, request: Request):
        if action not in {"connect","disconnect","prepare","status","send","check","cancel"}:
            return JSONResponse({}, 404)
        try:
            content = bytearray()
            async for chunk in request.stream():
                content.extend(chunk)
                if len(content) > 768 * 1024:
                    raise ValueError
            data = json.loads(content)
            if not isinstance(data, dict):
                raise ValueError
            return await run_in_threadpool(mailbox.dispatch, action, request.cookies.get(COOKIE), data)
        except (ValueError, TypeError, RecursionError):
            return JSONResponse({"status":"invalid"}, 422)

    @app.get("/{path:path}")
    def assets(path: str):
        path = path or "index.html"
        if path in FILES or re.fullmatch(r"(?:fonts/[\w-]+\.woff2|art/[\w-]+\.svg)", path):
            return FileResponse(ROOT / path)
        return JSONResponse({}, 404)

    return app


if __name__ == "__main__":
    import argparse
    import getpass
    import uvicorn
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--configure", action="store_true", help="Prompt for Google OAuth credentials")
    if parser.parse_args().configure:
        client = input("OAuth client ID: ").strip()
        secret = getpass.getpass("OAuth client secret: ").strip()
    else:
        client = os.getenv("FLORENCE_GOOGLE_CLIENT_ID")
        secret = os.getenv("FLORENCE_GOOGLE_CLIENT_SECRET")
    service = GmailProvider(client, secret, CALLBACK) if client and secret else None
    # OAuth redirects contain single-use codes. Never log request targets.
    uvicorn.run(create_app(service), host="127.0.0.1", port=8765, access_log=False, proxy_headers=False)
