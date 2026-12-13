"""Screen watching: opt-in, nothing sent or stored while off, nothing stored while on."""

from __future__ import annotations

import asyncio
import base64
import sqlite3
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import MockProvider
from nami.intelligence.providers.nvidia_vision import NvidiaLook
from nami.screen import SCREEN_SCHEMA, Look, ScreenError, ScreenWatch, check_image

PIC = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"0" * 64).decode()


class Clock:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


class FakeLooker:
    name = "test"

    def __init__(self, looks):
        self.looks = list(looks)
        self.calls = []

    async def look(self, system, text, image_url, schema):
        self.calls.append((system, text, image_url, schema))
        return self.looks.pop(0)


def test_check_image_accepts_only_small_inline_pictures():
    assert check_image(PIC) == PIC
    for bad in ("https://example.com/a.jpg", "data:text/html;base64,AAAA", "data:image/jpeg;base64,***", ""):
        with pytest.raises(ScreenError):
            check_image(bad)
    big = "data:image/png;base64," + "A" * 2_100_000
    with pytest.raises(ScreenError, match="too large"):
        check_image(big)


def test_watch_refuses_when_off_rate_limits_and_never_repeats_itself():
    clock = Clock()
    w = ScreenWatch(clock=clock)
    asked = []

    async def ask(task, url):
        asked.append(task)
        return Look(seen="Tally is in a FF7 battle", speak=True, line="Ooh, hit him with Cure first!")

    with pytest.raises(ScreenError, match="off"):
        asyncio.run(w.look(PIC, ask))
    assert asked == []                       # nothing goes out while sharing is off
    w.start()
    first = asyncio.run(w.look(PIC, ask))
    assert first.speak and first.line.startswith("Ooh")
    assert asyncio.run(w.look(PIC, ask)) is None     # too soon: skipped, not sent
    clock.t += 6
    again = asyncio.run(w.look(PIC, ask))
    assert not again.speak and again.line == ""      # same line twice in a row: stays quiet
    assert "Tally is in a FF7 battle" in asked[-1]   # she remembers what she just saw (RAM only)
    assert w.summary() == "Tally is in a FF7 battle"
    w.stop()
    assert w.summary() is None and not w.recent


def _client(settings, looks):
    looker = FakeLooker(looks)
    return looker, TestClient(create_app(settings, provider=MockProvider(seed=1), screen_looker=looker))


def test_screen_endpoints_are_opt_in_and_store_nothing(settings):
    looker, c = _client(settings, [
        Look(seen="A YouTube video about cats", speak=True, line="Okay that cat is SO dramatic", model="m",
             input_tokens=900, output_tokens=30),
    ])
    with c:
        r = c.post("/api/screen/look", json={"image": PIC})
        assert r.status_code == 409 and looker.calls == []       # off: refused, nothing sent
        assert c.post("/api/screen/start").json()["active"] is True
        r = c.post("/api/screen/look", json={"image": PIC, "session_id": "s1"}).json()
        assert r["speak"] is True and r["line"].startswith("Okay that cat") and r["expression"]
        system, text, url, schema = looker.calls[0]
        assert url == PIC and schema is SCREEN_SCHEMA and "Watching Tally's screen" in system
        assert c.get("/api/screen").json()["seen"] == "A YouTube video about cats"
        assert c.post("/api/screen/look", json={"image": PIC}).json()["skipped"] is True  # too soon
        assert c.post("/api/screen/look", json={"image": "https://evil.example/x.png" + "A" * 30}).status_code == 400
        c.post("/api/screen/stop")
        assert c.get("/api/screen").json() == {"active": False, "seen": None, "mode": "game", "quiet": False,
                                              "game": "auto", "detected": None, "game_title": None, "vision_provider": "test"}
        assert c.post("/api/screen/look", json={"image": PIC}).status_code == 409
    db = sqlite3.connect(settings.data_dir / "nami.sqlite3")
    tables = {r[0] for r in db.execute("select name from sqlite_master where type='table'")}
    if "turns" in tables:
        assert db.execute("select count(*) from turns").fetchone()[0] == 0
    if "memories" in tables:
        assert db.execute("select count(*) from memories where text like '%cat%'").fetchone()[0] == 0
    files = [p.name for p in settings.data_dir.rglob("*") if p.is_file()]
    assert not any(n.endswith((".jpg", ".jpeg", ".png", ".webp")) for n in files)


def test_scene_prompt_mentions_the_shared_screen_only_while_on(settings):
    looker, c = _client(settings, [Look(seen="Minecraft, Tally is building a house", speak=False, line=""),
                                   Look(seen="still Minecraft", speak=False, line="")])
    with c:
        c.post("/api/screen/start")
        assert "Last thing you saw: nothing yet" in looker_system(c, looker)
        assert "Last thing you saw: Minecraft, Tally is building a house" in looker_system(c, looker)
        c.post("/api/screen/stop")
        c.post("/api/screen/start")


def looker_system(c, looker):
    """Ask for one look (moving the clock past the rate limit) and return the prompt she got."""
    import nami.screen as screen
    old = screen.MIN_GAP_S
    screen.MIN_GAP_S = 0
    try:
        c.post("/api/screen/look", json={"image": PIC})
    finally:
        screen.MIN_GAP_S = old
    return looker.calls[-1][0]


def test_screen_start_needs_a_vision_key(settings):
    settings.openai_api_key = None
    settings.nvidia_api_key = None
    with TestClient(create_app(settings, provider=MockProvider(seed=1))) as c:
        r = c.post("/api/screen/start")
        assert r.status_code == 400 and "NVIDIA_API_KEY" in r.json()["detail"]["message"]
        assert c.get("/api/screen").json()["active"] is False


def test_nvidia_look_sends_picture_with_thinking_off():
    calls = []

    async def create(**kw):
        calls.append(kw)
        return NS(model="nvidia/x", choices=[NS(message=NS(content='{"seen":"a game","speak":true,"line":"nice!"}'))],
                  usage=NS(prompt_tokens=800, completion_tokens=20))
    look = asyncio.run(NvidiaLook("k", "nvidia/x", client=NS(chat=NS(completions=NS(create=create))))
                       .look("sys", "Here's Tally's screen right now.", PIC, SCREEN_SCHEMA))
    kw = calls[0]
    assert kw["messages"][1]["content"][1] == {"type": "image_url", "image_url": {"url": PIC}}
    assert kw["extra_body"] == {"chat_template_kwargs": {"enable_thinking": False}}
    assert look.speak and look.line == "nice!" and look.input_tokens == 800
