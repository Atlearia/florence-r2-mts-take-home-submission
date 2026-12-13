"""Session-bound storage with identical SQL access predicates on SQLite and Postgres."""

import json
import os
import re
import sqlite3
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path

from dotenv import dotenv_values

BASE = Path(__file__).resolve().parent
ROOT = BASE.parent
FIXTURE = ROOT / ".agents/skills/florence-evidence/assets/records.json"
SCHEMA = "florence_v1"
ROLE = "florence_runtime"


def settings():
    # Vercel uses only its own secret store. Never load an uploaded development file.
    env = {} if os.getenv("VERCEL") else dotenv_values(ROOT / ".env", interpolate=False)
    return {**env, **os.environ}


def utc(value=None):
    if value is None:
        t = datetime.now(UTC)
    else:
        t = datetime.fromisoformat(value)
        if not t.tzinfo:
            raise ValueError("An offset or Z is required")
    return t.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


def postgres_options(config, *, setup=False):
    project = re.fullmatch(
        r"https://([a-z0-9]{20})\.supabase\.co", config["NEXT_PUBLIC_SUPABASE_URL"]
    )
    host = config.get("FLORENCE_DB_HOST", "aws-1-ca-central-1.pooler.supabase.com")
    if not project or not re.fullmatch(
        r"aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com", host
    ):
        raise ValueError("Expected an official Supabase project and pooler.")
    return {
        "user": ("postgres" if setup else ROLE) + "." + project[1],
        "dbname": "postgres",
        "host": host,
        "password": config["SUPABASE_DB_PASSWORD" if setup else "FLORENCE_DB_PASSWORD"],
        "port": 5432,
        "sslmode": "verify-full",
        "sslrootcert": str(BASE / "supabase-ca.crt"),
        "prepare_threshold": None,
        "connect_timeout": 8,
    }


class Transaction:
    def __init__(self, conn, pg):
        self.conn = conn
        self.pg = pg

    def query(self, sql, args=()):
        if self.pg:
            sql = sql.replace("?", "%s")
        return self.conn.execute(sql, args)

    def one(self, sql, args=()):
        row = self.query(sql, args).fetchone()
        return dict(row) if row is not None else None

    def rows(self, sql, args=()):
        return [dict(r) for r in self.query(sql, args)]

    def identity(self, actor, child):
        if self.pg:
            self.query(
                """select set_config('florence.actor',?,true),
                          set_config('florence.child',?,true)""",
                (actor, child),
            )

    def batch(self, sql, values):
        with closing(self.conn.cursor()) as c:
            c.executemany(sql.replace("?", "%s") if self.pg else sql, values)


def seed(tx, records):
    if records.get("synthetic") is not True:
        raise ValueError("Synthetic fixtures only")
    tx.batch(
        "insert into children(child,name) values(?,?)", records["children"].items()
    )
    tx.batch(
        "insert into permissions(actor,child,kind,editable,purpose) values(?,?,?,?,'care')",
        [
            (a, c, k, int(a in ("lead", "harbor-staff")))
            for a, g in records["grants"].items()
            for c, kinds in g.items()
            for k in kinds
        ],
    )
    pins = {
        "n01": "pinned",
        "n04": "pinned",
        "n06": "review",
        "n07": "review",
        "n10": "handoff",
        "n11": "handoff",
        "n12": "pinned",
    }
    tx.batch(
        """insert into revisions(id,child,kind,author,occurred,recorded,body,pin,replaces,withdrawn)
                values (?,?,?,?,?,?,?,?,?,?)""",
        [
            (
                n["id"],
                n["child"],
                n["kind"],
                n["author"],
                utc(n["occurred"]),
                utc(n["recorded"]),
                n["text"],
                n.get("pin", pins.get(n["id"])),
                n.get("replaces"),
                int(n.get("withdrawn", False)),
            )
            for n in records["notes"]
            if not n.get("draft")
        ],
    )


class Store:
    def __init__(self, *, local=None, config=None, records=None, personal=False):
        self.pg = local is None
        self.personal = personal
        if personal and (self.pg or records is not None):
            raise ValueError("A personal workspace requires its own local store.")
        self.local = local
        if self.pg:
            from psycopg.rows import dict_row
            from psycopg_pool import ConnectionPool

            opts = postgres_options(config)
            self.pool = ConnectionPool(
                kwargs={**opts, "row_factory": dict_row},
                min_size=0,
                max_size=3,
                max_idle=40,
                timeout=12,
                open=True,
                check=ConnectionPool.check_connection,
            )
        else:
            Path(local).parent.mkdir(parents=True, exist_ok=True)
            with self.transaction("init") as tx:
                if not tx.one(
                    "select name from sqlite_master where type='table' and name='revisions'"
                ):
                    for statement in (BASE / "tables.sql").read_text().split(";"):
                        if statement.strip():
                            tx.query(statement)
                    if personal:
                        tx.query("""create table owner (
                            id integer primary key check (id=1),
                            salt blob not null, verifier blob not null,
                            retry_after integer not null default 0)""")
                    else:
                        seed(
                            tx,
                            records or json.loads(FIXTURE.read_text(encoding="utf-8-sig")),
                        )
                has_owner_table = tx.one(
                    "select name from sqlite_master where type='table' and name='owner'"
                )
                if bool(has_owner_table) != personal:
                    raise ValueError("Wrong workspace database.")
                if personal:
                    tx.query("""create table if not exists workspace_actions (
                        id text primary key, actor text not null, child text not null references children,
                        generation text not null, kind text not null, payload text not null,
                        replaces text unique references workspace_actions, status text not null,
                        recorded text not null)""")
                    tx.query("""create index if not exists workspace_subject
                        on workspace_actions(actor, child, kind, recorded)""")
                    # Keep the original owner and its optional local verifier intact.
                    tx.query("""create table if not exists local_accounts (
                        username text primary key collate nocase,
                        actor text not null unique,
                        view text not null check (view in ('self','care')),
                        salt blob not null, verifier blob not null,
                        retry_after integer not null default 0)""")
                for operation in ("delete", "update"):
                    tx.query(f"""create trigger if not exists grant_{operation}
                        after {operation} on permissions begin
                        delete from sessions where actor=old.actor; end""")
                tx.query("""create trigger if not exists cleanup_sessions after insert on sessions begin
                    delete from sessions where expires<unixepoch(); end""")

    @contextmanager
    def transaction(self, sid):
        if self.pg:
            with self.pool.connection() as con, con.transaction():
                tx = Transaction(con, True)
                tx.query(
                    """select set_config('search_path','florence_v1,pg_catalog',true) as namespace,
                    set_config('statement_timeout','8s',true) as timeout,
                    set_config('florence.sid',?,true) as sid""",
                    (sid,),
                )
                yield tx
        else:
            with closing(sqlite3.connect(self.local, timeout=8)) as con, con:
                con.row_factory = sqlite3.Row
                con.execute("pragma foreign_keys=on")
                con.execute("begin immediate")
                yield Transaction(con, False)

    def close(self):
        if self.pg:
            self.pool.close()
