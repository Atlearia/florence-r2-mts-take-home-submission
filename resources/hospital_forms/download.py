"""Fetch verified blank hospital forms for the local demo, or check them offline."""

import argparse
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

CATALOG = Path(__file__).resolve().with_name("catalog.json")
DESTINATION = CATALOG.parents[2] / ".local" / "hospital-sources"
HOSTS = {
    "www.nygh.on.ca",
    "www.tehn.ca",
    "www.lh.ca",
    "www.shn.ca",
    "southlake.ca",
    "www.sjhc.london.on.ca",
}
LIMIT = 12 * 1024**2


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def publish(path, content):
    with NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        stream.write(content)
    try:
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def prepare(check_only=False):
    catalog = CATALOG.read_bytes()
    rows = json.loads(catalog)
    if len(rows) != 50 or len({row["sha256"] for row in rows}) != 50:
        raise ValueError("Expected 50 distinct source forms.")
    if not check_only:
        DESTINATION.mkdir(parents=True, exist_ok=True)
    opener = build_opener(NoRedirects)
    for i, row in enumerate(rows, 1):
        key = f"HSP-{i:03}"
        path = DESTINATION / f"{i:03}.pdf"
        source = urlsplit(row["url"])
        if (
            row["id"] != key
            or path.name != row["file"]
            or source.scheme != "https"
            or source.netloc not in HOSTS
            or source.netloc != urlsplit(row["landing"]).netloc
        ):
            raise ValueError(f"Unexpected catalog entry for {key}.")
        missing = not path.exists()
        if missing and not check_only:
            with opener.open(row["url"], timeout=30) as response:
                data = response.read(LIMIT + 1)
        else:
            with path.open("rb") as stream:
                data = stream.read(LIMIT + 1)
        if (
            len(data) > LIMIT
            or not data.startswith(b"%PDF-")
            or hashlib.sha256(data).hexdigest() != row["sha256"]
        ):
            raise ValueError(
                f"Source mismatch for {key}. Check the hospital's form before updating."
            )
        if missing:
            publish(path, data)

    manifest = DESTINATION / CATALOG.name
    if check_only:
        if json.loads(manifest.read_bytes()) != rows:
            raise ValueError("Local catalog differs from the pinned source list.")
    else:
        publish(manifest, catalog)
    print("Verified 50 original blank hospital PDFs against the pinned catalog.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check", action="store_true", help="Verify local files without downloading."
    )
    try:
        prepare(parser.parse_args().check)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
