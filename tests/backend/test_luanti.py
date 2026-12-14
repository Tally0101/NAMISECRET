"""Nami in Luanti: mod install, the polled link, and the same brain/body loop as Minecraft."""

from __future__ import annotations

import json
import shutil
import subprocess
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.gaming import luanti
from nami.gaming.shapes import SHAPES, shape_cells
from nami.intelligence.providers import MockProvider

from test_minecraft import Scripted, wait_for

REPO = Path(__file__).resolve().parents[2]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_shapes_match_the_minecraft_bot():
    js = ("import('./minecraft/lib.mjs').then(m => console.log(JSON.stringify("
          "Object.fromEntries(Object.entries(m.SHAPES).map(([k, f]) => [k, f()])))))")
    out = subprocess.run(["node", "-e", js], cwd=REPO, capture_output=True, text=True, timeout=30, check=True)
    theirs = json.loads(out.stdout)
    assert set(theirs) == set(SHAPES)
    for name, cells in theirs.items():
        assert shape_cells(name) == cells, name


def _luanti_dir(tmp_path: Path) -> Path:
    d = tmp_path / "Luanti"
    (d / "worlds").mkdir(parents=True)
    (d / "minetest.conf").write_text("name = Tally\nsecure.http_mods = other_mod\n", encoding="utf-8")
    return d


def test_install_copies_the_mod_and_allows_its_http(tmp_path):
    folder = _luanti_dir(tmp_path)
    info = luanti.install_mod(REPO, tmp_path / "data", folder, port=8765)
    mod = folder / "mods" / "nami_buddy"
    assert (mod / "init.lua").is_file() and (mod / "mod.conf").is_file()
    conf = (mod / "link.conf").read_text()
    token = luanti.link_token(tmp_path / "data")
    assert "url = http://127.0.0.1:8765" in conf and f"token = {token}" in conf
    assert token not in json.dumps(info)                       # never handed back
    mt = (folder / "minetest.conf").read_text()
    assert "secure.http_mods = other_mod, nami_buddy" in mt and "name = Tally" in mt
    assert luanti.install_mod(REPO, tmp_path / "data", folder)["conf_changed"] is False   # idempotent
    with pytest.raises(luanti.LuantiError):
        luanti.install_mod(REPO, tmp_path / "data", tmp_path / "nope")
    with pytest.raises(luanti.LuantiError):
        luanti.install_mod(REPO, tmp_path / "data", Path("relative/Luanti"))


def test_detects_the_windows_user_folder(tmp_path):
    appdata = tmp_path / "AppData" / "Roaming"
    (appdata / "Luanti" / "worlds").mkdir(parents=True)
    assert luanti.detect_folder({"APPDATA": str(appdata)}, home=tmp_path / "home") == appdata / "Luanti"
    assert luanti.detect_folder({}, home=tmp_path / "home") is None


class Mod:
    """Plays the nami_buddy mod's side: polls with the token like init.lua does."""

    def __init__(self, client: TestClient, token: str):
        self.c, self.token, self.got = client, token, []

    def poll(self, *events, token=None):
        r = self.c.post("/api/luanti/link", json={"events": list(events)},
                        headers={"X-Nami-Token": token or self.token})
        if r.status_code == 200:
            self.got += r.json()["cmds"]
        return r


def _app(settings, tmp_path, provider):
    app = create_app(settings, provider=provider)
    folder = _luanti_dir(tmp_path)
    return app, folder


