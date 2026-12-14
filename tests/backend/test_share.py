"""Photo mode saving (/api/photos) and the "Playing with Nami" Discord status (/api/presence)."""

from __future__ import annotations

import base64
import json
import struct
import zlib
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from nami.config import Settings
from nami.play.photos import PhotoError, PhotoStore, png_size
from nami.play.presence import (
    OP_FRAME,
    OP_HANDSHAKE,
    STALE_S,
    Presence,
    RpcClient,
    app_id_from_token,
    build_activity,
    clean_title,
)
from nami.play.share_routes import register_share


def tiny_png(w: int = 2, h: int = 3) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    raw = b"".join(b"\x00" + b"\xff\x00\x88" * w for _ in range(h))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


# ---- photos ---------------------------------------------------------------------------

def test_png_size_and_rejects_other_files():
    assert png_size(tiny_png(5, 7)) == (5, 7)
    with pytest.raises(PhotoError):
        png_size(b"GIF89a" + b"\x00" * 40)


def test_photo_save_list_delete(tmp_path: Path):
    store = PhotoStore(tmp_path / "pics", clock=lambda: 1_800_000_000, platform="linux")
    a = store.save(tiny_png(), "phone")
    b = store.save(tiny_png(), "phone")           # same second: no overwrite
    assert a["file"].startswith("NAMI_phone_") and a["file"] != b["file"]
    assert (a["width"], a["height"]) == (2, 3)
    assert store.save(tiny_png(), "../../evil")["format"] == "photo"
    names = [p["file"] for p in store.list()]
    assert a["file"] in names and len(names) == 3
    assert store.path("../secret.png") is None and store.path("NAMI_x.txt") is None
    store.delete(a["file"])
    assert store.path(a["file"]) is None


def test_photo_too_big_or_huge_dimensions(tmp_path: Path):
    store = PhotoStore(tmp_path, platform="linux")
    with pytest.raises(PhotoError):
        store.save(tiny_png(5000, 2))


def test_wallpaper_only_on_windows(tmp_path: Path):
    linux = PhotoStore(tmp_path, platform="linux")
    f = linux.save(tiny_png())["file"]
    with pytest.raises(PhotoError) as e:
        linux.set_wallpaper(f)
    assert e.value.status == 501
    seen: list[Path] = []
    win = PhotoStore(tmp_path, platform="win32", wallpaper=lambda p: seen.append(p) or True)
    assert win.set_wallpaper(f) is True and seen[0].name == f
    with pytest.raises(PhotoError):
        win.set_wallpaper("NAMI_missing.png")


# ---- presence: pure parts -------------------------------------------------------------------

def test_build_activity_texts_and_button():
    a = build_activity("minecraft", started=100.0, site_url="https://nami.example/")
    assert a["details"] == "Minecraft with Nami" and a["status_display_type"] == 2 and a["type"] == 0
    assert a["timestamps"] == {"start": 100_000}
    assert build_activity("minecraft", title="Luanti", show_game=False)["details"] == "Luanti with Nami"
    assert a["buttons"] == [{"label": "Get NAMI", "url": "https://nami.example/?ref=discord"}]
    assert "buttons" not in build_activity("hangout", site_url=None)
    assert "buttons" not in build_activity("hangout", site_url="javascript:alert(1)")
    g = build_activity("game", title="Stardew\x00 Valley   ")
    assert g["details"] == "Stardew Valley with Nami"
    assert build_activity("game", title="Secret Game", show_game=False)["details"] == "games with Nami"
    assert build_activity("nonsense")["details"] == "hanging out with Nami"
    assert build_activity("minigame", minigame="garden")["details"] == "Moonpatch Garden with Nami"
    for b in build_activity("watch", title="x" * 500).values():
        if isinstance(b, str):
            assert len(b) <= 128


def test_clean_title():
    assert clean_title("  a\tb\nc ") == "a b c"
    assert clean_title("") is None and clean_title(None) is None
    assert len(clean_title("y" * 200) or "") == 48


