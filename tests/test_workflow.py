"""Exercise the HTTP boundary against isolated synthetic stores, including a restart."""

import runpy
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from florence.db import FIXTURE, Store
from florence.records import Problem, active, identifier, open_session
from florence.server import create_app

HEAD = {"X-Florence": "1"}
PACK = runpy.run_path(str(FIXTURE.parents[1] / "scripts/fixtures.py"))


@contextmanager
def workspace(path, **opts):
    store = Store(local=path, records=opts.pop("records", None))
    app = create_app(
        store=store, demo=opts.pop("demo", True), config=opts.pop("config", {})
    )
    with TestClient(
        app, headers=HEAD, base_url=opts.get("url", "http://testserver")
    ) as c:
        yield c, store
    store.close()


def post(c, route, g=None, expected=200, **body):
    if g:
        body["generation"] = g
    r = c.post("/api/" + route, json=body)
    assert r.status_code == expected, (route, r.status_code, r.json().get("detail"))
    assert "no-store" in r.headers["cache-control"]
    return r.json()


def test_scope_lock_and_replay(tmp_path):
    with workspace(tmp_path / "demo.db") as (c, s):
        state = post(c, "start")
        g = state["generation"]
        assert {n["id"] for n in state["handoff"]} == {
            "n01",
            "n06",
            "n07",
            "n10",
            "n11",
        }
        assert all(n["child"] == "orchard/01" for n in state["notes"])
        post(c, "ask", g, 422, actor="lead", child="harbor/01", question="What helped?")
        post(c, "select", g, 403, child="harbor/01")
        stale = post(c, "draft", g, kind="routine", text="A green kite.")
        picked = post(c, "select", g, child="orchard/02")
        g2 = picked["generation"]
        assert g != g2
        assert not picked["handoff"]
        post(c, "commit", g, 409, draft_id=stale["draft_id"])
        post(c, "commit", g2, 409, draft_id=stale["draft_id"])
        post(c, "voice", g, 409, action="options")
        post(c, "history", g2, 403, id="n01")
        previous = c.cookies["florence_demo"]
        post(c, "lock", g2)
        assert post(c, "start")["locked"]
        with pytest.raises(Problem), active(s, previous, g2):
            pass
        v = post(c, "start", actor="visitor")
        assert "sesame" not in str(v).lower() and "health" not in str(v)
        post(c, "draft", v["generation"], 403, text="test", kind="routine")
        post(c, "ask", v["generation"], 403, question="Any symptoms?", kind="health")
        post(c, "history", v["generation"], 403, id="n07")


def test_two_independent_sessions_one_correction_wins(tmp_path):
    db = tmp_path / "demo.db"
    with workspace(db) as (a, _), workspace(db) as (b, _):
        pairs = []
        for c, color in [(a, "red"), (b, "green")]:
            g = post(c, "start")["generation"]
            d = post(
                c,
                "draft",
                g,
                kind="routine",
                text=f"Kit used a {color} map.",
                replaces="n01",
            )
            pairs.append((c, g, d["draft_id"]))

        def race(p):
            c, g, i = p
            return c.post(
                "/api/commit", json={"generation": g, "draft_id": i}
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(race, pairs)) == [200, 409]


def test_durable_restart_corrections_and_receipt(tmp_path):
    db = tmp_path / "demo.db"
    with workspace(db) as (c, _):
        g = post(c, "start")["generation"]
        token = c.cookies["florence_demo"]
        original = post(c, "draft", g, text="Kit likes amber blocks.", kind="routine")
        second = post(
            c, "draft", g, text="Kit likes blue blocks.", kind="routine", pin="handoff"
        )
        post(c, "commit", g, 409, draft_id=original["draft_id"])
        post(c, "commit", g, 422, draft_id=second["draft_id"], text="Tampered")
        before = post(c, "ask", g, question="What blocks?")
        assert not before["evidence"]
        saved = post(c, "commit", g, draft_id=second["draft_id"])
        assert saved["saved_id"] == second["draft_id"]
    with workspace(db) as (c, s):
        c.cookies.set("florence_demo", token)
        for _ in range(2):
            retry = post(c, "commit", g, draft_id=second["draft_id"])
            assert retry["saved_id"] == saved["saved_id"]
            assert (
                sum(n["text"] == "Kit likes blue blocks." for n in retry["notes"]) == 1
            )
        prev = next(n for n in saved["notes"] if n["id"] == saved["saved_id"])
        edit = post(
            c,
            "draft",
            g,
            kind="routine",
            replaces=prev["id"],
            text="Kit likes red blocks.",
        )
        assert prev["occurred"] == edit["occurred"]
        updated = post(c, "commit", g, draft_id=edit["draft_id"])
        assert prev["id"] not in {n["id"] for n in updated["handoff"]}
        assert [n["id"] for n in post(c, "history", g, id=prev["id"])["notes"]] == [
            edit["draft_id"],
            prev["id"],
        ]
        q = {"question": "What blocks?"}
        assert post(c, "ask", g, **q)["evidence"] == {edit["draft_id"]: edit["text"]}
        assert post(c, "ask", g, **q, as_of=prev["recorded"])["evidence"] == {
            prev["id"]: prev["text"]
        }
        with s.transaction("audit") as tx:
            events = tx.rows("select * from events where event in ('record','correct')")
            assert len(events) == 2 and "blocks" not in str(events)


