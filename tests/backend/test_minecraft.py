"""Nami in Minecraft: command parsing, validation, and the brain/body loop with a fake bot."""

from __future__ import annotations

import asyncio
import json
import time

from fastapi.testclient import TestClient

from nami.app import create_app
from nami.expression.events import Emotion, ExpressionEvent, Gesture
from nami.gaming.minecraft import parse_do, quick_intent, split_reply
from nami.intelligence.providers import MockProvider
from nami.intelligence.providers.base import ChatResult, Usage


def test_parse_do_accepts_only_known_commands():
    assert parse_do("collect oak_log 8") == {"type": "collect", "block": "oak_log", "count": 8}
    assert parse_do("collect wood 999")["count"] == 32
    assert parse_do("follow TallyMC") == {"type": "follow", "player": "TallyMC"}
    assert parse_do("build hut cobblestone") == {"type": "build", "shape": "hut", "block": "cobblestone"}
    assert parse_do("goto 10 64 -20") == {"type": "goto", "x": 10, "y": 64, "z": -20}
    assert parse_do("emote moonwalk") == {"type": "emote", "kind": "dance"}
    assert parse_do("craft stone_pickaxe") == {"type": "craft", "item": "stone_pickaxe", "count": 1}
    for bad in ("rm -rf /", "build castle", "collect ../../x 3", "goto 1 2", "op Nami", "", "goto 1 999 1"):
        assert parse_do(bad) is None, bad


def test_split_reply_strips_the_tag_and_ignores_bad_ones():
    line, a = split_reply("DIAMONDS?! okay okay I'm on it [[do: collect diamond 3]]")
    assert line == "DIAMONDS?! okay okay I'm on it" and a == {"type": "collect", "block": "diamond", "count": 3}
    line, a = split_reply("haha no [[do: /op Nami]]")
    assert line == "haha no" and a is None


def test_quick_intent_understands_plain_requests():
    assert quick_intent("nami follow me", "Tally_") == {"type": "follow", "player": "Tally_"}
    assert quick_intent("can you chop some trees") == {"type": "collect", "block": "wood", "count": 6}
    assert quick_intent("STOP") == {"type": "stop"}
    assert quick_intent("build us a little house") == {"type": "build", "shape": "hut", "block": None}
    assert quick_intent("can you make a pickaxe") == {"type": "craft", "item": "wooden_pickaxe", "count": 1}
    assert quick_intent("lol nice") is None


class FakeBot:
    """Stands in for `node bot.mjs`: answers connect/act like the real one."""

    def __init__(self):
        self.sent: list[dict] = []
        self.stdout = None          # made on the app's loop in spawn()
        self.returncode = None
        bot = self

        class Stdin:
            def write(self, data: bytes):
                for line in data.decode().splitlines():
                    bot.on(json.loads(line))

            def is_closing(self):
                return bot.returncode is not None
        self.stdin = Stdin()

    def feed(self, obj):
        self.stdout.feed_data((json.dumps(obj) + "\n").encode())

    def on(self, m):
        self.sent.append(m)
        if m["cmd"] == "connect":
            self.feed({"ev": "status", "health": 20, "food": 20, "pos": [0, 64, 0], "day": True, "gamemode": "survival",
                       "inventory": ["oak_log x3"], "players": [{"name": "Tally_", "distance": 3}], "mobs": [],
                       "task": "", "mode": None})
            self.feed({"ev": "spawn", "first": True, "version": "1.21.11"})
        elif m["cmd"] == "act":
            self.feed({"ev": "done", "id": m["id"], "ok": True, "detail": f"did {m['action']['type']}",
                       "action": m["action"]})
        elif m["cmd"] == "quit":
            self.returncode = 0
            self.stdout.feed_eof()

    async def wait(self):
        return 0

    def kill(self):
        self.returncode = -9


class Scripted(MockProvider):
    name = "nvidia"
    model = "nvidia/test"

    def __init__(self, replies):
        super().__init__(seed=1)
        self.replies = list(replies)
        self.prompts = []

    async def respond(self, instructions, messages):
        self.prompts.append((instructions, messages[-1].content))
        text = self.replies.pop(0) if self.replies else "hehe"
        return ChatResult(text=text, expression=ExpressionEvent(emotion=Emotion.excited, gesture=Gesture.none,
                          intensity=0.7, source="model"), provider=self.name, model=self.model, usage=Usage(500, 30))


def _app(settings, tmp_path, provider):
    fake = FakeBot()

    async def spawn():
        fake.stdout = asyncio.StreamReader()
        return fake
    app = create_app(settings, provider=provider, minecraft_spawn=spawn)
    (tmp_path / "minecraft" / "node_modules" / "mineflayer").mkdir(parents=True)
    app.state.minecraft.dir = tmp_path / "minecraft"
    return fake, app