def test_luanti_session_end_to_end(settings, tmp_path):
    prov = Scripted(["Heyyy Tally! Luanti time [[do: follow Tally]]", "A heart for you! [[do: build heart]]"])
    app, folder = _app(settings, tmp_path, prov)
    with TestClient(app) as c:
        r = c.post("/api/luanti/install", json={"folder": str(folder)})
        assert r.status_code == 200 and r.json()["luanti"]["mod_installed"] is True
        token = luanti.link_token(settings.data_dir)
        assert token not in r.text
        mod = Mod(c, token)
        assert mod.poll(token="wrong-token-wrong-token").status_code == 403
        assert c.post("/api/luanti/link", json={"events": []}).status_code == 403
        assert mod.poll().json() == {"cmds": [], "session": False}         # world open, no session yet
        assert c.get("/api/minecraft").json()["luanti"]["linked"] is True

        assert c.post("/api/minecraft/connect", json={"game": "luanti", "owner": "Bad Name!"}).status_code == 400
        r = c.post("/api/minecraft/connect", json={"game": "luanti", "owner": "Tally", "username": "Nami"})
        assert r.status_code == 200 and r.json()["settings"]["game"] == "luanti"   # no Node / Mineflayer needed
        mod.poll()
        assert mod.got[0]["cmd"] == "connect" and mod.got[0]["owner"] == "Tally"
        mod.poll({"ev": "status", "health": 20, "food": 20, "pos": [5, 10, 5], "day": True, "gamemode": "survival",
                  "inventory": ["tree x4"], "players": [{"name": "Tally", "distance": 2}], "mobs": [], "task": ""},
                 {"ev": "spawn", "first": True, "version": "Luanti 5.15.1"})
        snap = wait_for(c, lambda s: any(e["kind"] == "say" for e in s["events"]))
        assert snap["phase"] == "playing"
        assert "Luanti with Tally" in c.get("/api/scene").json()["playing"]
        instructions, _ = prov.prompts[0]
        assert "playing Luanti" in instructions and "tree x4" in instructions and "Minecraft Java" not in instructions
        mod.poll()
        assert {"cmd": "chat", "text": "Heyyy Tally! Luanti time"} in mod.got
        act = [m for m in mod.got if m["cmd"] == "act"][0]
        assert act["action"] == {"type": "follow", "player": "Tally"}
        mod.poll({"ev": "done", "id": act["id"], "ok": True, "detail": "following Tally", "action": act["action"]})

        # chat in Luanti reaches her brain; a build carries its plan for the mod
        mod.poll({"ev": "chat", "from": "Tally", "text": "build me something cute"})
        wait_for(c, lambda s: sum(e["kind"] == "say" for e in s["events"]) >= 2)
        mod.poll()
        build = [m for m in mod.got if m["cmd"] == "act" and m["action"]["type"] == "build"][0]["action"]
        assert build["shape"] == "heart" and build["cells"] == shape_cells("heart")

        c.post("/api/minecraft/disconnect")
        assert c.get("/api/minecraft").json()["phase"] == "off"
        assert mod.poll().json()["session"] is False


def test_quit_reaches_the_mod(settings, tmp_path):
    app, folder = _app(settings, tmp_path, MockProvider(seed=1))
    with TestClient(app) as c:
        c.post("/api/luanti/install", json={"folder": str(folder)})
        mod = Mod(c, luanti.link_token(settings.data_dir))
        c.post("/api/minecraft/connect", json={"game": "luanti", "owner": "Tally"})
        mod.poll({"ev": "spawn", "first": True, "version": "Luanti 5.15.1"})
        wait_for(c, lambda s: s["phase"] == "playing")

        import threading
        t = threading.Thread(target=lambda: c.post("/api/minecraft/disconnect"))
        t.start()
        for _ in range(40):
            if any(m.get("cmd") == "quit" for m in mod.got):
                break
            mod.poll()
            time.sleep(0.05)
        t.join(5)
        assert any(m.get("cmd") == "quit" for m in mod.got)


def test_world_that_never_answers_ends_with_a_hint(settings, tmp_path, monkeypatch):
    monkeypatch.setattr(luanti, "CONNECT_WAIT_S", 0.5)
    app, _ = _app(settings, tmp_path, MockProvider(seed=1))
    with TestClient(app) as c:
        c.post("/api/minecraft/connect", json={"game": "luanti", "owner": "Tally"})
        snap = wait_for(c, lambda s: s["phase"] == "ended", timeout=4)
        assert "nami_buddy" in snap["reason"]
