"""The mobile workspace, developer fixtures and practice login stay independent."""

import base64
import json
from contextlib import contextmanager
from secrets import token_urlsafe
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from florence import local_voice, personal
from florence.db import Store
from florence.server import create_app

CONFIG = {"FLORENCE_STORAGE": "sqlite"}


@contextmanager
def workspace(path, **config):
    store = Store(local=path, personal=True)
    app = create_app(store=store, config={**CONFIG, **config})
    with TestClient(app, headers={"X-Florence": "1"}) as client:
        yield client


def post(c, route, code=200, **body):
    response = c.post("/api/" + route, json=body)
    assert response.status_code == code
    return response.json()


def seed_owner(path, password, name="Sam"):
    """Model an existing local installation without a public owner-creation route."""
    store = Store(local=path, personal=True)
    try:
        personal.unlock(store, password, name)
    finally:
        store.close()


def test_refresh_revokes_session_and_requires_both_fields(tmp_path):
    password = token_urlsafe()
    path = tmp_path / "workspace.sqlite"
    seed_owner(path, password)
    with workspace(path) as c:
        post(c, "start", 403, username="admin")
        post(c, "start", 403, username="admin", password="")
        post(c, "start", 403, password=password)
        post(c, "start", 403, username=None, password=password)
        post(c, "start", 422, username="  ", password=password)
        state = post(c, "start", username="admin", password=password)
        previous = c.cookies["florence_local"]
        locked = post(c, "start")
        assert locked["locked"] and not {"actor", "children", "notes"} & locked.keys()
        assert "florence_local" not in c.cookies
        c.cookies.set("florence_local", previous)
        post(c, "check", 401, generation=state["generation"])
        post(c, "start", 403, password=password)
        resumed = post(c, "start", username="admin", password=password)
        assert resumed["generation"] != state["generation"]


def test_specific_cue_takes_precedence_over_verified_fallback(tmp_path, monkeypatch):
    monkeypatch.setattr(local_voice, "CUES", tmp_path)
    manifest = {}
    for key in ("whose", "whoseDocuments"):
        data = key.encode()
        (tmp_path / (key + ".mp3")).write_bytes(data)
        manifest[key] = local_voice.digest(key, data)
        (tmp_path / "verified.json").write_text(json.dumps(manifest))
        assert base64.b64decode(local_voice.playback("whoseDocuments")) == data
    (tmp_path / "whoseDocuments.mp3").write_bytes(b"altered")
    assert base64.b64decode(local_voice.playback("whoseDocuments")) == b"whose"
    with pytest.raises(local_voice.VoiceError):
        local_voice.playback("screen")


def test_local_speech_and_cues_are_scoped(tmp_path, monkeypatch):
    monkeypatch.setattr(local_voice, "available", lambda: True)
    monkeypatch.setattr(local_voice, "CUES", tmp_path)
    blob = b"synthetic cue"
    path = tmp_path / "calendar.mp3"
    path.write_bytes(blob)
    (tmp_path / "verified.json").write_text(
        json.dumps({"calendar": local_voice.digest("calendar", blob)})
    )
    password = token_urlsafe()
    seed_owner(tmp_path / "voice.sqlite", password, "Casey")
    with workspace(tmp_path / "voice.sqlite") as c:
        state = post(c, "start", username="admin", password=password)
        state = post(c, "select", generation=state["generation"], child="home/01")
        g = state["generation"]
        assert state["features"]["localSpeech"] and state["features"]["localCues"]
        cue = post(c, "cue", generation=g, key="calendar")
        assert base64.b64decode(cue["audio"]) == blob
        post(c, "cue", 422, generation=g, key="../calendar")
        path.write_bytes(b"replaced")
        post(c, "cue", 503, generation=g, key="calendar")
        post(c, "speech", 422, generation=g, audio="AA==")
        post(c, "speech", 422, generation=g, audio="!!!!")

        def switch_during_decode(audio, valid):
            assert valid()
            post(c, "profile", generation=g, name="Sam")
            assert not valid()
            return "Open my calendar"

        monkeypatch.setattr(local_voice, "recognize", switch_during_decode)
        post(c, "speech", 403, generation=g, audio="AAAA")
        post(c, "cue", 409, generation=g, key="calendar")