def test_app_id_from_bot_token():
    uid = "123456789012345678"
    head = base64.b64encode(uid.encode()).decode().rstrip("=")
    assert app_id_from_token(f"{head}.GxYz12.secretpart") == uid
    assert app_id_from_token("not-a-token") is None
    assert app_id_from_token(None) is None


# ---- presence: the RPC pipe ------------------------------------------------------------------

class FakeDiscord:
    """Speaks Discord's IPC framing: answers the handshake with READY, echoes nonces."""

    def __init__(self, refuse: bool = False, ready: bool = True):
        self.sent: list[tuple[int, dict]] = []
        self.out = b""
        self.closed = False
        self.refuse = refuse
        self.ready = ready

    def _answer(self, op: int, payload: dict):
        body = json.dumps(payload).encode()
        self.out += struct.pack("<II", op, len(body)) + body

    def write(self, data: bytes):
        op, n = struct.unpack("<II", data[:8])
        msg = json.loads(data[8:8 + n])
        self.sent.append((op, msg))
        if op == OP_HANDSHAKE:
            if self.ready:
                self._answer(OP_FRAME, {"cmd": "DISPATCH", "evt": "READY", "data": {"v": 1}})
            else:
                self._answer(2, {"code": 4000, "message": "Invalid Client ID"})
        elif op == OP_FRAME:
            evt = "ERROR" if self.refuse else None
            self._answer(OP_FRAME, {"cmd": msg["cmd"], "evt": evt, "nonce": msg["nonce"],
                                    "data": {"message": "nope"} if self.refuse else {}})

    def read(self, n: int) -> bytes:
        chunk, self.out = self.out[:n], self.out[n:]
        return chunk

    def close(self):
        self.closed = True


def test_rpc_handshake_and_set_activity():
    d = FakeDiscord()
    c = RpcClient(d, "42")
    c.handshake()
    c.command("SET_ACTIVITY", {"pid": 7, "activity": {"details": "x"}})
    assert d.sent[0] == (OP_HANDSHAKE, {"v": 1, "client_id": "42"})
    op, frame = d.sent[1]
    assert op == OP_FRAME and frame["cmd"] == "SET_ACTIVITY" and frame["args"]["pid"] == 7 and frame["nonce"]


def make_presence(tmp_path: Path, fake: FakeDiscord | None, now: list[float], app_id: str | None = "42") -> Presence:
    return Presence(tmp_path, app_id=app_id, site_url=None, connect=lambda: fake, clock=lambda: now[0],
                    pid=7, start_worker=False)


def activities(d: FakeDiscord) -> list[dict | None]:
    return [m["args"].get("activity") for op, m in d.sent if op == OP_FRAME]


def test_presence_shows_then_clears_when_switched_off(tmp_path: Path):
    now = [1000.0]
    d = FakeDiscord()
    p = make_presence(tmp_path, d, now)
    p.update("minecraft")
    p.step()
    assert activities(d)[-1]["details"] == "Minecraft with Nami"
    assert p.status()["showing"]["details"] == "Minecraft with Nami" and p.status()["connected"]
    p.step()                                   # nothing changed: nothing sent
    assert len(activities(d)) == 1
    p.configure(enabled=False)
    p.step()
    assert activities(d)[-1] is None and d.closed and not p.status()["connected"]
    assert json.loads((tmp_path / "presence.json").read_text())["enabled"] is False
    p.update("rally")                          # off: updates are ignored
    p.step()
    assert len(activities(d)) == 2
    # the setting survives a restart
    assert make_presence(tmp_path, FakeDiscord(), now).enabled is False


def test_presence_clears_when_app_goes_quiet(tmp_path: Path):
    now = [1000.0]
    d = FakeDiscord()
    p = make_presence(tmp_path, d, now)
    p.update("hangout")
    p.step()
    now[0] += STALE_S + 1
    p.step()
    assert activities(d)[-1] is None and p.status()["showing"] is None


