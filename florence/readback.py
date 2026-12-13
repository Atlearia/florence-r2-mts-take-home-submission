"""A short-lived server receipt for a single, low-risk routine excerpt."""

import json
import re

from .recall import safe_snippet
from .records import changed, digest, now

# Positive vocabulary for fictional activities. Unknown wording is display only.
_ACTIVITY_VOCABULARY = """the a an and at with of on in during to for from after before this his her their
    used uses likes liked played plays picked chose had held settled settle calm helped
    read reads enjoyed draws drew keeps kept carried loves prefers favorite favourite
    quiet time indoor followed morning afternoon outside recess activity story circle
    drill fire map folded blue green yellow red wooden train soft scarf book blocks toy
    puzzle moon music game drawing picture cards reading break blanket ball lunch
    painting colored pencils garden classroom library playground took place was is"""
_WORDS = frozenset(_ACTIVITY_VOCABULARY.split())


def _snapshot(scope):
    return digest(json.dumps(scope.current(), ensure_ascii=False, sort_keys=True))


def reserve(scope, answer_id, note=None, quote=None):
    value = answer_id
    if note:
        name = scope.choices[scope.child]["name"]
        if (
            note["kind"] != "routine"
            or note.get("pin") == "review"
            or not safe_snippet(note["text"])
            or not safe_snippet(quote)
            or not re.fullmatch(r"[A-Za-z ,]{8,159}[.]?", quote)
            or not set(re.findall("[a-z]+", quote.lower())) <= _WORDS | {name.lower()}
        ):
            return False
        value = json.dumps(
            {
                "id": answer_id,
                "rev": note["id"],
                "offset": note["text"].index(quote),
                "length": len(quote),
                "snapshot": _snapshot(scope),
                "until": now() + 150,
            }
        )
    scope.tx.query(
        "update sessions set readback=? where sid=?", (value, scope.session["sid"])
    )
    return True


def playable(scope, answer_id):
    raw = scope.session.get("readback") or ""
    if not raw.startswith("{") or not isinstance(answer_id, str):
        changed()
    receipt = json.loads(raw)
    if (
        receipt["id"] != answer_id
        or receipt["until"] <= now()
        or _snapshot(scope) != receipt["snapshot"]
    ):
        changed()
    source = next(
        (n for n in scope.current("routine") if n["id"] == receipt["rev"]), None
    )
    if not source:
        changed()
    start = receipt["offset"]
    return source["text"][start : start + receipt["length"]]
