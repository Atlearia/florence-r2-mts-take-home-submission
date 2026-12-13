"""Single-page, searchable revisions of Florence's five fictional PDF layouts.

The caller supplies a server-authorized fixture and its edited field values.
No paths, markup, commands or formatting instructions come from editable text.
"""

import re
from base64 import b64encode
from contextlib import contextmanager
from datetime import date
from functools import cache
from io import BytesIO
from pathlib import Path
from threading import Lock

import pypdfium2 as pdfium
from reportlab import __file__ as reportlab_path
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

_WIDTH, _HEIGHT = 612, 792
_INK, _TEXT, _GREY = "#172D3C", "#203240", "#455B69"
_COLORS = {
    "visit": "#11645F",
    "referral": "#473659",
    "discharge": "#15495F",
    "therapy": "#1D5D49",
    "school": "#2B4780",
}
# Field sequence is part of the fixture format, independent of JSON object ordering.
_KEYS = {
    "visit": (
        "Visit type",
        "History from",
        "Subjective",
        "Objective",
        "Assessment",
        "Plan",
    ),
    "referral": (
        "Service requested",
        "Priority and type",
        "Consult question",
        "Relevant history",
        "Current management",
        "Records and gaps",
        "Booking needs",
        "Referral status",
    ),
    "discharge": (
        "Admission",
        "Destination",
        "Reason for stay",
        "Course and function",
        "Medication review",
        "Home support",
        "Follow-up visits",
        "Outstanding results",
    ),
    "therapy": (
        "Diagnosis",
        "Schedule",
        "Participation goal",
        "Baseline findings",
        "Measurable goal",
        "Planned sessions",
        "Access and equipment",
        "Next review",
    ),
    "school": (
        "School year",
        "Contact order",
        "Health and access",
        "Student preference",
        "Daily arrangements",
        "Transport and trips",
        "Home communication",
        "Review and sign-off",
    ),
}
# ReportLab shares registered fonts. PDFium cannot run concurrently, even on separate files.
_typesetter = Lock()
_pdfium = Lock()


@cache
def _fonts():
    # Match the Windows fixture generator. ReportLab's bundled Vera works off Windows.
    folder = Path("C:/Windows/Fonts")
    fallback = Path(reportlab_path).parent / "fonts"
    for face, name in (
        ("reg", "segoeui"),
        ("bold", "segoeuib"),
        ("med", "seguisb"),
        ("heavy", "georgiab"),
        ("mono", "consola"),
    ):
        path = folder / (name + ".ttf")
        if not path.is_file():
            path = fallback / (
                "VeraBd.ttf" if face in ("bold", "heavy") else "Vera.ttf"
            )
        pdfmetrics.registerFont(TTFont("Florence-" + face, str(path)))


def _date(text):
    try:
        day = date.fromisoformat(text)
    except ValueError:
        raise ValueError("Use a date in YYYY-MM-DD format.") from None
    if day.isoformat() != text:
        raise ValueError("Use a date in YYYY-MM-DD format.")
    month = [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "May",
        "Jun",
        "Jul",
        "Aug",
        "Sep",
        "Oct",
        "Nov",
        "Dec",
    ][day.month - 1]
    return f"{day.day:02} {month} {day.year:04}"


def _fields(record):
    template = record["template"]
    keys = _KEYS.get(template)
    if (
        record.get("synthetic") is not True
        or not keys
        or set(record["fields"]) != set(keys)
        or type(record["revision"]) is not int
        or record["revision"] < 1
    ):
        raise ValueError("Unknown form or revision.")
    fields = {}
    for key in keys:
        value = record["fields"][key]
        if (
            not isinstance(value, str)
            or len(value) > 4096
            or not value.replace("\n", "").isprintable()
        ):
            raise ValueError("Use printable text that fits the page.")
        if not value.strip():
            value = "[Blank]"
        elif key == "Admission":
            value = _date(value)
        fields[key] = value
    return fields


def _width(value, font, size):
    return pdfmetrics.stringWidth(value, "Florence-" + font, size)


