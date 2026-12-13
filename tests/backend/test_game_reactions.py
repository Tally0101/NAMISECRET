"""Per-game reaction profiles for screen watching (gaming/reactions.py, config/game_reactions.json)."""

from __future__ import annotations

import asyncio
import base64
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.gaming.reactions import AUTO, ProfileError, detect, load_profiles, parse_profiles
from nami.intelligence.providers import MockProvider
from nami.screen import SCREEN_SCHEMA, Look, ScreenError, ScreenWatch

REPO = Path(__file__).resolve().parents[2]
PIC = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"0" * 64).decode()
PROFILES = load_profiles(REPO / "config" / "game_reactions.json")


class Clock:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


def test_shipped_profiles_load_and_cover_the_asked_for_games():
    for gid in ("roblox", "cozy_farm", "battle_royale", "minecraft", "shooter", "horror", "souls", "racing"):
        assert gid in PROFILES and PROFILES[gid].notice and PROFILES[gid].react
    assert AUTO not in PROFILES
    # the schema asks for the game's name so detection doesn't rely on keywords alone
    assert "game" in SCREEN_SCHEMA["required"] and "game" in SCREEN_SCHEMA["properties"]


@pytest.mark.parametrize("game,seen,want", [
    ("Roblox", "", "roblox"),
    ("", "Tally is jumping across a lava obby in Roblox", "roblox"),
    ("Stardew Valley", "Tally waters parsnips on the farm", "cozy_farm"),
    ("", "A farming sim: rows of crops at sunrise", "cozy_farm"),
    ("Fortnite", "Tally lands at a town and grabs a shotgun", "battle_royale"),
    ("Minecraft", "Tally is building a farm with crops", "minecraft"),   # minecraft wins over farming words
    ("Elden Ring", "A huge boss, YOU DIED", "souls"),
    ("", "A web browser showing a recipe", None),
    ("", "Tally is in a meeting about a storm", None),                   # no loose words like 'storm'
])
def test_detect_prefers_the_named_game_then_keywords(game, seen, want):
    assert detect(PROFILES, game, seen) == want


def test_bad_profiles_are_refused():
    with pytest.raises(ProfileError):
        parse_profiles({"profiles": [{"id": "Bad Id!", "notice": ["x"]}]})
    with pytest.raises(ProfileError):
        parse_profiles({"profiles": [{"id": "auto", "notice": ["x"]}]})
    with pytest.raises(ProfileError):
        parse_profiles({"profiles": [{"id": "nothing", "notice": []}]})
    p = parse_profiles({"profiles": [{"id": "fast", "notice": ["x"], "gap_s": 0}, {"id": "slow", "notice": ["y"], "gap_s": 9999}]})
    assert p["fast"].gap_s == 5 and p["slow"].gap_s == 120     # clamped
    assert load_profiles(REPO / "no-such-file.json") == {}


def test_auto_detects_then_uses_the_profile_and_its_pace():
    clock = Clock()
    w = ScreenWatch(clock=clock, profiles=PROFILES)
    asked = []
    looks = [
        Look(seen="Tally is on a neon obby", game="Roblox", speak=True, line="Careful on that jump!"),
        Look(seen="Tally fell off again", game="Roblox", speak=True, line="NOOO, so close!"),
        Look(seen="Tally cleared stage 4", game="Roblox", speak=True, line="Stage four, let's gooo!"),
    ]

    async def ask(task, url):
        asked.append(task)
        return looks.pop(0)

    w.start("game")
    first = asyncio.run(w.look(PIC, ask))
    assert first.speak and "## The game" not in asked[0]          # unknown until she sees it
    assert w.detected == "roblox" and w.game_title() == "Roblox"
    clock.t += 6                                                  # past the look gap, inside Roblox's 15 s talk gap
    second = asyncio.run(w.look(PIC, ask))
    assert "## The game: Roblox" in asked[1] and "usernames" in asked[1]
    assert not second.speak and second.line == ""
    clock.t += 15
    assert asyncio.run(w.look(PIC, ask)).speak
    w.stop()
    assert w.detected is None and w.game_title() is None


def test_tallys_pick_wins_over_detection_and_watch_party_ignores_profiles():
    w = ScreenWatch(clock=Clock(), profiles=PROFILES)
    with pytest.raises(ScreenError):
        w.set_game("not_a_game")
    w.start("game", "cozy_farm")
    assert "## The game: Cozy farming game" in w.task()

    async def ask(task, url):
        return Look(seen="Tally opened Roblox", game="Roblox", speak=False, line="")
    asyncio.run(w.look(PIC, ask))
    assert w.profile().id == "cozy_farm"                          # picked, not overridden
    w.stop()
    w.start("watch")
    assert w.profile() is None and "## The game" not in w.task()


class FakeLooker:
    name = "test"

    def __init__(self, looks):
        self.looks = list(looks)
        self.calls = []

    async def look(self, system, text, image_url, schema):
        self.calls.append(system)
        return self.looks.pop(0)


def test_endpoints_list_pick_and_report_the_game(settings):
    looker = FakeLooker([Look(seen="Tally plants crops at dawn", game="Stardew Valley", speak=False, line=""),
                         Look(seen="A dark hallway", game="", speak=False, line="")])
    c = TestClient(create_app(settings, provider=MockProvider(seed=1), screen_looker=looker))
    with c:
        games = c.get("/api/screen/games").json()
        assert {"id": "roblox", "title": "Roblox"} in games["games"] and games["game"] == "auto"
        assert c.post("/api/screen/game", json={"game": "nope_nope"}).status_code == 400
        assert c.post("/api/screen/start", json={"mode": "game", "game": "auto"}).json()["game"] == "auto"
        c.post("/api/screen/look", json={"image": PIC})
        v = c.get("/api/screen").json()
        assert v["detected"] == "cozy_farm" and v["game_title"] == "Stardew Valley"
        assert c.post("/api/screen/game", json={"game": "horror"}).json()["game_title"] == "Horror game"
        import nami.screen as screen
        old, screen.MIN_GAP_S = screen.MIN_GAP_S, 0
        try:
            c.post("/api/screen/look", json={"image": PIC})
        finally:
            screen.MIN_GAP_S = old
        # her scene line names the game, and the horror profile shapes how she watches
        assert "(Tally is playing Horror game)" in looker.calls[-1] and "## The game: Horror game" in looker.calls[-1]
