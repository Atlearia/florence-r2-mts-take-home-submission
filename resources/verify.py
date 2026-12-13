"""Check the Florence preparation kit offline with Python 3.11+."""

import hashlib
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path
from urllib.parse import unquote

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SKILLS = ROOT / ".agents/skills"
EVAL = SKILLS / "florence-evidence/scripts"


def check(ok, message):
    if not ok:
        raise ValueError(message)


def check_sources():
    lock = json.loads((HERE / "sources.lock.json").read_text(encoding="utf-8"))
    checked = set()
    for key, source in lock.items():
        check(re.fullmatch("[a-f0-9]{40}", source["commit"]), f"Bad revision for {key}")
        for name, expected in source["sha256"].items():
            path = ROOT / name
            check(path.resolve().is_relative_to(ROOT) and path not in checked, name)
            check(hashlib.sha256(path.read_bytes()).hexdigest() == expected,
                  f"Hash differs from reviewed copy of {name}")
            checked.add(path)
    trees = [HERE / "upstream", *SKILLS.glob("*livekit*"), SKILLS / "supabase-postgres-best-practices"]
    actual = {p for tree in trees for p in tree.rglob("*") if p.is_file()}
    check(checked == actual, f"Untracked or misplaced vendor files: {actual ^ checked}")
    print(f"Verified {len(checked)} files from {len(lock)} pinned sources.")


def check_codex():
    config = tomllib.loads((ROOT / ".codex/config.toml").read_text(encoding="utf-8"))
    servers = config["mcp_servers"]
    docs = {
        "openaiDeveloperDocs": ("https://developers.openai.com/mcp", "search_openai_docs"),
        "livekit-docs": ("https://docs.livekit.io/mcp/", "docs_search"),
    }
    for name, (url, search) in docs.items():
        server = servers[name]
        check(server["url"] == url and search in server["enabled_tools"], f"Check {name}")
        check("submit_docs_feedback" not in server["enabled_tools"], f"Review tools for {name}")
    for name in ("florence_builder", "florence_reviewer"):
        role = tomllib.loads((ROOT / f".codex/agents/{name}.toml").read_text(encoding="utf-8"))
        check(role["name"] == name and role["description"] and role["developer_instructions"], name)
    skills = ("florence-evidence", "florence-interface", "florence-records", "florence-voice",
              "reading-livekit-docs", "building-livekit-agents", "testing-livekit-agents",
              "supabase-postgres-best-practices")
    for name in skills:
        skill = (SKILLS / name / "SKILL.md").read_text(encoding="utf-8")
        header = skill.split("---", 2)
        check(len(header) == 3 and f"name: {name}" in header[1].splitlines()
              and "description: " in header[1] and header[2].strip(), f"Check skill {name}")
    print(f"Checked {len(skills)} skill entry points, two agent roles and two MCP definitions.")


def check_links():
    pages = [ROOT / "AGENTS.md", ROOT / "README.md", *HERE.glob("*.md"),
             *SKILLS.glob("florence-*/**/*.md"), *SKILLS.glob("*livekit*/**/*.md")]
    for page in pages:
        for href in re.findall(r"\]\(([^)]+)\)", page.read_text(encoding="utf-8")):
            if not href.startswith(("https://", "http://", "#")):
                target = (page.parent / unquote(href.partition("#")[0])).resolve()
                check(target.is_relative_to(ROOT) and target.exists(), f"{page} links to {href}")
    print(f"Checked local link targets in {len(pages)} guides.", flush=True)


if __name__ == "__main__":
    try:
        check_sources()
        check_codex()
        check_links()
        for command in (["fixtures.py"], ["fixtures.py", "--stress"], ["test_fixtures.py"]):
            subprocess.run([sys.executable, "-B", *command], cwd=EVAL, check=True)
        print("Resource checks passed. No app, model or voice service was exercised.")
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError) as exc:
        raise SystemExit(f"Resource check failed: {exc}") from exc
