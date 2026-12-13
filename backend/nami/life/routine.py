"""Nami's daily routine (feature 7): what she'd be doing at this time of day.

`nami_core/routine.json` lists time blocks in local time. The app asks which
block it is, then uses the existing walk and sit actions to put her there when
nobody is talking to her. Pure and clock-injected, so it's easy to test.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

ACTIVITIES = ("stretching", "gaming", "chatting", "reading", "relaxing", "drawing",
              "listening_to_music", "sleeping")
PLACES = ("center", "desk", "bed", "window", "tv", "shelves", "couch")
SEATS = ("bed", "chair", "couch")


class RoutineError(ValueError):
    pass


def _minutes(hhmm: str) -> int:
    try:
        h, m = hhmm.split(":")
        h, m = int(h), int(m)
    except ValueError as e:
        raise RoutineError(f"bad time {hhmm!r}, use HH:MM") from e
    if not (0 <= h < 24 and 0 <= m < 60):
        raise RoutineError(f"bad time {hhmm!r}")
    return h * 60 + m


@dataclass(frozen=True)
class Block:
    start: int          # minutes after midnight
    end: int
    activity: str
    label: str
    places: tuple[str, ...]
    seats: tuple[str, ...]

    def contains(self, minute: int) -> bool:
        if self.start <= self.end:
            return self.start <= minute < self.end
        return minute >= self.start or minute < self.end   # wraps past midnight

    def to_dict(self) -> dict:
        return {"start": f"{self.start // 60:02d}:{self.start % 60:02d}",
                "end": f"{self.end // 60:02d}:{self.end % 60:02d}",
                "activity": self.activity, "label": self.label,
                "places": list(self.places), "seats": list(self.seats)}


class Routine:
    def __init__(self, blocks: list[Block]):
        if not blocks:
            raise RoutineError("routine needs at least one block")
        self.blocks = blocks

    @classmethod
    def parse(cls, raw: dict) -> Routine:
        blocks = []
        for b in raw.get("blocks", []):
            act = str(b.get("activity", ""))
            if act not in ACTIVITIES:
                raise RoutineError(f"unknown activity {act!r}")
            places = tuple(p for p in b.get("places", []) if p in PLACES)
            seats = tuple(s for s in b.get("seats", []) if s in SEATS)
            label = str(b.get("label", act))[:120]
            blocks.append(Block(_minutes(b["start"]), _minutes(b["end"]), act, label, places, seats))
        return cls(blocks)

    @classmethod
    def load(cls, path: Path) -> Routine:
        return cls.parse(json.loads(Path(path).read_text(encoding="utf-8")))

    def at(self, hour: int, minute: int = 0) -> Block:
        m = hour * 60 + minute
        for b in self.blocks:
            if b.contains(m):
                return b
        # a gap in the file: keep her relaxing wherever she is
        return Block(m, (m + 1) % 1440, "relaxing", "relaxing", (), ())
