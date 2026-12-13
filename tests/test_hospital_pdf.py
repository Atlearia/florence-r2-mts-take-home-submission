"""Generated form tests. The optional catalog check never downloads anything."""

import json
from base64 import b64decode
from hashlib import sha256
from io import BytesIO

import pytest
from PIL import Image, ImageChops
from pypdf import PdfReader
from reportlab.pdfgen.canvas import Canvas

from florence.db import ROOT
from florence.hospital_pdf import preview, render, scan


def blank(prefill=""):
    stream = BytesIO()
    page = Canvas(stream, pagesize=(612, 792), invariant=1)
    page.drawString(50, 730, "Test appointment")
    page.acroForm.textfield(
        name="Patient Name", value=prefill, x=50, y=671, width=220, height=20
    )
    page.acroForm.textfield(name="Signature", x=50, y=560, width=220, height=20)
    page.acroForm.textfield(
        name="Clinical impression", x=50, y=422, width=220, height=20
    )
    page.linkURL("https://example.invalid/", (30, 300, 130, 312))
    page.showPage()
    page.drawString(50, 730, "Test scheduling")
    page.acroForm.textfield(name="Appointment Date", x=50, y=670, width=144, height=20)
    page.showPage()
    page.save()
    return stream.getvalue()


def _image(view):
    with Image.open(BytesIO(b64decode(view["image"]))) as source:
        return source.convert("RGB")


def _visible_changes(before, after):
    old, new = _image(before), _image(after)
    delta = ImageChops.difference(old, new)
    for box in before["boxes"]:
        if box is None:
            continue
        x, y, w, h = box
        rect = (
            round(x * old.width),
            round(y * old.height),
            round((x + w) * old.width),
            round((y + h) * old.height),
        )
        assert delta.crop(rect).getbbox() is not None


def test_multipage_demo_keeps_widgets_and_never_copies_submission_or_signature():
    src = blank()
    rec = scan(src, {"sha256": sha256(src).hexdigest()})
    assert rec["fields"] == {"Patient name": "", "Appointment date": ""}
    assert rec["fieldPages"] == [1, 2]
    assert preview(src, rec, 2)["boxes"][0] is None
    first = preview(render(rec, src), rec, 2)
    rec["fields"] = {"Patient name": "Éloise Sample", "Appointment date": "October 16"}
    rec["locked"] = ["Patient name"]
    export = render(rec, src)
    assert export == render(rec, src)
    _visible_changes(first, preview(export, rec, 2))
    reader = PdfReader(BytesIO(export))
    assert reader.get_form_text_fields() == {
        "Patient Name": "Éloise Sample",
        "Appointment Date": "October 16",
    }
    assert len(reader.pages) == 2
    assert "/OpenAction" not in reader.root_object
    assert "/Names" not in reader.root_object
    assert reader.root_object["/AcroForm"]["/NeedAppearances"].value is False
    for i, page in enumerate(reader.pages):
        assert "FICTIONAL DATA ONLY" in page.extract_text()
        assert len(page.annotations) == 1
        widget = page.annotations[0].get_object()
        assert widget["/Subtype"] == "/Widget" and widget["/FT"] == "/Tx"
        assert bool(widget["/Ff"] & 1) == (i == 0)
        assert widget["/AP"]["/N"].get_data()
        assert "/A" not in widget and "/AA" not in widget
    assert PdfReader(BytesIO(src)).get_form_text_fields()["Patient Name"] == ""
    rec["fields"]["Appointment date"] = "October 17"
    with pytest.raises(ValueError):
        preview(export, rec, 2)


def test_bad_pages_bad_fields_and_mismatched_sources_are_rejected():
    src = blank()
    rec = scan(src, {})
    for page in [True, 0, 3, "2"]:
        with pytest.raises(ValueError):
            preview(src, rec, page)
    with pytest.raises(ValueError):
        scan(src, {"sha256": "not-the-right-form"})
    with pytest.raises(ValueError):
        scan(blank("Test value"), {})
    with pytest.raises(ValueError):
        render(rec, src + b" ")
    for bad in ["M" * 120, "Two\nlines", "\x00", "\U0001f34e", 123]:
        rec["fields"]["Appointment date"] = bad
        with pytest.raises(ValueError):
            render(rec, src)
    rec["fields"]["Signature"] = "Something"
    with pytest.raises(ValueError):
        render(rec, src)


CATALOG = ROOT / ".local/hospital-sources/catalog.json"


@pytest.mark.skipif(not CATALOG.is_file(), reason="Local hospital blanks are optional")
def test_pinned_templates_round_trip_all_mapped_fields():
    entries = json.loads(CATALOG.read_text("utf-8"))
    assert entries == json.loads(
        (ROOT / "resources/hospital_forms/catalog.json").read_text("utf-8")
    )
    assert len(entries) == 50
    for entry in entries:
        original = (CATALOG.parent / entry["file"]).read_bytes()
        record = scan(original, entry)
        assert record["fields"] and not any(record["fields"].values())
        empty = render(record, original)
        filled = {**record, "fields": dict.fromkeys(record["fields"], "12")}
        output = render(filled, original)
        for number in set(record["fieldPages"]):
            old = preview(empty, record, number)
            current = preview(output, filled, number)
            assert len(current["boxes"]) == len(record["fields"])
            _visible_changes(old, current)
        assert sha256(original).hexdigest() == entry["sha256"]
