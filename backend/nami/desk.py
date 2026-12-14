"""Nami on the game: a see-through, always-on-top, click-through window (desk-overlay/, Electron).

The NAMI app (browser window) stays the brain and the voice. It mirrors what Nami is doing
(phase, mouth, expression, gestures, what she says) to POST /api/desk/mirror; the overlay page
(/desk, loaded in the Electron window) listens on GET /api/desk/stream (server-sent events)
and moves a background-free Nami to match. Nothing is stored; events only pass through RAM.

POST /api/desk/start launches the window (npm install + Electron download on first use).
Kept out of app.py: create_app() calls register_desk() once, before the page fallback.
"""

from __future__ import annotations

import asyncio
import atexit
import json
import os
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from .expression import validate_expression
from .expression.events import Gesture

MAX_LISTENERS = 4
GESTURES = {g.value for g in Gesture}
QUEUE = 64          # per listener; a stuck listener drops old events instead of growing


class MirrorEvent(BaseModel):
    t: Literal["phase", "mouth", "say", "expr", "gesture", "hello"]
    phase: Literal["idle", "listening", "thinking", "speaking", "connecting"] | None = None
    # open, aa, oh, ee (0..1)
    m: list[float] | None = Field(default=None, max_length=6)   # open, aa, oh, ee[, ih, ou]
    text: str | None = Field(default=None, max_length=600)
    expression: dict | None = None
    gesture: str | None = Field(default=None, max_length=32)


class MirrorIn(BaseModel):
    events: list[MirrorEvent] = Field(max_length=40)


def clean(e: MirrorEvent) -> dict:
    """What goes out to the overlay: only known fields, numbers clamped, expressions validated."""
    out: dict = {"t": e.t}
    if e.t == "phase" and e.phase:
        out["phase"] = e.phase
    elif e.t == "mouth" and e.m is not None:
        # open, aa, oh, ee, and since timed lip sync also ih, ou (mirrorCore.packMouth)
        vals = [max(0.0, min(1.0, float(x))) for x in e.m] + [0.0] * (4 - len(e.m))
        out["m"] = [round(v, 3) for v in vals[:6]]
    elif e.t == "say" and e.text:
        out["text"] = e.text.strip()[:600]
    elif e.t == "expr" and e.expression is not None:
        out["expression"] = validate_expression(e.expression, source="mirror").model_dump(mode="json")
    elif e.t == "gesture" and e.gesture:
        if e.gesture not in GESTURES or e.gesture == "none":
            return {"t": "drop"}
        out["gesture"] = e.gesture
    else:
        return {"t": "drop"}
    return out


