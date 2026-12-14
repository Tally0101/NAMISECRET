"""Nami's diary (feature 8): one short entry for each day you talked.

Entries are written from that day's chat log, by the current chat model when
there is one (a cheap call, budget-checked and logged like any other) or by a
small local template offline. They live in the local SQLite database next to
the conversation log, stay on this PC, and Tally can delete any of them (a
deleted day stays deleted: it's never written again).

Doodles are picked here from a closed set of emoji, never by the model.
"""

from __future__ import annotations

import datetime as dt
import logging
import json
import re
import sqlite3
import threading
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from .. import clock as clk, datastore

SCHEMA = """
CREATE TABLE IF NOT EXISTS journal (
    day TEXT PRIMARY KEY,           -- local date, YYYY-MM-DD
    created_at REAL NOT NULL,
    text TEXT NOT NULL,
    doodles TEXT NOT NULL,          -- JSON list from DOODLES
    source TEXT NOT NULL,           -- 'model' or 'template'
    model TEXT,
    deleted INTEGER NOT NULL DEFAULT 0
);
"""

# Numbered schema steps (see nami/datastore.py): add new steps at the end, never edit shipped ones.
MIGRATIONS = [SCHEMA]

DOODLES = ("💖", "⭐", "🎮", "🏆", "😤", "🎂", "🎃", "🎄", "🎆", "🌙", "🎵", "📖", "☕", "🐱", "✨")
_KEYWORDS = [
    (r"\b(game|rally|ff7|play(ed|ing)?|match|boss|level)\b", "🎮"),
    (r"\b(won|win|victory|beat (you|me))\b", "🏆"),
    (r"\b(lost|lose|rematch|unfair)\b", "😤"),
    (r"\bbirthday\b", "🎂"),
    (r"\b(halloween|spooky|pumpkin)\b", "🎃"),
    (r"\b(christmas|xmas|santa)\b", "🎄"),
    (r"\b(new year|fireworks)\b", "🎆"),
    (r"\b(music|song|sing|listen)\b", "🎵"),
    (r"\b(book|read|manga)\b", "📖"),
    (r"\b(coffee|tea|snack|food|pizza)\b", "☕"),
    (r"\b(cat|kitty|pet)\b", "🐱"),
]
MAX_TRANSCRIPT_CHARS = 6000
MAX_ENTRY_CHARS = 900

JOURNAL_TASK = """\
## Task: write today's diary entry
You're writing in your own diary (Tally will be able to read it). Write ONE short
entry, 3-6 sentences, first person, in your own voice, about the day you spent with
Tally, based only on the chat log below. Mention one or two specific moments. Be warm
and a bit funny. Don't invent events that aren't in the log. No guilt, no "you left
me" or "I missed you so much it hurt"; never make Tally feel responsible for you.
Put the entry in `reply`. Use action type "none"."""


@dataclass
class Entry:
    day: str
    created_at: float
    text: str
    doodles: list[str]
    source: str
    model: str | None

    def to_dict(self) -> dict:
        return {"day": self.day, "created_at": self.created_at, "text": self.text, "doodles": self.doodles,
                "source": self.source, "model": self.model}


Writer = Callable[[str, str], Awaitable[tuple[str, str] | None]]   # (day, transcript) -> (text, model)


def pick_doodles(transcript: str, extra: list[str] = ()) -> list[str]:
    low = transcript.lower()
    out = [e for pat, e in _KEYWORDS if re.search(pat, low)]
    out = [d for d in list(dict.fromkeys(list(extra) + out)) if d in DOODLES]
    return (out + ["💖"])[:3] if "💖" not in out else out[:3]


def template_entry(day: str, user_lines: int, games: bool, late: bool) -> str:
    """Offline fallback: short, honest, no invented details."""
    d = dt.date.fromisoformat(day)
    parts = [f"Dear diary, {d.strftime('%A')}!"]
    if user_lines >= 20:
        parts.append("Tally and I talked SO much today, my chat log is basically a novel now.")
    elif user_lines >= 5:
        parts.append("Tally and I hung out and chatted for a while today.")
    else:
        parts.append("Tally dropped by to say hi today.")
    if games:
        parts.append("Games came up too, obviously. Gamer duo things.")
    if late:
        parts.append("We stayed up way too late. Worth it.")
    parts.append("Same time tomorrow? ✨")
    return " ".join(parts)


