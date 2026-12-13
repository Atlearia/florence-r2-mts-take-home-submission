"""Exercise the exact synthetic source/revision paths without a provider or patient data."""

import json
from base64 import b64decode
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import date
from io import BytesIO
from pathlib import Path

import pypdfium2 as pdfium
import pytest
from PIL import Image

from florence.form_pdf import preview, render, validate

DATA = Path(__file__).resolve().parents[1] / "test data"
RECORDS = json.loads((DATA / "records.json").read_text(encoding="utf-8-sig"))


def field_text(pdf, boxes):
    # Independent check: read only the text physically inside each overlay.
    with pdfium.PdfDocument(pdf) as doc:
        assert len(doc) == 1
        page = doc[0]
        w, h = page.get_size()
        text = page.get_textpage()
        assert "FICTIONAL / TEST DATA ONLY" in text.get_text_bounded()
        values = []
        for x, y, width, height in boxes:
            assert 0 < x < x + width < 1 and 0 < y < y + height < 1
            words = text.get_text_bounded(
                x * w, (1 - y - height) * h, (x + width) * w, (1 - y) * h
            )
            values.append(" ".join(words.split()))
        return values


@pytest.mark.parametrize("sample", RECORDS, ids=lambda r: r["document_id"])
def test_source_and_revision_match_all_fields(sample):
    source = (DATA / sample["pdf"]).read_bytes()
    original = preview(source, sample)
    updated = deepcopy(sample)
    updated["revision"] += 1
    target = list(updated["fields"])[-1]
    updated["fields"][target] = "Sample replacement line with & and <shown>."
    generated = render(updated)
    changed = preview(generated, updated)
    assert original["image"] != changed["image"]
    for record, pdf, info in [
        (sample, source, original),
        (updated, generated, changed),
    ]:
        assert len(info["boxes"]) == len(record["fields"])
        image = Image.open(BytesIO(b64decode(info["image"], validate=True)))
        assert image.format == "PNG" and image.size == (1224, 1584)
        extracted = field_text(pdf, info["boxes"])
        for (key, value), actual in zip(
            record["fields"].items(), extracted, strict=True
        ):
            if key == "Admission":
                value = date.fromisoformat(value).strftime("%d %b %Y")
            assert " ".join(value.split()) == actual


def test_reject_inconsistent_record_or_stale_preview():
    plan = deepcopy(RECORDS[42])
    original = (DATA / plan["pdf"]).read_bytes()
    with pytest.raises(ValueError):
        preview(original, RECORDS[43])
    with pytest.raises(ValueError):
        preview(original, dict(plan, revision=2))
    plan["fields"]["Transport and trips"] = plan["fields"][
        "Transport and trips"
    ].replace("October 15", "October 16")
    with pytest.raises(ValueError):
        preview(original, plan)
    plan["revision"] = 2
    pdf = render(plan)
    assert render(plan) == pdf
    output = preview(pdf, plan)
    marker = next(area for area in output["dateAreas"] if area["index"] == 5)
    assert marker["text"] == "October 16"
    assert 0 < marker["box"][2] < output["boxes"][5][2]
    text = field_text(pdf, output["boxes"])[5]
    assert "October 16, leaving at 9:10 a.m." in text and "October 15" not in text


def test_attachment_requires_matching_identity_and_organization():
    record = RECORDS[42]
    pdf = (DATA / record["pdf"]).read_bytes()
    validate(pdf, record)
    for key in (
        "subject_id",
        "given_name",
        "family_name",
        "birth_date",
        "organization",
        "document_id",
    ):
        with pytest.raises(ValueError):
            validate(pdf, dict(record, **{key: RECORDS[45][key]}))
    with pytest.raises(ValueError):
        validate(b"%PDF-invalid", record)


@pytest.mark.parametrize(
    ("index", "key", "value"),
    [
        (20, "Admission", "2026-02-30"),
        (20, "Admission", "2026-01-01T12:30"),
        (42, "Transport and trips", "long " * 790),
        (42, "School year", "x" * 500),
        (42, "Transport and trips", "x" * 200),
        (42, "Contact order", "A\nB"),
        (1, "Plan", "Bad\x00field"),
        (1, "Plan", "\U0001f409"),
    ],
)
def test_unrenderable_value_is_rejected(index, key, value):
    changed = deepcopy(RECORDS[index])
    changed["fields"][key] = value
    with pytest.raises(ValueError):
        render(changed)


def test_only_known_synthetic_fields():
    wrong = deepcopy(RECORDS[42])
    with pytest.raises(ValueError):
        render(dict(wrong, synthetic=False))
    wrong["fields"]["Unrecognized"] = "unavailable"
    with pytest.raises(ValueError):
        render(wrong)


def test_reflow_uses_updated_value_and_returns_supplied_display_order():
    plan = deepcopy(RECORDS[42])
    fields = plan["fields"]
    fields["School year"] = ""
    fields["Student preference"] = "One line\nAnd another line\nThird line\nFourth line"
    fields["Home communication"] = r"<b>Literal</b> \input{plain text} 100% # $ & _"
    plan["fields"] = dict(reversed(list(fields.items())))
    pdf = render(plan)
    detected = field_text(pdf, preview(pdf, plan)["boxes"])
    assert detected[-1] == "[Blank]"
    assert detected[4] == "One line And another line Third line Fourth line"
    assert detected[1] == fields["Home communication"]


def test_concurrent_updates_keep_their_own_images():
    def draft(number):
        plan = deepcopy(RECORDS[42])
        plan["revision"] = number
        plan["fields"]["Home communication"] = f"Updated map {number}."
        return preview(render(plan), plan)["image"]

    with ThreadPoolExecutor(4) as pool:
        assert len(set(pool.map(draft, range(2, 10)))) == 8
