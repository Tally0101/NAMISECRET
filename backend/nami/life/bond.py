"""Relationship levels (feature 9): friendship points that only go up.

Points come from spending time together (chat turns, finished games, diary
days) with a daily cap, so no single day or trick counts for much. There is no
decay, no streak and nothing to buy: levels are earned only (see the fairness
rules in the plan doc). Levels unlock topics for her prompt and item ids that
the wardrobe and room features can read.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from .. import datastore

SCHEMA = """
CREATE TABLE IF NOT EXISTS bond_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at REAL NOT NULL,
    day TEXT NOT NULL,
    kind TEXT NOT NULL,
    points INTEGER NOT NULL CHECK (points >= 0)
);
CREATE INDEX IF NOT EXISTS bond_day ON bond_log(day);
"""

# Numbered schema steps (see nami/datastore.py): add new steps at the end, never edit shipped ones.
MIGRATIONS = [SCHEMA]


@dataclass(frozen=True)
class Level:
    level: int
    name: str
    at: int
    topics: tuple[str, ...]
    items: tuple[str, ...]


class BondRules:
    def __init__(self, points: dict[str, int], daily_cap: int, levels: list[Level]):
        if not levels or levels[0].at != 0:
            raise ValueError("bond.json: the first level must start at 0")
        if any(b.at <= a.at for a, b in zip(levels, levels[1:])):
            raise ValueError("bond.json: level thresholds must go up")
        self.points = points
        self.daily_cap = daily_cap
        self.levels = levels

    @classmethod
    def load(cls, path: Path) -> BondRules:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
        levels = [Level(int(x["level"]), str(x["name"]), int(x["at"]),
                        tuple(x.get("unlocks", {}).get("topics", [])),
                        tuple(x.get("unlocks", {}).get("items", []))) for x in raw["levels"]]
        pts = {k: max(0, int(v)) for k, v in raw.get("points", {}).items()}
        return cls(pts, max(1, int(raw.get("daily_cap", 40))), levels)

    def level_for(self, total: int) -> Level:
        cur = self.levels[0]
        for lv in self.levels:
            if total >= lv.at:
                cur = lv
        return cur

    def next_level(self, total: int) -> Level | None:
        return next((lv for lv in self.levels if lv.at > total), None)


class Bond:
    def __init__(self, db_path: Path, rules: BondRules):
        self.rules = rules
        self._lock = threading.Lock()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._db = datastore.connect(db_path)
        datastore.migrate(self._db, "bond", MIGRATIONS)

    def total(self) -> int:
        with self._lock:
            return int(self._db.execute("SELECT COALESCE(SUM(points), 0) FROM bond_log").fetchone()[0])

    def earned_on(self, day: str) -> int:
        with self._lock:
            return int(self._db.execute("SELECT COALESCE(SUM(points), 0) FROM bond_log WHERE day = ?",
                                        (day,)).fetchone()[0])

    def has(self, kind: str, day: str) -> bool:
        with self._lock:
            return self._db.execute("SELECT 1 FROM bond_log WHERE kind = ? AND day = ? LIMIT 1",
                                    (kind, day)).fetchone() is not None

    def earn(self, kind: str, day: str, now: float | None = None) -> int:
        """Add points for something done together. Returns the points actually added."""
        pts = self.rules.points.get(kind, 0)
        if pts <= 0:
            return 0
        room = self.rules.daily_cap - self.earned_on(day)
        pts = max(0, min(pts, room))
        if pts == 0:
            return 0
        with self._lock:
            self._db.execute("INSERT INTO bond_log (created_at, day, kind, points) VALUES (?,?,?,?)",
                             (now or time.time(), day, kind, pts))
            self._db.commit()
        return pts

    def snapshot(self) -> dict:
        total = self.total()
        lv = self.rules.level_for(total)
        nxt = self.rules.next_level(total)
        unlocked = [x for x in self.rules.levels if x.at <= total]
        return {
            "points": total, "level": lv.level, "name": lv.name,
            "level_at": lv.at, "next_at": nxt.at if nxt else None, "next_name": nxt.name if nxt else None,
            "topics": [t for x in unlocked for t in x.topics],
            "items": [i for x in unlocked for i in x.items],
            "upcoming": ({"level": nxt.level, "name": nxt.name, "topics": list(nxt.topics), "items": list(nxt.items)}
                         if nxt else None),
            "levels": [{"level": x.level, "name": x.name, "at": x.at} for x in self.rules.levels],
        }

    def describe(self) -> str:
        s = self.snapshot()
        topics = "; ".join(s["topics"][-6:])
        return (f"Your friendship with Tally: level {s['level']} ({s['name']}). It only ever grows, and it "
                "never changes how much you care; it just means you know each other better. "
                + (f"Things you're comfy bringing up now, when it fits: {topics}." if topics else ""))

    def close(self) -> None:
        self._db.close()
