"""Administrative text fields for inspected hospital PDFs in the local demo.

A server-authorized blank PDF stays byte-for-byte intact in storage. Each working
copy keeps the source page artwork. Its form tree contains only reviewed text
widgets. No signature, submit action, script or clinical control is imported.
"""

from base64 import b64encode
from hashlib import sha256
from io import BytesIO
from math import isfinite

import pypdfium2 as pdfium
from pypdf import PdfReader, PdfWriter
from pypdf.errors import PyPdfError
from pypdf.generic import (
    ArrayObject,
    DecodedStreamObject,
    DictionaryObject,
    NameObject,
    NumberObject,
    RectangleObject,
    TextStringObject,
)
from reportlab.pdfbase.pdfmetrics import stringWidth

from .form_pdf import _pdfium, _typesetter

# Keys are SHA-256 prefixes of reviewed blanks. Descriptions refer to labels
# printed on the page, not guesses from OCR. Coordinates for flat forms are
# left/top/right/bottom in points from the upper left of the first crop box.
_FLAT = {
    "55d5788c23c403f3": {  # North York General paediatric clinic
        "Patient name": (135, 160, 385, 174),
        "Date": (469, 160, 574, 174),
        "Caregiver or patient email": (262, 182, 569, 200),
        "Appointment date": (91, 250, 190, 265),
        "Appointment time": (219, 250, 284, 265),
    },
    "23790a967a140c5f": {  # Michael Garron general child and youth clinic
        "Last name": (68, 170, 290, 187),
        "First name": (294, 170, 415, 187),
        "Date of birth": (455, 172, 586, 187),
        "Address": (68, 197, 370, 211),
        "City": (68, 221, 265, 237),
        "Province": (272, 221, 363, 237),
        "Postal code": (367, 221, 447, 237),
        "Parent or guardian": (68, 247, 325, 263),
        "Relationship": (329, 247, 447, 263),
        "Appointment": (123, 733, 587, 754),
    },
    "4bae02578d48eb1d": {  # Lakeridge paediatric respirology
        "Last name": (110, 202, 288, 218),
        "First name": (351, 202, 460, 218),
        "Date of birth": (494, 179, 564, 195),
        "Address": (99, 224, 284, 240),
        "City": (319, 224, 422, 240),
        "Postal code": (496, 224, 564, 240),
        "Home phone": (121, 249, 286, 265),
        "Cell phone": (349, 249, 564, 265),
    },
    "6643011fa7e08d89": {  # North York General feeding and nutrition
        "Referral date": (401, 195, 513, 208),
        "Last name": (97, 223, 228, 237),
        "First name": (298, 223, 426, 237),
        "Date of birth": (118, 238, 230, 253),
        "Language": (439, 254, 588, 268),
        "Parent or guardian": (142, 282, 259, 296),
        "Address": (78, 313, 588, 330),
        "Province": (81, 331, 169, 345),
        "Postal code": (232, 331, 318, 345),
        "Email": (356, 331, 588, 345),
    },
    "7043ed7748481d94": {  # Lakeridge paediatric acute referral appointment
        "Date": (61, 188, 274, 217),
        "Time": (360, 188, 573, 217),
    },
    "65f11987035f8ac3": {  # Lakeridge paediatric feeding and swallowing
        "First name": (111, 304, 235, 318),
        "Last name": (297, 304, 423, 318),
        "Date of birth": (465, 304, 582, 318),
        "Address": (101, 319, 235, 333),
        "City": (267, 319, 423, 333),
        "Province": (478, 319, 582, 333),
        "Postal code": (116, 334, 235, 347),
        "Phone": (278, 334, 423, 347),
    },
    "e7d042166d96ce28": {  # Lakeridge child, youth and family program
        "Legal name": (215, 130, 445, 154),
        "Preferred name": (190, 157, 445, 174),
        "Address": (96, 176, 311, 191),
        "City": (77, 193, 311, 208),
        "Postal code": (380, 193, 586, 208),
        "Phone": (166, 210, 311, 224),
        "Parent or guardian": (142, 335, 311, 349),
        "Relationship": (449, 335, 586, 349),
    },
    "23829348399a6227": {  # Michael Garron extensive needs
        "Last name": (60, 282, 267, 304),
        "First name": (275, 282, 455, 304),
        "Date of birth": (464, 282, 575, 304),
        "Preferred name": (130, 308, 362, 331),
        "Address": (99, 334, 362, 361),
        "City": (116, 364, 267, 395),
        "Province": (314, 364, 362, 395),
        "Postal code": (423, 364, 575, 395),
        "Language": (148, 474, 362, 492),
        "Email": (367, 581, 575, 596),
        "Emergency contact": (93, 663, 267, 688),
        "Phone": (306, 663, 418, 688),
    },
}

