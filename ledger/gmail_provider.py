"""Server-side Google consent and one-shot Gmail delivery. No mailbox reads."""
import base64
from dataclasses import dataclass
from email.errors import HeaderParseError
from email.headerregistry import Address
from hashlib import sha256
import re
import time
from urllib.parse import urlencode

import httpx


_SEND = "https://www.googleapis.com/auth/gmail.send"
_EMAIL = "https://www.googleapis.com/auth/userinfo.email"
_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
_TOKEN = "https://oauth2.googleapis.com/token"
_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo"
_MESSAGES = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"


class ProviderError(Exception):
    """Safe for the server to map to a status without forwarding provider responses."""

    def __init__(self, reason):
        self.reason = reason
        super().__init__(reason)


@dataclass(frozen=True, repr=False)
class GmailAccount:
    address: str
    access_token: str
    expires_at: int


def _bearer(token):
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", token):
        raise ProviderError("consent")
    return {"Authorization": "Bearer " + token}


def _verified_address(info):
    address = info.get("email")
    if (info.get("email_verified") is not True or not isinstance(address, str)
            or not address.isascii() or not address.isprintable() or len(address) > 254):
        raise ProviderError("consent")
    try:
        parsed = Address(addr_spec=address)
        if parsed.username and parsed.domain and parsed.addr_spec == address:
            return address
    except (ValueError, HeaderParseError, IndexError):
        pass
    raise ProviderError("consent")


class GmailProvider:
    def __init__(self, client_id, client_secret, redirect_uri, transport=None):
        if not client_id or not client_secret or not redirect_uri:
            raise ProviderError("consent")
        self._client_id = client_id
        self._client_secret = client_secret
        self._redirect = redirect_uri
        self._transport = transport

    def authorize(self, state, verifier):
        if not state or not re.fullmatch(r"[-a-zA-Z0-9._~]{43,128}", verifier):
            raise ProviderError("consent")
        challenge = base64.urlsafe_b64encode(sha256(verifier.encode("ascii")).digest())
        return _AUTHORIZE + "?" + urlencode({
            "client_id": self._client_id,
            "redirect_uri": self._redirect,
            "response_type": "code",
            "scope": "openid email " + _SEND,
            "access_type": "online",
            "include_granted_scopes": "false",
            "prompt": "select_account consent",
            "state": state,
            "code_challenge": challenge.decode("ascii").rstrip("="),
            "code_challenge_method": "S256",
        })

    def _request(self, method, url, **kwargs):
        # Never retry a POST, forward credentials to a redirect, or surface raw errors.
        sending = url == _MESSAGES
        try:
            with httpx.Client(transport=self._transport, timeout=12, trust_env=False,
                              follow_redirects=False) as client:
                response = client.request(method, url, **kwargs)
            status = response.status_code
            if status == 200:
                data = response.json()
                if isinstance(data, dict) and "error" not in data:
                    return data
            elif status in (401, 403) or (not sending and status == 400):
                raise ProviderError("consent")
            elif 400 <= status < 500 and status != 408:
                raise ProviderError("failed")
        except (httpx.HTTPError, ValueError, RecursionError):
            pass
        raise ProviderError("unknown" if sending else "failed")

    def exchange(self, code, verifier):
        if not code or not verifier:
            raise ProviderError("consent")
        started = int(time.time())
        result = self._request("POST", _TOKEN, data={
            "grant_type": "authorization_code",
            "client_id": self._client_id,
            "client_secret": self._client_secret,
            "redirect_uri": self._redirect,
            "code": code,
            "code_verifier": verifier,
        })
        scope = result.get("scope")
        # Google may canonicalize "email" in the token response. Fail closed on both
        # granular consent omissions and broader grants from previous connections.
        if not isinstance(scope, str) or {
            "email" if s == _EMAIL else s for s in scope.split()
        } != {"openid", "email", _SEND}:
            raise ProviderError("consent")
        token, lifetime = result.get("access_token"), result.get("expires_in")
        if result.get("token_type") != "Bearer" or type(lifetime) is not int or lifetime <= 0:
            raise ProviderError("consent")
        info = self._request("GET", _USERINFO, headers=_bearer(token))
        # Only the access token lives in memory. No ID token or refresh grant is kept.
        return GmailAccount(_verified_address(info), token, started + lifetime)

    def send(self, access_token, mime_bytes):
        if not isinstance(mime_bytes, bytes) or not mime_bytes:
            raise ProviderError("failed")
        result = self._request(
            "POST", _MESSAGES, headers=_bearer(access_token),
            json={"raw": base64.urlsafe_b64encode(mime_bytes).decode("ascii")},
        )
        message_id = result.get("id")
        if not isinstance(message_id, str) or not re.fullmatch(r"[-A-Za-z0-9_]+", message_id):
            raise ProviderError("unknown")
        return message_id
