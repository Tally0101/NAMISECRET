"""Nami plays emulator games: library, decision validation, the play loop and the API.
Windows-only pieces (window capture, key presses) are replaced by a fake desktop."""

from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from nami.app import create_app
from nami.gaming.agent import GamerAgent
from nami.gaming.library import GameLibrary, LibraryError
from nami.gaming.policy import Decision, Press, validate_decision
from nami.gaming.profiles import EMULATORS, guess_profile
from nami.gaming.winapi import SCANCODES
from nami.intelligence.providers import MockProvider


class FakeDesktop:
    def __init__(self, title="ePSXe - Enhanced PSX emulator"):
        self.windows = {7: title}
        self.front = 7
        self.pressed: list[str] = []
        self.focused = 0

    def find(self, title):
        return next((h for h, t in self.windows.items() if title.lower() in t.lower()), None)

    def title(self, hwnd):
        return self.windows.get(hwnd, "")

    def is_foreground(self, hwnd):
        return self.front == hwnd

    def focus(self, hwnd):
        self.focused += 1
        self.front = hwnd
        return True

    def capture(self, hwnd):
        return Image.new("RGB", (640, 480), (20, 30, 90))

    def press(self, key, hold_s):
        assert key in SCANCODES and key != "escape"
        self.pressed.append(key)


class FakePolicy:
    model = "gpt-6.2-sol"

    def __init__(self, presses=("circle",), say="here we go"):
        self.calls = 0
        self.presses, self.say = presses, say
        self.seen_goal = None

    async def decide(self, *, hints, frame_url, log, goal):
        assert frame_url.startswith("data:image/jpeg;base64,")
        assert "Final Fantasy VII" in hints
        self.calls += 1
        self.seen_goal = goal
        return Decision(scene="battle", thought="attack the guard", say=self.say if self.calls == 1 else "",
                        presses=[Press(b, 80) for b in self.presses], wait_ms=150,
                        model=self.model, input_tokens=1000, output_tokens=100)


@pytest.fixture
def files(tmp_path: Path):
    emu = tmp_path / "ePSXe2018" / "ePSXe.exe"
    emu.parent.mkdir()
    emu.write_bytes(b"MZ")
    game = tmp_path / "roms" / "Final Fantasy VII (Disc 1).bin"
    game.parent.mkdir()
    game.write_bytes(b"\0" * 16)
    return emu, game


def test_profiles_keys_are_pressable():
    for prof in EMULATORS.values():
        assert set(prof.keys) == set(EMULATORS["epsxe"].keys)
        assert all(k in SCANCODES and k != "escape" for k in prof.keys.values())
    assert EMULATORS["epsxe"].keys["circle"] == "x" and EMULATORS["epsxe"].keys["cross"] == "z"
    assert guess_profile("Final Fantasy VII (Disc 1)", "x.bin") == "ff7"
    assert guess_profile("whatever", r"C:\roms\FF7_disc1.bin") == "ff7"
    assert guess_profile("Spyro", "spyro.bin") is None


def test_validate_decision_filters_and_clamps():
    d = validate_decision({"scene": "battle", "thought": "x", "say": " hi  there ",
                           "buttons": [{"button": "circle", "hold_ms": 99999},
                                       {"button": "escape", "hold_ms": 50},
                                       {"button": "f1", "hold_ms": 50}] + [{"button": "up", "hold_ms": 1}] * 10,
                           "wait_ms": -5})
    assert [p.button for p in d.presses][:2] == ["circle", "up"]
    assert len(d.presses) <= 6
    assert d.presses[0].hold_ms == 1500 and d.presses[1].hold_ms == 40
    assert d.wait_ms == 150 and d.say == "hi there"
    assert validate_decision({"scene": "nope"}).scene == "other"


def test_library_persists_and_validates(tmp_path, files):
    emu, game = files
    lib = GameLibrary(tmp_path / "data" / "games.json")
    with pytest.raises(LibraryError):
        lib.set_emulator("epsxe", str(tmp_path / "notepad.exe"))
    lib.set_emulator("epsxe", str(emu))
    with pytest.raises(LibraryError):
        lib.add_game(str(tmp_path / "x.txt"), "epsxe")
    g = lib.add_game(f'"{game}"', "epsxe")
    assert g.profile == "ff7" and g.title.startswith("Final Fantasy VII")
    assert lib.launch_command(g) == [str(emu), "-nogui", "-loadbin", str(game)]
    with pytest.raises(LibraryError):
        lib.set_keys("epsxe", {"circle": "escape"})
    lib.set_keys("epsxe", {"circle": "c"})
    lib.mark_setup(g.id, True)
    again = GameLibrary(tmp_path / "data" / "games.json")
    assert again.game(None).id == g.id
    assert again.keys_for("epsxe")["circle"] == "c" and again.keys_for("epsxe")["cross"] == "z"
    assert again.find_by_words("yo can you play ff7 for me") .id == g.id
    assert again.public()["games"][0]["setup_done"] is True
    assert again.public()["games"][0]["setup"]  # FF7 checklist (Battle mode Wait...)