def wait_for(client, pred, timeout=3.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        snap = client.get("/api/minecraft").json()
        if pred(snap):
            return snap
        time.sleep(0.05)
    raise AssertionError(f"timed out; last: {snap}")


def test_join_chat_and_act_with_her_brain(settings, tmp_path):
    prov = Scripted(["Heyyy Tally! I'm here, lead the way [[do: follow Tally_]]",
                     "Wood? Say no more! [[do: collect wood 8]]"])
    fake, app = _app(settings, tmp_path, prov)
    with TestClient(app) as c:
        assert c.post("/api/minecraft/connect", json={"owner": "Bad Name!"}).status_code == 400
        r = c.post("/api/minecraft/connect", json={"owner": "Tally_", "port": 25565})
        assert r.status_code == 200
        snap = wait_for(c, lambda s: any(e["kind"] == "say" for e in s["events"]))
        assert snap["phase"] == "playing"
        chats = [m["text"] for m in fake.sent if m["cmd"] == "chat"]
        assert chats == ["Heyyy Tally! I'm here, lead the way"]              # typed in game chat, tag removed
        acts = [m["action"] for m in fake.sent if m["cmd"] == "act"]
        assert acts == [{"type": "follow", "player": "Tally_"}]
        assert "Minecraft with Tally" in c.get("/api/scene").json()["playing"]
        # Tally asks in NAMI
        r = c.post("/api/minecraft/talk", json={"text": "can you get us some wood"}).json()
        assert r["line"] == "Wood? Say no more!" and r["action"]["type"] == "collect"
        instructions, last = prov.prompts[1]
        assert "Live game status" in instructions and "oak_log x3" in instructions
        assert last.startswith("[Sam, talking to you in NAMI]")  # the profile's name, not the developer's
        c.post("/api/minecraft/disconnect")
        assert c.get("/api/minecraft").json()["phase"] == "off"
        assert c.get("/api/scene").json()["playing"] == ""


def test_offline_mode_still_follows_plain_requests(settings, tmp_path):
    fake, app = _app(settings, tmp_path, MockProvider(seed=1))
    with TestClient(app) as c:
        c.post("/api/minecraft/connect", json={"owner": "Tally_"})
        wait_for(c, lambda s: s["phase"] == "playing")
        c.portal.call(fake.feed, {"ev": "chat", "from": "Tally_", "text": "nami follow me!"})  # on the app's loop
        wait_for(c, lambda s: any(e["kind"] == "say" for e in s["events"]))
        assert [m["text"] for m in fake.sent if m["cmd"] == "chat"] == ["Right behind you!"]
        assert {"type": "follow", "player": "Tally_"} in [m["action"] for m in fake.sent if m["cmd"] == "act"]
        # strangers' chat that doesn't mention her is ignored
        c.portal.call(fake.feed, {"ev": "chat", "from": "Rando", "text": "follow me"})
        time.sleep(0.3)
        assert len([m for m in fake.sent if m["cmd"] == "act"]) == 1
        assert c.post("/api/minecraft/do", json={"command": "op Rando"}).status_code == 400
        assert c.post("/api/minecraft/do", json={"command": "emote dance"}).status_code == 200


def test_connect_needs_install_and_valid_names(settings, tmp_path):
    fake, app = _app(settings, tmp_path, MockProvider(seed=1))
    app.state.minecraft.dir = tmp_path / "nothing"
    with TestClient(app) as c:
        r = c.post("/api/minecraft/connect", json={"owner": "Tally_"})
        assert r.status_code == 400 and "Install" in r.json()["detail"]["message"]
        assert c.post("/api/minecraft/talk", json={"text": "hi"}).status_code == 400


def test_failures_dont_loop(settings, tmp_path):
    """A failed job makes her react, but she can't keep retrying it on her own."""
    prov = Scripted(["hi! [[do: collect wood 4]]"] + ["ugh, again! [[do: collect wood 4]]"] * 10)
    fake, app = _app(settings, tmp_path, prov)

    def failing(m):
        fake.sent.append(m)
        if m["cmd"] == "connect":
            fake.feed({"ev": "spawn", "first": True, "version": "1.21.11"})
        elif m["cmd"] == "act":
            fake.feed({"ev": "done", "id": m["id"], "ok": False, "detail": "no wood within 48 blocks",
                       "action": m["action"]})
    fake.on = failing
    with TestClient(app) as c:
        c.post("/api/minecraft/connect", json={"owner": "Tally_"})
        time.sleep(1.0)
        acts = [m for m in fake.sent if m["cmd"] == "act"]
        assert len(acts) == 1, acts                 # the first try; the reaction doesn't retry it
        assert len(prov.prompts) <= 1 + 2           # welcome + at most MAX_CHAIN reactions