# The native field names vary considerably. Reuse a reviewed widget's name
# and exact rectangle, verifying that its field tree and page agree.
_IMAGING = {"Patient name": 9, "Address": 13, "Address line 2": 14, "Cell phone": 17}
_NATIVE = {
    "236cf6b51607ad8a": {
        "Last name": 3,
        "First name": 4,
        "Date of birth": 5,
        "Preferred name": 6,
        "Address": 9,
        "City": 11,
        "Province": 12,
        "Postal code": 13,
        "Preferred language": 26,
        "Email": 36,
        "Emergency contact": 46,
        "Phone": 47,
        "Relationship": 48,
    },
    "81507fb775e6be7f": {
        "Last name": 5,
        "First name": 6,
        "Address": 10,
        "Postal code": 11,
        "Date of birth": 12,
        "Home phone": 13,
        "Cell phone": 14,
        "Email": 15,
    },
    "8dc7bcaac25f8799": {
        "Date": 82,
        "Last name": 40,
        "First name": 41,
        "Date of birth": 2,
        "Address": 3,
        "City and postal code": 4,
        "Parent or guardian": 5,
        "Email": 8,
        "Referral date": 12,
    },
    "dde2df91b62fcb31": {
        "Patient name": 0,
        "Date of birth": 1,
        "Address": 5,
        "City": 6,
        "Postal code": 7,
        "Appointment": 18,
    },
    "c3b3cbc46f8a34c1": {
        "Patient name": 7,
        "Date of birth": 8,
        "Address": 12,
        "City": 13,
        "Postal code": 14,
        "Phone": 15,
        "Alternate phone": 16,
    },
    "30240bb6c6f6fd8e": {
        "Patient name": 4,
        "Address": 6,
        "Parent or guardian": 13,
        "Relationship": 14,
        "Phone": 15,
        "Alternate phone": 16,
        "Email": 17,
        "Second caregiver": 19,
        "Second caregiver phone": 21,
        "Second caregiver email": 23,
    },
    "1eee2108d5349e84": {
        "Patient name": 7,
        "Home phone": 14,
        "Alternate phone": 15,
        "Emergency contact": 19,
        "Emergency phone": 20,
    },
    "1e96923a7d25a328": {
        "Patient name": 0,
        "Address": 4,
        "Phone": 7,
        "Alternate contact": 9,
        "Relationship": 10,
    },
    "826da76030aafc32": {
        "Patient name": 0,
        "Date day": 1,
        "Date month": 2,
        "Date year": 3,
        "Birth day": 4,
        "Birth month": 5,
        "Birth year": 6,
    },
    "dd3560adc2601852": {
        "Patient name": 0,
        "Address": 3,
        "Phone": 4,
        "Contact person": 11,
        "Relationship": 13,
    },
    "e29d7f12afe95e01": {
        "Patient name": 0,
        "Birth day": 1,
        "Birth month": 2,
        "Birth year": 3,
        "Area code": 6,
        "Phone": 7,
    },
    "1e6c465e41671b55": _IMAGING,
    "4fe71dbf8fd314f1": _IMAGING,
    "e41b1e01aa0117df": {
        "Patient name": 2,
        "Address": 6,
        "Address line 2": 7,
        "Appointment time": 8,
        "Arrival time": 9,
    },
    "16afc5727e0085d7": {
        "Patient name": 9,
        "Address": 10,
        "Email": 14,
        "Cell phone": 20,
        "Home phone": 22,
    },
    "4a304b9422c5c40a": _IMAGING,
    "5ec6923dad8fc22a": _IMAGING,
    "b1c1c034c856fb83": {
        "Patient name": 0,
        "Address": 1,
        "Address line 2": 2,
        "Phone": 9,
        "Contact person": 13,
        "Relationship": 14,
        "Language": 19,
    },
    "db6cafb5934014fb": {
        "Patient name": 0,
        "Address": 4,
        "Phone": 8,
        "Alternate phone": 10,
    },
    "aa23df02bb7a99e6": {
        "First name": 0,
        "Middle name": 1,
        "Last name": 2,
        "Address": 9,
        "City": 11,
        "Province": 12,
        "Postal code": 13,
        "Country": 14,
        "Phone": 16,
        "Language": 19,
    },
    "5dc40bebbeac266d": {
        "Patient name": 0,
        "Address": 1,
        "Apartment": 2,
        "City": 3,
        "Province": 4,
        "Postal code": 5,
        "Appointment time": 13,
        "Arrival time": 14,
    },
    "5646faabf8b4b028": {"Patient name": 6, "Phone": 7, "Language": 14},
    "eccfd9ec0deaa98a": {"Patient name": 0, "Phone": 1, "Language": 8},
    "ddcec11429c67aae": {
        "Patient name": 5,
        "Address": 6,
        "Date of birth": 7,
        "Phone": 9,
    },
    "65a2ed9d43b656e0": {"Patient name": 12, "Phone": 18, "Address": 19},
    "c120bfdae0b1459a": {
        "Last name": 5,
        "First name": 6,
        "Address": 7,
        "City": 8,
        "Postal code": 9,
        "Phone": 10,
        "First language": 11,
        "Second language": 12,
    },
    "813e95407264d2d5": _IMAGING,
    "0a8c77a63c48c06d": {
        "Patient name": 0,
        "Address": 6,
        "City": 7,
        "Postal code": 8,
        "Phone": 10,
        "Alternate phone": 12,
    },
    "2f1200e9fcdd2097": {
        "Patient name": 6,
        "Address": 7,
        "Address line 2": 8,
        "Home phone": 15,
        "Alternate phone": 17,
        "Contact person": 20,
        "Contact phone": 22,
    },
    "391c561f26011ad1": {
        "Patient name": 8,
        "Address": 12,
        "City": 13,
        "Province": 14,
        "Postal code": 15,
        "Phone": 16,
        "Emergency contact": 31,
        "Relationship": 32,
    },
    "6747698a7947a99f": {"Patient name": 2, "Phone": 4, "Language": 7},
    "727d2f8456a4699c": {
        "Patient name": 2,
        "Date of birth": 4,
        "Address": 7,
        "Address line 2": 8,
        "Phone": 10,
    },
    "a625b5707bdc2b95": {
        "Last name": 2,
        "First name": 3,
        "Date of birth": 4,
        "Address": 6,
        "City and postal code": 7,
        "Phone": 8,
        "Contact person": 20,
        "Relationship": 21,
        "Contact phone": 22,
    },
    "720bfa0831da8ab3": {
        "Patient name": 2,
        "Date of birth": 6,
        "Address": 8,
        "Phone": 11,
        "Email": 12,
        "Language": 23,
    },
    "db298d1b78c92900": {
        "Patient name": 0,
        "Date of birth": 2,
        "Phone": 4,
        "Referral date": 9,
    },
    "37ae9ef701fe0028": {
        "Patient name": 47,
        "Referral contact phone": 48,
        "Contact person": 13,
        "Home phone": 14,
        "Cell phone": 15,
        "Language": 46,
    },
    "a332e70032e7ae64": {
        "Last name": (2, 0),
        "First name": (2, 1),
        "Date of birth": (2, 3),
        "Phone": (2, 6),
        "Alternate phone": (2, 7),
        "Address": (2, 8),
        "City": (2, 9),
        "Province": (2, 10),
        "Postal code": (2, 11),
    },
    "e5cadeb4b8ad302b": {
        "Last name": 0,
        "First name": 1,
        "Date of birth": 3,
        "Phone": 5,
    },
    "1fe0eac83631f16d": {
        "Last name": 3,
        "First name": 4,
        "Date of birth": 6,
        "Address": 7,
        "City": 8,
        "Postal code": 9,
        "Home phone": 10,
        "Alternate phone": 11,
    },
    "e0d678b9a9410368": {
        "Last name": 0,
        "First name": 1,
        "Date of birth": 4,
        "Address": 5,
        "Apartment": 6,
        "City": 7,
        "Province": 8,
        "Postal code": 9,
        "Phone": 10,
        "Evening phone": 11,
        "Cell phone": 12,
    },
    "df38607c78f4cd8f": {
        "Patient name": 48,
        "Address": 52,
        "Postal code": 54,
        "City": 55,
        "Date of birth": 56,
        "Alternate phone": 68,
    },
    "b81847c63f6f3666": {
        "Patient name": 0,
        "Date of birth": 1,
        "Address": 2,
        "City": 3,
        "Postal code": 4,
        "Phone": 5,
    },
}
_BANNER = 18


