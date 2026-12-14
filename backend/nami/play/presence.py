"""'Playing Minecraft with Nami': Discord Rich Presence (idea 5).

Talks to the Discord desktop app on this PC over its local RPC pipe (no SDK, no network
call, no token): handshake with the application ID, then SET_ACTIVITY. Protocol checked
against discord/discord-api-docs developers/topics/rpc.mdx and gateway-events.mdx
(2026-12-13, see docs/RESEARCH.md).

- What is shown comes from a closed list of activities (build_activity). The only free text
  is a game title that Tally typed or picked, cleaned and cut short, and it can be hidden.
- Off switch: Settings -> Discord status (saved in data/presence.json). Off clears the status
  and closes the pipe at once.
- If the app stops sending updates (window closed), the status is cleared after STALE_S.
- Discord not running, or no application ID: nothing happens; status() says why.
"""

from __future__ import annotations

import base64
import json
import os
import socket
import struct
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Literal, Protocol

OP_HANDSHAKE, OP_FRAME, OP_CLOSE, OP_PING, OP_PONG = 0, 1, 2, 3, 4
STALE_S = 180.0                 # no update from the app for 3 minutes: clear
RETRY_S = 20.0                  # Discord not open: try again this often (only while updates come)
MAX_TITLE = 48

Activity = Literal["hangout", "minecraft", "rally", "console", "game", "watch", "minigame",
                   "study", "music", "call", "photo"]
ACTIVITIES: tuple[str, ...] = Activity.__args__  # type: ignore[attr-defined]

MINIGAMES = {"trivia": "Trivia Night", "knowme": "How well do you know me?", "rhythm": "Neon Beat",
             "cards": "Neon Eights", "garden": "Moonpatch Garden"}


def clean_title(text: str | None) -> str | None:
    if not text:
        return None
    t = " ".join("".join(ch if ch.isprintable() else " " if ch.isspace() else "" for ch in text).split())
    t = t[:MAX_TITLE].strip()
    return t or None


def app_id_from_token(token: str | None) -> str | None:
    """A bot token starts with the bot's user ID in base64; for current Discord apps that is
    also the application ID. Only that first part is read; the token itself is never kept."""
    if not token or "." not in token:
        return None
    head = token.split(".", 1)[0]
    try:
        raw = base64.b64decode(head + "=" * (-len(head) % 4), validate=False).decode("ascii")
    except (ValueError, UnicodeDecodeError):
        return None
    return raw if raw.isdigit() and 15 <= len(raw) <= 21 else None


def build_activity(kind: str, *, title: str | None = None, minigame: str | None = None,
                   show_game: bool = True, started: float | None = None,
                   site_url: str | None = None, image: str | None = "nami") -> dict:
    """The activity object for SET_ACTIVITY. `details` is what friends see in the member list
    ("Playing <details>", status_display_type 2)."""
    kind = kind if kind in ACTIVITIES else "hangout"
    block = "Luanti" if kind == "minecraft" and title == "Luanti" else "Minecraft"   # which block game
    title = clean_title(title) if show_game else None
    details, state = {
        "minecraft": (f"{block} with Nami", "building and exploring together"),
        "rally": ("Neon Rally with Nami", "racing her"),
        "console": (f"{title} with Nami" if title else "a retro game with Nami", "she's playing, I'm cheering"),
        "game": (f"{title} with Nami" if title else "games with Nami", "she's watching and reacting"),
        "watch": ("a watch party with Nami", f"watching {title}" if title else "watching something together"),
        "minigame": (f"{MINIGAMES.get(minigame or '', 'mini-games')} with Nami", "mini-games"),
        "study": ("study time with Nami", "focus session"),
        "music": ("music with Nami", "listening and dancing"),
        "call": ("a voice chat with Nami", "talking"),
        "photo": ("photo mode with Nami", "taking pictures"),
        "hangout": ("hanging out with Nami", "in her room"),
    }[kind]
    act: dict = {"type": 0, "details": details[:128], "state": state[:128], "status_display_type": 2,
                 "instance": False}
    if started:
        act["timestamps"] = {"start": int(started * 1000)}
    if image:
        act["assets"] = {"large_image": image, "large_text": "NAMI: AI gamer girl"}
    if site_url and site_url.startswith(("https://", "http://")) and len(site_url) <= 400:
        sep = "&" if "?" in site_url else "?"
        act["buttons"] = [{"label": "Get NAMI", "url": f"{site_url}{sep}ref=discord"}]
    return act


