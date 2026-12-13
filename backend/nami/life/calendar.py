"""Birthdays and holidays (feature 10).

`nami_core/events.json` sets the dates, room decorations and a note for her
prompt. Tally's birthday is optional and personal: it lives in data/ (git-ignored)
and is only ever used locally and in the model prompt.
"""

from __future__ import annotations

import datetime as dt
import json
import re
from dataclasses import dataclass
from pathlib import Path

DECOR = ("birthday", "halloween", "christmas", "new_year", "valentine")
_MMDD = re.compile(r"^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")


def valid_mmdd(s: str) -> bool:
    if not _MMDD.match(s or ""):
        return False
    m, d = map(int, s.split("-"))
    try:
        dt.date(2024, m, d)   # leap year: 02-29 is allowed
    except ValueError:
        return False
    return True


@dataclass(frozen=True)
class Event:
    id: str
    name: str
    start: str      # MM-DD
    end: str        # MM-DD (inclusive, may wrap past new year)
    decor: str
    outfit_hint: str
    free_item: str
    note: str

    def active(self, mmdd: str) -> bool:
        if self.start <= self.end:
            return self.start <= mmdd <= self.end
        return mmdd >= self.start or mmdd <= self.end

    def to_dict(self) -> dict:
        return {"id": self.id, "name": self.name, "from": self.start, "to": self.end, "decor": self.decor,
                "outfit_hint": self.outfit_hint, "free_item": self.free_item}


class Calendar:
    def __init__(self, events: list[Event], nami_birthday: str):
        self.events = events
        self.nami_birthday = nami_birthday

    @classmethod
    def load(cls, path: Path) -> Calendar:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
        events = []
        for e in raw.get("events", []):
            start, end = str(e["from"]), str(e.get("to", e["from"]))
            if not (valid_mmdd(start) and valid_mmdd(end)):
                raise ValueError(f"events.json: bad date in {e.get('id')}")
            decor = str(e.get("decor", ""))
            if decor not in DECOR:
                raise ValueError(f"events.json: unknown decor {decor!r}")
            events.append(Event(str(e["id"]), str(e["name"]), start, end, decor,
                                str(e.get("outfit_hint", "")), str(e.get("free_item", "")), str(e.get("note", ""))))
        nb = str(raw.get("nami_birthday", ""))
        return cls(events, nb if valid_mmdd(nb) else "")

    def today(self, day: dt.date, user_birthday: str | None = None) -> list[dict]:
        """Events active on `day`, each with its decor and prompt note."""
        mmdd = day.strftime("%m-%d")
        out = []
        if user_birthday and user_birthday == mmdd:
            out.append({"id": "tally_birthday", "name": "Tally's birthday", "decor": "birthday",
                        "outfit_hint": "party hat", "free_item": "item_birthday_cake",
                        "note": "It's TALLY'S BIRTHDAY today! Your room is decorated with balloons and a cake. "
                                "Wish them happy birthday warmly the first time you talk today, and offer to sing "
                                "Happy Birthday (it's fine to sing it)."})
        if self.nami_birthday and self.nami_birthday == mmdd:
            out.append({"id": "nami_birthday", "name": "Nami's birthday", "decor": "birthday",
                        "outfit_hint": "party hat", "free_item": "item_party_hat",
                        "note": "It's YOUR birthday today. You're excited and a bit shy about it; "
                                "don't expect or ask for gifts."})
        for e in self.events:
            if e.active(mmdd):
                out.append(e.to_dict() | {"note": e.note})
        return out

    def upcoming(self, day: dt.date, user_birthday: str | None = None, within_days: int = 30) -> list[dict]:
        out = []
        for i in range(1, within_days + 1):
            d = day + dt.timedelta(days=i)
            for e in self.today(d, user_birthday):
                if e["id"] not in {x["id"] for x in out} and e["id"] not in {x["id"] for x in self.today(day, user_birthday)}:
                    out.append({"id": e["id"], "name": e["name"], "date": d.isoformat(), "in_days": i})
        return out