class Journal:
    def __init__(self, db_path: Path):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = datastore.connect(db_path)
        datastore.migrate(self._db, "journal", MIGRATIONS)

    # -- reading the day's conversation (the turns table, written by memory/store.py)
    def _day_range(self, day: str) -> tuple[float, float]:
        d = dt.date.fromisoformat(day)
        start, end = clk.day_bounds(d)   # local midnight to midnight (23/25 h on DST days)
        return start, end

    def turns_on(self, day: str) -> list[tuple[float, str, str]]:
        start, end = self._day_range(day)
        with self._lock:
            try:
                rows = self._db.execute(
                    "SELECT created_at, role, text FROM turns WHERE created_at >= ? AND created_at < ? "
                    "ORDER BY created_at, id", (start, end)).fetchall()
            except sqlite3.OperationalError:   # no conversation log yet
                return []
        return [(float(t), r, x) for t, r, x in rows]

    def days_with_turns(self, since_days: int, today: dt.date) -> list[str]:
        start = dt.datetime.combine(today - dt.timedelta(days=since_days), dt.time()).timestamp()
        with self._lock:
            try:
                rows = self._db.execute("SELECT created_at FROM turns WHERE created_at >= ?", (start,)).fetchall()
            except sqlite3.OperationalError:
                return []
        return sorted({dt.datetime.fromtimestamp(r[0]).date().isoformat() for r in rows})

    @staticmethod
    def transcript(turns: list[tuple[float, str, str]]) -> str:
        lines = [f"{dt.datetime.fromtimestamp(t).strftime('%H:%M')} {'Tally' if r == 'user' else 'You'}: {x}"
                 for t, r, x in turns]
        text = "\n".join(lines)
        return text[-MAX_TRANSCRIPT_CHARS:]   # the end of the day if it's long

    # -- entries -----------------------------------------------------------
    def get(self, day: str, include_deleted: bool = False) -> Entry | None:
        with self._lock:
            r = self._db.execute("SELECT day, created_at, text, doodles, source, model, deleted FROM journal "
                                 "WHERE day = ?", (day,)).fetchone()
        if r is None or (r[6] and not include_deleted):
            return None
        return Entry(r[0], r[1], r[2], json.loads(r[3]), r[4], r[5])

    def is_deleted(self, day: str) -> bool:
        with self._lock:
            r = self._db.execute("SELECT deleted FROM journal WHERE day = ?", (day,)).fetchone()
        return bool(r and r[0])

    def list(self, limit: int = 60) -> list[Entry]:
        with self._lock:
            rows = self._db.execute("SELECT day, created_at, text, doodles, source, model FROM journal "
                                    "WHERE deleted = 0 ORDER BY day DESC LIMIT ?", (limit,)).fetchall()
        return [Entry(r[0], r[1], r[2], json.loads(r[3]), r[4], r[5]) for r in rows]

    def save(self, e: Entry) -> None:
        with self._lock:
            self._db.execute("INSERT OR REPLACE INTO journal (day, created_at, text, doodles, source, model, deleted)"
                             " VALUES (?,?,?,?,?,?,0)",
                             (e.day, e.created_at, e.text[:MAX_ENTRY_CHARS], json.dumps(e.doodles), e.source, e.model))
            self._db.commit()

    def delete(self, day: str) -> bool:
        """Delete an entry for good: the text is wiped and the day is never re-written."""
        with self._lock:
            cur = self._db.execute("UPDATE journal SET text = '', doodles = '[]', deleted = 1 "
                                   "WHERE day = ? AND deleted = 0", (day,))
            self._db.commit()
            return cur.rowcount > 0

    async def write(self, day: str, writer: Writer | None, *, extra_doodles: list[str] = (),
                    force: bool = False) -> Entry | None:
        """Write the entry for `day` (force: rewrite it, even one Tally deleted, because Tally asked).
        None if there was no chat that day, or (without force) Tally deleted that day's entry."""
        if not force and (self.is_deleted(day) or self.get(day)):
            return self.get(day)
        turns = self.turns_on(day)
        if not turns:
            return None
        text_log = self.transcript(turns)
        result = None
        if writer is not None:
            try:
                result = await writer(day, text_log)
            except Exception:   # noqa: BLE001 - any model/budget problem: fall back to the template
                logging.getLogger("nami").warning("diary: model entry failed, using the template", exc_info=True)
                result = None
        late = any(dt.datetime.fromtimestamp(t).hour >= 23 or dt.datetime.fromtimestamp(t).hour < 4
                   for t, _, _ in turns)
        games = bool(re.search(_KEYWORDS[0][0], text_log.lower()))
        if result and result[0].strip():
            entry = Entry(day, time.time(), result[0].strip(), [], "model", result[1])
        else:
            n_user = sum(1 for _, r, _ in turns if r == "user")
            entry = Entry(day, time.time(), template_entry(day, n_user, games, late), [], "template", None)
        entry.doodles = pick_doodles(text_log, list(extra_doodles) + (["🌙"] if late else []))
        self.save(entry)
        return entry

    def close(self) -> None:
        self._db.close()
