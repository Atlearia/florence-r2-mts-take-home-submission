"""Current workspace facts, read under the same grants as the visible screens."""

import re

from . import forms, workspace


def requested(text):
    """Recognize questions about available context, not requests for clinical facts."""
    words = re.sub(r"[’‘]", "'", text.lower())
    words = re.sub(r"[,!.?]+", " ", words)
    words = re.sub(r"\s+", " ", words).strip()
    if re.search(
        r"\b(?:who (?:am i (?:caring|caregiving) for|do i (?:care for|look after))|"
        r"who (?:are|is) (?:my|the) (?:care recipients?|children|kids|patients)|"
        r"(?:which|what) (?:people|care recipients|profiles|children) (?:do (?:i|you) have|can you see))\b(?: here| in (?:this|the) app)?$",
        words,
    ):
        return "people"
    if re.search(
        r"\b(?:what (?:context|information|info|data|records|notes) (?:do you (?:know|have)|can you (?:see|access|read))|"
        r"what do you (?:know about me|know about (?:this|the) (?:app|workspace)|have access to)|"
        r"what can you (?:see|access|read)|what (?:context|information) (?:were you given|are you given))\b",
        words,
    ):
        # A qualifier naming a person or topic belongs to record lookup.
        if re.search(
            r"\b(?:about|for) (?!me\b|this profile\b|this app\b|the app\b|this workspace\b|the workspace\b)",
            words,
        ):
            return None
        return "overview"
    return None


def snapshot(scope, *, self_id=None, pdf=False, calendar=False):
    scope.check()
    notes = scope.current()
    people = [
        {
            "name": p["name"],
            "profile": p["id"],
            "selected": p["id"] == scope.child,
            "self": p["id"] == self_id,
        }
        for p in scope.choices.values()
    ]
    selected = scope.choices[scope.child]
    documents = forms.summaries(scope, scope.child == forms.LIBRARY) if pdf else None
    appointments = workspace.items(scope, "appointment") if calendar else None
    return {
        "people": people,
        "selected": {
            "name": selected["name"],
            "profile": scope.child,
            "self": scope.child == self_id,
            "editable": selected["edit"],
        },
        "notes": {
            "counts": {
                k: sum(n["kind"] == k for n in notes) for k in selected["kinds"]
            },
            "latest_entry": max((n["recorded"] for n in notes), default=None),
        },
        "documents": None
        if documents is None
        else [
            {k: d[k] for k in ("id", "title", "revision")}
            | ({"profile": d["child"]} if d.get("child") in scope.choices else {})
            for d in documents
        ],
        "appointments": None
        if appointments is None
        else [
            {k: a[k] for k in ("id", "title", "date", "time", "status")}
            for a in appointments
        ],
        "inbox": "not connected",
    }


def model_context(data):
    """Inventory, not unrelated record bodies, goes into ordinary conversation."""
    return {
        **data,
        "document_count": None if data["documents"] is None else len(data["documents"]),
        "documents": None if data["documents"] is None else data["documents"][:100],
        "appointments": None
        if data["appointments"] is None
        else len(data["appointments"]),
    }


def render(data, section="overview"):
    selected = data["selected"]
    people = [p for p in data["people"] if not p["self"]]

    def label(person):
        duplicate = sum(p["name"] == person["name"] for p in data["people"]) > 1
        return person["name"] + (" (" + person["profile"] + ")" if duplicate else "")

    roster = (
        "Profiles available to you: " + "; ".join(label(p) for p in people) + "."
        if people
        else "There are no separate care recipient profiles available in this workspace."
    )
    current = (
        "Currently selected: "
        + label(selected)
        + (", your own profile." if selected["self"] else ".")
    )
    if section == "people":
        return roster + "\n\n" + current
    if section == "appointments":
        entries = data["appointments"]
        return (
            current
            + "\n\n"
            + (
                "Saved appointments are unavailable for this profile."
                if entries is None
                else "\n".join(
                    a["date"] + " at " + a["time"] + " — " + a["title"] for a in entries
                )
                if entries
                else "No appointments are saved here. This does not include external calendars."
            )
        )
    if section == "documents":
        entries = data["documents"]
        return (
            current
            + "\n\n"
            + (
                "The saved PDF library is unavailable for this profile."
                if entries is None
                else "\n".join(
                    d["title"]
                    + " ("
                    + d["id"]
                    + ", revision "
                    + str(d["revision"])
                    + ")"
                    for d in entries
                )
                if entries
                else "No PDFs are saved here."
            )
        )
    counts = ", ".join(str(v) + " " + k for k, v in data["notes"]["counts"].items())
    coverage = (
        "I can search "
        + counts
        + " current notes for the selected profile and show the supporting passages."
    )
    inventory = []
    if data["documents"] is not None:
        inventory.append(str(len(data["documents"])) + " saved PDFs")
    if data["appointments"] is not None:
        inventory.append(str(len(data["appointments"])) + " saved appointments")
    return "\n\n".join(
        [
            current,
            roster,
            coverage,
            *(
                ["Also available here: " + ", ".join(inventory) + "."]
                if inventory
                else []
            ),
            "I can help think things through, explain, plan and draft. For care facts I check the selected person's sources. Choose another profile to check their records. Your external inbox and calendar are not connected.",
        ]
    )
