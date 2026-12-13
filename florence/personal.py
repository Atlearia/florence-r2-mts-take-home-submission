"""Local accounts and their profiles on a private, loopback-only installation."""

import hashlib
import re
import secrets
from pathlib import Path

from .records import Problem, denied, identifier, now, profiles, scope_hash

OWNER = "Caregiver"


def needs_setup(store):
    with store.transaction("setup") as tx:
        return tx.one("select id from owner") is None and tx.one(
            "select 1 from local_accounts limit 1"
        ) is None


def _verifier(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64 * 1024**2
    )


def _home(actor):
    return "home" if actor == OWNER else f"home-{actor}"


def _new_profile(tx, name, actor=OWNER):
    name = name.strip()
    if not name or not name.isprintable():
        raise Problem(422, "Enter a name.")
    # Keep the owner's existing IDs and number new accounts independently.
    home = _home(actor)
    number = tx.one(
        "select count(*) as total from children where child glob ?", (home + "/*",)
    )["total"] + 1
    child = f"{home}/{number:02d}"
    tx.query("insert into children(child,name) values(?,?)", (child, name))
    tx.batch(
        """insert into permissions(actor,child,kind,editable,purpose)
           values(?,?,?,1,'care')""",
        [(actor, child, kind) for kind in ("routine", "health")],
    )
    return child


def admin_verifier(password, owner_salt):
    # Bind this optional local credential to one installation and a distinct salt.
    return _verifier(password, b"florence-local-admin\0" + owner_salt)


def _admin_matches(store, password, owner_salt):
    path = Path(store.local).with_suffix(".admin.scrypt")
    try:
        with path.open("rb") as file:
            expected = file.read(65)
    except OSError:
        return False
    return len(expected) == 64 and secrets.compare_digest(
        expected, admin_verifier(password, owner_salt)
    )


def account_info(scope):
    if scope.actor == OWNER:
        row = {"username": "admin", "view": "self"}
    else:
        row = scope.tx.one(
            "select username,view from local_accounts where actor=?", (scope.actor,)
        )
        if not row:
            denied()
    # Only self accounts created their first record for the account holder.
    if row["view"] == "self":
        home = _home(scope.actor) + "/01"
        if home not in scope.choices:
            denied()
        row["selfId"] = home
    return row


def unlock(store, password, first_child, *, allow_admin=False, username=None, view=None):
    if allow_admin and not username:
        denied()
    if username is not None:
        username = username.strip()
        if not allow_admin:
            denied()
        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,32}", username):
            raise Problem(422, "Check the username.")
        if username.lower() == "admin" and first_child is not None:
            raise Problem(409, "Choose another username.")
    named = username is not None and username.lower() != "admin"
    if (view is not None) != (named and first_child is not None):
        raise Problem(422, "Check the account details.")
    # BEGIN IMMEDIATE serializes first use and failed attempts across workers.
    with store.transaction("unlock") as tx:
        row = (
            tx.one("select * from local_accounts where username=?", (username,))
            if named else tx.one("select * from owner")
        )
        if first_child is not None:
            if row:
                raise Problem(409, "Workspace already initialized.")
            if len(password.strip()) < 12:
                raise Problem(422, "Use a longer passphrase.")
            salt = secrets.token_bytes(16)
            verifier = _verifier(password, salt)
            if named:
                actor = identifier()
                tx.query(
                    """insert into local_accounts(username,actor,view,salt,verifier)
                       values(?,?,?,?,?)""",
                    (username, actor, view, salt, verifier),
                )
            else:
                actor = OWNER
                tx.query(
                    "insert into owner(id,salt,verifier) values(1,?,?)", (salt, verifier)
                )
            _new_profile(tx, first_child, actor)
            return actor
        if not row:
            raise Problem(401, "Unable to unlock.")
        if row["retry_after"] > now():
            raise Problem(429, "Wait a moment before trying again.")
        if secrets.compare_digest(row["verifier"], _verifier(password, row["salt"])):
            return row["actor"] if named else OWNER
        if not named and allow_admin and _admin_matches(store, password, row["salt"]):
            return OWNER
        if named:
            tx.query(
                "update local_accounts set retry_after=? where actor=?",
                (now() + 2, row["actor"]),
            )
        else:
            tx.query("update owner set retry_after=?", (now() + 2,))
    raise Problem(401, "Unable to unlock.")


def add_profile(scope, name):
    scope.check(edit=True)
    account_info(scope)
    child = _new_profile(scope.tx, name, scope.actor)
    scope.choices = profiles(scope.tx, scope.actor)
    scope.tx.query(
        "update sessions set scope_hash=? where sid=?",
        (scope_hash(scope.choices), scope.session["sid"]),
    )
    scope.select(child)
    scope.audit("create-profile")
