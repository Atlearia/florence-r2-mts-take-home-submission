"""Local admin's blank templates, fictional forms and reviewed, append-only revisions."""

import base64
import json
from hashlib import sha256
from urllib.parse import urlsplit

from . import personal
from .db import ROOT, utc
from .records import Problem, changed, denied, identifier, now

LIBRARY = "home/01"
KIDS = {"SIM-043": "demo/043", "SIM-046": "demo/046", "SIM-012": "demo/012"}
DATA = ROOT / "test data"
HOSPITAL_DATA = ROOT / ".local" / "hospital-sources"
HOSPITAL_CATALOG = ROOT / "resources" / "hospital_forms" / "catalog.json"
HOSPITAL_COPIES = {
    "SIM-043": ("HSP-001", "HSP-002"),
    "SIM-012": ("HSP-002", "HSP-009"),
    "SIM-046": ("HSP-001", "HSP-009"),
}


def install(store):
    """Seed once in the admin workspace. Never recreate a revoked grant on login."""
    if store.pg or not store.personal:
        denied()
    with store.transaction("install-forms") as tx:
        if not tx.one("select id from owner where id=1"):
            denied()
        # Migrate previously seeded stores without changing any forms, copies or grants.
        tx.query("""create table if not exists hospital_sources (
            id text primary key references demo_forms, original_id text not null references demo_forms,
            hospital text not null, url text not null, landing text not null, sha256 text not null
        )""")
        if tx.one(
            "select 1 from sqlite_master where type='table' and name='demo_forms'"
        ):
            return
        from .form_pdf import validate

        tx.query("""create table demo_forms (
            id text primary key, child text references children,
            name text not null, title text not null, focus text not null, template text not null
        )""")
        tx.query("""create table form_revisions (
            id text not null references demo_forms, revision integer not null,
            record text not null, pdf blob not null, author text not null, recorded text not null,
            actor_scope text, generation text, draft_id text unique,
            primary key(id, revision)
        )""")
        records = json.loads((DATA / "records.json").read_text(encoding="utf-8-sig"))
        if len(records) != 50:
            raise ValueError("Expected the complete fictional form set.")
        for number, record in enumerate(records, 1):
            key = f"SIM-{number:03d}"
            file = (DATA / record["pdf"]).resolve()
            if (
                record["synthetic"] is not True
                or record["document_id"] != key
                or record["revision"] != 1
                or file.parent != (DATA / "documents").resolve()
                or not file.name.startswith(f"{number:02d}-{record['template']}-")
                or file.suffix != ".pdf"
            ):
                raise ValueError("Invalid fictional source.")
            pdf = file.read_bytes()
            if not pdf.startswith(b"%PDF-"):
                raise ValueError("Missing fictional PDF.")
            # Check the subject, revision and all field values before linking the PDF.
            validate(pdf, record)
            name = f"{record['given_name']} {record['family_name']}"
            child = KIDS.get(key)
            if child:
                tx.query("insert into children(child,name) values(?,?)", (child, name))
                tx.batch(
                    """insert into permissions(actor,child,kind,editable,purpose)
                       values(?,?,?,1,'care')""",
                    [(personal.OWNER, child, kind) for kind in ("routine", "health")],
                )
            tx.query(
                """insert into demo_forms(id,child,name,title,focus,template)
                   values(?,?,?,?,?,?)""",
                (
                    key,
                    child,
                    name,
                    record["document_type"],
                    record["focus"],
                    record["template"],
                ),
            )
            tx.query(
                """insert into form_revisions(id,revision,record,pdf,author,recorded)
                   values(?,1,?,?,?,?)""",
                (
                    key,
                    json.dumps(record),
                    pdf,
                    record["author_id"],
                    utc(record["recorded_at"]),
                ),
            )