class Transport(Protocol):
    def write(self, data: bytes) -> None: ...
    def read(self, n: int) -> bytes: ...
    def close(self) -> None: ...


class _PipeTransport:
    def __init__(self, f):
        self.f = f

    def write(self, data: bytes) -> None:
        self.f.write(data)
        self.f.flush()

    def read(self, n: int) -> bytes:
        return self.f.read(n)

    def close(self) -> None:
        self.f.close()


class _SocketTransport:
    def __init__(self, s: socket.socket):
        self.s = s

    def write(self, data: bytes) -> None:
        self.s.sendall(data)

    def read(self, n: int) -> bytes:
        buf = b""
        while len(buf) < n:
            chunk = self.s.recv(n - len(buf))
            if not chunk:
                break
            buf += chunk
        return buf

    def close(self) -> None:
        self.s.close()


def ipc_paths() -> list[str]:
    if sys.platform == "win32":
        return [rf"\\?\pipe\discord-ipc-{i}" for i in range(10)]
    bases = [os.environ.get(k) for k in ("XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP")] + ["/tmp", tempfile.gettempdir()]
    out: list[str] = []
    for b in bases:
        if not b:
            continue
        for i in range(10):
            # Flatpak/Snap Discord put the socket in a subfolder
            for sub in ("", "app/com.discordapp.Discord/", "snap.discord/"):
                p = os.path.join(b, f"{sub}discord-ipc-{i}")
                if p not in out:
                    out.append(p)
    return out


def connect_discord() -> Transport | None:
    """Open the first Discord RPC pipe/socket that answers (None if Discord isn't running)."""
    for p in ipc_paths():
        try:
            if sys.platform == "win32":
                return _PipeTransport(open(p, "r+b", buffering=0))
            if not os.path.exists(p):
                continue
            s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            s.settimeout(5)
            s.connect(p)
            return _SocketTransport(s)
        except OSError:
            continue
    return None


class RpcClient:
    """One RPC session: handshake, then frames. Raises OSError/ValueError when it breaks."""

    def __init__(self, transport: Transport, client_id: str):
        self.t = transport
        self.client_id = client_id

    def send(self, op: int, payload: dict) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.t.write(struct.pack("<II", op, len(body)) + body)

    def recv(self) -> tuple[int, dict]:
        head = self.t.read(8)
        if len(head) < 8:
            raise OSError("Discord closed the connection")
        op, n = struct.unpack("<II", head)
        if n > 1_000_000:
            raise ValueError("frame too large")
        body = self.t.read(n)
        data = json.loads(body.decode("utf-8")) if body else {}
        return op, data

    def _reply(self) -> dict:
        while True:
            op, data = self.recv()
            if op == OP_PING:
                self.send(OP_PONG, data)
                continue
            if op == OP_CLOSE:
                raise OSError(str(data.get("message") or "Discord closed the connection"))
            return data

    def handshake(self) -> dict:
        self.send(OP_HANDSHAKE, {"v": 1, "client_id": self.client_id})
        data = self._reply()
        if data.get("evt") != "READY":
            raise ValueError(str(data.get("data", {}).get("message") or "Discord did not accept the app ID"))
        return data

    def command(self, cmd: str, args: dict) -> dict:
        nonce = uuid.uuid4().hex
        self.send(OP_FRAME, {"cmd": cmd, "args": args, "nonce": nonce})
        while True:
            data = self._reply()
            if data.get("nonce") == nonce:
                if data.get("evt") == "ERROR":
                    raise ValueError(str(data.get("data", {}).get("message") or "Discord refused the status"))
                return data

    def close(self) -> None:
        try:
            self.t.close()
        except OSError:
            pass


