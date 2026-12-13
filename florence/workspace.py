"""Reviewed calendar entries and optional outgoing mail in the local workspace."""

import json
import re
import smtplib
import ssl
from datetime import datetime
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

from . import personal
from .db import utc
from .records import Problem, active, changed, denied, identifier, now


def mailbox(value):
    if not re.fullmatch(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", value):
        raise Problem(422, "Check the email address.")
    return Address(addr_spec=value)


def sender(scope, config):
    if scope.actor != personal.OWNER or not all(
        config.get("FLORENCE_SMTP_" + key)
        for key in ("HOST", "USER", "PASSWORD", "FROM")
    ):
        return None
    home = personal.account_info(scope)["selfId"]
    return {
        "name": scope.choices[home]["name"],
        "address": config["FLORENCE_SMTP_FROM"],
    }


def items(scope, kind):
    scope.check(edit=True)
    rows = scope.tx.rows(
        """select id,payload,status,recorded from workspace_actions a
           where actor=? and child=? and kind=?
           and not exists(select 1 from workspace_actions b where b.replaces=a.id)
           order by recorded desc""",
        (scope.actor, scope.child, kind),
    )
    return [{**json.loads(row.pop("payload")), **row} for row in rows]


def review(scope, kind, cmd, config):
    scope.check(edit=True)
    payload = cmd.model_dump(exclude={"generation", "replaces"})
    if any(
        isinstance(v, str) and (not v.strip() or "\0" in v) for v in payload.values()
    ):
        raise Problem(422, "Check the fields.")
    if kind == "appointment":
        datetime.fromisoformat(cmd.date + "T" + cmd.time)
    else:
        mailbox(cmd.address)
        payload["sender"] = sender(scope, config)
        if not payload["sender"]:
            denied()
        mailbox(payload["sender"]["address"])
    proposal = {
        "draft_id": identifier(),
        "kind": kind,
        "actor": scope.actor,
        "child": scope.child,
        "generation": cmd.generation,
        "expires": now() + 900,
        "payload": payload,
        "replaces": getattr(cmd, "replaces", None),
    }
    scope.tx.query(
        "update sessions set pending=?,readback=null where sid=?",
        (json.dumps(proposal), scope.session["sid"]),
    )
    return {"draft_id": proposal["draft_id"], "child": scope.child, "payload": payload}


def accept(scope, kind, cmd):
    scope.check(edit=True)
    key = (cmd.draft_id, scope.actor, scope.child, cmd.generation, kind)
    existing = scope.tx.one(
        """select status from workspace_actions where id=? and actor=? and child=?
           and generation=? and kind=?""",
        key,
    )
    if existing:
        return existing["status"], None
    draft = json.loads(scope.session["pending"] or "{}")
    if (
        tuple(
            draft.get(k) for k in ("draft_id", "actor", "child", "generation", "kind")
        )
        != key
        or draft["expires"] <= now()
    ):
        changed()
    previous = draft["replaces"]
    if previous and not scope.tx.one(
        """select id from workspace_actions where id=? and actor=? and child=? and kind=?
           and not exists(select 1 from workspace_actions where replaces=?)""",
        (previous, scope.actor, scope.child, kind, previous),
    ):
        changed()
    status = "saved" if kind == "appointment" else "unconfirmed"
    scope.tx.query(
        """insert into workspace_actions
           (id,actor,child,generation,kind,payload,replaces,status,recorded)
           values(?,?,?,?,?,?,?,?,?)""",
        (*key, json.dumps(draft["payload"]), previous, status, utc()),
    )
    scope.tx.query(
        "update sessions set pending=null where sid=?", (scope.session["sid"],)
    )
    scope.audit(kind, cmd.draft_id)
    return status, draft["payload"]


def send(store, token, cmd, config):
    # Consume the operation before any network I/O. Retries only check its outcome.
    with active(store, token, cmd.generation) as scope:
        account = sender(scope, config)
        if not account:
            denied()
        status, payload = accept(scope, "mail", cmd)
        if not payload:
            return {"status": status}
        if account != payload["sender"]:
            changed()
        scope.meter()
    message = EmailMessage()
    message["From"] = Address(account["name"], addr_spec=account["address"])
    message["To"] = mailbox(payload["address"])
    message["Subject"] = payload["subject"]
    message["Date"] = formatdate(localtime=True)
    message["Message-ID"] = make_msgid(domain=message["From"].addresses[0].domain)
    message.set_content(payload["body"])
    status = "failed"
    try:
        with smtplib.SMTP_SSL(
            config["FLORENCE_SMTP_HOST"],
            465,
            timeout=8,
            context=ssl.create_default_context(),
        ) as smtp:
            smtp.login(config["FLORENCE_SMTP_USER"], config["FLORENCE_SMTP_PASSWORD"])
            with active(store, token, cmd.generation) as scope:
                scope.check(edit=True)
                if sender(scope, config) != account:
                    changed()
            status = "unconfirmed"
            smtp.send_message(message)
            status = "sent"
    except (smtplib.SMTPRecipientsRefused, smtplib.SMTPResponseException):
        if status != "sent":
            status = "failed"
    except OSError:
        pass
    with active(store, token, cmd.generation) as scope:
        scope.check(edit=True)
        scope.tx.query(
            """update workspace_actions set status=? where id=? and actor=? and child=?
               and generation=? and kind='mail'""",
            (status, cmd.draft_id, scope.actor, scope.child, cmd.generation),
        )
        return {"status": status}
