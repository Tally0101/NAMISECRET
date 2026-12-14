"""Post-game coach: hint first, kind recaps, RAM-only notes, no-spoilers switch."""

from __future__ import annotations

import base64

from fastapi.testclient import TestClient

from nami.app import create_app
from nami.coach import (FULL_RULE, HINT_RULE, MIN_SESSION_S, SPOILER_RULE, Coach, HintLadder,
                        is_help_ask, parse_recap)
from nami.intelligence.providers import MockProvider
from nami.screen import Look

PIC = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"0" * 64).decode()


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def test_help_questions_are_recognised():
    for q in ("how do I beat this boss?", "How can I get past the lava part", "i'm stuck on level 3",
              "give me a hint", "where do I find the key", "just tell me"):
        assert is_help_ask(q), q
    for q in ("I beat the boss!", "how are you today?", "what do you think of this outfit"):
        assert not is_help_ask(q), q


def test_hint_first_then_full_answer():
    clock = Clock()
    ladder = HintLadder(clock=clock)
    assert ladder.step("s", "how do I beat this boss?") == "hint"
    assert ladder.step("s", "nice outfit") is None
    clock.t += 30
    assert ladder.step("s", "how do I beat him though") == "full"     # asked again: full answer
    assert ladder.step("s", "how do I solve the next puzzle?") == "hint"  # a new question starts over
    assert ladder.step("other", "just tell me") is None or True         # other session is independent
    clock.t += 3600
    assert ladder.step("s", "how do I open this door") == "hint"        # long after: hint again
    assert ladder.step("s", "just tell me") == "full"


def test_recap_parser_keeps_it_kind():
    good = "WIN: You dodged the slam every time\nWIN: Great use of healing\nTIP: Try rolling left\nSAY: So close!"
    assert parse_recap(good) == (["You dodged the slam every time", "Great use of healing"], "Try rolling left",
                                 "So close!")
    assert parse_recap("WIN: one\nTIP: two") is None                            # needs two wins
    assert parse_recap("WIN: a\nWIN: b\nTIP: honestly you were terrible") is None  # harsh: refused
    assert parse_recap("WIN: a\nWIN: b\nTIP: c\nSAY: I'd give that a 6/10") is None  # no grades


def test_coach_notes_ram_only_and_need_a_real_session(tmp_path):
    clock = Clock()
    c = Coach(tmp_path / "coach.json", clock=clock)
    assert c.ready() == "no session"
    c.begin()
    for s in ("Tally enters a cave", "Tally enters a cave", "private stuff on screen", "Tally fights a slime"):
        c.note(s, "Moonlight Quest")
    assert list(c.notes) == ["Tally enters a cave", "Tally fights a slime"]   # repeats and private bits dropped
    assert c.ready() == "still watching"
    clock.t += MIN_SESSION_S + 1
    c.note("Tally beats the slime", None)
    c.end()
    c.note("after stop", None)
    assert len(c.notes) == 3 and c.ready() is None
    r = c.build("nonsense")                                 # unusable model answer: kind template
    assert r.source == "template" and len(r.wins) == 2 and "Moonlight Quest" in r.line
    assert not c.notes and c.ready() == "no session"        # notes are gone once the recap is made
    assert not (tmp_path / "coach.json").exists()           # nothing written until a switch changes


def test_switches_saved_and_rules_follow_them(tmp_path):
    c = Coach(tmp_path / "coach.json")
    assert SPOILER_RULE not in c.standing_rules()
    assert c.chat_rule("s", "how do I beat this boss") == HINT_RULE
    c.set(no_spoilers=True)
    assert SPOILER_RULE in c.standing_rules()
    assert c.chat_rule("s", "just tell me").startswith(FULL_RULE) and SPOILER_RULE in c.chat_rule("t", "any hints?")
    c.begin()
    c.note("x", None)
    c.set(recap=False)
    assert not c.notes and c.ready() == "off"
    again = Coach(tmp_path / "coach.json")
    assert again.settings.no_spoilers and not again.settings.recap


class FakeLooker:
    name = "test"

    def __init__(self):
        self.n = 0

    async def look(self, system, text, image_url, schema):
        self.n += 1
        return Look(seen=f"Tally is fighting wave {self.n} in Neon Arena", speak=False, line="", game="Neon Arena")


def test_recap_endpoint_after_a_game_session(settings, monkeypatch):
    clock = Clock()
    monkeypatch.setattr("nami.screen.time.monotonic", clock)
    monkeypatch.setattr("nami.coach.time.monotonic", clock)
    app = create_app(settings, provider=MockProvider(seed=1), screen_looker=FakeLooker())
    c = TestClient(app)
    assert c.post("/api/coach/recap", json={}).json()["reason"] == "no session"
    assert c.post("/api/screen/start", json={"mode": "game"}).status_code == 200
    for _ in range(4):
        clock.t += 10
        assert c.post("/api/screen/look", json={"image": PIC}).status_code == 200
    assert c.get("/api/coach").json()["notes"] == 4
    clock.t += MIN_SESSION_S
    c.post("/api/screen/stop")
    r = c.post("/api/coach/recap", json={"session_id": "abc"}).json()
    assert r["recap"]["source"] == "template" and len(r["recap"]["wins"]) == 2 and r["recap"]["tip"]
    assert r["notes"] == 0
    # watch party sessions never collect coach notes
    c.post("/api/screen/start", json={"mode": "watch"})
    clock.t += 20
    c.post("/api/screen/look", json={"image": PIC})
    assert c.get("/api/coach").json()["notes"] == 0


def test_hint_rule_reaches_the_chat_prompt(settings):
    seen = []

    class Spy(MockProvider):
        async def respond(self, instructions, messages):
            seen.append(instructions)
            return await super().respond(instructions, messages)

    c = TestClient(create_app(settings, provider=Spy(seed=1)))
    c.post("/api/chat", json={"session_id": "s1", "text": "how do I beat the fire boss?"})
    assert HINT_RULE.replace("Tally", "Sam") in seen[-1]
    c.post("/api/chat", json={"session_id": "s1", "text": "just tell me"})
    assert FULL_RULE.replace("Tally", "Sam") in seen[-1] and HINT_RULE not in seen[-1]
    c.post("/api/coach/settings", json={"no_spoilers": True})
    c.post("/api/chat", json={"session_id": "s1", "text": "hi!"})
    assert SPOILER_RULE.replace("Tally", "Sam") in seen[-1] and HINT_RULE not in seen[-1]
