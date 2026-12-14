"""Play stats and game achievements (feature 5).

Counters live in the local SQLite database (play_stats); the achievement list lives in
config/achievements.json. Only the app reports results (a finished game, a saved clip,
minutes watched); the model can't add stats or unlock anything. Achievements are earned
only, never sold, and never go away.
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
CREATE TABLE IF NOT EXISTS play_stats (
    key TEXT PRIMARY KEY,
    value REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS play_achievements (
    id TEXT PRIMARY KEY,
    unlocked_at REAL NOT NULL
);
"""

# Numbered schema steps (see nami/datastore.py): add new steps at the end, never edit shipped ones.
MIGRATIONS = [SCHEMA]

GAMES = ("rally", "trivia", "rhythm", "cards", "knowme", "console", "garden")
RESULTS = ("win", "loss", "draw", "finished")
MAX_SECONDS = 6 * 3600     # one report can't add more than this (keeps a bug from faking ten hours)


@dataclass(frozen=True)
class Achievement:
    id: str
    title: str
    description: str
    icon: str
    stat: str
    goal: float
    reward: str | None = None
    steam: str | None = None


def load_achievements(path: Path) -> list[Achievement]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    out = []
    for a in raw["achievements"]:
        out.append(Achievement(id=a["id"], title=a["title"], description=a["description"],
                               icon=a.get("icon", "🏆"), stat=a["stat"], goal=float(a["goal"]),
                               reward=a.get("reward"), steam=a.get("steam")))
    ids = [a.id for a in out]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate achievement id")
    return out


class StatsError(ValueError):
    pass


class PlayStats:
    def __init__(self, db_path: Path, achievements: list[Achievement], clock=time.time):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = datastore.connect(db_path)
        datastore.migrate(self._db, "play_stats", MIGRATIONS)
        self.achievements = achievements
        self.clock = clock

    # -- counters ---------------------------------------------------------
    def _add(self, key: str, n: float) -> None:
        self._db.execute("INSERT INTO play_stats(key, value) VALUES(?, ?) "
                         "ON CONFLICT(key) DO UPDATE SET value = value + excluded.value", (key, n))

    def values(self) -> dict[str, float]:
        with self._lock:
            rows = self._db.execute("SELECT key, value FROM play_stats").fetchall()
        return {k: v for k, v in rows}

    def unlocked(self) -> dict[str, float]:
        with self._lock:
            rows = self._db.execute("SELECT id, unlocked_at FROM play_achievements").fetchall()
        return {k: v for k, v in rows}

    def record_game(self, game: str, result: str, seconds: float = 0) -> list[Achievement]:
        """A game the app saw finish. Returns achievements unlocked by it."""
        if game not in GAMES:
            raise StatsError(f"unknown game {game!r}")
        if result not in RESULTS:
            raise StatsError(f"unknown result {result!r}")
        seconds = max(0.0, min(float(seconds or 0), MAX_SECONDS))
        with self._lock:
            self._add("games_finished", 1)
            self._add(f"finished:{game}", 1)
            if result == "win":
                self._add("wins", 1)
                self._add(f"wins:{game}", 1)
            elif result == "loss":
                self._add("losses", 1)
                self._add(f"losses:{game}", 1)
            if seconds:
                self._add("play_seconds", seconds)
            self._db.commit()
        return self._check()

    def bump(self, key: str, n: float = 1) -> list[Achievement]:
        """Other counters: clips_made, photos_taken, watch_seconds, cohost_sessions."""
        if key not in ("clips_made", "photos_taken", "watch_seconds", "cohost_sessions"):
            raise StatsError(f"unknown stat {key!r}")
        n = max(0.0, min(float(n), MAX_SECONDS))
        with self._lock:
            self._add(key, n)
            self._db.commit()
        return self._check()

    def _check(self) -> list[Achievement]:
        values = self.values()
        have = self.unlocked()
        new = [a for a in self.achievements if a.id not in have and values.get(a.stat, 0) >= a.goal]
        if new:
            now = self.clock()
            with self._lock:
                self._db.executemany("INSERT OR IGNORE INTO play_achievements(id, unlocked_at) VALUES(?, ?)",
                                     [(a.id, now) for a in new])
                self._db.commit()
        return new

    # -- views ------------------------------------------------------------
    def snapshot(self) -> dict:
        values = self.values()
        have = self.unlocked()
        per_game = {g: {"played": int(values.get(f"finished:{g}", 0)), "wins": int(values.get(f"wins:{g}", 0)),
                        "losses": int(values.get(f"losses:{g}", 0))} for g in GAMES}
        return {
            "stats": {
                "games_finished": int(values.get("games_finished", 0)),
                "wins": int(values.get("wins", 0)), "losses": int(values.get("losses", 0)),
                "hours_played": round(values.get("play_seconds", 0) / 3600, 2),
                "clips_made": int(values.get("clips_made", 0)),
                "watch_hours": round(values.get("watch_seconds", 0) / 3600, 2),
                "cohost_sessions": int(values.get("cohost_sessions", 0)),
                "per_game": per_game,
            },
            "achievements": [self.view(a, values, have) for a in self.achievements],
        }

    @staticmethod
    def view(a: Achievement, values: dict | None = None, have: dict | None = None) -> dict:
        v = (values or {}).get(a.stat, 0)
        at = (have or {}).get(a.id)
        return {"id": a.id, "title": a.title, "description": a.description, "icon": a.icon,
                "reward": a.reward, "steam": a.steam, "unlocked": at is not None, "unlocked_at": at,
                "progress": round(min(1.0, v / a.goal), 3) if a.goal else 1.0}

    def prompt_line(self) -> str | None:
        """One line for her prompt: the record between them (app-reported facts only)."""
        s = self.values()
        n = int(s.get("games_finished", 0))
        if not n:
            return None
        return (f"Games you and Tally finished together: {n} (Tally won {int(s.get('wins', 0))}, "
                f"you won {int(s.get('losses', 0))}); trophies earned: {len(self.unlocked())}.")
