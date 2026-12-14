"""Date logic at the awkward moments: local midnight, daylight-saving changes, month ends, in
several time zones (nami/clock.py). Buyers live everywhere; the developer's PC is one zone."""
from __future__ import annotations

import datetime as dt
import os
import time
from pathlib import Path

import pytest

from nami import clock as clk
from nami.clock import FakeClock
from nami.everyday.focus import FocusLog
from nami.everyday.reminders import ReminderStore, parse_reminder, when_words
from nami.play.recap import week_of
from nami.telemetry.budget import Limits, SpendLedger

ZONES = ["America/New_York", "Europe/London", "Australia/Sydney", "Asia/Kolkata", "Pacific/Auckland"]

pytestmark = pytest.mark.skipif(not hasattr(time, "tzset"), reason="needs time.tzset (not on Windows)")


@pytest.fixture(params=ZONES)
def tz(request):
    old = os.environ.get("TZ")
    os.environ["TZ"] = request.param
    time.tzset()
    yield request.param
    if old is None:
        os.environ.pop("TZ", None)
    else:
        os.environ["TZ"] = old
    time.tzset()


def dst_days(year: int = 2027) -> list[dt.date]:
    """Local days in `year` whose length isn't 24 h (the daylight-saving changes in this zone)."""
    out, d = [], dt.date(year, 1, 1)
    while d.year == year:
        a, b = clk.day_bounds(d)
        if round(b - a) != 86400:
            out.append(d)
        d += dt.timedelta(days=1)
    return out


def test_day_bounds_cover_every_moment_once(tz):
    for d in dst_days() + [dt.date(2027, 1, 31), dt.date(2027, 2, 28), dt.date(2027, 12, 31)]:
        a, b = clk.day_bounds(d)
        assert clk.local_date(a) == d and clk.local_date(b - 1) == d and clk.local_date(b) == d + dt.timedelta(days=1)


def test_zones_with_dst_have_short_and_long_days(tz):
    days = dst_days()
    if tz in ("Asia/Kolkata",):
        assert days == []
    else:
        lengths = sorted(round(clk.day_bounds(d)[1] - clk.day_bounds(d)[0]) for d in days)
        assert lengths == [82800, 90000]


def test_same_time_next_day_keeps_wall_clock_across_dst(tz):
    for d in dst_days():
        before = dt.datetime.combine(d - dt.timedelta(days=1), dt.time(7, 0)).timestamp()
        after = clk.same_time_next_day(before)
        assert dt.datetime.fromtimestamp(after).time() == dt.time(7, 0)
        assert clk.local_date(after) == d


def test_daily_alarm_done_on_dst_day_rings_at_7_next_day(tz, tmp_path: Path):
    for d in dst_days():
        c = FakeClock()
        c.set_local(d.year, d.month, d.day, 6, 0)
        store = ReminderStore(tmp_path / f"r{d}.sqlite3", clock=c)
        due = dt.datetime.combine(d, dt.time(7, 0)).timestamp()
        r = store.add("wake up", "alarm", due, repeat="daily")
        c.set_local(d.year, d.month, d.day, 7, 1)
        r = store.finish(r.id, "done")
        nxt = dt.datetime.fromtimestamp(r.due_at)
        assert nxt.date() == d + dt.timedelta(days=1) and nxt.time() == dt.time(7, 0)


def test_focus_session_across_midnight_counts_today(tz, tmp_path: Path):
    c = FakeClock()
    c.set_local(2027, 3, 1, 0, 10)          # just after midnight, after a month end
    log = FocusLog(tmp_path / "f.sqlite3", clock=c)
    log.log(25, "essay", started_at=c() - 25 * 60)   # 23:45 -> 00:10
    s = log.stats()
    assert s["today"] == 25 and s["sessions_today"] == 1
    assert s["days"][-1]["date"] == "2027-03-01" and s["days"][-2]["date"] == "2027-02-28"


def test_focus_week_has_seven_distinct_days_through_dst(tz, tmp_path: Path):
    for d in dst_days():
        c = FakeClock()
        c.set_local(d.year, d.month, d.day, 23, 30)
        s = FocusLog(tmp_path / f"w{d}.sqlite3", clock=c).stats()
        dates = [x["date"] for x in s["days"]]
        assert len(set(dates)) == 7 and dates[-1] == d.isoformat()


def test_spend_day_and_month_reset_at_local_midnight(tz, tmp_path: Path):
    c = FakeClock()
    c.set_local(2027, 1, 31, 23, 59)
    led = SpendLedger(tmp_path / "s.sqlite3", Limits(daily_usd=1, monthly_usd=10), clock=c)
    led.record(0.5, kind="chat")
    assert led.totals()["today_usd"] == 0.5 and led.totals()["month_usd"] == 0.5
    c.advance(minutes=2)                     # 1 February, 00:01
    t = led.totals()
    assert t["today_usd"] == 0 and t["month_usd"] == 0


def test_week_starts_monday(tz):
    assert week_of(dt.date(2027, 1, 3)) == dt.date(2026, 12, 28)   # a Sunday across new year
    assert week_of(dt.date(2027, 1, 4)) == dt.date(2027, 1, 4)


def test_when_words_today_and_tomorrow_near_midnight(tz):
    now = dt.datetime(2027, 12, 31, 23, 50).timestamp()
    assert when_words(dt.datetime(2027, 12, 31, 23, 55).timestamp(), now).endswith("today")
    assert when_words(dt.datetime(2028, 1, 1, 0, 5).timestamp(), now).endswith("tomorrow")


def test_parse_tomorrow_on_the_last_day_of_the_month(tz):
    p = parse_reminder("remind me tomorrow at 9am to call the bank", dt.datetime(2027, 2, 28, 22, 0))
    assert p is not None
    due = dt.datetime.fromtimestamp(p.due_at) if isinstance(p.due_at, (int, float)) else p.due_at
    assert (due.month, due.day, due.hour) == (3, 1, 9)