def _wrap(value, width, size):
    lines = []
    for paragraph in value.split("\n"):
        line = ""
        for word in paragraph.split(" "):
            joined = line + " " + word if line else word
            if _width(joined, "reg", size) > width:
                lines.append(line)
                line = word
            else:
                line = joined
        lines.append(line)
    return lines


def _fit(values, widths, room, max_size):
    for points in range(round(max_size * 10), 94, -1):
        size = points / 10
        lead = size * 1.355
        rows = [_wrap(v, w, size) for v, w in zip(values, widths, strict=True)]
        spare = room - sum(map(len, rows)) * lead
        if spare >= 0 and all(
            _width(line, "reg", size) <= w
            for row, w in zip(rows, widths)
            for line in row
        ):
            return size, lead, rows, spare / len(rows)
    raise ValueError("Shorten the field to fit the one-page form.")


class _Sheet:
    """All template coordinates use points from the top left of a US Letter page."""

    def __init__(self, canvas, record):
        self.canvas = canvas
        self.r = record
        self.fields = _fields(record)
        self.template = record["template"]
        self.accent = _COLORS[self.template]
        self.day = _date(record["event_at"][:10]) + "  " + record["event_at"][11:16]

    def box(self, x, y, w, h, color):
        self.canvas.setFillColor(HexColor(color))
        self.canvas.rect(x, _HEIGHT - y - h, w, h, stroke=0, fill=1)

    def text(
        self, x, y, value, font="reg", size=11.5, color=_TEXT, limit=None, right=False
    ):
        face = "Florence-" + font
        glyphs = pdfmetrics.getFont(face).face.charToGlyph
        if any(not glyphs.get(ord(c)) for c in value):
            raise ValueError("A character is unavailable in the form font.")
        width = _width(value, font, size)
        if limit and width > limit:
            size *= limit / width
            if size < 8.9:
                raise ValueError("Shorten this field to fit the form.")
            width = limit
        if right:
            x -= width
        if x < 24 or x + width > _WIDTH - 24 or y > 770:
            raise ValueError("This text does not fit the form.")
        self.canvas.setFillColor(HexColor(color))
        self.canvas.setFont(face, size)
        self.canvas.drawString(x, _HEIGHT - y, value)

    def pair(self, x, y, key, value, width, color, size=11.3, font="med"):
        self.text(x, y, key.upper(), "bold", 8.9, color, width)
        self.text(x, y + 17, value, font, size, _TEXT, width)

    def heading(self):
        r, t, a = self.r, self.template, self.accent
        title, doc, focus = r["document_type"], r["document_id"], r["focus"]
        (key1, v1), (key2, v2) = list(self.fields.items())[:2]
        self.text(
            42,
            42,
            r["organization"],
            "heavy" if t == "school" else "bold",
            12.2,
            a,
            350,
        )
        self.text(
            570,
            42,
            "FICTIONAL   /   TEST DATA ONLY",
            "bold",
            9.3,
            "#872F28",
            right=True,
        )
        if t == "referral":
            self.box(42, 57, 528, 45, a)
            self.text(56, 87, title, "bold", 20, "#FFFFFF", 375)
            self.text(556, 85, doc, "mono", 12, "#FFFFFF", 100, True)
        else:
            self.box(
                42,
                54 if t == "discharge" else 55,
                528,
                1.4 if t in ("discharge", "school") else 2,
                a,
            )
            if t == "discharge":
                self.text(42, 87, title, "bold", 22.5, a, 415)
                self.text(570, 86, doc, "mono", 12, a, 100, True)
                self.text(42, 108, focus, "med", 12.3, _GREY, 528)
            elif t == "visit":
                self.text(42, 89, title, "heavy", 23, _INK, 390)
                self.text(570, 87, "SOAP   /   " + doc, "med", 11, a, 125, True)
            elif t == "school":
                self.text(42, 87, title, "heavy", 22, _INK, 274)
                self.text(570, 84, v1, "med", 11.8, a, 242, True)
            else:
                self.text(42, 87, title, "bold", 22, "#163D34", 410)
                self.text(570, 84, doc, "mono", 12, _GREY, 100, True)

        name = r["given_name"] + " " + r["family_name"]
        dob = _date(r["birth_date"]) + f"  ({r['age_at_event']} yr)"
        if t == "discharge":
            self.pair(42, 132, "Patient", name, 213, a, 12.4, "bold")
            self.pair(266, 132, "Birth date", dob, 163, a)
            self.pair(442, 132, "Record ID", r["subject_id"], 117, a)
            self.box(42, 162, 528, 52, "#EDF3F5")
            self.pair(54, 181, key1, v1, 116, a)
            self.pair(188, 181, "Discharge", self.day, 110, a)
            self.pair(319, 181, key2, v2, 242, a)
            for x in (172, 302):
                self.box(x, 172, 0.65, 32, "#9CB1B9")
            return
        y, person, when = {
            "visit": (114, "Patient", "Visit"),
            "referral": (126, "Patient", "Prepared"),
            "school": (113, "Student", "Plan date"),
            "therapy": (113, "Client", "Evaluation"),
        }[t]
        self.pair(42, y, person, name, 174, a, 12, "bold")
        self.pair(223, y, "Birth date", dob, 131, a)
        self.pair(363, y, "Record ID", r["subject_id"], 91, a)
        self.pair(460, y, when, self.day, 110, a, 11.1)
        self.box(
            42,
            {"visit": 145, "referral": 158}.get(t, 146),
            528,
            0.65,
            "#725678" if t == "referral" else "#BBC9CF",
        )
        if t == "visit":
            self.pair(42, 165, key1, v1, 219, _GREY)
            self.pair(274, 165, key2, v2, 290, _GREY)
            self.box(42, 198, 528, 37, "#E9F3F0")
            self.text(56, 222, focus, "med", 14, a, 503)
        elif t == "referral":
            self.pair(52, 176, key1, v1, 283, a, 12.1, "bold")
            self.pair(358, 176, key2, v2, 207, a, 11.5)
            self.box(345, 158, 0.6, 49, "#725678")
            self.box(42, 207, 528, 0.65, "#725678")
            self.text(42, 232, focus, "bold", 14.6, a, 528)
        elif t == "therapy":
            self.pair(42, 165, key1, v1, 262, a, 11)
            self.pair(315, 165, key2, v2, 255, a, 11)
            self.text(42, 216, focus, "heavy", 15.5, "#163D34", 528)
        else:
            self.text(42, 168, key2, "bold", 10.5, a, 87)
            self.text(132, 168, v2, "med", 11.5, _TEXT, 293)
            self.text(570, 168, doc, "mono", 11, _GREY, 120, True)
            self.box(42, 184, 528, 37, "#EAF0FA")
            self.text(55, 208, focus, "bold", 14.2, a, 502)

    def body(self):
        t, a = self.template, self.accent
        # Width per section, first baseline area, vertical room excluding headings and gaps.
        widths, y, room, largest = {
            "visit": ([489] * 4, 247, 298, 12.7),
            "referral": ([378] * 6, 247, 349, 11.6),
            "discharge": ([516] * 6, 228, 291, 12),
            "school": ([487] * 6, 235, 291, 11.9),
            "therapy": ([498, 371, 498, 371, 371, 371], 232, 317, 11.7),
        }[t]
        keys = list(self.fields)[2:]
        size, lead, rows, gap = _fit(
            [self.fields[k] for k in keys], widths, room, largest
        )
        for i, (key, row) in enumerate(zip(keys, rows)):
            height = len(row) * lead
            color = _TEXT
            if t == "school":
                accent = "#603E64" if i in (1, 5) else a
                self.text(42, y + 15, f"{i + 1:02d}", "bold", 11, accent)
                self.text(76, y + 15, key, "bold", 12, accent)
                x, top = 76, y + 33
                height += 30 + gap
            elif t == "visit":
                if i:
                    self.box(81, y - 6, 489, 0.65, "#BBC9CF")
                self.box(42, y + 1, 24, 24, a)
                self.text(
                    54 - _width(key[0], "bold", 13) / 2,
                    y + 18,
                    key[0],
                    "bold",
                    13,
                    "#FFFFFF",
                )
                self.text(81, y + 15, key, "bold", 12, a)
                x, top = 81, y + 35
                height += 28 + min(32, 12 + gap)
            elif t == "referral":
                height += 18 + gap
                self.box(42, y, 130, height, "#F1EFF4" if i < 5 else "#E6DEEC")
                if i == 5:
                    self.box(172, y, 398, height, "#F7F5F8")
                self.box(42, y, 528, 0.65, "#B3A8BC")
                x, top = 183, y + 20 + gap / 2
                self.text(51, top, key, "med", 10.9, a, 118)
                self.box(42, y + height, 528, 0.65, "#B3A8BC")
            elif t == "discharge":
                if i == 3:
                    self.box(42, y - 6, 528, 0.65, "#D0B299")
                self.text(42, y + 13, key, "bold", 12, a if i < 3 else "#97500E")
                x, top = 42, y + 32
                height += 31 + gap
            elif i in (0, 2):
                height += 38 + gap
                self.box(42, y, 528, height, "#E6F1EB" if i == 2 else "#F1F5F3")
                self.box(42, y, 3, height, a)
                self.text(56, y + 18 + gap * 0.4, key.upper(), "bold", 9.5, a)
                x, top, color = 56, y + 36 + gap * 0.4, "#163D34"
                height += 5
            else:
                if i > 3:
                    self.box(42, y, 528, 0.65, "#BBC9CF")
                x, top = 190, y + 17 + gap / 2
                self.text(42, top, key, "med", 11.3, a, 140)
                height += 17 + gap
            for n, line in enumerate(row):
                if line.strip():
                    self.text(x, top + n * lead, line, "reg", size, color)
            y += height

    def footer(self):
        r = self.r
        recorded = r["recorded_at"]
        role = ("Source · " if r["revision"] > 1 else "") + r["author_role"]
        time_label = "Original " if r["revision"] > 1 else "Recorded "
        self.box(42, 720, 528, 1, self.accent)
        self.text(42, 739, role + "   /   " + r["author_id"], "med", 10, _INK, 277)
        self.text(
            570,
            739,
            time_label + _date(recorded[:10]) + " at " + recorded[11:16] + " ET",
            "reg",
            10,
            _GREY,
            245,
            True,
        )
        self.text(
            42,
            760,
            "Simulation only. Do not use for care or submit as a real form.",
            "reg",
            9.2,
            _GREY,
            332,
        )
        self.text(
            570,
            760,
            f"{r['document_id']}    /    Rev {r['revision']}    /    1 of 1",
            "med",
            9.4,
            self.accent,
            183,
            True,
        )


