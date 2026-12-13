"""Exercise repository rules without reading private files or relying on global excludes."""

import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_private_paths_and_mobile_fixtures(tmp_path):
    for name in (".gitignore", "test data/documents/.gitignore"):
        target = tmp_path / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, target)
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    excludes = tmp_path / "empty"
    excludes.touch()
    private = {
        ".env",
        ".env.example",
        "ledger/.env.production.local",
        "server.env",
        ".local/florence/workspace.admin.scrypt",
        "copy.admin.scrypt",
        "workspace.sqlite-wal",
        "local.db-shm",
        "backup.sql",
        "service.key",
        "keys/client_secret.json",
        ".codex/auth.json",
        "secrets.toml",
        "output/index.html",
        "call.wav",
        "test data/documents/new.pdf",
        "transcripts/turn.txt",
        "exports/data.csv",
        "notes.json",
        "scan.pdf",
        "tests/trace.zip",
        "tests/screenshot.png",
        "logs/server.log",
    }
    records = json.loads((ROOT / "test data/records.json").read_text("utf-8-sig"))
    keep = {
        "app.py",
        "ledger/index.html",
        "ledger/package-lock.json",
        "florence/tables.sql",
        "florence/supabase-ca.crt",
        ".agents/skills/florence-evidence/assets/records.json",
        "resources/hospital_forms/catalog.json",
        "test data/records.json",
        *("test data/" + record["pdf"] for record in records),
    }
    assert all((ROOT / path).is_file() for path in keep)
    result = subprocess.run(
        [
            "git",
            "-c",
            f"core.excludesFile={excludes}",
            "check-ignore",
            "-z",
            "--no-index",
            "--stdin",
        ],
        cwd=tmp_path,
        input="\0".join(sorted(private | keep)) + "\0",
        capture_output=True,
        text=True,
        check=True,
    )
    assert set(result.stdout.rstrip("\0").split("\0")) == private