def _run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def test_agent_plays_pauses_on_focus_loss_and_records_cost(tmp_path, files):
    emu, game = files
    lib = GameLibrary(tmp_path / "games.json")
    lib.set_emulator("epsxe", str(emu))
    entry = lib.add_game(str(game), "epsxe")
    desk, pol = FakeDesktop(), FakePolicy()
    costs, playing = [], []
    agent = GamerAgent(lib, desk, lambda: pol, lambda: None,
                       lambda d: costs.append(d.input_tokens) or 0.003, playing.append)

    async def scenario():
        await agent.start(entry, launch=False, goal="win the fight")
        for _ in range(100):
            await asyncio.sleep(0.02)
            if agent.moves >= 2:
                break
        assert agent.status == "running" and agent.moves >= 2
        assert desk.pressed[:2] == ["x", "x"]  # circle -> ePSXe's X key
        assert pol.seen_goal == "win the fight"
        desk.front = 99  # Tally clicked another window
        for _ in range(100):
            await asyncio.sleep(0.02)
            if agent.status == "paused":
                break
        assert agent.status == "paused"
        n = len(desk.pressed)
        await asyncio.sleep(0.3)
        assert len(desk.pressed) == n  # no keys while paused / not in front
        await agent.resume()
        assert desk.front == 7
        await agent.stop()
        assert agent.status == "stopped"

    _run(scenario())
    snap = agent.snapshot()
    kinds = [e["kind"] for e in snap["events"]]
    assert "say" in kinds and "thought" in kinds
    assert snap["spent_usd"] > 0 and costs
    assert any("Final Fantasy VII" in p for p in playing) and playing[-1] == ""


def test_agent_stops_at_budget(tmp_path, files):
    emu, game = files
    lib = GameLibrary(tmp_path / "games.json")
    lib.set_emulator("epsxe", str(emu))
    entry = lib.add_game(str(game), "epsxe")

    def broke():
        raise RuntimeError("daily spending limit reached")

    agent = GamerAgent(lib, FakeDesktop(), lambda: FakePolicy(), broke, lambda d: 0.0)

    async def scenario():
        await agent.start(entry, launch=False)
        for _ in range(50):
            await asyncio.sleep(0.02)
            if agent.status == "error":
                break

    _run(scenario())
    assert agent.status == "error" and "limit" in agent.reason


def test_needs_windows_and_key(tmp_path, files):
    _emu, game = files
    lib = GameLibrary(tmp_path / "games.json")
    entry = lib.add_game(str(game), "epsxe")
    with pytest.raises(LibraryError, match="Windows"):
        _run(GamerAgent(lib, None, lambda: FakePolicy(), lambda: None, lambda d: 0).start(entry))
    with pytest.raises(LibraryError, match="API_KEY"):
        _run(GamerAgent(lib, FakeDesktop(), lambda: None, lambda: None, lambda d: 0).start(entry))