def _reader(pdf):
    try:
        reader = PdfReader(BytesIO(pdf))
        if reader.is_encrypted or not 1 <= len(reader.pages) <= 16:
            raise ValueError("Unsupported document.")
        if (
            "/AcroForm" in reader.root_object
            and "/XFA" in reader.root_object["/AcroForm"]
        ):
            raise ValueError("Unsupported form type.")
        for page in reader.pages:
            if page.rotation or not (
                240 <= page.cropbox.width <= 1600 and 240 <= page.cropbox.height <= 1600
            ):
                raise ValueError("Unsupported page geometry.")
        return reader
    except (PyPdfError, OSError, TypeError, KeyError) as exc:
        raise ValueError("Cannot read this form.") from exc


def _widgets(reader):
    fields = reader.get_fields() or {}
    if any(f.get("/FT") == "/Sig" and f.get("/V") for f in fields.values()):
        raise ValueError("Signed forms cannot be used.")
    if any(
        f.get("/FT") == "/Tx" and str(f.get("/V", "")).strip() for f in fields.values()
    ):
        raise ValueError("Only blank templates may be imported.")
    widgets = {}
    for number, page in enumerate(reader.pages, 1):
        for index, ref in enumerate(page.annotations or []):
            widget = ref.get_object()
            if (
                widget.get("/Subtype") != "/Widget"
                or widget.get_inherited("/FT") != "/Tx"
            ):
                continue
            parent = widget if "/T" in widget else widget["/Parent"]
            name = str(parent.get("/T", ""))
            field = fields.get(name)
            # Reject ambiguous/orphaned widgets rather than fabricating a second field.
            if not field or field.indirect_reference != parent.indirect_reference:
                continue
            if str(field.get("/V", "")).strip() or widget.get("/F", 0) & 34:
                continue
            rect = list(map(float, widget["/Rect"]))
            widgets[(number, index)] = (name, rect)
    return widgets


