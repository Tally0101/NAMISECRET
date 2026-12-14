"""Spending monitor with configurable limits.

Every estimated cost (text chat, realtime voice usage, live minutes) is
recorded in SQLite. Before starting anything that costs money (a chat reply,
a voice session), the app checks the day's and month's totals against the
limits; over a limit, the request is refused with a clear message instead of
spending. Limits come from .env (NAMI_DAILY_LIMIT_USD, NAMI_MONTHLY_LIMIT_USD)
and can be changed at runtime from the settings panel.

Costs are estimates from config/pricing.json; the provider's billing page is
the source of truth.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from pathlib import Path
from .. import clock as clk, datastore


# Numbered schema steps (see nami/datastore.py): add new steps at the end, never edit shipped ones.
MIGRATIONS = [
    "CREATE TABLE IF NOT EXISTS spend ("
    " id INTEGER PRIMARY KEY, created_at REAL NOT NULL, kind TEXT NOT NULL,"
    " model TEXT, usd REAL NOT NULL, session_id TEXT);",
]

class BudgetExceeded(RuntimeError):
    def __init__(self, scope: str, spent: float, limit: float):
        super().__init__(f"{scope} spending limit reached: ${spent:.2f} of ${limit:.2f}")
        self.scope, self.spent, self.limit = scope, spent, limit


@dataclass
class Limits:
    daily_usd: float | None = None
    monthly_usd: float | None = None
    # warn in the UI once this share of a limit is used
    warn_ratio: float = 0.8


_month_start = clk.month_start_of   # local calendar month (nami/clock.py)
_day_start = clk.day_start_of


class SpendLedger:
    def __init__(self, db_path: Path, limits: Limits | None = None, clock=time.time):
        self.limits = limits or Limits()
        self._clock = clock
        self._lock = threading.Lock()
        self._db = datastore.connect(db_path)
        datastore.migrate(self._db, "spend", MIGRATIONS)

    def record(self, usd: float | None, *, kind: str, model: str | None = None,
               session_id: str | None = None) -> None:
        if not usd or usd <= 0:
            return
        with self._lock:
            self._db.execute(
                "INSERT INTO spend (created_at, kind, model, usd, session_id) VALUES (?,?,?,?,?)",
                (self._clock(), kind, model, float(usd), session_id))
            self._db.commit()

    def _sum_since(self, since: float) -> float:
        with self._lock:
            row = self._db.execute("SELECT COALESCE(SUM(usd),0) FROM spend WHERE created_at >= ?",
                                   (since,)).fetchone()
        return float(row[0])

    def by_kind(self, since: float) -> dict[str, float]:
        """Spend per feature (chat, voice, game_talk, coach...) since a time, largest first."""
        with self._lock:
            rows = self._db.execute(
                "SELECT kind, SUM(usd) FROM spend WHERE created_at >= ? GROUP BY kind "
                "ORDER BY SUM(usd) DESC", (since,)).fetchall()
        return {k: round(float(v), 4) for k, v in rows}

    def totals(self) -> dict:
        now = self._clock()
        day, month = self._sum_since(_day_start(now)), self._sum_since(_month_start(now))
        lim = self.limits

        def status(spent: float, limit: float | None) -> str:
            if limit is None:
                return "no limit"
            if spent >= limit:
                return "blocked"
            return "warning" if spent >= limit * lim.warn_ratio else "ok"

        return {
            "today_usd": round(day, 4), "month_usd": round(month, 4),
            "daily_limit_usd": lim.daily_usd, "monthly_limit_usd": lim.monthly_usd,
            "daily_status": status(day, lim.daily_usd), "monthly_status": status(month, lim.monthly_usd),
            "month_by_feature": self.by_kind(_month_start(now)),
        }

    def check(self) -> None:
        """Raise BudgetExceeded if a limit is already used up."""
        t = self.totals()
        if self.limits.daily_usd is not None and t["today_usd"] >= self.limits.daily_usd:
            raise BudgetExceeded("daily", t["today_usd"], self.limits.daily_usd)
        if self.limits.monthly_usd is not None and t["month_usd"] >= self.limits.monthly_usd:
            raise BudgetExceeded("monthly", t["month_usd"], self.limits.monthly_usd)
