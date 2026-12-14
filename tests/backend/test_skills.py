"""Nami's skill book: she learns verified recipes from her own play and reuses them."""

from __future__ import annotations

import json
import time

from fastapi.testclient import TestClient

from nami.gaming.skills import SkillBook, clean_step, goal_of, pickaxe_tier
from nami.intelligence.providers import MockProvider

from test_minecraft import _app, wait_for

STATUS = {"gamemode": "survival", "dimension": "overworld", "inventory": ["wooden_pickaxe x1", "oak_log x3"]}
TORCH = {"type": "craft", "item": "torch", "count": 4}
COAL = {"type": "collect", "block": "coal", "count": 6}
STICK = {"type": "craft", "item": "stick", "count": 4}


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def learn_torch(book: SkillBook) -> str | None:
    book.record(TORCH, False, STATUS)
    book.record(COAL, True, STATUS)
    book.record({"type": "follow", "player": "Tally_"}, True, STATUS)     # not a step: names a player
    book.record(STICK, True, STATUS)
    return book.record(TORCH, True, STATUS)


def test_goals_and_steps_keep_nothing_personal():
    assert goal_of({"type": "collect", "block": "iron", "count": 4}) == "collect iron"
    assert goal_of({"type": "follow", "player": "Tally_"}) is None
    assert clean_step({"type": "goto", "x": 1, "y": 64, "z": 2}) is None
    assert clean_step({"type": "give", "item": "dirt", "player": "Tally_"}) is None
    assert clean_step({"type": "collect", "block": "../x", "count": 3}) is None
    assert clean_step({"type": "build", "shape": "hut", "block": None}) == {"type": "build", "shape": "hut"}
    assert pickaxe_tier(["stone_pickaxe x1", "wooden_pickaxe x1"]) == "stone"
    assert pickaxe_tier([]) == "none"


def test_learns_a_recipe_after_a_failure_then_counts_wins(tmp_path):
    clock = Clock()
    book = SkillBook(tmp_path / "s.json", clock=clock)
    note = learn_torch(book)
    assert note and note.startswith("learned how to craft torch")
    [r] = book.recipes.values()
    assert r.goal == "craft torch" and r.steps == [COAL, STICK, TORCH] and r.wins == r.tries == 1
    assert "player" not in json.dumps(r.steps)
    assert learn_torch(book).startswith("that recipe worked again (2/2)")
    # saved and loaded again
    again = SkillBook(tmp_path / "s.json")
    assert list(again.recipes) == [r.id] and again.recipes[r.id].wins == 2
    assert "craft torch: collect coal 6 → craft stick 4 → craft torch 4" in again.prompt_text(STATUS)


def test_no_recipe_without_a_failure_or_after_too_long(tmp_path):
    clock = Clock()
    book = SkillBook(tmp_path / "s.json", clock=clock)
    book.record(COAL, True, STATUS)
    assert book.record(TORCH, True, STATUS) is None                 # it just worked: nothing to learn
    book.record(TORCH, False, STATUS)
    clock.t += 11 * 60
    book.record(COAL, True, STATUS)
    assert book.record(TORCH, True, STATUS) is None                 # the attempt expired
    assert not book.recipes


def test_recipe_for_needs_trust_and_tracks_replays(tmp_path):
    book = SkillBook(tmp_path / "s.json", clock=Clock())
    learn_torch(book)
    r = book.recipe_for(TORCH, STATUS)
    assert r is not None
    assert book.recipe_for(TORCH, {**STATUS, "gamemode": "creative"}) is None
    for _ in range(3):                         # three replays that never finish
        book.start_replay(r)
        book.replay_failed()
    assert r.tries == 4 and book.recipe_for(TORCH, STATUS) is None      # 1 win in 4: not trusted now


def test_hard_goals_show_up_as_warnings(tmp_path):
    book = SkillBook(tmp_path / "s.json", clock=Clock())
    for _ in range(3):
        book.record({"type": "collect", "block": "diamond", "count": 3}, False, STATUS)
    assert "collect diamond usually FAILS" in book.prompt_text(STATUS)