def render(record: dict) -> bytes:
    """Typeset one revision in memory with literal fields and a stable byte representation."""
    output = BytesIO()
    with _typesetter:
        _fonts()
        canvas = Canvas(
            output,
            pagesize=(_WIDTH, _HEIGHT),
            invariant=1,
            pageCompression=1,
            lang="en-CA",
        )
        form = _Sheet(canvas, record)
        canvas.setTitle(
            record["document_id"]
            + " | "
            + record["document_type"]
            + " | Fictional test data"
        )
        canvas.setAuthor("Florence synthetic fixtures")
        canvas.setSubject("Fictional care record for software tests only")
        canvas.setCreator("Florence")
        form.heading()
        form.body()
        form.footer()
        canvas.showPage()
        canvas.save()
    return output.getvalue()


def _boxes(page, record):
    """Map each approved field back to its actual PDF lines, including reflowed edits."""
    fields = _fields(record)
    template = record["template"]
    text = page.get_textpage()
    objs = list(page.get_objects(filter=[pdfium.raw.FPDF_PAGEOBJ_TEXT], textpage=text))
    parts = [" ".join(o.extract().split()) for o in objs]
    name_index = 6 if template == "discharge" else 5
    if (
        len(parts) < 21
        or parts[0] != record["organization"]
        or parts[1] != "FICTIONAL / TEST DATA ONLY"
        or parts[2] != record["document_type"]
        or parts[name_index] != f"{record['given_name']} {record['family_name']}"
        or parts[name_index + 2]
        != f"{_date(record['birth_date'])} ({record['age_at_event']} yr)"
        or parts[name_index + 4] != record["subject_id"]
        or parts[-1] != f"{record['document_id']} / Rev {record['revision']} / 1 of 1"
    ):
        raise ValueError("The form does not match this record.")
    # The two editable header values have fixed positions in the five known templates.
    # Remaining values are sequential, with one PDF text object per wrapped line.
    indices = {"discharge": (12, 16), "school": (3, 13)}.get(template, (13, 15))
    cursor = 16 if template == "school" else 17
    boxes = {}
    for i, (label, value) in enumerate(fields.items()):
        if i < 2:
            start = indices[i]
            end = start + 1
        else:
            if template in ("visit", "school"):
                cursor += 1  # Section number or SOAP letter
            if cursor >= len(parts) or parts[cursor].casefold() != label.casefold():
                raise ValueError("Could not locate this field.")
            start = end = cursor + 1
            expected = " ".join(value.split())
            while end < len(parts) - 4 and len(" ".join(parts[start:end])) < len(
                expected
            ):
                end += 1
            cursor = end
        if " ".join(parts[start:end]) != " ".join(value.split()):
            raise ValueError("The PDF text does not match the field.")
        left, bottom, right, top = zip(*(o.get_bounds() for o in objs[start:end]))
        x, y = min(left) - 3, _HEIGHT - max(top) - 3
        boxes[label] = [
            x / _WIDTH,
            y / _HEIGHT,
            (max(right) + 3 - x) / _WIDTH,
            (_HEIGHT - min(bottom) + 3 - y) / _HEIGHT,
        ]
    if cursor != len(parts) - 4:
        raise ValueError("Unexpected text in this form.")
    return [boxes[k] for k in record["fields"]]