def _hospital_files():
    entries = json.loads(
        (HOSPITAL_DATA / "catalog.json").read_text(encoding="utf-8-sig")
    )
    trusted = json.loads(HOSPITAL_CATALOG.read_text(encoding="utf-8-sig"))
    if not isinstance(entries, list) or len(entries) != 50 or entries != trusted:
        raise ValueError("Expected the verified 50 hospital templates.")
    seen = set()
    for number, entry in enumerate(entries, 1):
        filename = f"{number:03d}.pdf"
        path = (HOSPITAL_DATA / filename).resolve()
        if (
            entry["id"] != f"HSP-{number:03d}"
            or entry["file"] != filename
            or path.parent != HOSPITAL_DATA.resolve()
            or not entry["hospital"].strip()
            or not entry["title"].strip()
            or any(
                link.scheme != "https" or not link.hostname or link.username
                for link in (urlsplit(entry["url"]), urlsplit(entry["landing"]))
            )
        ):
            raise ValueError("Invalid hospital template metadata.")
        pdf = path.read_bytes()
        digest = sha256(pdf).hexdigest()
        if not pdf.startswith(b"%PDF-") or digest != entry["sha256"] or digest in seen:
            raise ValueError(f"Invalid or duplicate hospital template {entry['id']}.")
        seen.add(digest)
        yield entry, pdf


def _seed_copy(record, original, name):
    from .hospital_pdf import render

    first, last = name.split(" ", 1)
    labels = {"Patient name": name, "First name": first, "Last name": last}
    fields = record["fields"].copy()
    locked = [k for k in fields if k in labels]
    if len(locked) not in (1, 2) or len(locked) == len(fields):
        raise ValueError("Check the name fields on the child template.")
    for key in locked:
        fields[key] = labels[key]
    if record["document_id"] == "K43-001":
        if "Appointment date" not in fields:
            raise ValueError("Check the appointment date field.")
        fields["Appointment date"] = "October 15"
    copy = {**record, "fields": fields, "locked": locked, "revision": 2}
    return copy, render(copy, original)


def _refresh_labels(tx, templates):
    """Only relabel blank originals. A pending review or existing copy keeps its mapping."""
    count = 0
    for entry, pdf, mapping in templates:
        key = entry["id"]
        row = tx.one(
            """select r.record, r.pdf from form_revisions r
               join demo_forms f on f.id=r.id
               where f.id=? and f.child is null and f.template='hospital'
               and r.revision=1 and r.draft_id is null
               and not exists(select 1 from form_revisions v where v.id=f.id and v.revision>1)
               and not exists(select 1 from sessions where pending is not null
                   and expires>unixepoch() and json_extract(pending, '$.expires')>unixepoch()
                   and json_extract(pending, '$.record.document_id')=f.id)""",
            (key,),
        )
        if not row:
            continue
        old = json.loads(row["record"])
        if old["fields"] == mapping["fields"]:
            continue
        if (
            row["pdf"] != pdf
            or old["source_sha256"] != entry["sha256"]
            or old["document_id"] != key
            or old["revision"] != 1
            or any(old["fields"].values())
            or old["fieldPages"] != mapping["fieldPages"]
            or list(old["layout"].values()) != list(mapping["layout"].values())
        ):
            raise ValueError(f"Template {key} has changes beyond field labels.")
        old.update(fields=mapping["fields"], layout=mapping["layout"])
        tx.query(
            "update form_revisions set record=? where id=? and revision=1",
            (json.dumps(old), key),
        )
        count += 1
    return count


