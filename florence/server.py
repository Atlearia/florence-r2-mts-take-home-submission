"""Same-origin API for the connected prototype. No sensitive payloads in errors."""

import asyncio
import json
import re
from contextlib import asynccontextmanager
from typing import Annotated, Literal
from uuid import UUID

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from . import context, dialogue, forms, local_voice, personal, understand, workspace
from .capabilities import Focus, catalog
from .db import BASE, ROOT, Store, settings, utc
from .intelligence import assist, rank_priorities
from .readback import playable, reserve
from .recall import needs_topic, recall
from .records import (
    Problem,
    ProviderBusy,
    active,
    changed,
    denied,
    digest,
    end_session,
    identifier,
    open_session,
)
from .replies import brief_checks
from .routing import destination
from .voice import VoiceError, reply_parts, voice_action


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Start(Strict):
    actor: Literal["lead", "visitor", "harbor-staff"] | None = None
    username: str | None = Field(None, min_length=1, max_length=32)
    view: Literal["self", "care"] | None = None
    email: str | None = Field(None, max_length=254)
    password: str | None = Field(None, max_length=1024)
    first_child: str | None = Field(None, min_length=1, max_length=36)


class Bound(Strict):
    generation: str = Field(min_length=20, max_length=80)


class Select(Bound):
    child: str = Field(min_length=1, max_length=140)


class Speech(Bound):
    audio: str = Field(min_length=4, max_length=1280000)


class Cue(Bound):
    key: str = Field(min_length=1, max_length=32)


class Profile(Bound):
    name: str = Field(min_length=1, max_length=36)


class LookupScope(Bound):
    kind: Literal["all", "health", "routine"] = "all"
    as_of: str | None = Field(None, max_length=50)

    def cutoff(self):
        cutoff = utc(self.as_of) if self.as_of else None
        if cutoff and cutoff > utc():
            raise Problem(422, "Choose a past cutoff.")
        return cutoff


class Check(LookupScope):
    revisionStamp: str | None = Field(None, pattern=r"^[0-9a-f]{64}$")


class Ask(LookupScope):
    question: str = Field(min_length=1, max_length=800)
    ai: bool = False


class Draft(Bound):
    text: str = Field(min_length=1, max_length=20000)
    kind: Literal["routine", "health"]
    occurred: str | None = Field(None, max_length=50)
    pin: Literal["review", "pinned", "handoff"] | None = None
    replaces: str | None = Field(None, min_length=1, max_length=100)


class Commit(Bound):
    draft_id: str = Field(min_length=20, max_length=80)


class Appointment(Bound):
    title: str = Field(min_length=1, max_length=100, pattern=r"^[^\r\n]+$")
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: str = Field(pattern=r"^\d{2}:\d{2}$")
    reminder: Literal[0, 15, 60, 1440]
    replaces: str | None = Field(None, min_length=20, max_length=80)


class Outgoing(Bound):
    address: str = Field(min_length=3, max_length=254)
    subject: str = Field(min_length=1, max_length=200, pattern=r"^[^\r\n]+$")
    body: str = Field(min_length=1, max_length=20000)


class FormScope(Bound):
    library: bool


class OpenForm(FormScope):
    id: str = Field(pattern=r"^(?:SIM|HSP|K[0-9]{2})-[0-9]{3}$", max_length=7)
    revision: int | None = Field(None, ge=1, le=2**31 - 1)
    page: int = Field(1, ge=1, le=2**31 - 1)


class FormVersion(OpenForm):
    revision: int = Field(ge=1, le=2**31 - 1)


class FormChanges(FormVersion):
    fields: dict[str, str] = Field(min_length=1, max_length=16)


class SaveForm(FormScope):
    draft_id: str = Field(min_length=20, max_length=80)
    page: int = Field(1, ge=1, le=2**31 - 1)


class History(Bound):
    id: str = Field(min_length=1, max_length=100)


class Controls(Bound):
    focus: Focus | None = None


class Exchange(Strict):
    question: str = Field(min_length=1, max_length=800)
    answer: str = Field(min_length=1, max_length=4800)
    at: int
    audible: bool
    context_stamp: str | None = Field(None, pattern=r"^[0-9a-f]{64}$")
    proof: str = Field(pattern=r"^[0-9a-f]{64}$")