def test_export_and_import_are_validated(tmp_path):
    book = SkillBook(tmp_path / "a.json", clock=Clock())
    learn_torch(book)
    assert book.export_shareable() == []                       # one win isn't enough to share
    learn_torch(book)
    [shared] = book.export_shareable()
    assert set(shared) == {"schema", "goal", "steps", "situation", "wins", "tries"}
    other = SkillBook(tmp_path / "b.json", clock=Clock())
    bad = [
        {**shared, "goal": "craft diamond_sword"},                                         # goal doesn't match
        {**shared, "steps": [{"type": "goto", "x": 1, "y": 2, "z": 3}, TORCH]},              # coordinates
        {**shared, "steps": [{"type": "give", "item": "diamond", "player": "Griefer"}, TORCH]},
        {**shared, "steps": [{"type": "collect", "block": "lava; /op me", "count": 1}, TORCH]},
        {**shared, "steps": [COAL] * 9 + [TORCH]},                                          # too long
        "not a recipe",
    ]
    assert other.import_shared(bad) == 0
    assert other.import_shared([shared]) == 1
    [r] = other.recipes.values()
    assert r.source == "shared" and r.wins == r.tries == 1     # it has to prove itself here too
    assert other.import_shared([shared]) == 0


def test_forget_and_sharing_switch_over_the_api(settings, tmp_path):
    fake, app = _app(settings, tmp_path, MockProvider(seed=1))
    book = app.state.minecraft.skills
    book.clock = Clock()
    learn_torch(book)
    with TestClient(app) as c:
        v = c.get("/api/minecraft/skills").json()
        assert v["sharing"] is False and v["sync_live"] is False and len(v["recipes"]) == 1
        rid = v["recipes"][0]["id"]
        assert c.post("/api/minecraft/skills/sharing", json={"on": True}).json()["sharing"] is True
        assert c.delete(f"/api/minecraft/skills/{rid}").json()["recipes"] == []
        assert c.delete("/api/minecraft/skills/nope").status_code == 404
        assert c.delete("/api/minecraft/skills").status_code == 200


def test_she_replays_a_recipe_when_a_goal_fails(settings, tmp_path):
    """The bot can't craft a torch; she remembers coal + sticks first, does it, and it works."""
    fake, app = _app(settings, tmp_path, MockProvider(seed=1))
    book = app.state.minecraft.skills
    book.clock = Clock()
    learn_torch(book)
    have = {"coal": False}

    def bot(m):
        fake.sent.append(m)
        if m["cmd"] == "connect":
            fake.feed({"ev": "status", **STATUS, "health": 20, "food": 20, "pos": [0, 64, 0], "day": True,
                       "players": [], "mobs": []})
            fake.feed({"ev": "spawn", "first": True, "version": "1.21.11"})
        elif m["cmd"] == "act":
            a = m["action"]
            if a["type"] == "collect":
                have["coal"] = True
            ok = a["item"] != "torch" or have["coal"] if a["type"] == "craft" else True
            fake.feed({"ev": "done", "id": m["id"], "ok": ok, "detail": "ok" if ok else "missing materials for torch",
                       "action": a})
        elif m["cmd"] == "quit":
            fake.returncode = 0
            fake.stdout.feed_eof()
    fake.on = bot
    with TestClient(app) as c:
        c.post("/api/minecraft/connect", json={"owner": "Tally_"})
        wait_for(c, lambda s: s["phase"] == "playing")
        assert c.post("/api/minecraft/do", json={"command": "craft torch 4"}).status_code == 200
        wait_for(c, lambda s: sum(1 for m in fake.sent if m["cmd"] == "act") >= 4)
        time.sleep(0.2)
        acts = [m["action"] for m in fake.sent if m["cmd"] == "act"]
        assert acts == [TORCH, COAL, STICK, TORCH]
        snap = c.get("/api/minecraft").json()
        assert any("she knows this one" in e["text"] for e in snap["events"])
        [r] = book.recipes.values()
        assert (r.wins, r.tries) == (2, 2)
