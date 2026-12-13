"""Synthetic admin PDF lifecycle, using isolated SQLite stores and no providers."""

import base64
import json
import shutil
from secrets import token_urlsafe

import pytest
from fastapi.testclient import TestClient

from florence import forms, personal
from florence.db import Store
from florence.server import create_app

ORCHARD = "SIM-043"
BUS = "Transport and trips"


def post(c, action, status=200, **data):
    response = c.post("/api/" + action, json=data)
    assert response.status_code == status, response.status_code
    return response.json()


def select(c, state, child):
    response = post(c, "select", generation=state["generation"], child=child)
    assert response["child"] == child and response["features"]["pdfForms"]
    return {"generation": response["generation"], "library": child == forms.LIBRARY}


@pytest.fixture
def workspace(tmp_path):
    store = Store(local=tmp_path / "admin.sqlite", personal=True)
    credentials = {"username": "admin", "password": token_urlsafe()}
    personal.unlock(store, credentials["password"], "Myself")
    app = create_app(store=store, config={"FLORENCE_STORAGE": "sqlite"})
    with TestClient(app, headers={"X-Florence": "1"}) as client:
        yield client, store, credentials
    store.close()


def test_all_original_pdfs_persist_once_and_only_matching_people_are_linked(workspace):
    c, store, credentials = workspace
    state = post(c, "start", **credentials)
    assert {item["id"]: item["name"] for item in state["children"]} == {
        "home/01": "Myself",
        "demo/012": "Zoya Elmwell",
        "demo/043": "Odel Fennick",
        "demo/046": "Temi Dawnhill",
    }
    admin = select(c, state, "home/01")
    rows = post(c, "form-list", **admin)["forms"]
    assert [item["id"] for item in rows] == [f"SIM-{i:03d}" for i in range(1, 51)]
    records = json.loads((forms.DATA / "records.json").read_text(encoding="utf-8-sig"))
    reopened = Store(local=store.local, personal=True)
    forms.install(reopened)
    with reopened.transaction("verify") as tx:
        originals = tx.rows("select id,record,pdf from form_revisions order by id")
    reopened.close()
    assert len(originals) == 50
    for row, source in zip(originals, records, strict=True):
        assert json.loads(row["record"]) == source
        assert row["pdf"] == (forms.DATA / source["pdf"]).read_bytes()
    current = admin
    for key, child in forms.KIDS.items():
        current = select(c, current, child)
        assert [f["id"] for f in post(c, "form-list", **current)["forms"]] == [key]
        post(c, "form-list", 403, **{**current, "library": True})
        other = ORCHARD if key != ORCHARD else "SIM-046"
        for action in ("form-open", "form-pdf"):
            post(c, action, 403, **current, id=other, revision=1)
        post(c, "form-review", 403, **current, id=other, revision=1, fields={BUS: "No"})
    post(c, "form-list", 409, **admin)
    outsider = post(
        c,
        "start",
        username="other",
        password=token_urlsafe(),
        first_child="Odel",
        view="care",
    )
    assert not outsider["features"]["pdfForms"]
    for library in (False, True):
        post(c, "form-list", 403, generation=outsider["generation"], library=library)


def correction(c, context, destination="October 16"):
    item = post(c, "form-open", **context, id=ORCHARD)
    fields = item["fields"]
    assert "October 15" in fields[BUS]
    fields[BUS] = fields[BUS].replace("October 15", destination)
    return {**context, "id": ORCHARD, "revision": item["revision"], "fields": fields}


def test_real_preview_review_idempotent_commit_and_history(workspace):
    c, store, credentials = workspace
    child = select(c, post(c, "start", **credentials), "demo/043")
    proposal = correction(c, child)
    original = post(c, "form-pdf", **child, id=ORCHARD, revision=1)
    preview = post(c, "form-preview", **proposal)
    assert base64.b64decode(preview["image"]).startswith(b"\x89PNG")
    assert len(preview["boxes"]) == len(proposal["fields"])
    review = post(c, "form-review", **proposal)
    assert review["name"] == "Odel Fennick" and review["revision"] == 2
    assert (
        review["image"] == preview["image"] and review["fields"] == proposal["fields"]
    )
    with store.transaction("before") as tx:
        assert tx.one("select count(*) as n from form_revisions")["n"] == 50
    save = {**child, "draft_id": review["draft_id"]}
    post(c, "form-save", 422, **save, fields={BUS: "Different"})
    post(c, "form-save", 403, **{**save, "library": True})
    for _ in range(2):
        saved = post(c, "form-save", **save)
        assert saved["revision"] == saved["latest"] == 2
        assert saved["image"] == review["image"]
        assert saved["saved_id"] == review["draft_id"]
    post(c, "form-review", 409, **proposal)
    with store.transaction("after") as tx:
        assert tx.one("select count(*) as n from form_revisions")["n"] == 51
        assert (
            tx.one("select count(*) as n from events where event='form-save'")["n"] == 1
        )
    admin = select(c, post(c, "start", **credentials), forms.LIBRARY)
    old = post(c, "form-open", **admin, id=ORCHARD, revision=1)
    assert "October 15" in old["fields"][BUS] and old["latest"] == 2
    assert post(c, "form-pdf", **admin, id=ORCHARD, revision=1) == original
    assert post(c, "form-pdf", **admin, id=ORCHARD, revision=2) != original
    assert post(c, "form-open", **admin, id=ORCHARD)["fields"] == review["fields"]


