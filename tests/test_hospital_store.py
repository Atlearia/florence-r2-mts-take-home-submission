"""Isolated admin and child workflows with generated two-page PDF forms."""

import base64
import json
import shutil
from hashlib import sha256
from io import BytesIO
from secrets import token_urlsafe

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader
from reportlab.pdfgen.canvas import Canvas

from florence import forms, hospital_pdf, personal
from florence.db import Store
from florence.server import create_app


def sheet(title):
    data = BytesIO()
    canvas = Canvas(data, invariant=1)
    names = (
        ["Patient Name"]
        if title == "1"
        else ["Patient First Name", "Patient Last Name"]
    )
    for page in [1, 2]:
        canvas.drawString(48, 745, f"Fictional blank {title}, page {page}")
        labels = [*names, "Appointment Date"] if page == 1 else ["Date of Birth"]
        for index, label in enumerate(labels):
            canvas.acroForm.textfield(
                name=label, x=48, y=680 - 43 * index, width=250, height=20
            )
        canvas.showPage()
    canvas.save()
    return data.getvalue()


@pytest.fixture(scope="module")
def fixture(tmp_path_factory):
    folder = tmp_path_factory.mktemp("hospital-demo")
    login = {"username": "admin", "password": token_urlsafe()}
    store = Store(local=folder / "base.sqlite", personal=True)
    personal.unlock(store, login["password"], "Myself")
    forms.install(store)
    store.close()
    manifest = []
    for n in range(1, 51):
        pdf = sheet(str(n))
        file = f"{n:03}.pdf"
        (folder / file).write_bytes(pdf)
        manifest.append(
            {
                "id": f"HSP-{n:03}",
                "file": file,
                "title": f"Sample {n}",
                "hospital": "Fictional hospital",
                "url": f"https://forms.example/{file}",
                "landing": "https://forms.example/",
                "sha256": sha256(pdf).hexdigest(),
            }
        )
    (folder / "catalog.json").write_text(json.dumps(manifest), encoding="utf-8")
    return folder, login


def post(client, action, status=200, **data):
    result = client.post("/api/" + action, json=data)
    assert result.status_code == status, (action, result.status_code)
    return result.json()


def select(client, ctx, child):
    state = post(client, "select", generation=ctx["generation"], child=child)
    return {"generation": state["generation"], "library": child == "home/01"}


@pytest.fixture
def workspace(tmp_path, monkeypatch, fixture):
    source, login = fixture
    folder = shutil.copytree(source, tmp_path / "templates")
    monkeypatch.setattr(forms, "HOSPITAL_DATA", folder)
    monkeypatch.setattr(forms, "HOSPITAL_CATALOG", source / "catalog.json")
    store = Store(local=folder / "base.sqlite", personal=True)
    app = create_app(store=store, config={"FLORENCE_STORAGE": "sqlite"})
    with TestClient(app, headers={"X-Florence": "1"}) as client:
        state = post(client, "start", **login)
        yield client, store, select(client, state, "home/01")
    store.close()


def test_explicit_import_originals_and_independent_copies(workspace):
    c, store, admin = workspace
    assert len(post(c, "form-list", **admin)["forms"]) == 50
    assert forms.install_hospitals(store) == 50
    rows = post(c, "form-list", **admin)["forms"]
    assert len(rows) == 100
    assert [r["id"] for r in rows[:50]] == [f"HSP-{i:03}" for i in range(1, 51)]
    first = rows[0]
    assert "editableFields" not in first
    assert first["name"] == "Hospital template"
    assert first["url"] == "https://forms.example/001.pdf"
    assert first["originalId"] == first["id"]
    with store.transaction("check") as tx:
        originals = tx.rows(
            "select id, pdf from form_revisions where id like 'HSP-%' and revision=1"
        )
        assert len(originals) == 50
        for row in originals:
            assert (
                row["pdf"]
                == (forms.HOSPITAL_DATA / (row["id"][-3:] + ".pdf")).read_bytes()
            )

    post(c, "form-open", 403, **admin, id="K43-001")
    original = post(c, "form-open", **admin, id="HSP-001")
    assert original["lockedFields"] == []
    change = {**original["fields"], "Patient name": "Fictional test admin"}
    review = post(c, "form-review", **admin, id="HSP-001", revision=1, fields=change)
    saved = post(c, "form-save", **admin, draft_id=review["draft_id"])
    assert saved["name"] == "Admin copy"
    assert post(c, "form-list", **admin)["forms"][0]["name"] == "Admin copy"
    assert forms.install_hospitals(store) == 0
    assert post(c, "form-open", **admin, id="HSP-001")["fields"] == change
    assert post(c, "form-open", **admin, id="HSP-001", revision=1) == {
        **original,
        "latest": 2,
    }
    ctx = admin
    for child, prefix in (
        ("demo/043", "K43"),
        ("demo/012", "K12"),
        ("demo/046", "K46"),
    ):
        ctx = select(c, ctx, child)
        rows = post(c, "form-list", **ctx)["forms"]
        assert len(rows) == 3
        assert all(
            row["editableFields"] == ["Appointment date", "Date of birth"]
            for row in rows[:2]
        )
        assert "editableFields" not in rows[-1]
        assert all(
            row["id"].startswith(prefix) and row["revision"] == 2 for row in rows[:2]
        )
        post(c, "form-open", 403, **ctx, id="HSP-001")
        record = post(c, "form-open", **ctx, id=rows[0]["id"])
        assert record["name"] == " ".join(
            record["fields"][k] for k in record["lockedFields"]
        )
        assert record["fields"]["Appointment date"] == (
            "October 15" if prefix == "K43" else ""
        )
    post(c, "form-pdf", 403, **ctx, id="K43-001", revision=2)


