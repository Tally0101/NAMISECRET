"""Persistent part of the Character State Manager (frontend/src/state/characterStore.ts).

The frontend store validates every action and owns the rules. The backend
only keeps the persistent snapshot (outfit, location, mood...) between
launches, and validates it again with the same closed sets, because anything
that reaches disk must be safe to load.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, ValidationError

Mood = Literal["neutral", "happy", "playful", "excited", "affectionate", "curious", "amused",
               "embarrassed", "confused", "thoughtful", "sleepy", "focused", "annoyed",
               "concerned", "surprised"]
Activity = Literal["chatting", "gaming", "listening_to_music", "drawing", "reading", "relaxing",
                   "sleeping", "stretching"]
Location = Literal["desk", "bed", "beanbag", "window"]
Posture = Literal["sitting", "standing", "lying_down", "leaning"]
ConversationMode = Literal["silent", "quiet", "casual", "interactive"]
PetActivity = Literal["sleeping", "wandering", "playing", "eating", "sitting_on_desk", "away"]


class WorldState(BaseModel):
    model_config = {"extra": "forbid"}

    mood: Mood = "happy"
    energy: float = Field(default=0.6, ge=0.0, le=1.0)
    activity: Activity = "chatting"
    location: Location = "desk"
    posture: Posture = "sitting"
    outfit: str = Field(default="default", pattern=r"^[a-z0-9_-]{1,40}$")
    conversation_mode: ConversationMode = "interactive"
    gaming_mode: bool = False
    music_playing: str | None = Field(default=None, max_length=120)
    pet_activity: PetActivity = "sleeping"


def load_world(path: Path) -> WorldState:
    try:
        return WorldState.model_validate(json.loads(Path(path).read_text(encoding="utf-8")))
    except (OSError, ValueError, ValidationError):
        return WorldState()  # missing or corrupt: start fresh rather than crash


def save_world(path: Path, world: WorldState) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(world.model_dump_json(indent=2), encoding="utf-8")
    os.replace(tmp, path)  # atomic: a crash never leaves half a file