def test_api_flow(settings, files):
    emu, game = files
    desk, pol = FakeDesktop(), FakePolicy()
    app = create_app(settings, provider=MockProvider(seed=1), game_desktop=desk, game_policy=pol)
    with TestClient(app) as c:
        v = c.get("/api/gamer").json()
        assert v["agent"]["status"] == "idle" and v["library"]["games"] == []
        r = c.post("/api/gamer/start", json={"text": "play ff7"})
        assert r.status_code == 400 and r.json()["detail"]["setup"] is True
        assert c.post("/api/gamer/emulator", json={"kind": "epsxe", "exe": str(emu)}).status_code == 200
        assert c.post("/api/gamer/emulator", json={"kind": "epsxe", "exe": "C:/nope/calc.exe"}).status_code == 400
        added = c.post("/api/gamer/games", json={"path": str(game), "emulator": "epsxe"}).json()
        gid = added["added"]
        assert c.post(f"/api/gamer/games/{gid}/setup", json={"done": True}).json()["library"]["games"][0]["setup_done"]
        r = c.post("/api/gamer/press", json={"game_id": gid, "button": "triangle"})
        assert r.json() == {"button": "triangle", "key": "d"} and desk.pressed == ["d"]
        r = c.post("/api/gamer/start", json={"text": "can you play ff7?", "launch": False})
        assert r.status_code == 200, r.text
        deadline = time.time() + 3
        while time.time() < deadline and c.get("/api/gamer/status").json()["moves"] < 1:
            time.sleep(0.05)
        st = c.get("/api/gamer/status").json()
        assert st["moves"] >= 1 and st["game"]["id"] == gid
        assert "Final Fantasy VII" in c.get("/api/scene").json()["playing"]
        assert c.get("/api/gamer/frame").headers["content-type"] == "image/jpeg"
        c.post("/api/gamer/goal", json={"goal": "level up a bit"})
        assert c.post("/api/gamer/stop").json()["status"] == "stopped"
        assert c.get("/api/scene").json()["playing"] == ""
        # chat: "play ff7" offline maps to the console game
        reply = c.post("/api/chat", json={"text": "play ff7 for me", "session_id": "s1"}).json()
        assert reply["action"] == {"type": "play", "target": "console"}
        # spending shows up as kind=game
        assert c.get("/api/spend").json()


def test_games_json_is_local_only(settings):
    from nami.config import REPO_ROOT
    gi = (REPO_ROOT / ".gitignore").read_text()
    assert "data/" in gi  # games.json (paths on Tally's PC) lives in data/


def test_openai_policy_request_shape():
    from types import SimpleNamespace

    from nami.intelligence.providers.openai_vision import OpenAIPolicy

    class FakeResponses:
        def __init__(self):
            self.kwargs = None

        async def create(self, **kw):
            self.kwargs = kw
            out = '{"scene":"battle","thought":"hit it","say":"","buttons":[{"button":"circle","hold_ms":90}],"wait_ms":900}'
            return SimpleNamespace(output_text=out, model="gpt-6.2-sol",
                                   usage=SimpleNamespace(input_tokens=900, output_tokens=60,
                                                         input_tokens_details=SimpleNamespace(cached_tokens=100)))

    client = SimpleNamespace(responses=FakeResponses())
    pol = OpenAIPolicy("sk-x", "gpt-6.2-sol", client=client)
    d = _run(pol.decide(hints="Final Fantasy VII", frame_url="data:image/jpeg;base64,AAA", log=["a"], goal="heal"))
    kw = client.responses.kwargs
    parts = kw["input"][0]["content"]
    assert parts[1] == {"type": "input_image", "image_url": "data:image/jpeg;base64,AAA", "detail": "high"}
    assert "Tally asked: heal" in parts[0]["text"]
    assert kw["text"]["format"]["strict"] is True and kw["reasoning"] == {"effort": "low"}
    assert d.presses[0].button == "circle" and d.cached_input_tokens == 100 and d.input_tokens == 900


class TalkProvider:
    """Chat provider stand-in that records what Nami was told."""
    name = "openai"
    model = "gpt-6.2-sol"

    def __init__(self):
        self.calls = []

    async def respond(self, instructions, messages):
        from nami.expression.events import classify_text
        from nami.intelligence.providers import ChatResult, Usage
        self.calls.append((instructions, messages))
        text = "  rematch?? you got LUCKY last time, I remember  "
        return ChatResult(text=text, expression=classify_text(text), provider=self.name, model=self.model,
                          usage=Usage(input_tokens=500, output_tokens=20), latency_ms=10.0)


def test_game_talk_rate_limit_and_fallbacks():
    from nami.gaming.talk import GameTalk, clean_line

    t = [100.0]
    prov = TalkProvider()
    talk = GameTalk(lambda: prov, lambda g, q: "SYSTEM", lambda: None, lambda r: 0.001, clock=lambda: t[0])
    r1 = _run(talk.react("rally", "streak", "Nami scored 3 in a row, 4-1"))
    assert r1.line == "rematch?? you got LUCKY last time, I remember" and not r1.fallback
    assert "4-1" in prov.calls[0][1][0].content and "never invent" in prov.calls[0][1][0].content
    r2 = _run(talk.react("rally", "streak", "5-1"))
    assert r2.fallback and r2.reason == "too soon"
    assert not _run(talk.react("rally", "match_end", "Nami won 7-3", important=True)).fallback
    from nami.intelligence.providers import MockProvider
    off = GameTalk(lambda: MockProvider(), lambda g, q: "", lambda: None, lambda r: 0)
    assert _run(off.react("rally", "start", "x")).reason == "offline"

    def broke():
        raise RuntimeError("limit")
    t[0] += 100
    assert _run(GameTalk(lambda: prov, lambda g, q: "", broke, lambda r: 0).react("rally", "a", "b")).reason == "spending limit"
    assert len(clean_line("word " * 80)) <= 161