class ScreenControl(Strict):
    id: str = Field(pattern=r"^c[0-9]{1,3}$")
    label: str = Field(min_length=1, max_length=140)
    profile: str | None = Field(None, max_length=140)


class ScreenPdf(Strict):
    page: int | None = Field(None, ge=1)
    pages: int | None = Field(None, ge=1)
    zoomed: bool | None = None
    chime: bool | None = None
    id: str | None = Field(None, max_length=12)
    revision: int | None = Field(None, ge=1, le=2**31 - 1)
    title: str | None = Field(None, max_length=240)
    labels: list[Annotated[str, Field(max_length=180)]] = Field(default_factory=list, max_length=160)
    fields: list[Annotated[str, Field(max_length=180)]] = Field(default_factory=list, max_length=160)
    pending: str | None = Field(None, max_length=240)
    visible: list[Annotated[str, Field(max_length=12)]] = Field(default_factory=list, max_length=100)


class ScreenField(Strict):
    id: str | None = Field(None, pattern=r"^f[0-9]{1,3}$")
    current_option: str | None = Field(None, min_length=1, max_length=140)
    filled: bool | None = None
    limit: int | None = Field(None, ge=0, le=2**31 - 1)
    label: str = Field(min_length=1, max_length=140)
    type: str = Field(min_length=1, max_length=40)
    required: bool
    disabled: bool


class ScreenView(Strict):
    omitted_controls: int = Field(0, ge=0)
    fields: list[ScreenField] = Field(default_factory=list, max_length=100)
    controls: list[ScreenControl] = Field(default_factory=list, max_length=100)
    separate_controls: list[Annotated[str, Field(max_length=140)]] = Field(default_factory=list, max_length=10)
    focus: Focus = Field(default_factory=Focus)
    pdf: ScreenPdf = Field(default_factory=ScreenPdf)
    draft_open: bool = False
    voice_dialog: bool = False
    previous_screen: str | None = Field(None, max_length=40)
    pending_request: str | None = Field(None, max_length=800)
    choices: list[Annotated[str, Field(max_length=140)]] = Field(default_factory=list, max_length=100)
    previous_lookup: str | None = Field(None, max_length=800)
    note_kind: Literal["all", "health", "routine"] = "all"
    as_of: str | None = Field(None, max_length=50)
    sources: int = Field(0, ge=0)
    readable: bool = False
    date: str | None = Field(None, max_length=16)


class ToolOutcome(Strict):
    """UI feedback only. Never an instruction, record source or write receipt."""

    tool: str = Field(pattern=r"^[a-zA-Z_]{1,48}$")
    status: Literal["returned", "dispatched", "displayed", "needs_input", "failed"]
    feedback: str | None = Field(None, max_length=400)
    section: Literal["people", "overview", "appointments", "documents"] | None = None
    decision: str | None = Field(None, max_length=32)
    prompt: str | None = Field(None, max_length=32)
    sources: int | None = Field(None, ge=0)
    incomplete: bool = False
    switched: bool = False


class Understand(Bound):
    channel: Literal["speech", "text"] | None = None
    screen: str | None = Field(None, max_length=48)
    view: ScreenView | None = None
    outcome: ToolOutcome | None = None
    recent: list[Exchange] = Field(default_factory=list, max_length=6)
    text: str = Field(min_length=1, max_length=800)
    consent: Literal[True]
    previous: str | None = Field(default=None, max_length=32)
    pending_tool: str | None = Field(default=None, max_length=32)
    pending_person: str | None = Field(default=None, max_length=140)
    topics: list[Annotated[str, Field(min_length=1, max_length=160)]] = Field(
        default_factory=list, max_length=3
    )


class Context(Bound):
    section: Literal["overview", "people", "appointments", "documents"] = "overview"


class Navigate(Controls):
    text: str = Field(min_length=1, max_length=800)
    consent: Literal[True]
    current: str | None = Field(default=None, max_length=32)
    previous: str | None = Field(default=None, max_length=32)


_ROUTES = {
    "appointment-review": Appointment,
    "appointment-save": Commit,
    "mail-review": Outgoing,
    "mail-send": Commit,
    "mail-status": Commit,
    "form-list": FormScope,
    "form-open": OpenForm,
    "form-preview": FormChanges,
    "form-review": FormChanges,
    "form-page": SaveForm,
    "form-save": SaveForm,
    "form-discard": SaveForm,
    "form-pdf": FormVersion,
    "start": Start,
    "lock": Bound,
    "select": Select,
    "profile": Profile,
    "check": Check,
    "refresh": Bound,
    "ask": Ask,
    "draft": Draft,
    "commit": Commit,
    "history": History,
    "voice": Bound,
    "speech": Speech,
    "cue": Cue,
    "navigate": Navigate,
    "understand": Understand,
    "context": Context,
    "controls": Controls,
}


