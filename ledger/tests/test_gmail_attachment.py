"""Offline cross-checks for the browser exporter and the local attachment validator."""

import base64
import io
import json
from pathlib import Path
import subprocess
import sys
import unittest
import zipfile

LEDGER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(LEDGER))
from gmail_attachment import checked_attachment


def browser_form(title, fields):
    """Run the actual client exporter, without a browser, network or saved fixture."""
    script = """
        const fs = require('node:fs'), vm = require('node:vm');
        for (const name of ['base.js', 'download.js'])
            vm.runInThisContext(fs.readFileSync(name, 'utf8'));
        process.stdout.write(documentBase64(JSON.parse(fs.readFileSync(0, 'utf8'))));
    """
    form = {"title": title, "fields": fields}
    form["base64"] = subprocess.check_output(
        ["node", "-e", script], cwd=LEDGER, input=json.dumps(form).encode()
    ).decode("ascii")
    return form


class AttachmentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.form = browser_form(
            "Letter to doctor",
            [
                ["Name", "Kit Rowan"],
                ["Caregiver", "Sam Rowan"],
                ["Letter", 'A & B <w:instrText/> "quotes"\r\n\t\nÉté 東京 🎨\rKit’s letter.'],
            ],
        )
        cls.word = base64.b64decode(cls.form["base64"], validate=True)

    def test_returns_exact_reviewed_bytes(self):
        self.assertEqual(checked_attachment(self.form), self.word)
        form = browser_form("School form", [["Name", "Kit Rowan"], ["Prefers", "Large print"]])
        self.assertEqual(checked_attachment(form), base64.b64decode(form["base64"]))

    def test_different_or_missing_review(self):
        for change in (
            {"title": "School form"},
            {"fields": list(reversed(self.form["fields"]))},
            {"fields": self.form["fields"][:-1] + [["Letter", "An edited answer"]]},
            {"fields": [["Name", ""]]},
            {"fields": [["Name", "\x00"]]},
            {"fields": [["Name", "\ud800"]]},
            {"fields": [None]},
            {"fields": []},
            {"fields": {}},
            {"filename": "other.docx"},
            {"base64": None},
            {"base64": "A" * (512 * 1024 + 1)},
            {"base64": self.form["base64"] + "\n"},
            {"base64": "not-a-document"},
        ):
            with self.subTest(key=next(iter(change))), self.assertRaises(ValueError):
                checked_attachment({**self.form, **change})

    def test_rejects_changed_bytes_even_in_metadata(self):
        for data in (
            self.word + b"extra",
            self.word[:-1],
            self.word.replace(b'9C321E', b'FFFFFF', 1),
            self.word.replace(b'Kit Rowan', b'Kit Other', 1),
            self.word.replace(b'word/document.xml', b'word/otherdoc.xml', 1),
            self.word[:10] + b"\x01" + self.word[11:],
        ):
            self.assertNotEqual(data, self.word)
            with self.assertRaises(ValueError):
                checked_attachment({**self.form, "base64": base64.b64encode(data).decode()})

    def test_rejects_extra_zip_parts_and_valid_but_different_word_xml(self):
        for extra in (True, False):
            buffer = io.BytesIO()
            with zipfile.ZipFile(io.BytesIO(self.word)) as source, zipfile.ZipFile(buffer, "w") as out:
                for info in source.infolist():
                    data = source.read(info)
                    if not extra and info.filename == "word/document.xml":
                        data = data.replace(b"</w:body>", b"<w:p/></w:body>")
                    out.writestr(info, data)
                    info.external_attr = 0
                if extra:
                    out.writestr("word/extra.txt", "Unreviewed data")
            with self.assertRaises(ValueError):
                checked_attachment({**self.form, "base64": base64.b64encode(buffer.getvalue()).decode()})


if __name__ == "__main__":
    unittest.main()
