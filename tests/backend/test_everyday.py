"""Everyday helper: reminder parsing and firing, focus sessions, music status."""

from datetime import datetime, timedelta

import pytest

from nami.everyday import Everyday
from nami.everyday.reminders import ReminderStore, parse_reminder, when_words

NOW = datetime(2026, 12, 13, 14, 0)   # a Sunday, 2pm local


def at(p):
    return datetime.fromtimestamp(p.due_at)


@pytest.mark.parametrize("text,due,what,kind,repeat", [
    ("remind me at 6 to take the bins out", NOW.replace(hour=18), "take the bins out", "reminder", "none"),
    ("Nami, remind me to call mum at 6:30pm", NOW.replace(hour=18, minute=30), "call mum", "reminder", "none"),
    ("remind me in 20 minutes to check the oven", NOW + timedelta(minutes=20), "check the oven", "reminder", "none"),
    ("can you remind me in an hour to stretch", NOW + timedelta(hours=1), "stretch", "reminder", "none"),
    ("remind me in half an hour", NOW + timedelta(minutes=30), "your reminder", "reminder", "none"),
    ("wake me up at 7 every day", (NOW + timedelta(days=1)).replace(hour=7), "wake up", "alarm", "daily"),
    ("set an alarm for 7:30am tomorrow", (NOW + timedelta(days=1)).replace(hour=7, minute=30), "wake up", "alarm", "none"),
    ("remind me at 9 tomorrow morning to submit the essay", (NOW + timedelta(days=1)).replace(hour=9),
     "submit the essay", "reminder", "none"),
    ("remind me at noon to eat", (NOW + timedelta(days=1)).replace(hour=12), "eat", "reminder", "none"),
    ("remind me at 1 to feed the cat", (NOW + timedelta(days=1)).replace(hour=1), "feed the cat", "reminder", "none"),
    ("remind me at 15:45 that the stream starts", NOW.replace(hour=15, minute=45), "the stream starts", "reminder", "none"),
    ("remind me to buy food for 2 people at 6pm", NOW.replace(hour=18), "buy food for 2 people", "reminder", "none"),
    ("set a timer for 10 minutes", NOW + timedelta(minutes=10), "your reminder", "reminder", "none"),
])
def test_parse_reminder(text, due, what, kind, repeat):
    p = parse_reminder(text, NOW)
    assert p is not None, text
    assert at(p) == due
    assert (p.text, p.kind, p.repeat) == (what, kind, repeat)


@pytest.mark.parametrize("text", [
    "what reminders do I have", "cancel my alarm", "I forgot to set an alarm lol", "remind me later",
    "that reminds me of FF7", "hey nami how was your day", "",
])
def test_parse_ignores_non_reminders(text):
    assert parse_reminder(text, NOW) is None


def test_store_fires_once_and_daily_moves_on(tmp_path):
    t = [NOW.timestamp()]
    s = ReminderStore(tmp_path / "db.sqlite3", clock=lambda: t[0])
    one = s.add("bins", "reminder", t[0] + 60)
    daily = s.add("wake up", "alarm", t[0] + 120, "daily")
    assert s.due() == []
    t[0] += 130
    assert [r.id for r in s.due()] == [one.id, daily.id]
    assert s.due() == []                                    # returned once
    assert {r.id for r in s.ringing()} == {one.id, daily.id}
    s.finish(one.id, "snooze", 5)
    assert s.get(one.id).status == "pending" and s.get(one.id).due_at == pytest.approx(t[0] + 300)
    s.finish(daily.id, "done")
    nxt = s.get(daily.id)
    assert nxt.status == "pending" and nxt.due_at == pytest.approx(NOW.timestamp() + 120 + 86400)
    s.finish(one.id, "cancel")
    assert [r.id for r in s.upcoming()] == [daily.id]
    with pytest.raises(ValueError):
        s.add("past", "reminder", t[0] - 3600)


def test_when_words():
    n = NOW.timestamp()
    assert when_words(NOW.replace(hour=18).timestamp(), n) == "at 18:00 today"
    assert when_words((NOW + timedelta(days=1)).replace(hour=7).timestamp(), n) == "at 07:00 tomorrow"


def test_chat_sets_reminder_and_nami_hears_it(client):
    r = client.post("/api/chat", json={"session_id": "s1", "text": "remind me in 20 minutes to drink water"})
    assert r.status_code == 200
    body = r.json()
    assert body["reminder"]["text"] == "drink water"
    assert "drink water" in body["reply"]                   # offline mode confirms it too
    lst = client.get("/api/reminders").json()
    assert [x["text"] for x in lst["upcoming"]] == ["drink water"]
    # an ordinary message sets nothing
    assert client.post("/api/chat", json={"session_id": "s1", "text": "hi"}).json()["reminder"] is None


