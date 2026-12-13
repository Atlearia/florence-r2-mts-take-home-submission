"""Read-only navigation and reversible UI proposals. No write capabilities."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class Focus(BaseModel):
    """Structural hints only. Never use a client's hints as authorization."""

    model_config = ConfigDict(extra="forbid", strict=True)
    item: Literal[
        "none",
        "answer",
        "source",
        "document",
        "note",
        "followup",
        "appointment",
        "message",
        "pickup",
        "profile",
        "ride",
    ] = "none"
    draft: Literal[
        "none",
        "record",
        "email",
        "appointment",
        "profile",
        "note",
        "pickup",
        "school",
        "support",
        "letter",
        "intake",
        "handoff",
    ] = "none"
    stage: Literal["browse", "editing", "review"] = "browse"
    needs: Literal["none", "recipient", "subject", "message", "time", "field"] = "none"


WORKSPACE = {
    "handoff": "briefing, pinned supports and items needing review",
    "records": "browse the care record",
    "ask": "question about the selected profile, check authorized records for an answer",
    "search": "open the record filter",
    "children": "open the profile picker for manual selection",
}
LEDGER = {
    "today": "Ledger daily overview",
    "tasks": "work still to do",
    "calendar": "schedule, events, upcoming appointments",
    "forms": "forms and applications",
    "followups": "reminders and things to follow up on",
    "documents": "stored files and copies",
    "circle": "people in the care team",
    "ride": "review a transportation request",
    "activity": "log of changes",
    "trip": "open current pickup",
    "notes": "Ledger notes",
    "profile": "Ledger personal details",
    "display": "text size and reduced motion options",
    "accessibility": "input and accessibility options",
    "florence": "Ledger quick actions",
    "appointment": "start an editable appointment",
    "reminder": "start a follow-up draft",
    "school": "prepare the school form",
    "intake": "prepare the intake form",
    "support": "prepare a support application",
    "letter": "start a letter to the doctor",
}
MAIL = {"mail": "inbox and correspondence", "compose": "open a blank email draft"}
EDITOR = {"note": "open a blank care note draft"}


def catalog(*, ledger, mail, editable, focus=None, voice=False):
    """The same server-approved IDs drive model choices and browser dispatch."""
    options = dict(WORKSPACE)
    if voice:
        options["settings"] = "open voice settings"
    if editable:
        options.update(EDITOR)
    if ledger:
        options.update(LEDGER)
    if mail:
        options.update(MAIL)
    if not focus:
        return options
    if focus.item == "message" and not mail:
        return {}
    if focus.item not in {"none", "answer", "source", "message"} and not ledger:
        return {}
    if focus.draft != "none":
        valid = (
            (editable and focus.draft == "record")
            or (mail and focus.draft == "email")
            or (ledger and focus.draft not in {"record", "email"})
        )
        if not valid:
            return {}
        if focus.stage == "review":
            return {"back": "return to the editor for changes"}
        return (
            {"review": "show draft for manual review"}
            if focus.stage == "editing"
            else {}
        )
    if focus.item == "source":
        return {
            "back": "close source",
            "history": "show earlier revisions",
            **({"edit": "open correction editor"} if editable else {}),
        }
    if focus.item == "answer":
        options["source"] = "inspect the supporting passage"
    if mail and focus.item == "message":
        options["reply"] = "draft a reply to the selected email"
    if ledger and focus.item in {"pickup", "ride", "appointment", "profile", "note"}:
        options["edit"] = "open editor for the selected item"
    if ledger and focus.item in {"pickup", "note"}:
        options["history"] = "open revision history"
    if ledger and focus.item == "followup":
        options["plan"] = "prepare an appointment from this follow-up"
    return options
