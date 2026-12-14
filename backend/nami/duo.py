"""Duo mode: two companions in the room, taking turns.

The active companion ("lead") and one partner (Nami or another companion from the character
creator) both answer the player: whoever the player addressed goes first, the other adds a
short line. Two at most: a third avatar would cost too much frame time on integrated graphics.

Each speaker keeps their own personality; both share the player's profile, memories and the
same locked ground rules (personality_for). Only the lead moves around the room (actions),
and only the lead's expression changes the saved character state.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .intelligence.providers import ChatMessage
from .memory.store import Turn

MAX_ON_STAGE = 2


@dataclass(frozen=True)
class Speaker:
    id: str          # "nami" or a companion id
    name: str
    blurb: str = ""  # one line about them for the other one's prompt


def who_first(text: str, lead: Speaker, partner: Speaker) -> str:
    """'partner' when the player is talking to the partner (named first), else 'lead'."""
    t = text.lower()

    def at(name: str) -> int:
        m = re.search(rf"\b{re.escape(name.lower())}\b", t)
        return m.start() if m else -1

    p, ld = at(partner.name), at(lead.name)
    if p >= 0 and (ld < 0 or p < ld):
        return "partner"
    return "lead"


def duo_history(turns: list[Turn], me: Speaker, others: dict[str, str], default_speaker: str,
                user_name: str) -> list[ChatMessage]:
    """The chat log from `me`'s side: my lines are mine, everyone else's are labelled user-side lines.

    `others` maps speaker id -> name. A turn with no speaker was said by `default_speaker`
    (logs from before duo mode). Consecutive same-role lines are merged, so providers that
    want alternating turns still get them.
    """
    out: list[ChatMessage] = []
    for t in turns:
        if t.role == "user":
            role, text = "user", f"{user_name}: {t.text}"
        else:
            sid = t.speaker or default_speaker
            if sid == me.id:
                role, text = "assistant", t.text
            else:
                role, text = "user", f"{others.get(sid, 'Your friend')}: {t.text}"
        if out and out[-1].role == role:
            out[-1] = ChatMessage(role, out[-1].content + "\n" + text)
        else:
            out.append(ChatMessage(role, text))
    return out


def duo_note(me: Speaker, other: Speaker, user_name: str) -> str:
    about = f" ({other.blurb})" if other.blurb else ""
    return (f"Duo mode: {other.name}{about} is in the room with you and {user_name}, as a second AI companion. "
            f"You two take turns talking with {user_name}. Lines starting with \"{other.name}:\" are what "
            f"{other.name} said; lines starting with \"{user_name}:\" are {user_name}. Speak only as yourself, "
            f"never write {other.name}'s lines, and keep replies to one or two short sentences so you both get a turn. "
            f"Be friendly with {other.name}: teasing is fine, never mean, and never compete for {user_name}'s attention.")


def follow_up_note(first: Speaker, user_name: str) -> str:
    return (f"{first.name} has just answered (their line is the last one above). Now add your own short take in "
            f"one sentence: react to {first.name}, add something new, or ask {user_name} a question. "
            f"Don't repeat what {first.name} said.")


def _atomic_write(path: Path, data: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(data)
    os.replace(tmp, path)


class DuoStore:
    """data/companions/duo.json: {"partner": "<id>" | null}. Off by default."""

    def __init__(self, root: Path):
        self.path = Path(root) / "duo.json"

    def partner(self) -> str | None:
        try:
            v = json.loads(self.path.read_text(encoding="utf-8")).get("partner")
        except (OSError, ValueError, AttributeError):
            return None
        return v if isinstance(v, str) and v else None

    def set_partner(self, cid: str | None) -> None:
        _atomic_write(self.path, json.dumps({"partner": cid}))


class DuoIn(BaseModel):
    partner: str | None = Field(default=None, max_length=40)


def register_duo(app: FastAPI, store: DuoStore, exists, active, describe) -> None:
    """exists(id) -> bool; active() -> lead id; describe(id) -> public dict (name, voice, avatar url...)."""

    def current() -> dict:
        lead = active()
        partner = store.partner()
        on = partner is not None and partner != lead and exists(partner)
        return {"on": on, "max_on_stage": MAX_ON_STAGE, "lead": describe(lead),
                "partner": describe(partner) if on else None, "partner_id": partner}

    @app.get("/api/duo")
    async def get_duo():
        return current()

    @app.post("/api/duo")
    async def set_duo(body: DuoIn):
        if body.partner is not None:
            if not exists(body.partner):
                raise HTTPException(404, detail={"message": "no such companion"})
            if body.partner == active():
                raise HTTPException(400, detail={"message": "Pick someone other than the active companion."})
        store.set_partner(body.partner)
        return current()