def test_clean_first_use_and_restart(tmp_path):
    path = tmp_path / "workspace.sqlite"
    password = token_urlsafe()
    with workspace(path) as c:
        assert post(c, "start") == {
            "locked": True,
            "demo": False,
            "personal": True,
            "setup": True,
        }
        post(c, "start", 403, actor="lead")
        signup = {"username": "casey", "view": "care"}
        post(c, "start", 403, first_child="Casey", password=password)
        post(c, "start", 422, **signup, first_child="  ", password=password)
        post(c, "start", 422, **signup, first_child="Casey", password="short")
        assert post(c, "start")["setup"]
        assert c.get("/ledger/index.html").status_code == 404
        home = c.get("/")
        assert (
            'src="mobile.js"' in home.text and 'src="/client/connected.js"' in home.text
        )
        assert "set-cookie" not in home.headers
        for asset in ("/resident.js", "/client/voice.js", "/client/notebook.js"):
            assert c.get(asset).status_code == 200
        for private in (
            "/app.js",
            "/client/app.js",
            "/client/index.html",
            "/.env",
            "/tests/account.cjs",
            "/gmail_server.py",
            "/node_modules/playwright/index.js",
        ):
            assert c.get(private).status_code == 404
        assert not c.cookies
        state = post(c, "start", **signup, first_child="Casey", password=password)
        assert state["notes"] == state["handoff"] == []
        assert all(state["features"][key] for key in ("mail", "ledger"))
        first = state["child"]
        assert first == f"home-{state['actor']}/01"
        g = state["generation"]
        draft = post(c, "draft", generation=g, kind="routine", text="A paper frog.")
        post(c, "commit", generation=g, draft_id=draft["draft_id"])
        state = post(c, "profile", generation=g, name="Casey")
        assert state["child"] == f"home-{state['actor']}/02" and not state["notes"]
        post(c, "commit", 409, generation=g, draft_id=draft["draft_id"])
        g = state["generation"]
        post(c, "history", 403, generation=g, id=draft["draft_id"])
        post(c, "lock", generation=g)
        post(c, "profile", 401, name="Kit", generation=g)

    with workspace(path) as c:
        assert post(c, "start")["setup"] is False
        post(c, "start", 409, **signup, first_child="Lee", password=token_urlsafe())
        picker = post(c, "start", username="casey", password=password)
        assert picker["selection"] and "notes" not in picker
        chosen = post(c, "select", generation=picker["generation"], child=first)
        assert [n["text"] for n in chosen["notes"]] == ["A paper frog."]
        post(c, "lock", generation=chosen["generation"])
        post(c, "start", 401, username="casey", password=token_urlsafe())
        assert post(c, "start")["locked"]


def test_local_admin_unlock_is_workspace_specific(tmp_path, monkeypatch):
    path = tmp_path / "workspace.sqlite"
    verifier = path.with_suffix(".admin.scrypt")
    owner, alternate = token_urlsafe(), token_urlsafe(4)
    seed_owner(path, owner, "Kit")
    with workspace(path) as c:
        state = post(c, "start", username="admin", password=owner)
        post(c, "lock", generation=state["generation"])
    store = Store(local=path, personal=True)
    with store.transaction("test") as tx:
        salt = tx.one("select salt from owner")["salt"]
    verifier.write_bytes(personal.admin_verifier(alternate, salt))
    clock = personal.now()
    monkeypatch.setattr(personal, "now", lambda: clock)
    with workspace(path) as c:
        post(c, "start", 401, username="unknown", password=alternate)
        post(c, "start", 401, username="admin", password=token_urlsafe())
        post(c, "start", 403, password=alternate)
        post(c, "start", 429, username="admin", password=alternate)
        clock += 3
        direct = post(c, "start", username="admin", password=alternate)
        assert direct["view"] == "self" and direct["child"] == state["child"]
        assert direct["actor"] == personal.OWNER and len(direct["children"]) == 4
        assert direct["selfId"] == direct["child"] == "home/01" and not direct["notes"]
        second = post(c, "profile", generation=direct["generation"], name="Kit")
        post(c, "lock", generation=second["generation"])
        post(c, "start", 403, password=alternate)
        picker = post(c, "start", username="admin", password=alternate)
        assert picker["child"] == "home/01" and not picker["notes"]
        assert picker["actor"] == personal.OWNER
        post(c, "select", 403, generation=picker["generation"], child="other/01")
        for child in ("home/01", "home/02"):
            picker = post(c, "select", generation=picker["generation"], child=child)
            assert picker["child"] == child
        post(c, "lock", generation=picker["generation"])
        assert post(c, "start")["locked"]
        assert post(c, "start", username="admin", password=owner)["child"] == "home/01"

    other = tmp_path / "other.sqlite"
    other.with_suffix(".admin.scrypt").write_bytes(verifier.read_bytes())
    seed_owner(other, token_urlsafe())
    with workspace(other) as c:
        post(c, "start", 401, username="admin", password=alternate)
    practice = create_app(store=store, config={**CONFIG, "FLORENCE_PRACTICE": "1"})
    with TestClient(practice, headers={"X-Florence": "1"}) as c:
        post(c, "start", 403, username="admin", password=alternate)
        post(c, "start", 401, password=alternate)
    clock += 3
    verifier.unlink()
    with workspace(path) as c:
        post(c, "start", 401, username="admin", password=alternate)
        clock += 3
        post(c, "start", 403, password=alternate)


