"""Start an isolated loopback mock, exercise the UI in Chrome and close the server."""
from email import policy
from email.parser import BytesParser
from pathlib import Path
import socket
import subprocess
import threading
import time

import uvicorn

from ledger.gmail_provider import GmailAccount, ProviderError
from ledger.gmail_server import CALLBACK, create_app


class MockProvider:
    calls = 0

    def authorize(self, state, verifier):
        return CALLBACK + "?state=" + state + "&code=local-mock"

    def exchange(self, code, verifier):
        assert code == "local-mock"
        return GmailAccount("sender@example.org", "fictional", int(time.time()) + 600)

    def send(self, token, payload):
        self.calls += 1
        msg = BytesParser(policy=policy.default).parsebytes(payload)
        assert token == "fictional" and msg["From"] == "sender@example.org"
        assert msg["To"] == "reviewer@example.org"
        if self.calls == 1:
            assert msg["Subject"] == "School form"
            assert next(msg.iter_attachments()).get_filename() == "florence-document.docx"
            return "mock-1"
        if self.calls == 2:
            assert msg["Subject"] == "Minutes"
            assert msg.get_content().replace("\r\n", "\n") == "Hello,\n\nPlease confirm."
            return "mock-2"
        assert self.calls == 3 and msg["Subject"] == "Uncertain"
        raise ProviderError("unknown")


if __name__ == "__main__":
    provider = MockProvider()
    with socket.socket() as sock:
        # Acquire our own socket before opening the browser. Never test against an existing service.
        sock.bind(("127.0.0.1", 8765))
        server = uvicorn.Server(uvicorn.Config(create_app(provider), access_log=False,
                                               log_level="warning", proxy_headers=False))
        worker = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        worker.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            assert server.started
            subprocess.run(["node", "gmail.cjs"], cwd=Path(__file__).parent, check=True, timeout=90)
            assert provider.calls == 3
        finally:
            server.should_exit = True
            worker.join(5)