def install_hospitals(store, *, refresh=False):
    """Explicit offline import of verified blank PDFs. Login never downloads or replaces forms."""
    install(store)
    from .hospital_pdf import scan

    files = list(_hospital_files())
    expected = {entry["id"]: entry["sha256"] for entry, _ in files}
    with store.transaction("check-hospital-forms") as tx:
        installed = tx.rows(
            "select id,sha256 from hospital_sources where original_id=id"
        )
        if installed:
            if {row["id"]: row["sha256"] for row in installed} != expected:
                raise ValueError(
                    "Hospital originals have changed. Existing versions were kept."
                )
            if not refresh:
                return 0
        elif refresh:
            raise ValueError("Install the hospital templates before refreshing labels.")

    # Parse untrusted document structures before acquiring the SQLite write lock.
    templates = []
    for entry, pdf in files:
        mapping = scan(pdf, entry)
        if not mapping["fields"] or any(mapping["fields"].values()):
            raise ValueError(f"Expected mapped blank fields in {entry['id']}.")
        templates.append((entry, pdf, mapping))

    with store.transaction("install-hospital-forms") as tx:
        if refresh:
            return _refresh_labels(tx, templates)
        people = {}
        for source in HOSPITAL_COPIES:
            child = KIDS[source]
            person = tx.one(
                """select f.name from demo_forms f join children c on c.child=f.child
                   where f.id=? and f.child=? and f.name=c.name and 2=(
                     select count(*) from permissions where child=? and actor=?
                     and purpose='care' and editable=1 and kind in ('routine','health'))""",
                (source, child, child, personal.OWNER),
            )
            if not person:
                denied()
            people[source] = person["name"]
        for entry, pdf, mapping in templates:
            original = entry["id"]
            targets = [(original, None, "Hospital template")]
            for source, assigned in HOSPITAL_COPIES.items():
                if original in assigned:
                    targets.append(
                        (
                            f"K{source[-2:]}-{original[-3:]}",
                            KIDS[source],
                            people[source],
                        )
                    )
            for key, child, name in targets:
                record = {
                    **mapping,
                    "template": "hospital",
                    "document_id": key,
                    "revision": 1,
                    "synthetic": True,
                }
                tx.query(
                    """insert into demo_forms(id,child,name,title,focus,template)
                       values(?,?,?,?,?,'hospital')""",
                    (key, child, name, entry["title"], entry["hospital"]),
                )
                tx.query(
                    """insert into hospital_sources(id,original_id,hospital,url,landing,sha256)
                       values(?,?,?,?,?,?)""",
                    (
                        key,
                        original,
                        entry["hospital"],
                        entry["url"],
                        entry["landing"],
                        entry["sha256"],
                    ),
                )
                versions = [(record, pdf, entry["hospital"])]
                if child:
                    versions.append(
                        (*_seed_copy(record, pdf, name), "Florence fictional fixture")
                    )
                for revision, content, author in versions:
                    tx.query(
                        """insert into form_revisions(id,revision,record,pdf,author,recorded)
                           values(?,?,?,?,?,?)""",
                        (
                            key,
                            revision["revision"],
                            json.dumps(revision),
                            content,
                            author,
                            utc(),
                        ),
                    )
    return len(templates)


def _authorized(scope, library):
    """Derive allowed IDs before retrieving any fields, images or attachments."""
    if (
        scope.tx.pg
        or scope.actor != personal.OWNER
        or not scope.session["selected"]
        or not isinstance(library, bool)
        or (scope.child != LIBRARY if library else scope.child not in KIDS.values())
    ):
        denied()
    scope.check("routine", edit=True)
    scope.check("health", edit=True)
    # The library contains public templates and the original SIM exercise.
    # A child's hospital copy is accessible only after selecting that child.
    rows = scope.tx.rows(
        """select f.id,f.child,f.title,f.name,f.focus,f.template,
                  h.hospital,h.url,h.landing,h.original_id as originalId,
                  (select max(revision) from form_revisions where id=f.id) as revision
           from demo_forms f left join hospital_sources h on h.id=f.id
           where (f.child is null and ?) or
                 (((? and f.template<>'hospital') or f.child=?) and 2=(
                    select count(*) from permissions p where p.actor=? and p.child=f.child
                    and p.purpose='care' and p.editable=1 and p.kind in ('routine','health')))
           order by f.id""",
        (library, library, scope.child, scope.actor),
    )
    for row in rows:
        if row["template"] == "hospital":
            if not row["originalId"]:
                changed()
            if row["originalId"] == row["id"] and row["revision"] > 1:
                row["name"] = "Admin copy"
    return [{k: v for k, v in row.items() if v is not None} for row in rows]


