"""Fictional appointments and outbound messages. No SMTP connections."""

from secrets import token_urlsafe
from unittest.mock import patch

from test_personal import post, seed_owner, workspace


def test_appointment_selection_revision_and_retry(tmp_path):
    path = tmp_path / "calendar.sqlite"
    password = token_urlsafe()
    seed_owner(path, password)
    fields = {"title": "Visit", "date": "2027-02-12", "time": "14:30", "reminder": 60}
    with workspace(path) as c:
        home = post(c, "start", username="admin", password=password)
        previous = home["generation"]
        child = post(c, "select", generation=previous, child="demo/012")
        generation = child["generation"]
        post(c, "appointment-review", 409, generation=previous, **fields)
        post(
            c,
            "appointment-review",
            422,
            generation=generation,
            child="home/01",
            **fields,
        )
        first = post(c, "appointment-review", generation=generation, **fields)
        assert first["child"] == child["child"] and first["payload"] == fields
        save = {"generation": generation, "draft_id": first["draft_id"]}
        for _ in range(2):
            assert post(c, "appointment-save", **save)["saved_id"] == first["draft_id"]
        updated = dict(fields, time="16:00", replaces=first["draft_id"])
        edit = post(c, "appointment-review", generation=generation, **updated)
        post(c, "appointment-save", generation=generation, draft_id=edit["draft_id"])
        stale = post(c, "appointment-review", generation=generation, **updated)
        post(
            c,
            "appointment-save",
            409,
            generation=generation,
            draft_id=stale["draft_id"],
        )
        assert (
            post(c, "select", generation=generation, child="home/01")["appointments"]
            == []
        )
        post(c, "appointment-save", 409, **save)
    with workspace(path) as c:
        home = post(c, "start", username="admin", password=password)
        events = post(c, "select", generation=home["generation"], child="demo/012")[
            "appointments"
        ]
        assert len(events) == 1 and events[0]["time"] == "16:00"


def test_send_only_once_with_reviewed_sender_and_profile(tmp_path):
    path = tmp_path / "outbox.sqlite"
    password = token_urlsafe()
    seed_owner(path, password, "Morgan")
    config = {
        "FLORENCE_SMTP_HOST": "smtp.example.org",
        "FLORENCE_SMTP_USER": "demo",
        "FLORENCE_SMTP_PASSWORD": token_urlsafe(),
        "FLORENCE_SMTP_FROM": "me@example.org",
    }
    message = {
        "address": "care@example.org",
        "subject": "Visit",
        "body": "Is Friday available?",
    }
    with (
        workspace(path, **config) as c,
        patch("florence.workspace.smtplib.SMTP_SSL") as smtp,
    ):
        home = post(c, "start", username="admin", password=password)
        child = post(c, "select", generation=home["generation"], child="demo/012")
        generation = child["generation"]
        assert child["sender"] == {"name": "Morgan", "address": "me@example.org"}
        post(
            c,
            "mail-review",
            422,
            generation=generation,
            **dict(message, subject="Hi\nBcc: x"),
        )
        old = post(c, "mail-review", generation=generation, **dict(message, body="Old"))
        review = post(c, "mail-review", generation=generation, **message)
        post(c, "mail-send", 409, generation=generation, draft_id=old["draft_id"])
        assert (
            post(c, "mail-status", generation=generation, draft_id=review["draft_id"])[
                "status"
            ]
            == "unconfirmed"
        )
        smtp.assert_not_called()
        for _ in range(2):
            assert post(
                c, "mail-send", generation=generation, draft_id=review["draft_id"]
            ) == {"status": "sent"}
        send = smtp.return_value.__enter__.return_value.send_message
        send.assert_called_once()
        sent = send.call_args.args[0]
        assert (
            post(c, "mail-status", generation=generation, draft_id=review["draft_id"])[
                "status"
            ]
            == "sent"
        )
        assert str(sent["From"]) == "Morgan <me@example.org>"
        assert str(sent["To"]) == message["address"]
        assert sent.get_content().strip() == message["body"]
        assert (
            post(c, "refresh", generation=generation)["outgoing"][0]["status"] == "sent"
        )
        assert (
            post(c, "select", generation=generation, child="home/01")["outgoing"] == []
        )
        post(c, "mail-send", 409, generation=generation, draft_id=review["draft_id"])
        guest = post(
            c,
            "start",
            username="other",
            password=token_urlsafe(),
            first_child="Kit",
            view="self",
        )
        assert guest["sender"] is None
        post(c, "mail-review", 403, generation=guest["generation"], **message)
        send.assert_called_once()


def test_uncertain_submission_is_never_repeated(tmp_path):
    path = tmp_path / "uncertain.sqlite"
    password = token_urlsafe()
    seed_owner(path, password)
    with (
        workspace(
            path,
            FLORENCE_SMTP_HOST="smtp.example.org",
            FLORENCE_SMTP_USER="demo",
            FLORENCE_SMTP_PASSWORD=token_urlsafe(),
            FLORENCE_SMTP_FROM="me@example.org",
        ) as c,
        patch("florence.workspace.smtplib.SMTP_SSL") as smtp,
    ):
        generation = post(c, "start", username="admin", password=password)["generation"]
        review = post(
            c,
            "mail-review",
            generation=generation,
            address="a@example.org",
            subject="Visit",
            body="Please confirm.",
        )
        send = smtp.return_value.__enter__.return_value.send_message
        send.side_effect = TimeoutError()
        for route in ("mail-send", "mail-status", "mail-send"):
            assert (
                post(c, route, generation=generation, draft_id=review["draft_id"])[
                    "status"
                ]
                == "unconfirmed"
            )
        send.assert_called_once()