@contextmanager
def _checked_page(pdf, record):
    with _pdfium:
        try:
            with pdfium.PdfDocument(pdf) as doc:
                if len(doc) != 1 or doc.get_page_size(0) != (_WIDTH, _HEIGHT):
                    raise ValueError("Expected one Letter page.")
                page = doc[0]
                yield page, _boxes(page, record)
        except pdfium.PdfiumError:
            raise ValueError("Cannot preview this form.") from None


def validate(pdf: bytes, record: dict) -> None:
    """Verify a seed attachment against its structured fields before importing it."""
    with _checked_page(pdf, record):
        pass


_MONTH_DAY = re.compile(
    r"\b(?:January|February|March|April|May|June|July|August|September|October|November|December) "
    r"(?:[12]?\d|3[01])\b"
)


def _date_areas(page, fields, boxes):
    """Locate unambiguous printed dates inside the authorized field rectangles."""
    text = page.get_textpage()
    dates = []
    for i, (value, (x, y, w, h)) in enumerate(zip(fields.values(), boxes, strict=True)):
        for day in dict.fromkeys(_MONTH_DAY.findall(value)):
            search = text.search(day, match_case=True, match_whole_word=True)
            while hit := search.get_next():
                start, count = hit
                left, bottom, right, top = zip(
                    *(text.get_charbox(k) for k in range(start, start + count))
                )
                a, b = min(left) / _WIDTH, 1 - max(top) / _HEIGHT
                c, d = max(right) / _WIDTH, 1 - min(bottom) / _HEIGHT
                if x <= a < c <= x + w and y <= b < d <= y + h and d - b < 0.025:
                    dates.append(
                        {
                            "index": i,
                            "text": day,
                            "box": [a - 0.005, b - 0.004, c - a + 0.01, d - b + 0.008],
                        }
                    )
    return dates


def preview(pdf: bytes, record: dict) -> dict:
    """Rasterize the exact attached PDF, returning normalized, top-left field rectangles."""
    with _checked_page(pdf, record) as (page, boxes):
        dates = _date_areas(page, record["fields"], boxes)
        bitmap = page.render(scale=2)
        try:
            image = bitmap.to_pil().copy()
        finally:
            bitmap.close()
    output = BytesIO()
    image.save(output, format="PNG", compress_level=2)
    return {
        "image": b64encode(output.getvalue()).decode("ascii"),
        "boxes": boxes,
        "dateAreas": dates,
    }