def test_voice_turn_sets_reminder(client):
    r = client.post("/api/turns", json={"session_id": "s1", "role": "user", "text": "wake me up at 7",
                                        "channel": "voice"}).json()
    assert r["reminder"]["kind"] == "alarm"


def test_reminder_api_add_finish_and_validation(client):
    r = client.post("/api/reminders", json={"text": "stretch", "phrase": "in 5 minutes"})
    assert r.status_code == 200
    rid = r.json()["reminder"]["id"]
    assert client.post("/api/reminders", json={"text": "x", "phrase": "whenever"}).status_code == 400
    assert client.post("/api/reminders", json={"text": "x", "due_at": 1.0}).status_code == 400
    assert client.post(f"/api/reminders/{rid}", json={"action": "cancel"}).json()["upcoming"] == []
    assert client.post("/api/reminders/999", json={"action": "done"}).status_code == 404
    assert client.post(f"/api/reminders/{rid}", json={"action": "explode"}).status_code == 422


def test_unseen_ringing_reminder_gets_a_toast_once(tmp_path):
    t = [NOW.timestamp()]
    shown = []
    ev = Everyday(tmp_path / "db.sqlite3", clock=lambda: t[0], toast=lambda a, b: shown.append(b))
    seen = ev.reminders.add("bins", "reminder", t[0] + 10)
    unseen = ev.reminders.add("oven", "reminder", t[0] + 10)
    t[0] += 20
    ev.ringing()
    ev.seen(seen.id)
    ev.check_toasts()
    assert shown == []                     # not ringing long enough yet
    t[0] += 61
    ev.check_toasts()
    ev.check_toasts()
    assert shown == ["oven"] and unseen.id not in ev._seen


def test_focus_status_and_stats(client):
    r = client.post("/api/focus", json={"phase": "focus", "ends_at": 9e9, "task": "maths", "nudge": True,
                                        "round": 1, "rounds": 4}).json()
    assert r["status"]["phase"] == "focus" and r["status"]["nudge"]
    scene = client.app.state.everyday.describe()
    assert "focus session on: maths" in scene and "nudge" in scene
    r = client.post("/api/focus", json={"phase": "break", "ends_at": 9e9, "task": "maths",
                                        "completed_minutes": 25, "round": 1, "rounds": 4}).json()
    assert r["stats"]["today"] == 25 and r["stats"]["sessions_today"] == 1 and len(r["stats"]["days"]) == 7
    assert client.post("/api/focus", json={"phase": "nap"}).status_code == 422
    client.post("/api/focus", json={"phase": "off"})
    assert "focus" not in (client.app.state.everyday.describe() or "")


def test_music_status_reaches_the_prompt(client):
    client.post("/api/music", json={"playing": True, "title": "Neon Drift", "source": "station", "bpm": 92,
                                    "humming": True})
    text = client.get("/api/scene").status_code == 200 and client.app.state.everyday.describe()
    assert "Neon Drift" in text and "humming" in text
    client.post("/api/music", json={"playing": False})
    assert client.app.state.everyday.describe() is None


def test_sing_mode_reaches_the_prompt(client):
    client.post("/api/music", json={"playing": True, "title": "Cozy Rain", "source": "station", "bpm": 64,
                                    "humming": True, "singing": True})
    text = client.app.state.everyday.describe()
    assert "singing along" in text and "never words from real songs" in text
    # a song file from Tally's PC: never claims to sing its lyrics
    client.post("/api/music", json={"playing": True, "title": "x", "source": "file", "singing": True})
    assert "singing along" not in client.app.state.everyday.describe()
    client.post("/api/music", json={"playing": False})


def test_focus_session_across_midnight_counts_today(tmp_path):
    """A session that ends just after midnight belongs to the day it finished (it broke main at 00:07)."""
    from nami.everyday.focus import FocusLog
    just_after = datetime(2026, 12, 14, 0, 7).timestamp()
    log = FocusLog(tmp_path / "db.sqlite3", clock=lambda: just_after)
    log.log(25, "maths")  # started 23:42 the day before
    s = log.stats()
    assert s["today"] == 25 and s["sessions_today"] == 1 and s["week"] == 25
    assert s["days"][-1]["date"] == "2026-12-14" and s["days"][-2]["minutes"] == 0