def _native(reader, key):
    widgets = _widgets(reader)
    indexes = _NATIVE.get(key)
    if indexes is None:
        # Exact, role-specific public field names for small synthetic fixtures.
        names = {
            "Patient Name": "Patient name",
            "Patient First Name": "First name",
            "Patient Last Name": "Last name",
            "Date of Birth": "Date of birth",
            "Appointment Date": "Appointment date",
        }
        indexes = {
            names[name]: position
            for position, (name, _) in widgets.items()
            if name in names
        }
    result = {}
    for label, pos in indexes.items():
        number, index = pos if isinstance(pos, tuple) else (1, pos)
        if (number, index) not in widgets:
            raise ValueError("An expected hospital widget is missing.")
        name, rect = widgets[(number, index)]
        if name in {item[1] for item in result.values()}:
            raise ValueError("Ambiguous hospital widget.")
        result[label] = [number, name, rect]
    return result


def scan(pdf: bytes, entry: dict) -> dict:
    """Map the exact hospital source once, without populating any patient fields."""
    digest = sha256(pdf).hexdigest()
    if entry.get("sha256", digest) != digest:
        raise ValueError("Unexpected hospital form revision.")
    reader = _reader(pdf)
    key = digest[:16]
    if key in _FLAT:
        box = reader.pages[0].cropbox
        x, y = float(box.left), float(box.top)
        layout = {
            label: [1, label, [x + l, y - b, x + r, y - t]]
            for label, (l, t, r, b) in _FLAT[key].items()
        }
    else:
        layout = _native(reader, key)
    if not 1 <= len(layout) <= 16:
        raise ValueError("No reviewed fields in this template.")
    for number, _, (l, b, r, t) in layout.values():
        box = reader.pages[number - 1].cropbox
        if not (
            box.left <= l < r <= box.right
            and box.bottom <= b < t <= box.top
            and r - l >= 20
            and t - b >= 8
        ):
            raise ValueError("An editable field does not fit its page.")
    return {
        "source_sha256": digest,
        "layout": layout,
        "fields": dict.fromkeys(layout, ""),
        "pages": len(reader.pages),
        "fieldPages": [row[0] for row in layout.values()],
    }


