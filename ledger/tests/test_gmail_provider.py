"""Fictional provider tests. Every HTTP request terminates in a MockTransport."""
import base64
import json
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import httpx

from ledger.gmail_provider import GmailProvider, ProviderError


SCOPE = "https://www.googleapis.com/auth/gmail.send"
VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"  # RFC 7636 Appendix B
CALLBACK = "http://127.0.0.1:8765/oauth/callback"
TOKEN = dict(token_type="Bearer", access_token="synthetic-token", expires_in=3600,
             scope="openid https://www.googleapis.com/auth/userinfo.email " + SCOPE)
INFO = dict(email="demo@orchard.example", email_verified=True)
MESSAGE = b"From: demo@orchard.example\r\nTo: care@elm.example\r\n\r\nFictional note."


class GmailTests(unittest.TestCase):
    def setUp(self):
        self.requests, self.responses = [], []

        def exchange(request):
            self.requests.append(request)
            result = self.responses.pop(0)
            if isinstance(result, Exception):
                raise result
            return result

        self.google = GmailProvider("demo-client", "demo-secret", CALLBACK,
                                    transport=httpx.MockTransport(exchange))

    def denied(self, reason, operation, *args):
        with self.assertRaises(ProviderError) as caught:
            operation(*args)
        self.assertEqual(caught.exception.reason, reason)
        self.assertEqual(str(caught.exception), reason)
        self.assertIsNone(caught.exception.__context__)

    def test_account_choice_is_send_only_with_s256_and_no_credentials_in_url(self):
        url = self.google.authorize("session-state", VERIFIER)
        self.assertNotIn("demo-secret", url)
        self.assertNotIn(VERIFIER, url)
        parts = urlsplit(url)
        self.assertEqual(parts.scheme + "://" + parts.netloc + parts.path,
                         "https://accounts.google.com/o/oauth2/v2/auth")
        params = dict(parse_qs(parts.query))
        self.assertEqual(params["scope"][0].split(), ["openid", "email", SCOPE])
        self.assertEqual(params["access_type"], ["online"])
        self.assertEqual(params["redirect_uri"], [CALLBACK])
        self.assertIn("select_account", params["prompt"][0])
        self.assertEqual(params["state"], ["session-state"])
        self.assertEqual(params["code_challenge_method"], ["S256"])
        self.assertEqual(params["code_challenge"], ["E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"])
        self.denied("consent", self.google.authorize, "state", "short")
        self.denied("consent", self.google.authorize, "", VERIFIER)
        self.assertFalse(self.requests)

    def test_verified_from_and_single_send_of_exact_reviewed_bytes(self):
        self.responses.extend([httpx.Response(200, json=payload)
                               for payload in (TOKEN, INFO, {"id": "5ac3d2"})])
        with patch("ledger.gmail_provider.time.time", return_value=12345):
            account = self.google.exchange("demo-code", VERIFIER)
        self.assertEqual(account.address, INFO["email"])
        self.assertEqual(account.expires_at, 15945)
        self.assertNotIn(TOKEN["access_token"], repr(account))
        self.assertEqual(self.google.send(account.access_token, MESSAGE), "5ac3d2")
        token, userinfo, send = self.requests
        self.assertEqual(str(token.url), "https://oauth2.googleapis.com/token")
        self.assertEqual(token.method, "POST")
        self.assertEqual(parse_qs(token.content.decode()), {
            "code": ["demo-code"], "code_verifier": [VERIFIER], "client_id": ["demo-client"],
            "client_secret": ["demo-secret"], "redirect_uri": [CALLBACK],
            "grant_type": ["authorization_code"],
        })
        self.assertEqual(str(userinfo.url), "https://openidconnect.googleapis.com/v1/userinfo")
        self.assertEqual(userinfo.method, "GET")
        self.assertEqual(str(send.url), "https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
        self.assertEqual(send.method, "POST")
        for request in (userinfo, send):
            self.assertEqual(request.headers["Authorization"], "Bearer synthetic-token")
        self.assertEqual(json.loads(send.content), {"raw": base64.urlsafe_b64encode(MESSAGE).decode()})

    def test_rejects_extra_missing_or_invalid_grants_before_identity_lookup(self):
        for bad in [{"scope": "openid email"}, {"scope": SCOPE}, {"scope": None},
                    {"scope": TOKEN["scope"] + " https://www.googleapis.com/auth/gmail.readonly"},
                    {"token_type": "Basic"}, {"expires_in": 0}, {"access_token": "\r\nInvalid"}]:
            self.responses.append(httpx.Response(200, json={**TOKEN, **bad}))
            self.denied("consent", self.google.exchange, "demo-code", VERIFIER)
        self.assertTrue(all(r.url.host == "oauth2.googleapis.com" for r in self.requests))

    def test_unverified_or_invalid_sender_cannot_be_used(self):
        for bad in [{"email_verified": "false"}, {"email_verified": False}, {"email": ""},
                    {"email": "demo@elm.example\r\nBcc: hidden@orchard.example"}, {"email": "broken@"}]:
            self.responses.extend([httpx.Response(200, json={**TOKEN, "scope": "openid email " + SCOPE}),
                                   httpx.Response(200, json={**INFO, **bad})])
            self.denied("consent", self.google.exchange, "demo-code", VERIFIER)
        self.assertTrue(all(r.url.host != "gmail.googleapis.com" for r in self.requests))

    def test_no_retry_or_redirect_after_rejection_or_uncertain_send(self):
        for response, reason in [
            (httpx.Response(401), "consent"), (httpx.Response(403), "consent"),
            (httpx.Response(400), "failed"), (httpx.Response(429), "failed"),
            (httpx.Response(307, headers={"Location": "https://other.example"}), "unknown"),
            (httpx.Response(500), "unknown"), (httpx.Response(408), "unknown"),
            (httpx.Response(200, json={}), "unknown"), (httpx.Response(200, text="invalid"), "unknown"),
            (httpx.ReadTimeout("synthetic-token"), "unknown"),
        ]:
            self.requests.clear()
            self.responses.append(response)
            self.denied(reason, self.google.send, "synthetic-token", MESSAGE)
            self.assertEqual(len(self.requests), 1)
        self.denied("consent", self.google.send, "", MESSAGE)
        self.assertEqual(len(self.requests), 1)


if __name__ == "__main__":
    unittest.main()
