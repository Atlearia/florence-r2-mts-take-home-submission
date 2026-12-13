"""Run a browser script against a disposable store with no provider keys."""

import os
import secrets
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from florence import personal
from florence.db import Store
from florence.server import create_app


def seed_admin(store):
    """Set up a single fictional profile in the disposable connected workspace."""
    personal.unlock(store, secrets.token_urlsafe(), "Morgan")
    with store.transaction("test") as tx:
        salt = tx.one("select salt from owner")["salt"]
    password = secrets.token_urlsafe(4)
    store.local.with_suffix(".admin.scrypt").write_bytes(
        personal.admin_verifier(password, salt)
    )
    return password.encode()


def run(script, *args):
    if script not in (
        "interface",
        "resident",
        "mobile",
        "switch",
        "connected",
        "acoustic",
        "forms",
        "assistant",
    ):
        raise ValueError("Choose a mobile browser suite.")
    fixtures = script not in ("connected", "acoustic", "forms", "assistant")
    with TemporaryDirectory() as directory, socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        store = Store(local=Path(directory) / "check.sqlite", personal=not fixtures)
        admin = seed_admin(store) if not fixtures else None
        if (
            script in ("forms", "acoustic")
            and os.getenv("FLORENCE_TEST_HOSPITAL_FORMS") == "1"
        ):
            from florence import forms

            forms.install_hospitals(store)
        app = create_app(
            store=store, config={"FLORENCE_STORAGE": "sqlite"}, demo=fixtures
        )
        server = uvicorn.Server(
            uvicorn.Config(
                app, access_log=False, proxy_headers=False, log_level="warning"
            )
        )
        thread = threading.Thread(
            target=server.run, kwargs={"sockets": [sock]}, daemon=True
        )
        thread.start()
        try:
            while not server.started:
                if not thread.is_alive():
                    raise RuntimeError("Test server failed")
                time.sleep(0.05)
            url = f"http://127.0.0.1:{sock.getsockname()[1]}/"
            subprocess.run(
                ["node", f"tests/{script}.cjs", url, directory, *args],
                input=admin,
                check=True,
            )
        finally:
            server.should_exit = True
            thread.join(timeout=4)
            store.close()


if __name__ == "__main__":
    run(sys.argv[1])
