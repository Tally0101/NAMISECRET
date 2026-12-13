"""Her life between conversations: moods, routine, diary, friendship levels, birthdays."""

from __future__ import annotations

import asyncio
import datetime as dt

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.config import REPO_ROOT
from nami.expression import CharacterState, StateConfig
from nami.intelligence.providers import MockProvider
from nami.life import Life
from nami.life.bond import Bond, BondRules
from nami.life.calendar import Calendar, valid_mmdd
from nami.life.journal import DOODLES, Journal, pick_doodles
from nami.life.mood import EVENT_NUDGES, Mood, name_mood
from nami.life.routine import Routine, RoutineError
from nami.memory import ConversationStore

CORE = REPO_ROOT / "nami_core"


class Clock:
    def __init__(self, when: dt.datetime):
        self.when = when

    def __call__(self) -> dt.datetime:
        return self.when

    def advance(self, **kw) -> None:
        self.when += dt.timedelta(**kw)


def make_life(tmp_path, when: dt.datetime):
    cfg = StateConfig.load(CORE / "character_state.json")
    holder = {"s": CharacterState(cfg, updated_at=when.timestamp())}
    clock = Clock(when)
    life = Life(core_dir=CORE, data_dir=tmp_path / "data", state=lambda: holder["s"],
                save_state=lambda: None, clock=clock)
    return life, holder, clock


# -- moods ------------------------------------------------------------------
def test_moods_are_named_from_bounded_state_and_clock():
    base = {"happiness": 0.65, "energy": 0.55, "excitement": 0.35, "focus": 0.5, "frustration": 0.05}
    assert name_mood(base, 14) is Mood.cheerful
    assert name_mood(base | {"excitement": 0.6}, 14) is Mood.excited
    assert name_mood(base | {"energy": 0.4}, 1) is Mood.sleepy      # late night: sleepier sooner
    assert name_mood(base | {"energy": 0.4}, 14) is Mood.cheerful
    assert name_mood(base | {"focus": 0.8}, 14) is Mood.focused
    assert name_mood(base | {"frustration": 0.25}, 14) is Mood.grumpy
    assert name_mood(base, 14, asleep=True) is Mood.sleepy


def test_life_events_nudge_by_small_capped_steps_and_fade():
    cfg = StateConfig.load(CORE / "character_state.json")
    s = CharacterState(cfg, updated_at=0)
    for _ in range(20):                         # a huge losing streak
        s.nudge(EVENT_NUDGES["loss_streak"], now=0)
    assert s.values["frustration"] <= cfg.caps["frustration"]   # bounded
    d = s.nudge({"happiness": 5.0}, now=0)
    assert d["happiness"] <= cfg.max_step                        # one step at most
    s.decay(now=6 * 3600)                                        # hours later: back to normal
    assert abs(s.values["frustration"] - cfg.baseline["frustration"]) < 0.01


def test_welcome_back_is_happy_never_guilt(tmp_path):
    life, holder, clock = make_life(tmp_path, dt.datetime(2026, 12, 13, 15, 0))
    life.touch()
    happy0 = holder["s"].values["happiness"]
    clock.advance(days=3)
    life.touch()
    assert holder["s"].values["happiness"] > happy0 - 0.01
    text = life.describe()
    assert "came back after 3 days" in text and "happy to see" in text
    assert "lonely" in text and "Don't guilt" in text   # the instruction forbids it


def test_loss_streak_gives_a_short_playful_sulk(tmp_path):
    life, holder, clock = make_life(tmp_path, dt.datetime(2026, 12, 13, 15, 0))
    for _ in range(3):
        life.on_game("nami_lost")
        clock.advance(minutes=3)
    assert life.current_mood() is Mood.grumpy
    assert "rematch" in life.describe() and "joking" in life.describe()
    clock.advance(hours=3)
    assert life.current_mood() is not Mood.grumpy   # it passes on its own


# -- routine ------------------------------------------------------------------
def test_routine_follows_the_clock_and_wraps_midnight():
    r = Routine.load(CORE / "routine.json")
    assert r.at(8, 0).activity == "stretching"
    assert r.at(14, 0).activity == "gaming"
    assert r.at(21, 0).activity == "reading" and r.at(21, 0).seats[0] == "couch"
    assert r.at(23, 45).activity == "sleeping" and r.at(3, 0).activity == "sleeping"
    with pytest.raises(RoutineError):
        Routine.parse({"blocks": [{"start": "25:00", "end": "01:00", "activity": "gaming"}]})
    with pytest.raises(RoutineError):
        Routine.parse({"blocks": [{"start": "01:00", "end": "02:00", "activity": "hacking"}]})


def test_waking_her_up_then_she_stays_awake(tmp_path):
    life, holder, clock = make_life(tmp_path, dt.datetime(2026, 12, 13, 2, 0))
    assert life.asleep() and life.current_mood() is Mood.sleepy
    life.on_user_turn("text")
    assert not life.asleep()
    assert "five more minutes" in life.describe() and "Never make them feel bad" in life.describe()
    clock.advance(hours=3)
    assert life.asleep()   # back to sleep later