def _load(scope, summary, revision):
    row = scope.tx.one(
        "select record,pdf from form_revisions where id=? and revision=?",
        (summary["id"], revision),
    )
    if not row:
        changed()
    return json.loads(row["record"]), row["pdf"]


def _preview(record, pdf, page):
    if record["template"] == "hospital":
        from .hospital_pdf import preview

        return preview(pdf, record, page=page)
    from .form_pdf import preview

    if page != 1:
        raise Problem(422, "Choose an available page.")
    return preview(pdf, record)


def _view(summary, record, pdf, page):
    metadata = {}
    if record["template"] == "hospital":
        metadata["lockedFields"] = record.get("locked", [])
        if summary["id"] == summary["originalId"]:
            metadata["name"] = (
                "Admin copy" if record["revision"] > 1 else "Hospital template"
            )

    return {
        **summary,
        **metadata,
        "fields": record["fields"],
        "revision": record["revision"],
        "latest": summary["revision"],
        **_preview(record, pdf, page),
    }


def _proposal(scope, summary, cmd, review):
    if cmd["revision"] != summary["revision"]:
        changed()
    record, original = _load(scope, summary, cmd["revision"])
    fields = cmd["fields"]
    current = record["fields"]
    hospital = record["template"] == "hospital"
    page = cmd.get("page", 1)
    if fields.keys() != current.keys() or any(
        not isinstance(value, str) or "\x00" in value for value in fields.values()
    ):
        raise Problem(422, "Check the form fields.")
    if any(fields[key] != current[key] for key in record.get("locked", [])):
        raise Problem(422, "The assigned name stays with this child.")
    if review and (
        fields == current
        or (not hospital and any(not value.strip() for value in fields.values()))
    ):
        raise Problem(422, "Complete the fields and make a change before review.")
    try:
        if fields == current:
            return _preview(record, original, page)
        # The template's field order is authoritative, regardless of JSON key order.
        record["fields"] = {key: fields[key] for key in current}
        record["revision"] += 1
        if hospital:
            from .hospital_pdf import render

            # Never stack text on a previous export or use another profile's edited PDF.
            if cmd["revision"] != 1:
                _, original = _load(scope, summary, 1)
            pdf = render(record, original)
        else:
            from .form_pdf import render

            pdf = render(record)
        if not review:
            return _preview(record, pdf, page)
        result = _view(summary, record, pdf, page)
    except ValueError as exc:
        raise Problem(422, "Check the date and length of the entry.") from exc
    draft_id = identifier()
    # The normal session lifecycle clears pending reviews on selection or sign-out.
    # Bind the actual bytes shown, so a new renderer cannot change an approved PDF.
    pending = {
        "form": draft_id,
        "actor": scope.actor,
        "child": scope.child,
        "library": cmd["library"],
        "generation": scope.session["generation"],
        "expires": now() + 900,
        "record": record,
        "pdf": base64.b64encode(pdf).decode("ascii"),
    }
    scope.tx.query(
        "update sessions set pending=?,readback=null where sid=?",
        (json.dumps(pending), scope.session["sid"]),
    )
    scope.audit("form-review", draft_id)
    return {**result, "draft_id": draft_id}


def _clear(scope):
    scope.tx.query(
        "update sessions set pending=null where sid=?", (scope.session["sid"],)
    )


def _reviewed(allowed, pending, draft_id):
    if pending.get("form") != draft_id or now() >= pending["expires"]:
        changed()
    record = pending["record"]
    summary = allowed.get(record["document_id"])
    if not summary:
        denied()
    if summary["revision"] + 1 != record["revision"]:
        changed()
    return summary, record, base64.b64decode(pending["pdf"], validate=True)


