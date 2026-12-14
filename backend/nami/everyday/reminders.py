"""Reminders and alarms: a small plain-language parser plus a SQLite store.

The parser is deterministic on purpose: it reads Tally's own words ("remind me
at 6 to take the bins out", "wake me up at 7:30 every day", "in 20 minutes")
and never the model's, so a reminder can't be invented by the AI and works in
offline/free mode too. Times are this PC's local time (the backend runs on it).
"""

from __future__ import annotations

import re
import sqlite3
import threading
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from pathlib import Path
from .. import datastore

MAX_TEXT = 120
MAX_PENDING = 50

SCHEMA = """
CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('reminder', 'alarm')),
    due_at REAL NOT NULL,
    repeat TEXT NOT NULL DEFAULT 'none' CHECK (repeat IN ('none', 'daily')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ringing', 'done', 'cancelled')),
    created_at REAL NOT NULL,
    fired_at REAL
);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders(status, due_at);
"""

# Numbered schema steps (see nami/datastore.py): add new steps at the end, never edit shipped ones.
MIGRATIONS = [SCHEMA]


@dataclass
class ParsedReminder:
    text: str
    kind: str        # reminder | alarm
    due_at: float    # unix seconds
    repeat: str      # none | daily


@dataclass
class Reminder:
    id: int
    text: str
    kind: str
    due_at: float
    repeat: str
    status: str
    created_at: float
    fired_at: float | None

    def public(self) -> dict:
        d = asdict(self)
        d["due_local"] = datetime.fromtimestamp(self.due_at).strftime("%Y-%m-%d %H:%M")
        return d


# ---- parsing ---------------------------------------------------------------

_NUM = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
        "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20,
        "thirty": 30, "forty": 40, "forty-five": 45, "fifty": 50, "sixty": 60, "ninety": 90}
_UNIT = {"s": 1, "sec": 1, "secs": 1, "second": 1, "seconds": 1,
         "m": 60, "min": 60, "mins": 60, "minute": 60, "minutes": 60,
         "h": 3600, "hr": 3600, "hrs": 3600, "hour": 3600, "hours": 3600}

_TRIGGER = re.compile(
    r"\b(remind me|reminder|set an? (?:alarm|timer)|alarm (?:for|at)|wake me(?: up)?|timer for)\b", re.I)
_ALARM = re.compile(r"\b(alarm|wake me)\b", re.I)
_DAILY = re.compile(r"\b(every ?day|daily|every (?:morning|night|evening)|each (?:day|morning))\b", re.I)
_TOMORROW = re.compile(r"\btomorrow\b", re.I)
_IN = re.compile(r"\bin\s+(half an hour|an? hour and a half|(\d+(?:\.\d+)?|[a-z-]+)\s*"
                 r"(seconds?|secs?|minutes?|mins?|hours?|hrs?|h|m|s)\b)", re.I)
_FOR_DURATION = re.compile(r"\btimer for\s+(\d+|[a-z-]+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b", re.I)
_AT = re.compile(r"\b(?:at|for|by|@)\s+(noon|midday|midnight|(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?"
                 r"(?:\s+(?:in the\s+)?(morning|afternoon|evening|tonight|night))?)(?![\d:])", re.I)
_BARE_TIME = re.compile(r"\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\W|$)", re.I)
_WHAT = re.compile(r"\b(?:to|that|about|so (?:that )?i)\s+(.+)$", re.I)


def _number(word: str) -> float | None:
    try:
        return float(word)
    except ValueError:
        return _NUM.get(word.lower())


def _clock(hour: int, minute: int, ampm: str | None, part: str | None, now: datetime, alarm: bool,
           tomorrow: bool) -> datetime | None:
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return None
    ampm = (ampm or "").lower().replace(".", "")
    part = (part or "").lower()
    if ampm == "pm" or part in {"afternoon", "evening", "tonight", "night"}:
        if hour < 12:
            hour += 12
    elif ampm == "am" or part == "morning":
        if hour == 12:
            hour = 0
    base = now.replace(second=0, microsecond=0) + (timedelta(days=1) if tomorrow else timedelta())
    explicit = bool(ampm or part) or hour > 12 or hour == 0
    if explicit:
        cands = [base.replace(hour=hour, minute=minute)]
    elif alarm:  # "wake me up at 7" means the morning
        cands = [base.replace(hour=hour % 12, minute=minute)]
    else:        # "at 6": whichever 6 o'clock comes next
        cands = [base.replace(hour=hour % 12, minute=minute), base.replace(hour=hour % 12 + 12, minute=minute)]
    if tomorrow:
        return min(cands)
    future = [c for c in cands if c > now]
    return min(future) if future else min(cands) + timedelta(days=1)