def test_moment_and_result_api_use_memory(settings):
    prov = TalkProvider()
    app = create_app(settings, provider=prov, game_desktop=FakeDesktop(), game_policy=FakePolicy())
    with TestClient(app) as c:
        r = c.post("/api/game/result", json={"game": "rally", "summary": "Neon Rally: Tally beat you 7-5 on hard"}).json()
        assert r["created"] and r["memory"]["origin"] == "game" and r["memory"]["status"] == "approved"
        m = c.post("/api/game/moment", json={"game": "rally", "kind": "match_start", "detail": "rematch on hard",
                                             "important": True, "session_id": "s9"}).json()
        assert m["line"] and not m["fallback"]
        instructions = prov.calls[-1][0]
        assert "Tally beat you 7-5 on hard" in instructions  # she remembers the last match
        assert c.post("/api/game/moment", json={"game": "pong", "kind": "x", "detail": "y"}).status_code == 422


def test_console_moments_use_her_voice_and_session_is_remembered(tmp_path, files):
    from nami.gaming.talk import TalkResult
    emu, game = files
    lib = GameLibrary(tmp_path / "games.json")
    lib.set_emulator("epsxe", str(emu))
    entry = lib.add_game(str(game), "epsxe")

    class MomentPolicy(FakePolicy):
        async def decide(self, **kw):
            d = await super().decide(**kw)
            d.moment = "won the fight against two guards" if self.calls == 2 else ""
            d.say = "policy backup line"
            return d

    asked, saved = [], []

    async def talk(game_, kind, detail, important):
        asked.append(detail)
        return TalkResult("ha, those guards never stood a chance", cost=0.001)

    pol = MomentPolicy()
    agent = GamerAgent(lib, FakeDesktop(), lambda: pol, lambda: None, lambda d: 0.0,
                       talk=talk, remember=saved.append)

    async def scenario():
        await agent.start(entry, launch=False)
        for _ in range(200):
            await asyncio.sleep(0.02)
            if agent.moves >= 6:
                break
        await asyncio.sleep(0.05)
        await agent.stop()

    _run(scenario())
    says = [e["text"] for e in agent.snapshot()["events"] if e["kind"] == "say"]
    assert "ha, those guards never stood a chance" in says
    assert any("won the fight" in a for a in asked)
    assert saved and "Final Fantasy VII" in saved[0] and "won the fight" in saved[0]


def test_stuck_nami_asks_tally_and_uses_the_answer(tmp_path, files):
    emu, game = files
    lib = GameLibrary(tmp_path / "games.json")
    lib.set_emulator("epsxe", str(emu))
    entry = lib.add_game(str(game), "epsxe")

    class StuckPolicy(FakePolicy):
        logs: list = []

        async def decide(self, **kw):
            d = await super().decide(**kw)
            self.logs.append(list(kw["log"]))
            d.help = "where's the exit from this reactor?" if self.calls == 1 else ""
            return d

    pol, desk = StuckPolicy(), FakeDesktop()
    agent = GamerAgent(lib, desk, lambda: pol, lambda: None, lambda d: 0.0)

    async def scenario():
        await agent.start(entry, launch=False)
        for _ in range(100):
            await asyncio.sleep(0.02)
            if agent.status == "asking":
                break
        assert agent.status == "asking" and agent.question
        assert desk.pressed == []  # she asked instead of pressing
        await asyncio.sleep(0.2)
        assert pol.calls == 1      # and waits for the answer
        desk.front = 99            # Tally typed the answer in NAMI
        await agent.answer("go down the ladder on the left")
        for _ in range(100):
            await asyncio.sleep(0.02)
            if pol.calls >= 2:
                break
        await agent.stop()

    _run(scenario())
    asks = [e for e in agent.snapshot()["events"] if e["kind"] == "ask"]
    assert asks and "exit" in asks[0]["text"]
    assert any("Tally said: go down the ladder on the left" in line for line in pol.logs[-1])
    assert pol.seen_goal == "go down the ladder on the left"