def _save(scope, allowed, pending, draft_id, page):
    generation = scope.session["generation"]
    saved = scope.tx.one(
        """select id,revision from form_revisions
           where draft_id=? and author=? and actor_scope=? and generation=?""",
        (draft_id, scope.actor, scope.child, generation),
    )
    if saved:
        summary = allowed.get(saved["id"])
        if not summary:
            denied()
        record, pdf = _load(scope, summary, saved["revision"])
    else:
        summary, record, pdf = _reviewed(allowed, pending, draft_id)
        scope.check("health", edit=True)
        scope.tx.query(
            """insert into form_revisions
               (id,revision,record,pdf,author,recorded,actor_scope,generation,draft_id)
               values(?,?,?,?,?,?,?,?,?)""",
            (
                summary["id"],
                record["revision"],
                json.dumps(record),
                pdf,
                scope.actor,
                utc(),
                scope.child,
                generation,
                draft_id,
            ),
        )
        summary["revision"] = record["revision"]
        _clear(scope)
        scope.audit("form-save", draft_id)
    return {**_view(summary, record, pdf, page), "saved_id": draft_id}


def summaries(scope, library):
    """Read authorized titles and revisions without dismissing a pending edit."""
    return _authorized(scope, library)


def excerpt(scope, document_id, revision, label):
    """Read the exact saved field in the displayed revision without clearing a draft."""
    allowed = _authorized(scope, scope.child == LIBRARY)
    document = next((item for item in allowed if item["id"] == document_id), None)
    if not document or not revision or revision > document["revision"]:
        return None
    record, _ = _load(scope, document, revision)
    fields = record["fields"]
    if label and label not in fields:
        return None
    selected = [(label, fields[label])] if label else fields.items()
    heading = f'{document["title"]} ({document_id}, saved revision {revision})'
    scope.audit("form-open", f"{document_id}@{revision}")
    return heading + "\n\n" + "\n\n".join(
        f"{key}\n{value or 'No entry in this field.'}" for key, value in selected
    )


def run(scope, action, cmd):
    """Run inside records.active and its single SQLite write transaction."""
    library = cmd["library"]
    allowed = {item["id"]: item for item in _authorized(scope, library)}
    pending = json.loads(scope.session["pending"] or "{}")
    if "form" in pending and (
        pending["actor"] != scope.actor
        or pending["generation"] != scope.session["generation"]
        or pending["child"] != scope.child
        or pending["library"] != library
    ):
        changed()
    if action == "form-discard":
        # A late cancel must not discard the next review.
        if pending.get("form") == cmd["draft_id"]:
            _clear(scope)
        return {"discarded": True}
    page = cmd.get("page", 1)
    if action == "form-page":
        review = _reviewed(allowed, pending, cmd["draft_id"])
        return {**_view(*review, page), "draft_id": cmd["draft_id"]}
    if action == "form-save":
        return _save(scope, allowed, pending, cmd["draft_id"], page)
    # A lost discard request must not leave a previous form approvable after navigation.
    if "form" in pending and action in (
        "form-open",
        "form-list",
        "form-preview",
        "form-review",
    ):
        _clear(scope)
    if action == "form-list":
        if not library:
            # The child home screen needs only field labels for exact voice routing.
            # Look them up after scope filtering, without returning any field values.
            for summary in allowed.values():
                if summary["template"] == "hospital":
                    row = scope.tx.one(
                        "select record from form_revisions where id=? and revision=?",
                        (summary["id"], summary["revision"]),
                    )
                    record = json.loads(row["record"])
                    summary["editableFields"] = [
                        k for k in record["fields"] if k not in record.get("locked", [])
                    ]
        return {"forms": list(allowed.values())}
    summary = allowed.get(cmd["id"])
    if not summary:
        denied()
    if action in ("form-preview", "form-review"):
        return _proposal(scope, summary, cmd, action == "form-review")
    revision = cmd.get("revision") or summary["revision"]
    record, pdf = _load(scope, summary, revision)
    if action == "form-pdf":
        scope.audit("form-export", f"{summary['id']}@{revision}")
        return {"pdf": base64.b64encode(pdf).decode("ascii")}
    if action == "form-open":
        scope.audit("form-open", f"{summary['id']}@{revision}")
        return _view(summary, record, pdf, page)
    denied()
