"""Explicit, additive install into a new private schema. Never overwrite an existing role."""

import json
import secrets
import sys

import psycopg
from dotenv import set_key
from psycopg import sql

from .db import (
    BASE,
    FIXTURE,
    ROLE,
    ROOT,
    SCHEMA,
    Transaction,
    postgres_options,
    seed,
    settings,
)


def install():
    config = settings()
    with psycopg.connect(**postgres_options(config, setup=True)) as con:
        con.execute("select pg_advisory_xact_lock(hashtext('florence.install'))")
        existing = con.execute(
            "select to_regnamespace(%s),to_regrole(%s)", (SCHEMA, ROLE)
        ).fetchone()
        if any(existing):
            if all(existing) and config.get("FLORENCE_DB_PASSWORD"):
                print("Existing installation left unchanged.")
                return
            raise RuntimeError("Unexpected schema, role or missing local credentials")
        password = config.get("FLORENCE_DB_PASSWORD") or secrets.token_urlsafe(36)
        verifier = con.pgconn.encrypt_password(
            password.encode(), ROLE.encode(), b"scram-sha-256"
        ).decode()
        con.execute(
            sql.SQL(
                "create role florence_runtime login noinherit nobypassrls password {}"
            ).format(sql.Literal(verifier))
        )
        con.execute("create schema florence_v1")
        con.execute("set local search_path to florence_v1,pg_catalog")
        con.execute((BASE / "tables.sql").read_text())
        seed(
            Transaction(con, True), json.loads(FIXTURE.read_text(encoding="utf-8-sig"))
        )
        con.execute((BASE / "access.sql").read_text())
        if not config.get("FLORENCE_DB_PASSWORD"):
            set_key(
                str(ROOT / ".env"),
                "FLORENCE_DB_PASSWORD",
                password,
                quote_mode="always",
            )
    print(
        "Installed private schema with fictional data and a restricted runtime login."
    )


if __name__ == "__main__":
    if sys.argv[1:] != ["--install-synthetic"]:
        raise SystemExit(
            "Run python -m florence.setup --install-synthetic to provision the configured Supabase project."
        )
    try:
        install()
    except psycopg.Error as error:
        print("Database setup failed:", type(error).__name__, error.sqlstate)
        raise SystemExit(1) from None