def _strip_time_words(s: str, used: str = "") -> str:
    if used:
        s = s.replace(used, " ", 1)
    s = _IN.sub(" ", s)
    s = _AT.sub(lambda m: " " if m.group(0).split()[0].lower() in {"at", "@"} or m.group(4) else m.group(0), s)
    s = _BARE_TIME.sub(" ", s)
    s = _DAILY.sub(" ", s)
    s = _TOMORROW.sub(" ", s)
    return s


def parse_reminder(text: str, now: datetime | None = None) -> ParsedReminder | None:
    """Tally's message -> a reminder/alarm, or None if it isn't one (or has no clear time)."""
    if not text or len(text) > 500 or not _TRIGGER.search(text):
        return None
    now = now or datetime.now()
    low = text.strip()
    if re.search(r"\b(don't|do not|stop|cancel|delete|remove|what|which|any)\b.{0,20}\b(remind|reminder|alarm)", low, re.I):
        return None   # questions and cancellations are handled in the panel, not here
    alarm = bool(_ALARM.search(low))
    daily = bool(_DAILY.search(low))
    tomorrow = bool(_TOMORROW.search(low))
    due: datetime | None = None
    used = ""
    m = _IN.search(low) or _FOR_DURATION.search(low)
    if m:
        phrase = m.group(1).lower()
        if phrase == "half an hour":
            secs = 1800.0
        elif "hour and a half" in phrase:
            secs = 5400.0
        else:
            n = _number(m.group(2) if m.re is _IN else m.group(1))
            unit = _UNIT.get((m.group(3) if m.re is _IN else m.group(2)).lower())
            secs = n * unit if n is not None and unit else None
        if secs is not None and 10 <= secs <= 7 * 86400:
            due = now + timedelta(seconds=secs)
            daily = False
    if due is None:
        found = list(_AT.finditer(low))
        # "buy food for 2 people at 6pm": prefer "at ..." or a time with am/pm over a stray "for 2"
        m = next((f for f in found if f.group(0).split()[0].lower() in {"at", "@"} or f.group(4) or f.group(5)),
                 found[0] if found else None)
        if m:
            used = m.group(0)
            word = m.group(1).lower()
            if word in {"noon", "midday"}:
                due = _clock(12, 0, "pm", None, now, False, tomorrow)
            elif word == "midnight":
                due = _clock(0, 0, "am", None, now, False, tomorrow)
            else:
                due = _clock(int(m.group(2)), int(m.group(3) or 0), m.group(4), m.group(5), now, alarm, tomorrow)
        else:
            b = _BARE_TIME.search(low)
            if b:
                due = _clock(int(b.group(1)), int(b.group(2) or 0), b.group(3), None, now, alarm, tomorrow)
    if due is None:
        return None
    what = ""
    w = _WHAT.search(_strip_time_words(_TRIGGER.sub(" ", low, count=1), used))
    if w:
        what = w.group(1)
    what = re.sub(r"\s+", " ", what).strip(" .,!?;:-'\"")
    what = re.sub(r"^(please|pls)\s+", "", what, flags=re.I)
    what = re.sub(r"\s+(please|pls|thanks|thank you|nami)$", "", what, flags=re.I)
    if not what:
        what = "wake up" if alarm else "your reminder"
    return ParsedReminder(text=what[:MAX_TEXT], kind="alarm" if alarm else "reminder",
                          due_at=due.timestamp(), repeat="daily" if daily else "none")


# ---- storage ---------------------------------------------------------------

