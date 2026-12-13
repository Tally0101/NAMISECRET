"""Room decorating layouts (feature 12): which items Tally placed where, per room.

Saved in data/decor.json (local and git-ignored like the rest of data/). Everything is
validated: known item kinds only, positions inside a sane box, at most 40 items a room.
The frontend checks walls, furniture and her walking paths; this just keeps the file sane.
"""

from __future__ import annotations

import json
import math
import threading
from pathlib import Path

from pydantic import BaseModel, Field

from .scene import DecorKind

MAX_ITEMS = 40
ROOM_PATTERN = r"^[A-Za-z0-9_. -]{1,40}$"


class DecorItem(BaseModel):
    id: str = Field(max_length=24, pattern=r"^[A-Za-z0-9_-]+$")
    kind: DecorKind
    x: float = Field(ge=-6, le=6)
    z: float = Field(ge=-6, le=6)
    rot: float = Field(ge=-2 * math.pi, le=2 * math.pi)


class DecorLayout(BaseModel):
    items: list[DecorItem] = Field(default_factory=list, max_length=MAX_ITEMS)


class DecorStore:
    def __init__(self, path: Path):
        self.path = path
        self._lock = threading.Lock()

    def all(self) -> dict[str, list[dict]]:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        out: dict[str, list[dict]] = {}
        for room, items in (raw.get("rooms") or {}).items() if isinstance(raw, dict) else []:
            try:
                out[str(room)] = [i.model_dump(mode="json") for i in DecorLayout(items=items).items]
            except ValueError:
                continue  # a hand-edited file with a bad room: skip that room
        return out

    def put(self, room: str, layout: DecorLayout) -> list[dict]:
        with self._lock:
            rooms = self.all()
            rooms[room] = [i.model_dump(mode="json") for i in layout.items]
            if not rooms[room]:
                del rooms[room]
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"rooms": rooms}, indent=1), encoding="utf-8")
            tmp.replace(self.path)
            return rooms.get(room, [])
