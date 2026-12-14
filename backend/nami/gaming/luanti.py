"""Nami in Luanti (free, open source, luanti.org): the link between NAMI and her Luanti body.

Her Luanti body is a small Lua mod (luanti/nami_buddy) running inside Tally's game. Luanti
mods can't open sockets, but they can make HTTP requests when listed in ``secure.http_mods``,
so the mod polls ``POST /api/luanti/link`` on this backend a few times a second: it sends what
happened (status, chat, events, results) and gets back commands. Each request carries a token
that NAMI wrote into the mod's ``link.conf`` at install, so nothing else on the PC can drive her.

``LuantiLink`` looks like the Node process MinecraftAgent uses for Minecraft (stdin.write,
stdout.readline, wait, kill): the agent, brain, chat, challenges and action vocabulary are
exactly the same for both games. Only the body differs.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import shutil
import sys
import time
from collections.abc import Callable
from pathlib import Path

MOD_NAME = "nami_buddy"
CONNECT_WAIT_S = 45.0      # the world must pick up the call within this
SILENT_S = 15.0            # no poll this long while playing = the game closed
NAME = re.compile(r"^[A-Za-z0-9_\-]{1,20}$")     # Luanti player names
SPAWN_WAIT_HINT = ("Luanti didn't answer. Start your world with the nami_buddy mod turned on "
                   "(world > Select Mods), and check the mod is installed from this panel.")


class LuantiError(Exception):
    pass


def mod_source(repo_root: Path) -> Path:
    return repo_root / "luanti" / MOD_NAME


def token_path(data_dir: Path) -> Path:
    return data_dir / "luanti_link_token"


def link_token(data_dir: Path) -> str:
    """The shared secret between NAMI and the mod. Created once; never returned by any endpoint."""
    p = token_path(data_dir)
    if p.is_file():
        t = p.read_text(encoding="utf-8").strip()
        if re.match(r"^[A-Za-z0-9_\-]{20,}$", t):
            return t
    p.parent.mkdir(parents=True, exist_ok=True)
    t = secrets.token_urlsafe(24)
    p.write_text(t, encoding="utf-8")
    return t


def token_ok(data_dir: Path, given: str | None) -> bool:
    p = token_path(data_dir)
    if not given or not p.is_file():
        return False
    return secrets.compare_digest(p.read_text(encoding="utf-8").strip(), given.strip())


def candidate_dirs(env: dict[str, str] | None = None, home: Path | None = None) -> list[Path]:
    """Where Luanti keeps its user folder (mods/, worlds/, minetest.conf) on common installs."""
    env = dict(os.environ) if env is None else env
    home = home or Path.home()
    out: list[Path] = []
    for var in ("APPDATA", "LOCALAPPDATA"):
        if env.get(var):
            out += [Path(env[var]) / "Luanti", Path(env[var]) / "Minetest"]
    out += [home / ".minetest", home / ".luanti",
            home / ".var" / "app" / "org.luanti.luanti" / ".minetest",
            home / "snap" / "luanti" / "common" / ".minetest",
            home / "Library" / "Application Support" / "minetest"]
    return out


def looks_like_luanti(folder: Path) -> bool:
    return folder.is_dir() and any((folder / n).exists() for n in ("worlds", "minetest.conf", "games", "mods"))


def detect_folder(env: dict[str, str] | None = None, home: Path | None = None) -> Path | None:
    for c in candidate_dirs(env, home):
        if looks_like_luanti(c):
            return c
    return None


def _add_http_mod(conf: Path) -> bool:
    """Make sure ``secure.http_mods`` lists nami_buddy (keeps every other line and mod). True if changed."""
    lines = conf.read_text(encoding="utf-8", errors="replace").splitlines() if conf.is_file() else []
    for i, line in enumerate(lines):
        m = re.match(r"^\s*secure\.http_mods\s*=\s*(.*)$", line)
        if m:
            mods = [x.strip() for x in m.group(1).split(",") if x.strip()]
            if MOD_NAME in mods:
                return False
            lines[i] = "secure.http_mods = " + ", ".join([*mods, MOD_NAME])
            break
    else:
        lines.append(f"secure.http_mods = {MOD_NAME}")
    conf.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return True


def install_mod(repo_root: Path, data_dir: Path, folder: Path, port: int = 8765) -> dict:
    """Copy the mod into <Luanti user folder>/mods/nami_buddy, write link.conf, allow its HTTP."""
    folder = folder.expanduser()
    if not folder.is_absolute():
        raise LuantiError("give the full path of your Luanti folder")
    if not looks_like_luanti(folder):
        raise LuantiError("that doesn't look like a Luanti folder (no worlds/, mods/ or minetest.conf). "
                          "In Luanti: About tab > Open User Data Directory, and paste that path.")
    src = mod_source(repo_root)
    dest = folder / "mods" / MOD_NAME
    dest.mkdir(parents=True, exist_ok=True)
    for name in ("init.lua", "mod.conf", "README.md"):
        if (src / name).is_file():
            shutil.copyfile(src / name, dest / name)
    (dest / "link.conf").write_text(f"url = http://127.0.0.1:{int(port)}\ntoken = {link_token(data_dir)}\n",
                                    encoding="utf-8")
    changed = _add_http_mod(folder / "minetest.conf")
    return {"folder": str(folder), "mod_dir": str(dest), "conf_changed": changed}


def mod_installed(folder: Path | None) -> bool:
    return bool(folder) and (folder / "mods" / MOD_NAME / "link.conf").is_file()


class _Stdin:
    def __init__(self, link: LuantiLink):
        self.link = link

    def write(self, data: bytes) -> None:
        for raw in data.decode(errors="replace").splitlines():
            try:
                self.link.outbox.append(json.loads(raw))
            except ValueError:
                continue

    def is_closing(self) -> bool:
        return self.link.closed


class _Stdout:
    def __init__(self, link: LuantiLink):
        self.link = link

    async def readline(self) -> bytes:
        return await self.link.inbox.get()


class LuantiLink:
    """Stands in for the Minecraft bot process: the mod's polls are its stdin/stdout."""

    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self.clock = clock
        self.outbox: list[dict] = []
        self.inbox: asyncio.Queue[bytes] = asyncio.Queue()
        self.stdin = _Stdin(self)
        self.stdout = _Stdout(self)
        self.closed = False
        self.returncode: int | None = None
        self.started = clock()
        self.last_poll: float | None = None
        self.spawned = False
        self._done = asyncio.Event()
        self._watch = asyncio.create_task(self._watchdog())

    def poll(self, events: list[dict]) -> list[dict]:
        """One request from the mod: take its events, hand over queued commands."""
        self.last_poll = self.clock()
        for e in events[:300]:
            if isinstance(e, dict) and isinstance(e.get("ev"), str):
                if e["ev"] == "spawn":
                    self.spawned = True
                self.inbox.put_nowait((json.dumps(e) + "\n").encode())
        cmds, self.outbox = self.outbox, []
        if any(c.get("cmd") == "quit" for c in cmds):
            self._close()
        return cmds

    def _end(self, reason: str) -> None:
        if not self.closed:
            self.inbox.put_nowait((json.dumps({"ev": "end", "reason": reason}) + "\n").encode())
        self._close()

    def _close(self) -> None:
        if not self.closed:
            self.closed = True
            self.returncode = 0
            self.inbox.put_nowait(b"")          # EOF for the agent's reader
            self._done.set()

    async def _watchdog(self) -> None:
        while not self.closed:
            await asyncio.sleep(1)
            now = self.clock()
            if not self.spawned and now - self.started > CONNECT_WAIT_S:
                self._end(SPAWN_WAIT_HINT)
            elif self.spawned and self.last_poll is not None and now - self.last_poll > SILENT_S:
                self._end("Luanti stopped answering (the game or world closed)")

    async def wait(self) -> int:
        await self._done.wait()
        return 0

    def kill(self) -> None:
        self._close()
        if not self._watch.done():
            self._watch.cancel()


def platform_hint() -> str:   # pragma: no cover - for the setup screen
    return "windows" if sys.platform.startswith("win") else sys.platform
