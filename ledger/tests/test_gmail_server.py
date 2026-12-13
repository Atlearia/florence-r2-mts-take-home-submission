"""Exercise the loopback Ledger API in memory. No provider or network access."""
import asyncio
import base64
from email import policy
from email.parser import BytesParser
from threading import Event
import time
import unittest
from unittest.mock import Mock

import httpx

from ledger.gmail_provider import GmailAccount, GmailProvider, ProviderError
from ledger.gmail_server import COOKIE, ORIGIN, create_app
from ledger.tests.test_gmail_attachment import browser_form


VIEW = "fictional-view"
ACCOUNT = GmailAccount("sam@orchard.example", "synthetic-access", int(time.time()) + 3600)
MESSAGE = {"address": "intake@elm.example", "subject": "Request – café",
           "body": "Hello,\n\nPlease send a form.\nThanks, Sam"}


def client(app, host="127.0.0.1"):
    transport = httpx.ASGITransport(app=app, client=(host, 41230))
    return httpx.AsyncClient(transport=transport, base_url=ORIGIN,
                             headers={"Origin": ORIGIN, "X-Florence": "1"})


class ServerTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.google = Mock(spec=GmailProvider)
        self.google.authorize.return_value = "https://auth.example/consent"
        self.google.exchange.return_value = ACCOUNT
        self.google.send.return_value = "mock-message"
        self.app = create_app(self.google)
        self.http = client(self.app)
        self.addAsyncCleanup(self.http.aclose)

    async def post(self, action, expected=200, **fields):
        response = await self.http.post("/gmail/" + action, json={"view": VIEW, **fields})
        self.assertEqual(response.status_code, expected)
        self.assertIn("no-store", response.headers["cache-control"])
        self.assertNotIn(ACCOUNT.access_token, response.text)
        return response.json()

    async def begin(self):
        result = await self.post("connect")
        self.assertEqual(result, {"url": "https://auth.example/consent"})
        self.assertTrue(self.http.cookies.get(COOKIE))
        state, verifier = self.google.authorize.call_args.args
        self.assertNotEqual(state, verifier)
        self.assertGreaterEqual(len(verifier), 43)
        return state

    async def callback(self, state, code="fictional-code"):
        response = await self.http.get("/gmail/callback", params={"state": state, "code": code})
        self.assertEqual(response.status_code, 303)
        self.assertEqual(response.headers["location"], "/gmail/return")
        self.assertEqual(response.headers["referrer-policy"], "no-referrer")

    async def connect(self):
        await self.callback(await self.begin())
        self.assertEqual(await self.post("status"), {"status": "connected", "from": ACCOUNT.address})

    async def prepare(self, **changes):
        result = await self.post("prepare", **{**MESSAGE, **changes})
        self.assertEqual(result["status"], "ready")
        self.assertEqual(result["from"], ACCOUNT.address)
        return result["id"]

    async def test_origin_host_client_and_asset_boundaries(self):
        for headers in ({"Origin": "https://elsewhere.example"}, {"Host": "localhost:8765"},
                        {"X-Florence": ""}, {"Content-Type": "text/plain"}):
            r = await self.http.post("/gmail/connect", headers=headers, json={"view": VIEW})
            self.assertEqual(r.status_code, 403)
        async with client(self.app, "192.0.2.4") as remote:
            self.assertEqual((await remote.get("/")).status_code, 403)
        for path in ("/.env", "/gmail_server.py", "/tests/check.cjs", "/package.json"):
            self.assertEqual((await self.http.get(path)).status_code, 404)
        self.assertEqual((await self.http.get("/")).status_code, 200)
        self.assertEqual((await self.http.post("/gmail/inbox", json={})).status_code, 404)
        self.google.authorize.assert_not_called()
        async with client(create_app()) as unavailable:
            response = await unavailable.post("/gmail/connect", json={"view": VIEW})
            self.assertEqual(response.json(), {"status": "unconfigured"})

    async def test_consent_requires_matching_one_time_state_cookie_and_view(self):
        state = await self.begin()
        self.assertEqual((await self.post("prepare", **MESSAGE))["status"], "consent")
        async with client(self.app) as other:
            await other.get("/gmail/callback", params={"state": state, "code": "unrelated"})
        await self.callback("wrong-state")
        self.google.exchange.assert_not_called()
        await self.callback(state)
        await self.callback(state, "replay")
        self.google.exchange.assert_called_once_with("fictional-code",
                                                     self.google.authorize.call_args.args[1])
        for action in ("status", "prepare", "disconnect"):
            self.assertEqual(await self.post(action, view="other"), {"status": "disconnected"})
        op = await self.prepare()
        self.assertEqual(await self.post("send", id=op, view="other"), {"status": "disconnected"})
        async with client(self.app) as other:
            result = await other.post("/gmail/send", json={"view": VIEW, "id": op})
            self.assertEqual(result.json(), {"status": "disconnected"})
        await self.post("disconnect")
        self.assertEqual(await self.post("send", id=op), {"status": "disconnected"})
        self.google.send.assert_not_called()

    async def test_declined_or_expired_consent(self):
        state = await self.begin()
        await self.callback(state, "")
        await self.callback(state, "replay")
        self.google.exchange.assert_not_called()
        self.assertEqual((await self.post("status"))["status"], "consent")
        self.google.exchange.side_effect = ProviderError("consent")
        await self.callback(await self.begin())
        self.assertEqual((await self.post("prepare", **MESSAGE))["status"], "consent")
        self.google.exchange.side_effect = None
        self.google.exchange.return_value = GmailAccount(ACCOUNT.address, "expired", 1)
        await self.callback(await self.begin())
        self.assertEqual((await self.post("status"))["status"], "disconnected")
        self.google.send.assert_not_called()

    async def test_invalid_messages_discard_previous_approval(self):
        await self.connect()
        op = await self.prepare()
        for change in (
            {"address": "a@elm.example,b@orchard.example"}, {"address": "not-a-mailbox"},
            {"subject": "Question\nBcc: hidden@elm.example"}, {"subject": "   "},
            {"bcc": "hidden@elm.example"}, {"from": "other@elm.example"},
            {"body": ""}, {"body": "a" * 20_001}, {"document": {"title": "Other", "fields": []}},
            {"document": {"title": "Letter to doctor", "fields": [
                ["Name", "A different child"], ["Caregiver", "Sam Rowan"], ["Letter", "A letter"]
            ], "base64": "AAAA"}},
        ):
            result = await self.post("prepare", 422, **{**MESSAGE, **change})
            self.assertEqual(result["status"], "invalid")
        self.assertEqual((await self.post("send", id=op))["status"], "expired")
        self.google.send.assert_not_called()

    async def test_edited_cancelled_or_tampered_send_and_exact_mime(self):
        await self.connect()
        old = await self.prepare(subject="First version")
        cancelled = await self.prepare(subject="Second version")
        self.assertEqual((await self.post("send", id=old))["status"], "expired")
        await self.post("cancel", id=cancelled)
        self.assertEqual((await self.post("send", id=cancelled))["status"], "expired")
        op = await self.prepare()
        await self.post("send", 422, id=op, address="wrong@orchard.example")
        self.google.send.assert_not_called()
        receipt = await self.post("send", id=op)
        self.assertEqual(receipt["status"], "sent")
        self.assertTrue(receipt["date"])
        self.assertEqual(await self.post("check", id=op), receipt)
        self.assertEqual(await self.post("send", id=op), receipt)
        self.google.send.assert_called_once()
        token, raw = self.google.send.call_args.args
        self.assertEqual(token, ACCOUNT.access_token)
        message = BytesParser(policy=policy.default).parsebytes(raw)
        self.assertEqual(message["From"], ACCOUNT.address)
        self.assertEqual(message["To"], MESSAGE["address"])
        self.assertIsNone(message["Bcc"])
        self.assertIsNone(message["Cc"])
        self.assertEqual(message["Subject"], MESSAGE["subject"])
        self.assertEqual(message.get_content().replace("\r\n", "\n"), MESSAGE["body"])

    async def test_reviewed_word_attachment_must_match_template_person_and_answers(self):
        fields = [["Name", "Kit Rowan"], ["Caregiver", "Sam Rowan"], ["Letter", "Fictional café"]]
        form = await asyncio.to_thread(browser_form, "Letter to doctor", fields)
        other = await asyncio.to_thread(browser_form, "Letter to doctor",
                                        [["Name", "Other child"], *fields[1:]])
        await self.connect()
        for invalid in (other, {**form, "fields": [*fields[:2], ["Letter", "Changed"]]}):
            result = await self.post("prepare", 422, document=invalid, **MESSAGE)
            self.assertEqual(result["status"], "invalid")
        op = await self.prepare(document=form)
        self.google.send.assert_not_called()
        self.assertEqual((await self.post("send", id=op))["status"], "sent")
        self.google.send.assert_called_once()
        message = BytesParser(policy=policy.default).parsebytes(self.google.send.call_args.args[1])
        self.assertEqual(message.get_body().get_content().replace("\r\n", "\n"), MESSAGE["body"])
        attachment, = message.iter_attachments()
        self.assertEqual(attachment.get_filename(), "florence-document.docx")
        self.assertEqual(attachment.get_payload(decode=True), base64.b64decode(form["base64"]))

    async def test_explicit_failures_and_uncertain_sends_are_never_replayed(self):
        for error, status in ((ProviderError("failed"), "failed"), (ProviderError("consent"), "consent"),
                              (ProviderError("unknown"), "unknown"), (TimeoutError(), "unknown")):
            await self.connect()
            self.google.send.reset_mock()
            self.google.send.side_effect = error
            op = await self.prepare()
            for action in ("send", "check", "send"):
                result = await self.post(action, id=op)
                self.assertEqual(result["status"], status)
                self.assertFalse(result.get("date"))
            if status in ("consent", "unknown"):
                self.assertEqual((await self.post("prepare", **MESSAGE))["status"], status)
            self.google.send.assert_called_once()

    async def test_disconnect_while_account_exchange_is_pending(self):
        entered, release = Event(), Event()

        def wait_for_exchange(code, verifier):
            entered.set()
            release.wait(5)
            return ACCOUNT

        self.google.exchange.side_effect = wait_for_exchange
        pending = asyncio.create_task(self.callback(await self.begin()))
        try:
            self.assertTrue(await asyncio.to_thread(entered.wait, 2))
            await self.post("disconnect")
        finally:
            release.set()
            await pending
        self.assertEqual(await self.post("status"), {"status": "disconnected"})

    async def test_concurrent_send_and_late_result_after_disconnect(self):
        entered, release = Event(), Event()

        def wait_for_send(token, payload):
            entered.set()
            release.wait(5)
            return "mock-id"

        self.google.send.side_effect = wait_for_send
        await self.connect()
        op = await self.prepare()
        pending = asyncio.create_task(self.post("send", id=op))
        try:
            self.assertTrue(await asyncio.to_thread(entered.wait, 2))
            for action in ("send", "check", "cancel", "connect", "prepare"):
                self.assertEqual((await self.post(action, id=op))["status"], "sending")
            await self.post("disconnect")
        finally:
            release.set()
            result = await pending
        self.assertEqual(result, {"status": "disconnected"})
        self.assertEqual(await self.post("check", id=op), {"status": "disconnected"})
        self.google.send.assert_called_once()