@pytest.mark.parametrize("stress", [False, True])
def test_api_evidence_at_scale(tmp_path, stress):
    data = PACK["read"](FIXTURE)
    if stress:
        PACK["expand"](data)
    cases = PACK["read"](FIXTURE.with_name("cases.json"))
    with workspace(tmp_path / "db", records=data) as (c, s):
        current = None
        for case in cases:
            actor, child = case["actor"], case["child"]
            if not child:
                # Hosted sign-in must choose a child before access.
                t = identifier()
                open_session(s, t, actor, 100)
                with active(s, t, None, allow_picker=True) as session:
                    assert (
                        session.state()["selection"] and "notes" not in session.state()
                    )
                with pytest.raises(Problem), active(s, t, None):
                    pass
                continue
            if actor == "past-staff":
                with pytest.raises(Problem):
                    open_session(s, identifier(), actor, 30)
                continue
            if actor != current:
                state = post(c, "start", actor=actor)
                current = actor
                if actor == "lead":
                    assert {n["id"] for n in state["handoff"]} == {
                        "n01",
                        "n06",
                        "n07",
                        "n10",
                        "n11",
                    }
            if child != state["child"]:
                if child not in data["grants"][actor]:
                    post(c, "select", state["generation"], 403, child=child)
                    continue
                state = post(c, "select", state["generation"], child=child)
            a = post(
                c,
                "ask",
                state["generation"],
                403 if case["decision"] == "deny" else 200,
                question=case["question"],
                kind=case["kind"],
                as_of=case.get("as_of"),
            )
            if case["decision"] == "deny":
                assert list(a) == ["detail"]
                continue
            assert a["decision"] == case["decision"], case["id"]
            assert a["evidence"] == case["evidence"], case["id"]
            assert {r["id"] for r in a["sources"]} == set(a["evidence"])
            assert all(
                r["child"] == child and a["evidence"][r["id"]] in r["text"]
                for r in a["sources"]
            )


def test_revoked_in_flight(tmp_path):
    with workspace(tmp_path / "db", config={"OPENAI_API_KEY": "fake"}) as (c, s):
        g = post(c, "start")["generation"]

        def revoke(key, q, notes, result, check):
            with s.transaction("grant-change") as tx:
                tx.query("delete from permissions where actor='lead' and kind='health'")
            return result["evidence"], [], "assisted"

        with patch("florence.server.assist", revoke):
            response = post(c, "ask", g, 401, question="Any sesame allergy?", ai=True)
            assert "sesame" not in str(response)
        post(c, "check", g, 401)
        post(c, "refresh", g, 401)
        post(c, "voice", g, 401, action="options")


def test_health_review_and_playback_receipts(tmp_path):
    with workspace(tmp_path / "db") as (c, s):
        g = post(c, "start")["generation"]
        post(c, "draft", g, 422, kind="routine", text="Possible allergy to sesame.")
        d = post(c, "draft", g, kind="health", text="A cough was reported.")
        assert d["pin"] == "review" and d["checks"]
        assert "brief_checks" not in d
        assert "qualified review" in " ".join(d["checks"])

        def read():
            return post(c, "ask", g, question="What helped during the fire drill?")

        def eligible(a, status):
            return post(
                c, "voice", g, status, action="options", answer_id=a["answer_id"]
            )

        a = read()
        assert a["readable"]
        eligible(a, 200)
        health = post(c, "ask", g, question="Is there a sesame allergy?")
        assert not health["readable"]
        eligible(health, 409)
        eligible(a, 409)
        a = read()
        with s.transaction("concurrent correction") as tx:
            tx.query("update revisions set withdrawn=1 where id='n01'")
        eligible(a, 409)
        assert read()["decision"] == "abstain"


def test_hosted_rejects_role_switch_and_requires_picker(tmp_path):
    with workspace(
        tmp_path / "db", config={"VERCEL": "1"}, url="https://testserver"
    ) as (c, _s):
        assert post(c, "start") == {"locked": True, "demo": False}
        post(c, "start", None, 403, actor="lead")
        with patch("florence.server.auth_user", return_value=("lead", 300)):
            info = post(c, "start", email="test@example.org", password="synthetic")
        assert info["selection"] and info["child"] is None and "notes" not in info
        post(c, "ask", info["generation"], 403, question="Kit?")
        post(c, "voice", info["generation"], 403, action="options")
        assert (
            post(c, "select", info["generation"], child="orchard/02")["child"]
            == "orchard/02"
        )


def test_no_raw_validation_and_cross_origin(tmp_path):
    with workspace(tmp_path / "db") as (c, _s):
        assert (
            c.post(
                "/api/start", json={}, headers={"origin": "https://other.example"}
            ).status_code
            == 403
        )
        assert (
            c.post("/api/start", json={}, headers={"host": "other.example"}).status_code
            == 403
        )
        assert (
            c.post("/api/start", json={}, headers={"x-florence": "0"}).status_code
            == 403
        )
        assert c.get("/.env").status_code == 404
        post(c, "start", None, 413, detail="x" * 150000)
        g = post(c, "start")["generation"]
        bad = post(
            c, "ask", g, 422, question="Sensitive test phrase", extra="not allowed"
        )
        assert "Sensitive" not in str(bad)
        assert post(
            c, "voice", g, 400, action="speak", text="voice override", consent=True
        )