class MirrorHub:
    """Fan-out of mirror events to the overlay listeners (RAM only)."""

    def __init__(self) -> None:
        self.listeners: list[asyncio.Queue[str]] = []

    def publish(self, events: list[dict]) -> int:
        for ev in events:
            if ev.get("t") == "drop":
                continue
            data = json.dumps(ev, separators=(",", ":"))
            for q in self.listeners:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                q.put_nowait(data)
        return len(self.listeners)

    def subscribe(self) -> asyncio.Queue[str]:
        if len(self.listeners) >= MAX_LISTENERS:
            raise HTTPException(429, "too many overlay windows open")
        q: asyncio.Queue[str] = asyncio.Queue(QUEUE)
        self.listeners.append(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        if q in self.listeners:
            self.listeners.remove(q)


class DeskLauncher:
    """Starts the Electron overlay window (desk-overlay/): npm install once, then npm start."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.proc: subprocess.Popen | None = None
        self.state = "stopped"          # stopped | installing | running | failed
        self.error = ""
        self._lock = threading.Lock()

    def status(self) -> dict:
        if self.proc is not None and self.proc.poll() is not None and self.state == "running":
            self.state = "stopped" if self.proc.returncode == 0 else "failed"
            if self.state == "failed":
                self.error = f"the overlay window closed with code {self.proc.returncode}"
            self.proc = None
        return {"state": self.state, "error": self.error, "installed": (self.folder / "node_modules").is_dir()}

    def start(self) -> dict:
        with self._lock:
            st = self.status()
            if st["state"] in ("installing", "running"):
                return st
            npm = shutil.which("npm")
            if not npm:
                raise HTTPException(409, "Node.js isn't installed (npm not found). Install Node.js 22 LTS from nodejs.org.")
            if not (self.folder / "package.json").is_file():
                raise HTTPException(404, "desk-overlay folder is missing")
            self.state, self.error = "installing", ""
            threading.Thread(target=self._run, args=(npm,), daemon=True).start()
            return self.status()

    def _run(self, npm: str) -> None:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        env = {**os.environ, "NAMI_URL": os.environ.get("NAMI_URL", "http://127.0.0.1:8765")}
        try:
            if not (self.folder / "node_modules" / "electron").is_dir():
                # first use: downloads Electron (about 100 MB) once
                r = subprocess.run([npm, "install", "--no-audit", "--no-fund"], cwd=self.folder,
                                   capture_output=True, text=True, creationflags=flags, timeout=900)
                if r.returncode != 0:
                    self.state = "failed"
                    self.error = "npm install failed: " + (r.stderr or r.stdout)[-400:]
                    return
            if not (self.folder / "node_modules" / "electron" / "path.txt").is_file():
                # Electron fetches its own binary on first run; do it now so "installing" is honest
                node = shutil.which("node") or "node"
                r = subprocess.run([node, "node_modules/electron/install.js"], cwd=self.folder,
                                   capture_output=True, text=True, creationflags=flags, timeout=900)
                if r.returncode != 0:
                    self.state = "failed"
                    self.error = "downloading Electron failed: " + (r.stderr or r.stdout)[-400:]
                    return
            # start Electron itself (not through npm) so stopping it really closes the window
            exe = self.folder / "node_modules" / "electron" / "dist" / \
                (self.folder / "node_modules" / "electron" / "path.txt").read_text().strip()
            self.proc = subprocess.Popen([str(exe), "."], cwd=self.folder, env=env, creationflags=flags,
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            atexit.register(self.stop)   # NAMI closing takes her off the game too
            self.state = "running"
        except Exception as e:  # noqa: BLE001 - reported to the app as text
            self.state, self.error = "failed", str(e)[:400]

    def stop(self) -> dict:
        if self.proc is not None and self.proc.poll() is None:
            self.proc.terminate()
        self.proc = None
        self.state = "stopped"
        return self.status()


def register_desk(app: FastAPI, frontend_dist: Path, folder: Path) -> MirrorHub:
    hub = MirrorHub()
    launcher = DeskLauncher(folder)
    app.state.desk = launcher

    @app.post("/api/desk/mirror")
    async def mirror(body: MirrorIn):
        return {"listeners": hub.publish([clean(e) for e in body.events])}

    @app.get("/api/desk/stream")
    async def stream(request: Request):
        q = hub.subscribe()

        async def events():
            try:
                yield "retry: 1500\n\n"
                while True:
                    if await request.is_disconnected():
                        break
                    try:
                        data = await asyncio.wait_for(q.get(), timeout=15)
                        yield f"data: {data}\n\n"
                    except asyncio.TimeoutError:
                        yield ": keep-alive\n\n"
            finally:
                hub.unsubscribe(q)

        return StreamingResponse(events(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @app.get("/api/desk/status")
    async def desk_status():
        return {**launcher.status(), "listeners": len(hub.listeners)}

    @app.post("/api/desk/start")
    async def desk_start():
        return launcher.start()

    @app.post("/api/desk/stop")
    async def desk_stop():
        return launcher.stop()

    @app.get("/desk")
    async def desk_page():
        page = frontend_dist / "desk.html"
        if not page.is_file():
            raise HTTPException(404, "overlay page not built: run npm run build in frontend/")
        return FileResponse(page)

    return hub