def test_paging_review_uses_exact_pending_bytes_and_switch_aborts_approval(workspace):
    c, store, admin = workspace
    forms.install_hospitals(store)
    child = select(c, admin, "demo/043")
    key = "K43-001"
    opened = post(c, "form-open", **child, id=key, page=2)
    assert opened["pages"] == 2 and opened["fieldPages"] == [1, 1, 2]
    assert opened["boxes"][0] is None
    post(c, "form-open", 422, **child, id=key, page=3)
    post(c, "form-open", 422, **child, id=key, page=0)
    fields = {**opened["fields"], "Appointment date": "October 16"}
    target = {**child, "id": key, "revision": 2}
    for extra in ({"Patient name": "Different person"}, {"Signature": "x"}):
        post(c, "form-review", 422, **target, fields={**fields, **extra})
    before = post(c, "form-preview", **target, fields=fields, page=2)
    review = post(c, "form-review", **target, fields=fields, page=1)
    approval = {**child, "draft_id": review["draft_id"]}
    post(c, "form-page", 409, **child, draft_id=token_urlsafe(), page=1)
    second = post(c, "form-page", **approval, page=2)
    assert (
        second["draft_id"] == review["draft_id"] and second["image"] == before["image"]
    )
    post(c, "form-page", 422, **approval, fields=fields, page=1)
    post(c, "form-save", 422, **approval, page=3)
    assert post(c, "form-page", **approval, page=1) == review
    saved = post(c, "form-save", **approval, page=2)
    assert saved["revision"] == 3 and saved["image"] == before["image"]
    post(c, "form-page", 409, **approval, page=1)
    assert post(c, "form-save", **approval)["revision"] == 3
    exported = post(c, "form-pdf", **child, id=key, revision=3)
    pdf = base64.b64decode(exported["pdf"])
    widgets = PdfReader(BytesIO(pdf)).get_fields()
    assert widgets["Patient Name"]["/Ff"] & 1
    assert widgets["Appointment Date"]["/V"] == "October 16"
    first = post(c, "form-pdf", **child, id=key, revision=1)
    assert (
        base64.b64decode(first["pdf"]) == (forms.HOSPITAL_DATA / "001.pdf").read_bytes()
    )

    pending = post(
        c, "form-review", **child, id=key, revision=3, fields=opened["fields"]
    )
    other = select(c, child, "demo/046")
    for action in ("form-page", "form-save"):
        post(c, action, 409, **other, draft_id=pending["draft_id"])
    sibling = post(c, "form-open", **other, id="K46-001")
    assert sibling["fields"]["Patient name"] == "Temi Dawnhill"
    assert not sibling["fields"]["Appointment date"]
    with store.transaction("revoke") as tx:
        tx.query("delete from permissions where child='demo/046' and kind='health'")
    post(c, "form-open", 401, **other, id="K46-001")


def test_damaged_or_relabelled_import_preserves_all_existing_records(workspace):
    c, store, admin = workspace
    (forms.HOSPITAL_DATA / "050.pdf").write_bytes(sheet("unexpected"))
    with pytest.raises(ValueError, match="Invalid or duplicate"):
        forms.install_hospitals(store)
    catalog = forms.HOSPITAL_DATA / "catalog.json"
    catalog.write_text(catalog.read_text().replace("forms.example", "changed.example"))
    with pytest.raises(ValueError, match="verified"):
        forms.install_hospitals(store)
    assert len(post(c, "form-list", **admin)["forms"]) == 50


def test_refresh_only_corrects_untouched_original_labels(workspace, monkeypatch):
    c, store, admin = workspace
    scan = hospital_pdf.scan

    def old_labels(pdf, entry):
        mapping = scan(pdf, entry)
        if entry["id"] in ("HSP-001", "HSP-002", "HSP-013", "HSP-038"):
            for key in ("layout", "fields"):
                mapping[key]["Old label"] = mapping[key].pop("Date of birth")
        return mapping

    with monkeypatch.context() as patch:
        patch.setattr(hospital_pdf, "scan", old_labels)
        forms.install_hospitals(store)
    for key in ("HSP-001", "HSP-002"):
        values = post(c, "form-open", **admin, id=key)["fields"]
        values["Appointment date"] = "October 16"
        review = post(c, "form-review", **admin, id=key, revision=1, fields=values)
        if key == "HSP-001":
            post(c, "form-save", **admin, draft_id=review["draft_id"])

    def snapshot():
        with store.transaction("inspect") as tx:
            return {
                (r["id"], r["revision"]): r
                for r in tx.rows("select * from form_revisions")
            }

    originals = snapshot()
    assert forms.install_hospitals(store) == 0
    assert forms.install_hospitals(store, refresh=True) == 2
    assert forms.install_hospitals(store, refresh=True) == 0
    corrected = snapshot()
    for key in ("HSP-013", "HSP-038"):
        old = json.loads(originals[key, 1].pop("record"))
        new = json.loads(corrected[key, 1].pop("record"))
        for part in ("layout", "fields"):
            old[part]["Date of birth"] = old[part].pop("Old label")
        assert old == new
    # Every PDF, edited or pending original, and seeded child copy is identical.
    assert originals == corrected
    post(c, "form-page", **admin, draft_id=review["draft_id"], page=2)