def _font_size(value, rect):
    if (
        not isinstance(value, str)
        or len(value) > 200
        or (value and not value.isprintable())
    ):
        raise ValueError("Use a single line of text.")
    try:
        value.encode("cp1252")
    except UnicodeEncodeError as exc:
        raise ValueError("Character unsupported by the PDF font.") from exc
    x, b, r, t = rect
    with _typesetter:
        width = stringWidth(value, "Helvetica", 1)
    size = min(14, (t - b) * 0.72, (r - x - 6) / max(1, width))
    if not isfinite(size) or size < 5.5:
        raise ValueError("Text exceeds this field.")
    return round(size, 2)


def _add_sheet(writer, page, font):
    # Copy only page graphics. Never import catalog actions, attachments, page
    # actions or ancestor dictionaries from a third-party blank.
    keep = {
        "/Type",
        "/MediaBox",
        "/CropBox",
        "/Resources",
        "/Contents",
        "/Group",
        "/Parent",
    }
    out = writer.add_page(page, excluded_keys=[k for k in page if k not in keep])
    box = out.cropbox
    top = float(box.top)
    left = float(box.left)
    box.top = top + _BANNER
    out.mediabox.top = max(float(out.mediabox.top), float(box.top))
    resources = out["/Resources"]
    if "/Font" not in resources:
        resources[NameObject("/Font")] = DictionaryObject()
    resources["/Font"][NameObject("/FlorenceDemo")] = font
    # Add the notice in new space, never over existing labels or fields.
    banner = DecodedStreamObject()
    banner.set_data(
        (
            f"q 0.43 0.13 0.06 rg {left:.3f} {top:.3f} {float(box.width):.3f} {_BANNER} re f "
            f"BT 1 g /FlorenceDemo 9 Tf {left + 10:.3f} {top + 6:.3f} Td "
            "(FLORENCE DEMO    /    FICTIONAL DATA ONLY    /    DO NOT SUBMIT OR USE FOR CARE) Tj ET Q\n"
        ).encode("ascii")
    )
    streams = ArrayObject([writer._add_object(banner)])
    if "/Contents" in out:
        data = out["/Contents"]
        streams.extend(
            data if isinstance(data, ArrayObject) else [data.indirect_reference]
        )
    out[NameObject("/Contents")] = streams
    return out


def _verify(pdf, record):
    reader = _reader(pdf)
    fields = reader.get_fields() or {}
    expected = {record["layout"][k][1]: v for k, v in record["fields"].items()}
    seen = set()
    if fields.keys() != expected.keys() or len(reader.pages) != record["pages"]:
        raise ValueError("Unexpected output fields or pages.")
    for page in reader.pages:
        for ref in page.annotations or []:
            widget = ref.get_object()
            name = widget.get("/T")
            if (
                name not in expected
                or name in seen
                or widget.get("/FT") != "/Tx"
                or "/A" in widget
                or "/AA" in widget
                or fields[name].indirect_reference != ref
                or fields[name].get("/V") != expected[name]
                or widget.get("/V") != expected[name]
                or not widget["/AP"]["/N"].get_data()
            ):
                raise ValueError("The field appearance or value is missing.")
            seen.add(name)
    for label, (page, name, rect) in record["layout"].items():
        field = fields[name].indirect_reference.get_object()
        if (
            field.raw_get("/P") != reader.pages[page - 1].indirect_reference
            or any(
                abs(float(a) - b) > 0.01
                for a, b in zip(field["/Rect"], rect, strict=True)
            )
            or bool(field.get("/Ff", 0) & 1) != (label in record.get("locked", []))
        ):
            raise ValueError("The exported widget no longer matches its template.")
    if seen != expected.keys():
        raise ValueError("A widget is missing.")