# -- friendship -------------------------------------------------------------------
def test_friendship_only_goes_up_and_is_capped_per_day(tmp_path):
    rules = BondRules.load(CORE / "bond.json")
    b = Bond(tmp_path / "db.sqlite3", rules)
    for _ in range(500):
        b.earn("chat_turn", "2026-12-13")
    assert b.total() == rules.daily_cap
    assert b.earn("game_finished", "2026-12-13") == 0
    b.earn("game_finished", "2026-12-14")
    s = b.snapshot()
    assert s["level"] == 2 and s["points"] == rules.daily_cap + rules.points["game_finished"]
    assert any("birthday" in t for t in s["topics"]) and s["items"] == ["poster_pixel_heart"]
    assert b.earn("not_a_thing", "2026-12-15") == 0
    with pytest.raises(ValueError):
        BondRules(rules.points, 10, list(reversed(rules.levels)))


# -- birthdays and holidays ------------------------------------------------------------
def test_calendar_seasons_birthdays_and_wrapping():
    cal = Calendar.load(CORE / "events.json")
    ids = lambda d, b=None: [e["id"] for e in cal.today(d, b)]
    assert ids(dt.date(2026, 12, 13)) == ["christmas"]
    assert ids(dt.date(2026, 12, 31)) == ["new_year"] and ids(dt.date(2027, 1, 1)) == ["new_year"]
    assert ids(dt.date(2026, 10, 31)) == ["halloween"]
    assert ids(dt.date(2026, 4, 23), "04-23") == ["tally_birthday"]
    assert ids(dt.date(2026, 7, 7)) == ["nami_birthday"]
    up = cal.upcoming(dt.date(2026, 12, 13))
    assert up[0]["id"] == "new_year" and up[0]["in_days"] == 18
    assert valid_mmdd("02-29") and not valid_mmdd("02-30") and not valid_mmdd("13-01") and not valid_mmdd("4-1")


# -- diary -------------------------------------------------------------------------
def test_diary_written_from_the_days_chat_and_deletable(tmp_path):
    db = tmp_path / "db.sqlite3"
    store = ConversationStore(db)
    day = dt.datetime(2026, 12, 12, 21, 0)
    store.add(session_id="s", role="user", text="rematch at neon rally?", channel="text", created_at=day.timestamp())
    store.add(session_id="s", role="assistant", text="you're ON", channel="text", created_at=day.timestamp() + 5)
    j = Journal(db)
    seen = {}

    async def writer(d, transcript):
        seen["t"] = transcript
        return "Dear diary, Tally challenged me to a rematch. I'm ready.", "test-model"

    e = asyncio.run(j.write("2026-12-12", writer))
    assert e.source == "model" and "rematch" in e.text and "Tally: rematch" in seen["t"]
    assert "🎮" in e.doodles and all(x in DOODLES for x in e.doodles)
    assert asyncio.run(j.write("2026-12-11", writer)) is None     # no chat that day: no entry
    assert j.delete("2026-12-12") and j.get("2026-12-12") is None
    assert asyncio.run(j.write("2026-12-12", writer)) is None     # deleted days stay deleted
    # offline: a short honest template, no invented details
    e2 = asyncio.run(j.write("2026-12-12", None, force=True))
    assert e2.source == "template" and "Dear diary" in e2.text


def test_doodles_come_from_a_closed_set():
    assert pick_doodles("we played FF7 and I won, then pizza") == ["🎮", "🏆", "☕"]
    assert pick_doodles("hello") == ["💖"]
    assert all(d in DOODLES for d in pick_doodles("<script>", ["💣"]))


# -- API and prompt --------------------------------------------------------------------
class Capture(MockProvider):
    async def respond(self, instructions, messages):
        self.instructions = instructions
        return await super().respond(instructions, messages)


def test_life_api_and_prompt(settings):
    prov = Capture(seed=1)
    c = TestClient(create_app(settings, provider=prov))
    s = c.get("/api/life").json()
    assert s["mood"]["id"] in {m.value for m in Mood}
    assert s["bond"]["level"] == 1 and s["routine"]["activity"]
    c.post("/api/chat", json={"session_id": "a", "text": "hi"})
    assert c.get("/api/life").json()["bond"]["points"] >= 1
    # birthday: optional, validated, kept local
    assert c.post("/api/life/birthday", json={"birthday": "13-40"}).status_code == 422
    assert c.post("/api/life/birthday", json={"birthday": "04-23"}).json()["user_birthday"] == "04-23"
    assert c.post("/api/life/birthday", json={"birthday": None}).json()["user_birthday"] is None
    # games: mood + friendship
    r = c.post("/api/game/result", json={"game": "rally", "summary": "you beat Tally 7-3", "outcome": "nami_won"})
    assert r.status_code == 200 and "state" in r.json()
    assert c.post("/api/game/result", json={"game": "rally", "summary": "x 7-3", "outcome": "cheat"}).status_code == 422
    # diary: mock provider -> offline template for today, then delete
    e = c.post("/api/life/journal/today").json()["entry"]
    assert e["source"] == "template"
    assert c.delete(f"/api/life/journal/{e['day']}").status_code == 200
    assert c.get("/api/life/journal").json()["entries"] == []
    # the prompt carries her mood, routine and friendship
    c.post("/api/chat", json={"session_id": "a", "text": "what are you up to"})
    assert "Your mood right now:" in prov.instructions
    assert "daily routine" in prov.instructions and "Your friendship with Tally: level" in prov.instructions
    routes = c.get("/api/life/routine").json()["blocks"]
    assert len(routes) >= 4


