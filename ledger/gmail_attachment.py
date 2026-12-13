"""Accept only the exact Word document rendered from reviewed Ledger fields."""

import base64
import hashlib
import html
import io
import re
import zipfile


# The four static entries from download.js, in order, with UTF-8 sizes and SHA-256.
# Refresh these only after reviewing a deliberate change to the Word template.
_PARTS = (
    ("[Content_Types].xml", 471, "9ca018a31a3ecaeeed42b8ce0fcb1de47995a1b705f85d6bc2aea5f9c68ba981"),
    ("_rels/.rels", 254, "4e135846f28d9d5883ca587c1fe30238687562f01bd8a3e97eb32acf442d98f9"),
    ("word/_rels/document.xml.rels", 239, "9caa5bc925fa1b70c2811c90668fa9dde78afc176f3194649571534f0bb9e278"),
    ("word/styles.xml", 1421, "eadcb2ce5506166b446fa61b35ec15c41c98d394884370183d53dd2454bbaa8b"),
)


def _paragraph(style, text):
    if (
        not isinstance(text, str)
        or len(text) > 8192
        or not re.search(r"[^\s\ufeff]", text)
        or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", text)
    ):
        raise ValueError("Invalid document field")
    content = html.escape(text, quote=False).replace('"', "&quot;")
    content = re.sub(r"\r\n?|\n", '</w:t><w:br/><w:t xml:space="preserve">', content)
    content = content.replace("\t", '</w:t><w:tab/><w:t xml:space="preserve">')
    return (
        f'<w:p><w:pPr><w:pStyle w:val="{style}"/></w:pPr><w:r>'
        f'<w:t xml:space="preserve">{content}</w:t></w:r></w:p>'
    )


def _document(title, fields):
    if not isinstance(fields, list) or not 1 <= len(fields) <= 32:
        raise ValueError("Invalid document fields")
    paragraphs = [_paragraph("Subtitle", "Florence"), _paragraph("Title", title)]
    for pair in fields:
        if not isinstance(pair, list) or len(pair) != 2:
            raise ValueError("Invalid document field")
        paragraphs.extend((_paragraph("Heading1", pair[0]), _paragraph("Normal", pair[1])))
    return (
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:body>' + "".join(paragraphs) + '</w:body></w:document>'
    ).encode("utf-8")


def _write(archive, name, data):
    # Match the client ZIP writer's DOS metadata, no compression and fixed epoch.
    entry = zipfile.ZipInfo(name)
    entry.create_system = 0
    archive.writestr(entry, data)
    entry.external_attr = 0


def checked_attachment(form: dict) -> bytes:
    """Check the encoding and all bytes after the caller validates the allowed template."""
    if not isinstance(form, dict) or set(form) != {"title", "fields", "base64"}:
        raise ValueError("Invalid document")
    encoded = form["base64"]
    if not isinstance(encoded, str) or not 0 < len(encoded) <= 512 * 1024:
        raise ValueError("Invalid document size")
    data = base64.b64decode(encoded, validate=True)
    if base64.b64encode(data).decode("ascii") != encoded:
        raise ValueError("Invalid document encoding")

    # Never parse the submitted ZIP, decompress a part, or trust a supplied filename.
    # Read only pinned slices after each fixed 30-byte local header and ASCII name.
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, length, digest in _PARTS:
            start = buffer.tell() + 30 + len(name)
            part = data[start : start + length]
            if hashlib.sha256(part).hexdigest() != digest:
                raise ValueError("Unrecognized Word template")
            _write(archive, name, part)
        _write(archive, "word/document.xml", _document(form["title"], form["fields"]))
    expected = buffer.getvalue()
    if expected != data:
        raise ValueError("Attachment differs from the reviewed document")
    return expected