def test_opening_another_form_retires_a_review_even_if_discard_is_lost(workspace):
    c, _, credentials = workspace
    admin = select(c, post(c, "start", **credentials), forms.LIBRARY)
    proposal = correction(c, admin)
    for action, args in (("form-open", {"id": "SIM-046"}), ("form-list", {})):
        draft = post(c, "form-review", **proposal)["draft_id"]
        post(c, action, **admin, **args)
        post(c, "form-save", 409, **admin, draft_id=draft)


def test_unassigned_form_edits_stay_in_the_library_across_restart(workspace):
    c, store, credentials = workspace
    admin = select(c, post(c, "start", **credentials), forms.LIBRARY)
    item = post(c, "form-open", **admin, id="SIM-001")
    values = dict(reversed(item["fields"].items()))
    values["Visit type"] = "Follow-up by phone"
    review = post(c, "form-review", **admin, id="SIM-001", revision=1, fields=values)
    assert list(review["fields"]) == list(item["fields"])
    saved = post(c, "form-save", **admin, draft_id=review["draft_id"])
    assert saved["revision"] == 2 and saved["fields"] == values
    profile = select(c, admin, "demo/012")
    post(c, "form-pdf", 403, **profile, id="SIM-001", revision=2)
    reopened = Store(local=store.local, personal=True)
    forms.install(reopened)
    with reopened.transaction("verify") as tx:
        assert not tx.one("select 1 from revisions")
        assert tx.one("select count(*) as n from form_revisions")["n"] == 51
        row = tx.one(
            "select record from form_revisions where id='SIM-001' and revision=2"
        )
        assert json.loads(row["record"])["fields"] == values
    reopened.close()


def test_discard_supersession_switch_expiry_and_invalid_edits(workspace, monkeypatch):
    c, _, credentials = workspace
    ctx = select(c, post(c, "start", **credentials), "demo/043")
    draft = correction(c, ctx)
    for bad in (
        {BUS: "missing fields"},
        {**draft["fields"], "name": "wrong person"},
        {**draft["fields"], BUS: " "},
    ):
        post(c, "form-review", 422, **{**draft, "fields": bad})
    first = post(c, "form-review", **draft)["draft_id"]
    second = post(c, "form-review", **draft)["draft_id"]
    post(c, "form-save", 409, **ctx, draft_id=first)
    post(c, "form-discard", **ctx, draft_id=second)
    post(c, "form-save", 409, **ctx, draft_id=second)
    third = post(c, "form-review", **draft)["draft_id"]
    post(c, "form-preview", **draft)
    post(c, "form-save", 409, **ctx, draft_id=third)
    pending = post(c, "form-review", **draft)["draft_id"]
    invalid = {**draft, "fields": {**draft["fields"], BUS: "oversize" * 100}}
    post(c, "form-preview", 422, **invalid)
    post(c, "form-save", 409, **ctx, draft_id=pending)
    fourth = post(c, "form-review", **draft)["draft_id"]
    next_child = select(c, ctx, "demo/046")
    post(c, "form-save", 409, **ctx, draft_id=fourth)
    post(c, "form-save", 409, **next_child, draft_id=fourth)
    back = select(c, next_child, "demo/043")
    post(c, "form-save", 409, **back, draft_id=fourth)
    reviewed = post(c, "form-review", **{**draft, **back})["draft_id"]
    with monkeypatch.context() as patch:
        clock = forms.now()
        patch.setattr(forms, "now", lambda: clock + 901)
        post(c, "form-save", 409, **back, draft_id=reviewed)
    post(c, "lock", generation=back["generation"])
    post(c, "form-save", 401, **back, draft_id=reviewed)


def test_cannot_overwrite_newer_edit_or_bypass_revocation_through_library(workspace):
    c, store, credentials = workspace
    admin = select(c, post(c, "start", **credentials), "home/01")
    review = post(c, "form-review", **correction(c, admin))
    with TestClient(c.app, headers={"X-Florence": "1"}) as concurrent:
        ctx = select(concurrent, post(concurrent, "start", **credentials), "demo/043")
        other = post(
            concurrent, "form-review", **correction(concurrent, ctx, "October 19")
        )
        post(concurrent, "form-save", **ctx, draft_id=other["draft_id"])
    post(c, "form-save", 409, **admin, draft_id=review["draft_id"])
    with store.transaction("revoke") as tx:
        tx.query("delete from permissions where child='demo/043' and kind='health'")
    post(c, "form-pdf", 401, **admin, id=ORCHARD, revision=1)
    again = select(c, post(c, "start", **credentials), forms.LIBRARY)
    assert len(post(c, "form-list", **again)["forms"]) == 49
    post(c, "form-open", 403, **again, id=ORCHARD)
    post(c, "form-pdf", 403, **again, id=ORCHARD, revision=1)


def test_misfiled_pdf_rolls_back_entire_install(workspace, tmp_path, monkeypatch):
    _, store, _ = workspace
    fixtures = shutil.copytree(forms.DATA, tmp_path / "fictional")
    files = fixtures / "documents"
    next(files.glob("43-*.pdf")).write_bytes(next(files.glob("46-*.pdf")).read_bytes())
    monkeypatch.setattr(forms, "DATA", fixtures)
    with pytest.raises(ValueError):
        forms.install(store)
    with store.transaction("after-rejection") as tx:
        assert not tx.one("select 1 from sqlite_master where name='demo_forms'")
        assert not tx.one("select 1 from children where child like 'demo/%'")
        assert (
            tx.one("select name from children where child='home/01'")["name"]
            == "Myself"
        )