def render(record: dict, original_pdf: bytes) -> bytes:
    """Make a new interactive demo copy from the immutable blank and reviewed fields."""
    if record["source_sha256"] != sha256(original_pdf).hexdigest() or list(
        record["fields"]
    ) != list(record["layout"]):
        raise ValueError("The form does not match its source.")
    reader = _reader(original_pdf)
    writer = PdfWriter()
    font = writer._add_object(
        DictionaryObject(
            {
                NameObject(k): NameObject(v)
                for k, v in {
                    "/Type": "/Font",
                    "/Subtype": "/Type1",
                    "/BaseFont": "/Helvetica",
                    "/Encoding": "/WinAnsiEncoding",
                }.items()
            }
        )
    )
    refs = ArrayObject()
    form = DictionaryObject(
        {
            NameObject("/Fields"): refs,
            NameObject("/DR"): DictionaryObject(
                {NameObject("/Font"): DictionaryObject({NameObject("/Helv"): font})}
            ),
            NameObject("/DA"): TextStringObject("/Helv 10 Tf 0 g"),
        }
    )
    writer.root_object[NameObject("/AcroForm")] = writer._add_object(form)
    for page in reader.pages:
        _add_sheet(writer, page, font)
    values = {}
    for label, value in record["fields"].items():
        number, name, rect = record["layout"][label]
        size = _font_size(value, rect)
        widget = writer.add_annotation(
            number - 1,
            {
                "/Type": "/Annot",
                "/Subtype": "/Widget",
                "/Rect": RectangleObject(rect),
                "/F": NumberObject(4),
                "/FT": "/Tx",
                "/Ff": NumberObject(1 if label in record.get("locked", []) else 0),
                "/T": TextStringObject(name),
                "/TU": TextStringObject(label),
                "/DA": TextStringObject(f"/Helv {size} Tf 0.03 0.17 0.26 rg"),
                "/Border": [0, 0, 0],
            },
        )
        refs.append(widget.indirect_reference)
        values[name] = value
    writer.update_page_form_field_values(None, values, auto_regenerate=False)
    output = BytesIO()
    writer.write(output)
    pdf = output.getvalue()
    _verify(pdf, record)
    return pdf


def preview(pdf: bytes, record: dict, page: int = 1) -> dict:
    """Render a specific page from the actual stored/proposed PDF."""
    if type(page) is not int or not 1 <= page <= record["pages"]:
        raise ValueError("Unknown page.")
    source = sha256(pdf).hexdigest() == record["source_sha256"]
    if source and any(record["fields"].values()):
        raise ValueError("The source is blank.")
    if not source:
        _verify(pdf, record)
    with _pdfium:
        try:
            with pdfium.PdfDocument(pdf) as doc:
                if not source:
                    doc.init_forms()
                if len(doc) != record["pages"]:
                    raise ValueError("Unexpected page count.")
                sheet = doc[page - 1]
                x, y, right, top = sheet.get_bbox()
                w, h = right - x, top - y
                bitmap = sheet.render(scale=2, draw_annots=True)
                try:
                    image = bitmap.to_pil().copy()
                finally:
                    bitmap.close()
        except pdfium.PdfiumError as exc:
            raise ValueError("Cannot render this page.") from exc
    stream = BytesIO()
    image.save(stream, "PNG", compress_level=2)
    boxes = []
    for label in record["fields"]:
        n, _, (l, b, r, t) = record["layout"][label]
        boxes.append(
            [(l - x) / w, (top - t) / h, (r - l) / w, (t - b) / h]
            if n == page
            else None
        )
    return {
        "image": b64encode(stream.getvalue()).decode("ascii"),
        "boxes": boxes,
        "pages": record["pages"],
        "page": page,
        "fieldPages": record["fieldPages"],
    }