def auth_user(config, login):
    url = config.get("NEXT_PUBLIC_SUPABASE_URL", "")
    if not re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co", url):
        raise Problem(503, "Authentication is unavailable.")
    with httpx.Client(timeout=10, trust_env=False) as client:
        r = client.post(
            url + "/auth/v1/token?grant_type=password",
            headers={"apikey": config["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]},
            json={"email": login.email, "password": login.password},
        )
    if r.status_code != 200:
        raise Problem(401, "Please check your account.")
    response = r.json()
    return str(UUID(response["user"]["id"])), min(900, int(response["expires_in"]))


def provider_access(store, session):
    # Creating a local account does not grant use of the owner's provider keys.
    return not store.personal or session.actor == personal.OWNER


def revision_stamp(scope, kind, cutoff, notes):
    # Revisions are immutable. Include every eligible revision so a new
    # conflicting report invalidates even an otherwise unchanged excerpt.
    ids = sorted(n["id"] for n in notes)
    return digest(json.dumps([scope.session["generation"], scope.child, kind, cutoff, ids]))


def answer(store, token, cmd, key):
    cutoff = cmd.cutoff()
    if not cmd.question.strip():
        raise Problem(422, "Enter a question.")
    clarify = needs_topic(cmd.question)

    def snapshot(scope):
        if clarify:
            # Still verify the requested category on both sides of the turn.
            scope.check(cmd.kind)
            return []
        return scope.current(cmd.kind, cutoff)

    with active(store, token, cmd.generation) as session:
        if cmd.ai:
            if not provider_access(store, session):
                denied()
            session.meter()
        child = session.child
        name = session.choices[child]["name"]
        notes = snapshot(session)
        answer_id = identifier()
        reserve(session, answer_id)

    def verify(scope):
        # A correction, withdrawal or grant change during ranking invalidates the turn.
        if (
            scope.child != child
            or scope.session["readback"] != answer_id
            or snapshot(scope) != notes
        ):
            changed()

    def check():
        with active(store, token, cmd.generation) as scope:
            verify(scope)

    def rank(items):
        return rank_priorities(key, cmd.question, items, check)

    result = recall(
        [{**n, "child_name": name} for n in notes],
        cmd.question,
        cmd.kind,
        cutoff,
        rank=rank if cmd.ai else None,
    )
    original = result["evidence"].copy()
    evidence, related, ai = original, [], result.get("ai", "off")
    if "briefing" in result:
        result["briefing"].update(kind=cmd.kind, at=cutoff or utc())
    elif cmd.ai and result.get("prompt") not in ("date", "topic"):
        evidence, related, ai = assist(key, cmd.question, notes, result, check)
    if evidence != original:
        changed()
    with active(store, token, cmd.generation) as session:
        verify(session)
        sources = []
        by_id = {n["id"]: n for n in notes}
        spans = list(evidence.items()) + [(n["id"], n["quote"]) for n in related]
        for note_id, quote in spans:
            n = by_id.get(note_id)
            if not n or not quote or quote not in n["text"] or n["child"] != child:
                changed()
            if any(
                not passage or passage not in n["text"]
                for passage in result.get("briefing", {}).get("more", {}).get(note_id, [])
            ):
                changed()
            if note_id not in original and (
                n["kind"] != "routine" or quote != n["text"]
            ):
                changed()
            sources.append(n)
        if sources:
            result["revisionStamp"] = revision_stamp(session, cmd.kind, cutoff, notes)
        session.audit("ask")
        readable = False
        if (
            not cutoff
            and "briefing" not in result
            and result["decision"] == "answer"
            and len(sources) == 1
            and len(evidence) == 1
        ):
            readable = reserve(
                session, answer_id, sources[0], next(iter(evidence.values()))
            )
        return {
            **result,
            "answer_id": answer_id,
            "evidence": evidence,
            "sources": sources,
            "ai": ai,
            "related": related,
            "as_of": cutoff,
            "readable": readable,
        }


def create_app(*, store=None, config=None, demo=None, practice=None):
    config = settings() if config is None else config
    hosted = bool(config.get("VERCEL"))
    if demo is None:
        demo = config.get("FLORENCE_DEMO") == "1"
    demo = demo and not hosted
    local = config.get("FLORENCE_STORAGE") == "sqlite"
    if hosted and local:
        raise RuntimeError("SQLite workspaces are loopback only.")
    private = local and not demo
    local_accounts = private and config.get("FLORENCE_PRACTICE") != "1"
    if store is not None and store.personal != private:
        raise RuntimeError("Wrong store for this workspace.")
    loopback = private or demo
    cookie = "florence_local" if private else "florence_demo" if demo else "__Host-florence"
    if private and store is not None and config.get("FLORENCE_PRACTICE") == "1":
        cookie = "florence_practice"
    providers = {
        k: config.get(k, "")
        for k in (
            "LIVEKIT_URL",
            "LIVEKIT_API_KEY",
            "LIVEKIT_API_SECRET",
            "ELEVEN_API_KEY",
            "ELEVENLABS_VOICE_ID",
            "OPENAI_API_KEY",
        )
    }

    @asynccontextmanager
    async def lifespan(app):
        nonlocal store, offline
        owned = store is None
        if owned:
            filename = "workspace.sqlite" if private else "dev.sqlite"
            store = Store(
                local=ROOT / ".local/florence" / filename if local else None,
                personal=private,
                config=config,
            )
            if offline:
                try:
                    await run_in_threadpool(local_voice.warm)
                except (ImportError, OSError, RuntimeError, ValueError):
                    # Keep the browser speech option if this local install is incomplete.
                    offline = False
        try:
            yield
        finally:
            if owned:
                store.close()
                store = None

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def boundaries(request, call_next):
        host = request.headers.get("host", "")
        origin = request.headers.get("origin")
        if loopback and (
            request.url.hostname not in ("127.0.0.1", "localhost", "::1", "testserver")
            or request.client is None
            or request.client.host not in ("127.0.0.1", "::1", "testclient")
            or "x-forwarded-for" in request.headers
            or "forwarded" in request.headers
        ):
            return JSONResponse({"detail": "Local access only."}, 403)
        if request.method == "POST" and (
            request.headers.get("x-florence") != "1"
            or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"
            or (origin and origin != ("http://" if loopback else "https://") + host)
            or request.headers.get("content-type", "").split(";")[0]
            != "application/json"
        ):
            return JSONResponse({"detail": "Same-origin JSON required."}, 403)
        result = await call_next(request)
        ancestors = "'none'"
        result.headers.update(
            {
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
                "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
                "Content-Security-Policy": f"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors {ancestors}; form-action 'none'; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' wss://*.livekit.cloud https://*.livekit.cloud",
            }
        )
        return result

    def ledger_access(session):
        return bool(
            session.session["selected"] and session.choices[session.child]["edit"]
            and (not demo or (
                session.actor == "lead" and session.child == "orchard/01"
                and session.choices[session.child]["name"] == "Kit"
            ))
        )

    voice_enabled = bool(providers["ELEVEN_API_KEY"] and providers["ELEVENLABS_VOICE_ID"])
    offline = private and local_voice.available()

    def mail_access(session):
        return bool(session.session["selected"] and session.choices[session.child]["edit"])

    def pdf_access(session):
        return bool(
            local_accounts and session.actor == personal.OWNER and session.session["selected"]
            and (session.child == forms.LIBRARY or session.child in forms.KIDS.values())
        )

    def assistant_tools(session, conversation=False):
        controls = catalog(
            ledger=ledger_access(session),
            mail=mail_access(session),
            editable=session.choices[session.child]["edit"],
            voice=voice_enabled and provider_access(store, session),
        )
        if local_accounts and personal.account_info(session).get("selfId") == session.child:
            controls.pop("circle", None)
        options = understand.available(controls, pdf_access(session))
        if conversation:
            for tool in ("activity", "trip", "ride", "forms", "school", "intake", "support",
                         "letter", "display", "reminder", "search"):
                if tool in controls:
                    options[tool] = controls[tool]
        return options

    def binding(s):
        return [s.session["generation"], s.actor, s.child, s.choices]

    def conversation_context(s):
        return context.snapshot(
            s,
            self_id=personal.account_info(s).get("selfId") if local_accounts else None,
            pdf=pdf_access(s), calendar=local_accounts and mail_access(s),
        )

    def context_reply(s, section, question=None, data=None):
        data = conversation_context(s) if data is None else data
        text = context.render(data, section)
        turn = dialogue.context_turn(
            providers["OPENAI_API_KEY"] if provider_access(store, s) else "", binding(s),
            question or {"overview": "What context do you know?", "people": "Who am I caring for?",
                         "appointments": "What appointments are saved?", "documents": "What documents are available?"}[section],
            text, digest(json.dumps(data, sort_keys=True)),
        )
        return {"tool": "reply", "pick": False, "search": "", "ai": "off",
                "answer": text, **({"turn": turn} if turn else {})}

    def state(session):
        cloud = provider_access(store, session)
        admin = local_accounts and session.actor == personal.OWNER
        local_tools = {}
        if local_accounts and mail_access(session):
            local_tools = {
                "appointments": workspace.items(session, "appointment"),
                "outgoing": workspace.items(session, "mail"),
                "sender": workspace.sender(session, config),
            }
        return {
            **local_tools,
            **session.state(),
            **(personal.account_info(session) if local_accounts else {}),
            "demo": demo,
            "storage": "Supabase" if store.pg else "Local",
            "features": {
                "adminDemo": admin,
                "pdfForms": pdf_access(session),
                "personal": private,
                "localSpeech": offline,
                "localCues": private and (local_voice.CUES / "verified.json").is_file(),
                "ledger": ledger_access(session),
                "mail": mail_access(session),
                "ai": cloud and bool(providers["OPENAI_API_KEY"]),
                "voice": cloud and voice_enabled,
                "livekit": cloud and all(
                    providers[k]
                    for k in ("LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET")
                ),
            },
        }

    def locked():
        result = {"locked": True, "demo": demo}
        if private:
            result.update(personal=True, setup=personal.needs_setup(store))
        return result

    def start(token, cmd):
        if cmd.first_child is not None and not private:
            denied()
        if not local_accounts and (cmd.username is not None or cmd.view is not None):
            denied()
        explicit = bool(cmd.model_fields_set)
        if local_accounts and not explicit:
            # A new document must not restore profiles from a shared browser cookie.
            end_session(store, token)
            response = JSONResponse(locked())
            if token:
                response.delete_cookie(cookie, path="/", httponly=True, samesite="strict")
            return response
        if not explicit and token:
            try:
                with active(store, token, None, allow_picker=True) as s:
                    return state(s)
            except Problem as err:
                if err.status not in (401, 403):
                    raise
            return locked()
        if not explicit and not demo:
            return locked()
        if private:
            if cmd.actor or cmd.email or not cmd.password:
                denied()
            actor = personal.unlock(
                store, cmd.password, cmd.first_child,
                allow_admin=local_accounts, username=cmd.username, view=cmd.view,
            )
            if local_accounts and actor == personal.OWNER:
                forms.install(store)
            ttl = 28800
        elif demo:
            if cmd.email or cmd.password:
                denied()
            actor, ttl = cmd.actor or "lead", 28800
        else:
            if cmd.actor or not cmd.email or not cmd.password:
                denied()
            actor, ttl = auth_user(config, cmd)
        end_session(store, token)
        new = identifier()
        open_session(store, new, actor, ttl, demo=demo)
        with active(store, new, None, allow_picker=True) as s:
            if local_accounts and not s.session["selected"]:
                home = personal.account_info(s).get("selfId")
                if home:
                    s.select(home)
            s.audit("start")
            response = JSONResponse(state(s))
        response.set_cookie(
            cookie, new, httponly=True, secure=not loopback, samesite="strict", path="/"
        )
        return response

    def handle(action, body, token):
        cmd = _ROUTES[action].model_validate(
            body if action != "voice" else {"generation": body.get("generation")}
        )
        if action == "start":
            return start(token, cmd)
        if action == "lock":
            end_session(store, token)
            response = JSONResponse({})
            response.set_cookie(
                cookie,
                "locked",
                httponly=True,
                secure=not loopback,
                samesite="strict",
                path="/",
            )
            return response
        if action == "mail-send":
            if not local_accounts:
                denied()
            return workspace.send(store, token, cmd, config)
        if action == "ask":
            return answer(store, token, cmd, providers["OPENAI_API_KEY"])
        if action == "understand":
            with active(store, token, cmd.generation) as s:
                key = providers["OPENAI_API_KEY"]
                section = context.requested(cmd.text) if cmd.channel and not key else None
                if section:
                    return context_reply(s, section, cmd.text)
                if not provider_access(store, s):
                    denied()
                options = assistant_tools(s, bool(cmd.channel))
                if (
                    body["consent"] is not True or not cmd.text.strip()
                    or cmd.previous is not None and cmd.previous not in options
                ):
                    raise Problem(422, "Check the request and previous screen.")
                child = s.child
                scope = binding(s)
                screen = cmd.screen if re.fullmatch(r"[a-z0-9-]+", cmd.screen or "") else None
                people = s.choices
                data = conversation_context(s) if cmd.channel else None
                if cmd.pending_tool and cmd.pending_tool not in options and cmd.pending_tool not in dialogue.NAVIGATION:
                    raise Problem(422, "Unknown pending tool.")
                if cmd.pending_person and cmd.pending_person not in people:
                    denied()
                if key:
                    s.meter()
            if cmd.channel:
                view = cmd.view.model_dump(exclude_none=True) if cmd.view else {}
                if view:
                    view["choices"] = [i for i in view["choices"] if i in people]
                    view["controls"] = [c for c in view["controls"] if "profile" not in c or c["profile"] in people]
                    pdf = view["pdf"]
                    catalog_ids = {d["id"] for d in data["documents"] or []}
                    pdf["visible"] = [i for i in pdf["visible"] if i in catalog_ids]
                    if pdf.get("id") not in catalog_ids:
                        view["pdf"] = {"visible": pdf["visible"]}
                proposal = dialogue.respond(
                    key, cmd.text, options, cmd.channel, cmd.previous, cmd.recent, scope, screen,
                    {**context.model_context(data), "view": view,
                     "pending": {"tool": cmd.pending_tool, "person": cmd.pending_person}},
                    digest(json.dumps(data, sort_keys=True)),
                    cmd.outcome.model_dump(exclude_none=True) if cmd.outcome else None,
                )
            else:
                text, pick = understand.target(cmd.text, people, child)
                topics = understand.topic_choices(cmd.topics, people, child) if cmd.topics else None
                proposal = understand.propose(key, text, options, cmd.previous, pick, topics)
            # Release the database while the provider is running. A turn can
            # never survive a fresh selection, logout or permission change.
            with active(store, token, cmd.generation) as s:
                if binding(s) != scope or assistant_tools(s, bool(cmd.channel)) != options:
                    changed()
                if data is not None and conversation_context(s) != data:
                    changed()
                if proposal.get("tool") == "read_document" and cmd.view and pdf_access(s):
                    pdf = cmd.view.pdf
                    excerpt = forms.excerpt(s, pdf.id, pdf.revision, proposal["search"])
                    if not excerpt:
                        return {"tool":"withheld", "pick":False, "search":"", "ai":"assisted"}
                    return {"tool":"reply", "pick":False, "search":"", "ai":"assisted",
                            "answer":excerpt,
                            "outcome":{"tool":"read_document", "status":"displayed"}}
                if proposal.get("tool") == "context" and not proposal.get("pick"):
                    if proposal.get("person") and proposal["person"] != s.child and proposal.get("search") in ("appointments", "documents"):
                        return {**proposal, "tool": "calendar" if proposal["search"] == "appointments" else "documents", "search": ""}
                    response = context_reply(s, proposal.get("search") or "overview", cmd.text, data)
                    response["outcome"] = {"tool":"context", "status":"displayed",
                                           "section": proposal.get("search") or "overview"}
                    return response
                return proposal
        if action == "navigate":
            with active(store, token, cmd.generation) as s:
                key = providers["OPENAI_API_KEY"]
                if not provider_access(store, s):
                    denied()
                if not key or body["consent"] is not True:
                    raise Problem(422, "Navigation assistance unavailable.")
                s.meter()
                ledger = ledger_access(s)
                mail = mail_access(s)
                editable = s.choices[s.child]["edit"]
                # Session-local ordinal only. No names, IDs or organization keys leave the app.
                profile = {"slot": sorted(s.choices).index(s.child) + 1,
                           "purpose": "care", "editable": editable}
            view = destination(
                key, cmd.text, ledger,
                current=cmd.current, previous=cmd.previous, mail=mail,
                editable=editable, focus=cmd.focus, profile=profile, voice=voice_enabled,
            )
            with active(store, token, cmd.generation) as s:
                if ledger != ledger_access(s) or mail != mail_access(s):
                    denied()
                return {"destination": view}
        with active(
            store, token, cmd.generation, allow_picker=action in ("select", "check")
        ) as s:
            if action == "context":
                return context_reply(s, cmd.section)
            if action == "mail-status":
                if not local_accounts or not mail_access(s):
                    denied()
                result = s.tx.one(
                    """select status from workspace_actions where id=? and actor=? and child=?
                       and generation=? and kind='mail'""",
                    (cmd.draft_id, s.actor, s.child, cmd.generation),
                )
                return result or {"status": "unconfirmed"}
            if action in ("appointment-review", "appointment-save", "mail-review"):
                if not local_accounts or not mail_access(s):
                    denied()
                if action == "appointment-save":
                    status, _ = workspace.accept(s, "appointment", cmd)
                    return {"saved_id": cmd.draft_id, "status": status}
                return workspace.review(s, action.split("-")[0], cmd, config)
            if action.startswith("form-"):
                if not local_accounts or s.actor != personal.OWNER:
                    denied()
                try:
                    return forms.run(s, action, cmd.model_dump(exclude_none=True))
                except Problem as issue:
                    # Even an invalid replacement must retire the review it superseded.
                    if issue.status == 422 and action in ("form-preview", "form-review"):
                        return JSONResponse({"detail": issue.detail}, 422)
                    raise
            if action == "check":
                if cmd.revisionStamp:
                    cutoff = cmd.cutoff()
                    notes = s.current(cmd.kind, cutoff)
                    stamp = revision_stamp(s, cmd.kind, cutoff, notes)
                    return {"active": True, "unchanged": stamp == cmd.revisionStamp}
                return {"active": True}
            if action == "controls":
                linked, mail = ledger_access(s), mail_access(s)
                can_speak = voice_enabled and provider_access(store, s)
                actions = catalog(ledger=linked, mail=mail, editable=s.choices[s.child]["edit"],
                                  voice=can_speak, focus=cmd.focus)
                # These IDs consume literal user input or operate on the local view.
                # They are never model outputs.
                local_actions = ["back"]
                if linked or mail:
                    local_actions.append("item")
                if linked and "forms" in actions:
                    local_actions.append("form")
                if linked or mail or (cmd.focus and cmd.focus.draft == "record" and s.choices[s.child]["edit"]):
                    local_actions.append("context")
                if can_speak and cmd.focus and cmd.focus.item == "answer":
                    local_actions.append("listen")
                return {"version": 1, "active": True, "ledger": linked, "mail": mail,
                        "actions": list(actions), "local": local_actions if actions else []}
            if action == "profile":
                if not private:
                    denied()
                personal.add_profile(s, cmd.name)
            if action == "select":
                s.select(cmd.child)
                s.audit("select")
            if action == "draft":
                if not cmd.text.strip() or "\x00" in cmd.text:
                    raise Problem(422, "Enter a valid note.")
                from voice_intake.extract import analyze

                analysis = analyze(cmd.text)
                if cmd.kind == "routine" and (
                    "health" in analysis["issues"]
                    or re.search(
                        r"\b(?:medic(?:al|ation)s?|allerg\w*|insulin|inhaler|asthma|epipen|diagnos\w*|seizures?|doses?|prescriptions?|mg|mcg)\b",
                        cmd.text,
                        re.IGNORECASE,
                    )
                ):
                    raise Problem(
                        422, "Choose Health for this entry and review the wording."
                    )
                if cmd.kind == "health" and not cmd.replaces and cmd.pin is None:
                    cmd.pin = "review"
                result = s.draft(**cmd.model_dump(exclude={"generation"}))
                result["checks"] = brief_checks(analysis)
                return result
            if action == "commit":
                saved = s.commit(cmd.draft_id)
                return dict(state(s), saved_id=saved)
            if action == "history":
                return s.history(cmd.id)
            if action in ("speech", "cue"):
                if not private or (action == "speech" and not offline):
                    raise Problem(404, "Local voice unavailable.")
                bound = s.choices.copy()
                trusted = None
            elif action == "voice":
                if not provider_access(store, s):
                    denied()
                # A conversational reply may only use the exact server-issued text.
                # Never accept client-authored speech or reuse a note playback grant.
                if body.get("action") == "reply":
                    turn = Exchange.model_validate(body.pop("turn", None))
                    part = body.pop("part", 0)
                    parts = reply_parts(turn.answer)
                    if type(part) is not int or not 0 <= part < len(parts):
                        raise Problem(422, "Unknown part of this reply.")
                    if not dialogue.checked(
                        providers["OPENAI_API_KEY"], binding(s), turn, playback=True, part=part
                    ) or "answer_id" in body:
                        raise Problem(409, "This reply can no longer be played.")
                else:
                    turn = None
                if body.get("action") in ("transcribe", "speak", "readback", "reply"):
                    s.meter()
                bound = s.choices.copy()
                trusted = None
                if turn:
                    trusted = parts[part]
                elif body.get("action") == "readback" or "answer_id" in body:
                    trusted = playable(s, body.get("answer_id"))
            else:
                return state(s)

        def valid():
            try:
                with active(store, token, cmd.generation) as active_scope:
                    if action == "voice" and turn:
                        return provider_access(store, active_scope) and dialogue.checked(
                            providers["OPENAI_API_KEY"], binding(active_scope), turn, playback=True, part=part
                        )
                    return active_scope.choices == bound and (
                        not trusted or playable(active_scope, body.get("answer_id")) == trusted
                    )
            except Problem:
                return False

        if action in ("speech", "cue"):
            result = (
                {"text": local_voice.recognize(cmd.audio, valid)}
                if action == "speech" else {"audio": local_voice.playback(cmd.key)}
            )
            if not valid():
                denied()
            return result
        audio = asyncio.run(
            voice_action(
                body,
                authorized=valid,
                session=cmd.generation,
                config=providers,
                **({"trusted_text": trusted} if trusted else {}),
            )
        )
        if turn and part + 1 < len(parts):
            audio["next_part"] = part + 1
        return audio

    @app.post("/api/{action}")
    async def api(action: str, request: Request):
        if action not in _ROUTES:
            return JSONResponse({"detail": "Unknown operation."}, 404)
        try:
            content = bytearray()
            async for chunk in request.stream():
                if len(content) + len(chunk) > (
                    3 * 1024**2 if action in ("voice", "speech") else 128 * 1024
                ):
                    raise Problem(413, "Input too large.")
                content.extend(chunk)
            body = json.loads(content)
            if type(body) != dict:
                raise Problem(422, "Check your request.")
            return await run_in_threadpool(
                handle, action, body, request.cookies.get(cookie)
            )
        except ProviderBusy as e:
            return JSONResponse({"detail": e.detail}, e.status, headers={"Retry-After": "1"})
        except (Problem, VoiceError) as e:
            return JSONResponse({"detail": e.detail}, e.status)
        except (ValidationError, ValueError, OverflowError, RecursionError):
            return JSONResponse(
                {"detail": "Check the requested fields and dates."}, 422
            )
        except Exception:  # noqa: BLE001 - redact exceptions at the HTTP boundary
            # Do not put SQL, exception bodies, credentials, or note text into application logs.
            return JSONResponse(
                {
                    "detail": "Unable to check right now. Retry before relying on this result."
                },
                503,
            )

    # Only the mobile client is public. Never mount the repository, tests or tools.
    ui = ROOT / "ledger"

    @app.get("/")
    @app.get("/index.html")
    def home():
        html = (ui / "index.html").read_text(encoding="utf-8")
        return HTMLResponse(html.replace(
            "<head>", '<head><meta name="florence" content="connected">'
            '<link rel="stylesheet" href="/client/voice.css">'
            '<link rel="stylesheet" href="/client/connected.css">'
            '<link rel="stylesheet" href="/client/pdf-forms.css">'
            '<script type="module" src="/client/connected.js"></script>'
        ))

    app.mount("/client", StaticFiles(directory=BASE / "web"), name="client")

    if practice is not None:
        if not private or hosted:
            raise RuntimeError("Practice is available only on local personal servers.")
        app.mount("/practice", practice)

    @app.get("/{path:path}")
    def assets(path: str):
        if re.fullmatch(
            r"(?:[a-z-]+\.(?:js|css)|art/[a-z-]+\.svg|fonts/[a-z-]+\.woff2)", path
        ):
            asset = ui / path
            if asset.is_file():
                return FileResponse(asset)
        return JSONResponse({}, 404)

    return app
