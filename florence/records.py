"""Private application service. No lookup uses a name or accepts an actor from a question."""

import json
import secrets
import time
from contextlib import contextmanager
from hashlib import sha256

from .db import utc
from .recall import handoff


class Problem(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status, self.detail = status, detail


class ProviderBusy(Problem):
    """The session meter rejected the request before any provider work."""


def denied():
    raise Problem(403, "I can't provide that information.")


def changed():
    raise Problem(409, "The record or session changed. Refresh and review it again.")


def identifier():
    return secrets.token_urlsafe(24)


def digest(token):
    return sha256(token.encode()).hexdigest()


def now():
    return int(time.time())


def profiles(tx, actor):
    query = """select p.child,c.name,p.kind,p.editable
              from permissions p join children c on c.child=p.child
              where p.actor=? and p.purpose='care' order by p.child,p.kind desc"""
    output = {}
    for row in tx.rows(query, (actor,)):
        child = row["child"]
        item = output.setdefault(
            child, {"id": child, "name": row["name"], "kinds": [], "edit": True}
        )
        item["kinds"].append(row["kind"])
        item["edit"] = item["edit"] and bool(row["editable"])
    return output


def scope_hash(choices):
    return digest(json.dumps(choices, sort_keys=True))


def open_session(store, token, actor, ttl, *, demo=False):
    sid = digest(token)
    with store.transaction(sid) as tx:
        tx.identity(actor, "")
        choices = profiles(tx, actor)
        if not choices:
            denied()
        tx.query(
            "insert into sessions(sid,actor,child,generation,expires,scope_hash,selected) values(?,?,?,?,?,?,?)",
            (
                sid,
                actor,
                next(iter(choices)),
                identifier(),
                now() + ttl,
                scope_hash(choices),
                int(demo or len(choices) == 1),
            ),
        )


def end_session(store, token):
    if token:
        sid = digest(token)
        with store.transaction(sid) as tx:
            tx.query("delete from sessions where sid=?", (sid,))


_FIELDS = (
    "r.id,r.child,r.kind,r.author,r.occurred,r.recorded,r.body as text,r.pin,r.replaces"
)
# Supersession is determined by recording time, never by the corrected event date.
_CURRENT = f"""select {_FIELDS} from revisions r
 join permissions p on p.child=r.child and p.kind=r.kind and p.actor=? and p.purpose='care'
 where r.child=? and (r.kind=? or ?='all') and r.withdrawn=0 and r.recorded<=?
 and not exists(select 1 from revisions x where x.child=r.child and x.kind=r.kind
                and x.replaces=r.id and x.recorded<=?)
 order by r.recorded desc,r.id"""


class Scope:
    def __init__(self, tx, row):
        self.tx, self.session = tx, row
        self.actor, self.child = row["actor"], row["child"]
        tx.identity(self.actor, self.child)
        self.choices = profiles(tx, self.actor)
        if row["scope_hash"] != scope_hash(self.choices):
            denied()
        if row["pending"] and json.loads(row["pending"])["expires"] <= now():
            tx.query("update sessions set pending=null where sid=?", (row["sid"],))
            row["pending"] = None
        self.check()

    def check(self, kind="all", edit=False):
        choice = self.choices.get(self.child)
        if (
            not choice
            or (kind != "all" and kind not in choice["kinds"])
            or (edit and not choice["edit"])
        ):
            denied()
        if now() >= self.session["expires"]:
            raise Problem(401, "Please sign in again.")

    def audit(self, event, revision=None):
        self.tx.query(
            "insert into events(id,actor,child,event,revision,at_utc) values(?,?,?,?,?,?)",
            (identifier(), self.actor, self.child, event, revision, utc()),
        )

    def select(self, child):
        if child not in self.choices:
            denied()
        self.child = child
        self.session.update(
            child=child, generation=identifier(), pending=None, selected=1
        )
        self.tx.identity(self.actor, child)
        self.tx.query(
            "update sessions set child=?,generation=?,pending=null,readback=null,selected=1 where sid=?",
            (child, self.session["generation"], self.session["sid"]),
        )

    def current(self, kind="all", cutoff=None):
        if not self.session["selected"]:
            denied()
        self.check(kind)
        until = cutoff or utc()
        return self.tx.rows(
            _CURRENT, (self.actor, self.child, kind, kind, until, until)
        )

    def state(self):
        if not self.session["selected"]:
            return {
                "actor": self.actor,
                "selection": True,
                "child": None,
                "children": list(self.choices.values()),
                "generation": self.session["generation"],
            }
        notes = self.current()
        return {
            "actor": self.actor,
            "children": list(self.choices.values()),
            "child": self.child,
            "generation": self.session["generation"],
            "notes": notes,
            "handoff": handoff(notes),
        }

    def history(self, revision):
        self.check()
        rows = self.tx.rows(
            f"""select {_FIELDS} from revisions r join permissions p
            on p.child=r.child and p.kind=r.kind and p.actor=? and p.purpose='care'
            where r.child=? and r.withdrawn=0""",
            (self.actor, self.child),
        )
        by_id = {n["id"]: n for n in rows}
        if revision not in by_id:
            denied()
        after = {n["replaces"]: n["id"] for n in rows if n["replaces"]}
        while revision in after:
            revision = after[revision]
        history = []
        while revision in by_id:
            history.append(by_id[revision])
            revision = by_id[revision]["replaces"]
        self.audit("history", history[0]["id"])
        return {"notes": history}

    def _base(self, kind, replaces):
        self.check(kind, True)
        if replaces:
            row = self.tx.one(
                """select occurred from revisions r where r.id=? and r.child=? and r.kind=?
                and r.withdrawn=0 and not exists(select 1 from revisions x where x.replaces=r.id)""",
                (replaces, self.child, kind),
            )
            if not row:
                changed()
            return row["occurred"]
        return utc()

    def draft(self, *, text, kind, pin=None, replaces=None, occurred=None):
        previous = self._base(kind, replaces)
        date = utc(occurred) if occurred else previous
        if date > utc():
            raise Problem(422, "The event time cannot be in the future.")
        draft = {
            "draft_id": identifier(),
            "child": self.child,
            "kind": kind,
            "text": text,
            "pin": pin,
            "replaces": replaces,
            "occurred": date,
        }
        binding = {
            "actor": self.actor,
            "generation": self.session["generation"],
            "expires": now() + 900,
            "draft": draft,
        }
        self.tx.query(
            "update sessions set pending=?,readback=null where sid=?",
            (json.dumps(binding, ensure_ascii=False), self.session["sid"]),
        )
        return draft

    def commit(self, draft_id):
        self.check(edit=True)
        session = self.session
        existing = self.tx.one(
            """select r.id from revisions r join permissions p on p.kind=r.kind
             and p.child=r.child and p.actor=r.author and p.editable=1 and p.purpose='care'
             where r.id=? and r.child=? and r.author=? and r.generation=?""",
            (draft_id, self.child, self.actor, session["generation"]),
        )
        if existing:
            return draft_id
        binding = json.loads(session["pending"] or "{}")
        d = binding.get("draft", {})
        if (
            binding.get("actor") != self.actor
            or binding.get("generation") != session["generation"]
            or d.get("child") != self.child
            or d.get("draft_id") != draft_id
            or now() >= binding.get("expires", 0)
        ):
            changed()
        self._base(d["kind"], d["replaces"])
        inserted = self.tx.one(
            """insert into revisions
            (id,child,kind,author,occurred,recorded,body,pin,replaces,generation)
            select ?,?,?,?,?,?,?,?,?,? from permissions
            where actor=? and child=? and kind=? and purpose='care' and editable=1
            on conflict do nothing returning id""",
            (
                draft_id,
                self.child,
                d["kind"],
                self.actor,
                d["occurred"],
                utc(),
                d["text"],
                d["pin"],
                d["replaces"],
                session["generation"],
                self.actor,
                self.child,
                d["kind"],
            ),
        )
        if not inserted:
            changed()
        self.tx.query(
            "update sessions set pending=null,readback=null where sid=?",
            (session["sid"],),
        )
        self.audit("correct" if d["replaces"] else "record", draft_id)
        return draft_id

    def meter(self):
        # The same bucket is shared by all tabs of the active session.
        stamp = int(time.time() * 1000)
        if stamp - self.session["last_call"] < 800:
            raise ProviderBusy(
                429, "Please wait a moment before the next voice or AI request."
            )
        self.tx.query(
            "update sessions set last_call=? where sid=?", (stamp, self.session["sid"])
        )


@contextmanager
def active(store, token, generation, *, allow_picker=False):
    if not token:
        raise Problem(401, "Please sign in again.")
    sid = digest(token)
    with store.transaction(sid) as tx:
        row = tx.one(
            "select * from sessions where sid=?" + (" for update" if tx.pg else ""),
            (sid,),
        )
        if not row or now() >= row["expires"]:
            raise Problem(401, "Please sign in again.")
        if generation is not None and generation != row["generation"]:
            changed()
        scope = Scope(tx, row)
        if not row["selected"] and not allow_picker:
            denied()
        yield scope
        # The data and grant set are checked again before handing the result back.
        if profiles(tx, scope.actor) != scope.choices:
            denied()
        scope.check()