class ReminderStore:
    def __init__(self, path: Path, clock=time.time):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = datastore.connect(path)
        datastore.migrate(self._db, "reminders", MIGRATIONS)
        self._clock = clock

    def _rows(self, sql: str, args: tuple = ()) -> list[Reminder]:
        with self._lock:
            return [Reminder(*r) for r in self._db.execute(
                "SELECT id, text, kind, due_at, repeat, status, created_at, fired_at FROM reminders " + sql, args)]

    def get(self, rid: int) -> Reminder | None:
        r = self._rows("WHERE id = ?", (rid,))
        return r[0] if r else None

    def add(self, text: str, kind: str, due_at: float, repeat: str = "none") -> Reminder:
        text = re.sub(r"\s+", " ", text).strip()[:MAX_TEXT] or "your reminder"
        if kind not in {"reminder", "alarm"} or repeat not in {"none", "daily"}:
            raise ValueError("bad reminder kind or repeat")
        if due_at < self._clock() - 60:
            raise ValueError("that time has already passed")
        if len(self.upcoming()) >= MAX_PENDING:
            raise ValueError(f"you already have {MAX_PENDING} reminders; finish or delete some first")
        with self._lock:
            cur = self._db.execute(
                "INSERT INTO reminders (text, kind, due_at, repeat, created_at) VALUES (?, ?, ?, ?, ?)",
                (text, kind, due_at, repeat, self._clock()))
            self._db.commit()
            rid = int(cur.lastrowid)
        return self.get(rid)  # type: ignore[return-value]

    def upcoming(self) -> list[Reminder]:
        return self._rows("WHERE status IN ('pending', 'ringing') ORDER BY due_at")

    def recent_done(self, limit: int = 10) -> list[Reminder]:
        return self._rows("WHERE status = 'done' ORDER BY fired_at DESC LIMIT ?", (limit,))

    def due(self) -> list[Reminder]:
        """Pending reminders whose time has come; marks them ringing (returned once each)."""
        now = self._clock()
        fresh = self._rows("WHERE status = 'pending' AND due_at <= ? ORDER BY due_at", (now,))
        if fresh:
            with self._lock:
                self._db.executemany("UPDATE reminders SET status = 'ringing', fired_at = ? WHERE id = ?",
                                     [(now, r.id) for r in fresh])
                self._db.commit()
        return [self.get(r.id) for r in fresh]  # type: ignore[misc]

    def ringing(self) -> list[Reminder]:
        return self._rows("WHERE status = 'ringing' ORDER BY due_at")

    def finish(self, rid: int, action: str, snooze_min: int = 5) -> Reminder | None:
        """done / snooze / cancel. A daily one that's done moves on to tomorrow."""
        r = self.get(rid)
        if r is None:
            return None
        now = self._clock()
        with self._lock:
            if action == "snooze":
                self._db.execute("UPDATE reminders SET status = 'pending', due_at = ? WHERE id = ?",
                                 (now + max(1, min(snooze_min, 120)) * 60, rid))
            elif action == "cancel":
                self._db.execute("UPDATE reminders SET status = 'cancelled' WHERE id = ?", (rid,))
            elif action == "done" and r.repeat == "daily":
                nxt = r.due_at
                while nxt <= now:
                    nxt = (datetime.fromtimestamp(nxt) + timedelta(days=1)).timestamp()
                self._db.execute("UPDATE reminders SET status = 'pending', due_at = ? WHERE id = ?", (nxt, rid))
            elif action == "done":
                self._db.execute("UPDATE reminders SET status = 'done' WHERE id = ?", (rid,))
            else:
                raise ValueError("action must be done, snooze or cancel")
            self._db.commit()
        return self.get(rid)


def when_words(due_at: float, now: float | None = None) -> str:
    """'at 18:00 today', 'at 07:30 tomorrow', 'on Mon 15 Dec at 09:00'."""
    d = datetime.fromtimestamp(due_at)
    n = datetime.fromtimestamp(now if now is not None else time.time())
    hm = d.strftime("%H:%M")
    if d.date() == n.date():
        return f"at {hm} today"
    if d.date() == (n + timedelta(days=1)).date():
        return f"at {hm} tomorrow"
    return f"on {d.strftime('%a %d %b')} at {hm}"