def test_first_named_account_does_not_become_owner(tmp_path):
    login = {"username": "robin", "password": token_urlsafe()}
    with workspace(tmp_path / "workspace.sqlite") as c:
        signup = {"first_child": "Robin", "view": "self"}
        post(c, "start", 422, **signup, username="robin", password="short")
        account = post(c, "start", **signup, **login)
        assert account["actor"] != personal.OWNER and account["view"] == "self"
        other = post(c, "profile", generation=account["generation"], name="Robin")
        assert other["selfId"] == account["child"] != other["child"]
        post(c, "lock", generation=other["generation"])
        post(c, "start", 401, username="admin", password=login["password"])
        restored = post(c, "start", **login)
        assert restored["child"] == account["child"] and restored["view"] == "self"


def test_named_accounts_restore_layout_and_keep_grants_separate(tmp_path):
    path = tmp_path / "workspace.sqlite"
    owner, password = token_urlsafe(), token_urlsafe()
    seed_owner(path, owner)
    login = {"username": "testuser", "password": password}
    with workspace(
        path,
        OPENAI_API_KEY="mock",
        ELEVEN_API_KEY="mock",
        ELEVENLABS_VOICE_ID="mock",
        LIVEKIT_URL="mock",
        LIVEKIT_API_KEY="mock",
        LIVEKIT_API_SECRET="mock",
    ) as c:
        original = post(c, "start", username="admin", password=owner)
        original = post(c, "select", generation=original["generation"], child="home/01")
        cloud = ("ai", "voice", "livekit")
        assert all(original["features"][k] for k in cloud)
        post(c, "lock", generation=original["generation"])
        signup = {"first_child": "Sam", "view": "care"}
        post(c, "start", 409, username="admin", password=password, **signup)
        account = post(c, "start", **login, **signup)
        assert account["view"] == "care" and account["actor"] != original["actor"]
        assert account["child"].endswith("/01") and account["child"] != original["child"]
        assert not any(account["features"][k] for k in cloud)
        g = account["generation"]
        post(c, "select", 403, generation=g, child=original["child"])
        draft = post(c, "draft", generation=g, kind="routine", text="A green hat.")
        post(c, "commit", generation=g, draft_id=draft["draft_id"])
        with (
            patch("florence.server.destination") as navigate,
            patch("florence.server.voice_action") as voice,
            patch("florence.server.assist") as rank,
        ):
            post(c, "navigate", 403, generation=g, text="Open notes", consent=True)
            post(c, "voice", 403, generation=g, action="options")
            post(c, "ask", 403, generation=g, question="What hat?", ai=True)
            for provider in (navigate, voice, rank):
                provider.assert_not_called()
        added = post(c, "profile", generation=g, name="Sam")
        expected = {account["child"], added["child"]}
        assert len(expected) == 2
        assert {p["id"] for p in added["children"]} == expected
        post(c, "lock", generation=added["generation"])

    with workspace(path) as c:
        post(c, "start", 409, **login, first_child="Sam", view="self")
        picker = post(c, "start", **login)
        assert picker["view"] == "care" and picker["selection"]
        assert "notes" not in picker
        restored = post(
            c, "select", generation=picker["generation"], child=account["child"]
        )
        assert [note["text"] for note in restored["notes"]] == ["A green hat."]
        post(c, "lock", generation=restored["generation"])
        post(c, "start", 401, username="testuser", password=owner)
        assert post(c, "start")["locked"]
        home = post(c, "start", username="admin", password=owner)
        home = post(c, "select", generation=home["generation"], child="home/01")
        assert home["children"] == original["children"] and not home["notes"]
        post(c, "history", 403, generation=home["generation"], id=draft["draft_id"])