# -- story events -----------------------------------------------------------------------
from nami.life.story import PROPS, Story, StoryBook, StoryError  # noqa: E402


def test_story_book_ships_valid_and_rejects_bad_props():
    book = StoryBook.load(CORE / "story.json")
    assert {d.kind for d in book.defs} == {"hobby", "redecorate", "seasonal"}
    assert all(d.prop is None or d.prop in PROPS for d in book.defs)
    from nami.life.story import _defs
    with pytest.raises(StoryError):
        _defs({"hobbies": [{"id": "x", "news": "n", "prop": "flamethrower"}]})


def test_story_pacing_one_at_a_time_and_nothing_piles_up_while_away():
    book = StoryBook.load(CORE / "story.json")
    st = Story(book, {"seed": 7})
    day = dt.date(2026, 12, 13)
    first = st.tick(day, level=1)
    assert first is not None                      # first open: a surprise right away
    assert st.tick(day, level=1) is None          # never two in a day
    # away for a month: coming back gives exactly one new thing, not a backlog
    later = day + dt.timedelta(days=30)
    assert st.tick(later, level=1) is not None
    assert st.tick(later, level=1) is None
    assert len(st.history) == 2
    # nothing expires: everything stays in the history, and seeing it is just a flag
    st.mark_seen()
    assert st.view(later)["news"] == [] and len(st.view(later)["history"]) == 2


def test_story_respects_season_level_and_one_hobby_at_a_time():
    book = StoryBook.load(CORE / "story.json")
    st = Story(book, {"seed": 1})
    day = dt.date(2026, 7, 1)
    seen = []
    for i in range(40):
        d = st.tick(day + dt.timedelta(days=i * 5), level=1)
        if d:
            seen.append((d, day + dt.timedelta(days=i * 5)))
    for d, when in seen:
        assert d.min_level <= 1                                    # telescope/lanterns need a higher level
        assert not d.season or when.month in d.season              # no snow in July
    hobbies = [(d, w) for d, w in seen if d.kind == "hobby"]
    for (a, wa), (b, wb) in zip(hobbies, hobbies[1:]):
        assert wb >= wa + dt.timedelta(days=a.days)                # never two hobbies at once
    seasonal_ids = [d.id for d, _ in seen if d.kind == "seasonal"]
    assert seasonal_ids.count("summer_festival") <= 2              # once per story year


def test_story_props_can_be_put_away_and_hobby_changes_routine(tmp_path):
    life, holder, clock = make_life(tmp_path, dt.datetime(2026, 12, 13, 19, 0))
    st = life.story()
    st.s["history"].append({"id": "guitar", "day": "2026-12-13", "seen": False, "again": False})
    st.s["next"] = "2026-12-20"
    life._save()
    s = life.status()
    assert "guitar" in s["story"]["props"] and s["story"]["hobby"]["id"] == "guitar"
    assert "guitar" in s["routine"]["label"] and s["routine"]["seats"] == ["bed", "couch"]
    assert "learning guitar" in life.describe() and "never make Tally feel they missed out" in life.describe()
    life.story_prop("guitar", True)
    assert "guitar" not in life.status()["story"]["props"]
    with pytest.raises(ValueError):
        life.story_prop("bazooka", True)
    life.story_seen()
    assert life.status()["story"]["news"] == []
    clock.advance(days=10)                       # the hobby settles into something she knows
    assert "Hobbies you've picked up before: guitar" in life.describe()


def test_story_api(settings):
    c = TestClient(create_app(settings, provider=MockProvider(seed=2)))
    s = c.get("/api/life").json()["story"]
    assert len(s["news"]) == 1                    # first open: one surprise
    assert c.post("/api/life/story/seen").json()["story"]["news"] == []
    prop = s["news"][0]["prop"]
    if prop:
        assert prop not in c.post("/api/life/story/prop", json={"prop": prop, "hidden": True}).json()["story"]["props"]
    assert c.post("/api/life/story/prop", json={"prop": "nope", "hidden": True}).status_code == 422