def test_presence_timer_and_hidden_game(tmp_path: Path):
    now = [1000.0]
    d = FakeDiscord()
    p = make_presence(tmp_path, d, now)
    p.configure(show_game=False)
    p.update("game", title="Some Game")
    p.step()
    first = activities(d)[-1]
    assert first["details"] == "games with Nami" and first["timestamps"]["start"] == 1_000_000
    now[0] += 60
    p.update("game", title="Some Game")        # same activity: same start time, nothing re-sent
    p.step()
    assert len(activities(d)) == 1
    p.update("rally")
    p.step()
    assert activities(d)[-1]["timestamps"]["start"] == 1_060_000


def test_presence_without_discord_or_app_id(tmp_path: Path):
    now = [1000.0]
    p = make_presence(tmp_path, None, now)
    p.update("hangout")
    p.step()
    assert p.status()["problem"] == "discord_not_running" and not p.status()["connected"]
    q = make_presence(tmp_path / "b", FakeDiscord(), now, app_id=None)
    q.update("hangout")
    q.step()
    assert q.status()["problem"] == "no_app_id" and q.status()["showing"] is None
    bad = make_presence(tmp_path / "c", FakeDiscord(ready=False), now)
    bad.update("hangout")
    bad.step()
    assert bad.status()["problem"].startswith("handshake_failed")


def test_presence_refused_status_is_not_retried_in_a_loop(tmp_path: Path):
    now = [1000.0]
    d = FakeDiscord(refuse=True)
    p = make_presence(tmp_path, d, now)
    p.update("hangout")
    p.step()
    p.step()
    assert len(activities(d)) == 1 and p.status()["problem"].startswith("refused")


# ---- routes -------------------------------------------------------------------------------

@pytest.fixture
def share(tmp_path: Path):
    app = FastAPI()
    settings = Settings(data_dir=tmp_path / "data", discord_bot_token="MTIzNDU2Nzg5MDEyMzQ1Njc4.GxYz12.TOKEN-SECRET",
                        site_url="https://nami.example")
    now = [1000.0]
    d = FakeDiscord()
    presence = Presence(tmp_path / "data", app_id=app_id_from_token(settings.discord_bot_token), site_url=settings.site_url,
                        connect=lambda: d, clock=lambda: now[0], start_worker=False)
    deps = register_share(app, settings, photos=PhotoStore(tmp_path / "pics", platform="linux"), presence=presence)
    return TestClient(app), deps, d


def test_photo_routes(share):
    client, _deps, _ = share
    r = client.post("/api/photos?format=square", content=tiny_png(), headers={"content-type": "image/png"})
    assert r.status_code == 200, r.text
    name = r.json()["file"]
    assert client.get("/api/photos").json()["photos"][0]["file"] == name
    assert client.get("/api/photos").json()["site_url"] == "https://nami.example"
    assert client.get(f"/api/photos/file/{name}").content == tiny_png()
    assert client.post("/api/photos", content=b"not a png").status_code == 400
    assert client.get("/api/photos/file/..%2Fx.png").status_code == 404
    assert client.post(f"/api/photos/file/{name}/wallpaper").status_code == 501
    assert client.delete(f"/api/photos/file/{name}").status_code == 200


def test_presence_routes_never_show_the_token(share):
    client, deps, d = share
    r = client.post("/api/presence", json={"activity": "minecraft"})
    assert r.status_code == 200 and "TOKEN-SECRET" not in r.text and "MTIz" not in r.text
    deps["presence"].step()
    assert d.sent[0][1]["client_id"] == "123456789012345678"
    s = client.get("/api/presence").json()
    assert s["showing"]["details"] == "Minecraft with Nami" and s["enabled"] is True
    assert client.post("/api/presence", json={"activity": "rm -rf"}).status_code == 400
    assert client.post("/api/presence/settings", json={"enabled": False}).json()["enabled"] is False


def test_full_app_has_share_routes(client):
    assert client.get("/api/presence").status_code == 200
    assert "sk-test-SECRET" not in client.get("/api/presence").text