def test_practice_login_is_separate(tmp_path, monkeypatch):
    from florence import practice

    monkeypatch.setattr(practice, "DATABASE", tmp_path / "practice.sqlite")
    phrase = token_urlsafe(4)
    practice.setup(phrase)
    with pytest.raises(FileExistsError):
        practice.setup(token_urlsafe())
    for _ in range(2):
        with TestClient(practice.application(), headers={"X-Florence": "1"}) as c:
            state = post(c, "start", password=phrase)
            assert (
                "florence_practice" in c.cookies and "florence_local" not in c.cookies
            )
            assert state["storage"] == "Local" and state["notes"] == []
            assert not any(state["features"][k] for k in ("voice", "ai", "livekit"))
            post(c, "lock", generation=state["generation"])
            assert post(c, "start")["locked"]
    main = Store(local=tmp_path / "primary.sqlite", personal=True)
    combined = create_app(store=main, config=CONFIG, practice=practice.application())
    with TestClient(combined, headers={"X-Florence": "1"}) as c:
        assert "mobile.js" in c.get("/practice/").text
        assert c.get("/practice/ledger.js").status_code == 200
        result = c.post("/practice/api/start", json={"password": phrase}).json()
        assert result["child"] == "home/01"
        assert not result["features"]["voice"]
        assert post(c, "start")["locked"]
        actual = post(c, "start", username="casey", view="self", first_child="Casey", password=token_urlsafe())
        assert c.post("/practice/api/start", json={}).json()["actor"] == result["actor"]
        assert post(c, "start")["locked"]
        assert c.post("/practice/api/start", json={}).json()["generation"] == result["generation"]
        assert result["generation"] != actual["generation"]
    with workspace(tmp_path / "workspace.sqlite") as c:
        signup = {"username": "casey", "view": "care", "first_child": "Casey"}
        post(c, "start", 422, **signup, password=phrase)
        post(c, "start", **signup, password=token_urlsafe())
        post(c, "start", 401, username="casey", password=phrase)


def test_separate_stores_and_access(tmp_path):
    path = tmp_path / "local.sqlite"
    with workspace(path) as c:
        for headers in [{"host": "unknown.test"}, {"forwarded": "for=127.0.0.1"}]:
            assert c.get("/", headers=headers).status_code == 403
        post(c, "start", 403, actor="visitor", password=token_urlsafe())
    with pytest.raises(ValueError):
        Store(local=path)
    seeded = Store(local=tmp_path / "seeded.sqlite")
    with pytest.raises(ValueError):
        Store(local=seeded.local, personal=True)
    with pytest.raises(RuntimeError):
        create_app(store=seeded, config=CONFIG)
    with pytest.raises(RuntimeError):
        create_app(config={**CONFIG, "VERCEL": "1"})
    with TestClient(
        create_app(store=seeded, config=CONFIG, demo=True), headers={"X-Florence": "1"}
    ) as c:
        post(c, "start", 403, username="admin", password=token_urlsafe())
        post(c, "start", 403, view="self")
        post(c, "start", 403, first_child="Casey", password=token_urlsafe())
        state = post(c, "start")
        post(c, "profile", 403, generation=state["generation"], name="Casey")
    with TestClient(
        create_app(store=seeded, config={"VERCEL": "1"}),
        headers={"X-Florence": "1"},
        base_url="https://testserver",
    ) as c:
        post(c, "start", 403, username="admin", password=token_urlsafe())
        post(c, "start", 403, view="self")
