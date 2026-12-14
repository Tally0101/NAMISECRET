"""Time in one place: a clock you can fake in tests, and the local-calendar helpers that date logic
shares (what day a moment falls on, when a day or month starts, "same time tomorrow").

Reading the real time deep inside code is how the focus-session midnight bug slipped in (PR #27).
Code that decides days, weeks or months takes a ``clock`` (a function returning a Unix timestamp,
``time.time`` by default) and uses these helpers, so tests can put "now" at local midnight, on a
daylight-saving change or at the end of a month, in any time zone (tests/backend/test_clock.py).

All helpers work in the PC's local time zone, because players think in local days.
"""
from __future__ import annotations

import datetime as dt
import time
from typing import Callable

Clock = Callable[[], float]


def local_date(ts: float) -> dt.date:
    """The local calendar day a moment falls on."""
    return dt.datetime.fromtimestamp(ts).date()


def day_start(day: dt.date) -> float:
    """Local midnight at the start of ``day`` (a 23- or 25-hour day on a daylight-saving change is fine)."""
    return dt.datetime.combine(day, dt.time()).timestamp()


def day_bounds(day: dt.date) -> tuple[float, float]:
    """[start, end) of a local day as timestamps."""
    return day_start(day), day_start(day + dt.timedelta(days=1))


def day_start_of(ts: float) -> float:
    return day_start(local_date(ts))


def month_start_of(ts: float) -> float:
    d = local_date(ts)
    return day_start(d.replace(day=1))


def week_start(day: dt.date) -> dt.date:
    """Monday of the week ``day`` is in."""
    return day - dt.timedelta(days=day.weekday())


def same_time_next_day(ts: float, days: int = 1) -> float:
    """The same wall-clock time ``days`` later (07:00 stays 07:00 across a daylight-saving change)."""
    d = dt.datetime.fromtimestamp(ts)
    return (d + dt.timedelta(days=days)).timestamp()


class FakeClock:
    """A clock for tests: call it for "now"; move it with :meth:`advance` or :meth:`set_local`."""

    def __init__(self, ts: float | None = None):
        self.ts = time.time() if ts is None else float(ts)

    def __call__(self) -> float:
        return self.ts

    def advance(self, seconds: float = 0, *, minutes: float = 0, hours: float = 0, days: float = 0) -> float:
        self.ts += seconds + minutes * 60 + hours * 3600 + days * 86400
        return self.ts

    def set_local(self, year: int, month: int, day: int, hour: int = 0, minute: int = 0, second: int = 0) -> float:
        self.ts = dt.datetime(year, month, day, hour, minute, second).timestamp()
        return self.ts

    def now(self) -> dt.datetime:
        return dt.datetime.fromtimestamp(self.ts)
