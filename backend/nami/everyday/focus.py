"""Study / work buddy: focus sessions (runtime status + a small SQLite log).

The timer itself runs in the app (so it keeps ticking with the panel closed);
the app reports start / break / end here so Nami knows Tally is focusing (keeps
replies short) and so finished focus time can be shown as plain totals.
No streaks or "don't break your streak" pressure: totals only (project rule).
"""

from __future__ import annotations

import sqlite3
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from .. import datastore

SCHEMA = """
CREATE TABLE IF NOT EXISTS focus_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at REAL NOT NULL,
    minutes REAL NOT NULL,
    task TEXT NOT NULL DEFAULT ''
);
"""

# Numbered schema steps (see nami/datastore.py): add new steps at the end, never edit shipped ones.
MIGRATIONS = [SCHEMA]


class FocusLog:
    def __init__(self, path: Path, clock=time.time):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = datastore.connect(path)
        datastore.migrate(self._db, "focus", MIGRATIONS)
        self._clock = clock
        # runtime status (not persisted)
        self.phase = "off"          # off | focus | break
        self.ends_at: float | None = None
        self.task = ""
        self.nudge = False          # Tally asked her to nudge them if they drift (needs screen sharing)
        self.round = 0
        self.rounds = 0

    def set_status(self, phase: str, ends_at: float | None, task: str, nudge: bool, rnd: int, rounds: int) -> None:
        if phase not in {"off", "focus", "break"}:
            raise ValueError("phase must be off, focus or break")
        self.phase, self.ends_at = phase, ends_at if phase != "off" else None
        self.task, self.nudge = task.strip()[:80], bool(nudge) and phase != "off"
        self.round, self.rounds = max(0, rnd), max(0, rounds)

    def log(self, minutes: float, task: str = "", started_at: float | None = None) -> None:
        if not 0.5 <= minutes <= 240:
            raise ValueError("focus minutes must be between 0.5 and 240")
        with self._lock:
            self._db.execute("INSERT INTO focus_sessions (started_at, minutes, task) VALUES (?, ?, ?)",
                             (started_at or self._clock() - minutes * 60, minutes, task.strip()[:80]))
            self._db.commit()

    def stats(self, days: int = 7) -> dict:
        """Minutes per day for the last `days` days (oldest first), today's total, and the week's.

        A session counts on the day it finished, so one that started before midnight and
        ended after it shows up in today's total (what Tally just did), not yesterday's.
        """
        today = datetime.fromtimestamp(self._clock()).date()
        start = datetime.combine(today - timedelta(days=days - 1), datetime.min.time()).timestamp()
        with self._lock:
            # sessions are at most 240 min, so anything finishing in the window started after start - 240 min
            rows = self._db.execute("SELECT started_at, minutes FROM focus_sessions WHERE started_at >= ?",
                                    (start - 240 * 60,)).fetchall()
        per = {(today - timedelta(days=i)).isoformat(): 0.0 for i in range(days - 1, -1, -1)}
        sessions_today = 0
        for at, mins in rows:
            day = datetime.fromtimestamp(at + mins * 60).date()
            if day.isoformat() in per:
                per[day.isoformat()] += mins
            sessions_today += day == today
        return {"days": [{"date": k, "minutes": round(v, 1)} for k, v in per.items()],
                "today": round(per[today.isoformat()], 1), "week": round(sum(per.values()), 1),
                "sessions_today": sessions_today}

    def snapshot(self) -> dict:
        return {"phase": self.phase, "ends_at": self.ends_at, "task": self.task, "nudge": self.nudge,
                "round": self.round, "rounds": self.rounds}

    def describe(self) -> str | None:
        if self.phase == "off":
            return None
        left = max(0, round(((self.ends_at or self._clock()) - self._clock()) / 60))
        what = f" on: {self.task}" if self.task else ""
        if self.phase == "focus":
            line = (f"Study buddy: Tally is in a focus session{what} (round {self.round} of {self.rounds}, "
                    f"about {left} min left). You're studying at your desk too. Keep any reply very short and "
                    "encouraging, and don't start new topics until the break.")
            if self.nudge:
                line += (" Tally asked you to nudge them, kindly and briefly, if their shared screen shows "
                         "them drifting to videos, social media or games instead of their work.")
            return line
        return (f"Study buddy: Tally is on a break (about {left} min) after a focus round{what}. "
                "Chat a little, cheer them on, maybe suggest water or a stretch.")
