"""Isolated fictional walkthrough. No .env, hosted services or existing accounts."""

import secrets
import sys
from getpass import getpass

from . import personal
from .db import ROOT, Store
from .server import create_app

DATABASE = ROOT / ".local/florence/practice.sqlite"


def setup(phrase):
    if not phrase.strip() or len(phrase) > 1024:
        raise ValueError("Enter a practice passphrase.")
    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    DATABASE.touch(exist_ok=False)
    store = Store(local=DATABASE, personal=True)
    salt = secrets.token_bytes(16)
    with store.transaction("practice-setup") as tx:
        tx.query(
            "insert into owner(id,salt,verifier) values(1,?,?)",
            (salt, personal._verifier(phrase, salt)),
        )
        personal._new_profile(tx, "Sam")


def application():
    if not DATABASE.is_file():
        raise RuntimeError("Run python -m florence.practice setup first.")
    store = Store(local=DATABASE, personal=True)
    if personal.needs_setup(store):
        raise RuntimeError("Practice setup is incomplete.")
    return create_app(
        store=store,
        config={"FLORENCE_STORAGE": "sqlite", "FLORENCE_PRACTICE": "1"},
        demo=False,
    )


if __name__ == "__main__":
    if sys.argv[1:] == ["setup"]:
        setup(getpass("Practice passphrase: ") if sys.stdin.isatty() else input())
    else:
        raise SystemExit("Use the local Florence server and open /practice/.")