class Presence:
    """Keeps Tally's Discord status in step with what the app reports (thread-safe, all IO in a worker)."""

    def __init__(self, data_dir: Path, *, app_id: str | None, site_url: str | None,
                 connect=connect_discord, clock=time.time, pid: int | None = None, start_worker: bool = True):
        self.file = data_dir / "presence.json"
        self.app_id = app_id
        self.site_url = site_url
        self._connect = connect
        self.clock = clock
        self.pid = pid or os.getpid()
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._stop = False
        self._client: RpcClient | None = None
        self._want: dict | None = None          # activity to show (None = clear)
        self._shown: dict | None = None         # what Discord has now
        self._last_update = 0.0
        self._last_try = 0.0
        self.error: str | None = None
        self._started: dict[str, float] = {}
        s = self._load()
        self.enabled: bool = s.get("enabled", True)
        self.show_game: bool = s.get("show_game", True)
        self._thread = threading.Thread(target=self._run, name="nami-presence", daemon=True) if start_worker else None
        if self._thread:
            self._thread.start()

    # -- settings ----------------------------------------------------------------
    def _load(self) -> dict:
        try:
            d = json.loads(self.file.read_text(encoding="utf-8"))
            return {k: bool(d[k]) for k in ("enabled", "show_game") if k in d}
        except (OSError, ValueError, TypeError):
            return {}

    def configure(self, enabled: bool | None = None, show_game: bool | None = None) -> dict:
        with self._lock:
            if enabled is not None:
                self.enabled = enabled
            if show_game is not None:
                self.show_game = show_game
            if not self.enabled:
                self._want = None
            self.file.parent.mkdir(parents=True, exist_ok=True)
            self.file.write_text(json.dumps({"enabled": self.enabled, "show_game": self.show_game}), encoding="utf-8")
        self._wake.set()
        return self.status()

    # -- updates from the app ---------------------------------------------------------
    def update(self, kind: str, title: str | None = None, minigame: str | None = None) -> dict:
        with self._lock:
            self._last_update = self.clock()
            if not self.enabled or not self.app_id:
                self._want = None
            else:
                kind = kind if kind in ACTIVITIES else "hangout"
                started = self._started.setdefault(kind, self.clock())
                for k in list(self._started):      # the timer restarts when the activity changes
                    if k != kind:
                        del self._started[k]
                self._want = build_activity(kind, title=title, minigame=minigame, show_game=self.show_game,
                                            started=started, site_url=self.site_url)
        self._wake.set()
        return self.status()

    def clear(self) -> None:
        with self._lock:
            self._want = None
            self._started.clear()
        self._wake.set()

    def status(self) -> dict:
        reason = None
        if not self.enabled:
            reason = "off"
        elif not self.app_id:
            reason = "no_app_id"
        elif self.error:
            reason = self.error
        showing = self._shown
        return {"enabled": self.enabled, "show_game": self.show_game, "app_id_set": bool(self.app_id),
                "connected": self._client is not None, "site_url_set": bool(self.site_url),
                "showing": ({"details": showing.get("details"), "state": showing.get("state")} if showing else None),
                "problem": reason}

    # -- worker ------------------------------------------------------------------------
    def step(self) -> None:
        """One pass: make Discord match what we want (called by the worker; tests call it directly)."""
        with self._lock:
            if self._want is not None and self.clock() - self._last_update > STALE_S:
                self._want = None          # the app went quiet: don't leave a stale status
            want = self._want
            enabled = self.enabled
        if want == self._shown:
            if want is None and not enabled and self._client is not None:
                self._disconnect()         # switched off: let go of Discord completely
            return
        if want is None:
            if self._client is not None:
                try:
                    self._client.command("SET_ACTIVITY", {"pid": self.pid})   # no activity = clear
                except (OSError, ValueError):
                    pass
                if not enabled:
                    self._disconnect()
            self._shown = None
            return
        if self._client is None:
            if self.clock() - self._last_try < RETRY_S and self._last_try:
                return
            self._last_try = self.clock()
            t = self._connect()
            if t is None:
                self.error = "discord_not_running"
                return
            c = RpcClient(t, str(self.app_id))
            try:
                c.handshake()
            except (OSError, ValueError) as e:
                c.close()
                self.error = f"handshake_failed: {str(e)[:120]}"
                return
            self._client = c
        try:
            self._client.command("SET_ACTIVITY", {"pid": self.pid, "activity": want})
            self._shown = want
            self.error = None
        except ValueError as e:
            self.error = f"refused: {str(e)[:120]}"
            self._shown = want             # don't hammer Discord with the same refused status
        except OSError:
            self._disconnect()
            self.error = "discord_not_running"

    def _disconnect(self) -> None:
        if self._client is not None:
            self._client.close()
        self._client = None
        self._shown = None

    def _run(self) -> None:
        while not self._stop:
            self._wake.wait(timeout=10)
            self._wake.clear()
            try:
                self.step()
            except Exception as e:  # noqa: BLE001 - never kill the backend over a status line
                self.error = f"error: {str(e)[:120]}"
                self._disconnect()

    def close(self) -> None:
        self._stop = True
        self._wake.set()
        self._disconnect()
