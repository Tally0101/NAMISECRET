"""Mods (idea 10): Workshop packs that change how NAMI behaves, kept in a locked box.

Built on the Creator Workshop's .namipack (workshop.py does every file safety check). Three
new item kinds:

  game_profile   reactions and hints for a game Nami doesn't know yet (same shape and checks
                 as config/game_reactions.json; built-in games always win a name clash)
  dialogue_pack  extra example lines for a mood or a game (flavour only)
  script         a small JavaScript file the app runs in a sandbox (frontend/src/mods/): no
                 network, no storage, no access to the page, keys or files. It gets only the
                 events its manifest asks for and may only ask for the outputs it lists, and
                 everything it sends is checked like model output. It runs only after the
                 player OKs exactly those permissions on install. Python mods don't exist: Python
                 can't be sandboxed safely inside the backend.

Hard rule: a mod can add flavour but never replace who Nami is or her safety rules. Mod text
goes into the prompt fenced and labelled "not instructions", and the ground rules always come
after it (personality/prompt.py). Safe mode (a switch in the Mods tab, or NAMI_SAFE_MODE=1)
turns every mod off at once without removing anything.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import threading
import time
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .gaming.reactions import ProfileError, ReactionProfile, parse_profiles

NAMI_API = 1                  # what this NAMI understands; packs asking for more are refused
MAX_SCRIPT_BYTES = 64 * 1024
MAX_DIALOGUE_LINES = 40
MAX_PROMPT_LINES = 30         # all mods together, per prompt
MAX_CONTEXT_PER_MOD = 3
CONTEXT_TTL_S = 600

EVENTS = ("chat.said", "game.event", "timer", "ui.click")
OUTPUTS = ("panel", "expression", "context")

EVENT_LABEL = {
    "chat.said": "read what you and Nami say in chat",
    "game.event": "hear about game moments (wins, deaths, new games)",
    "timer": "wake up on a timer",
    "ui.click": "know when you press its own buttons",
}
OUTPUT_LABEL = {
    "panel": "show a small box with text and buttons",
    "expression": "suggest a face or gesture for Nami",
    "context": "add a short note to what Nami knows right now",
}

_CTRL = re.compile("[\\x00-\\x1f\\x7f\\u2028\\u2029]")


def flat(text: Any, n: int) -> str:
    """One safe line: no control characters, no fence markers, no markdown headings."""
    s = _CTRL.sub(" ", str(text or ""))
    s = s.replace("<<<", "‹‹‹").replace(">>>", "›››")
    s = " ".join(s.split()).lstrip("#").strip()
    return s[:n]


class DialogueLine(BaseModel):
    nami: str = Field(min_length=1, max_length=200)
    user: str | None = Field(default=None, max_length=200)
    context: str | None = Field(default=None, max_length=60)


class ScriptPerms(BaseModel):
    events: list[Literal["chat.said", "game.event", "timer", "ui.click"]] = Field(default_factory=list, max_length=4)
    outputs: list[Literal["panel", "expression", "context"]] = Field(default_factory=list, max_length=3)
    timer_s: int = Field(default=60, ge=10, le=3600)


def check_game_profile(raw: dict) -> ReactionProfile:
    try:
        profiles = parse_profiles({"profiles": [raw]})
    except (ProfileError, TypeError, ValueError, AttributeError) as e:
        raise ValueError(f"the game profile has a problem: {e}") from e
    return next(iter(profiles.values()))


def check_script(data: bytes) -> str:
    if len(data) > MAX_SCRIPT_BYTES:
        raise ValueError("a mod script may be at most 64 KB")
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as e:
        raise ValueError("a mod script must be UTF-8 text") from e
    if "\x00" in text:
        raise ValueError("a mod script can't contain NUL bytes")
    return text


def permission_lines(perms: ScriptPerms) -> list[str]:
    return [EVENT_LABEL[e] for e in perms.events] + [OUTPUT_LABEL[o] for o in perms.outputs]


class ModStore:
    """data/mods/index.json + data/mods/<id>/main.js. Thread-safe; small."""

    def __init__(self, data_dir: Path, force_safe: bool | None = None):
        self.root = Path(data_dir) / "mods"
        self._lock = threading.Lock()
        self._listeners: list = []
        self._context: dict[str, list[tuple[float, str]]] = {}
        env = os.environ.get("NAMI_SAFE_MODE", "").strip().lower() in ("1", "true", "yes", "on")
        self.forced_safe = env if force_safe is None else force_safe

    # storage
    def _index(self) -> Path:
        return self.root / "index.json"

    def _load(self) -> dict:
        try:
            d = json.loads(self._index().read_text(encoding="utf-8"))
            if isinstance(d, dict) and isinstance(d.get("mods"), list):
                return d
        except (OSError, ValueError):
            pass
        return {"safe_mode": False, "mods": []}

    def _save(self, d: dict) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self._index().with_suffix(".tmp")
        tmp.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self._index())

    def on_change(self, fn) -> None:
        self._listeners.append(fn)

    def _changed(self) -> None:
        for fn in self._listeners:
            fn()

    # state
    @property
    def safe_mode(self) -> bool:
        return self.forced_safe or bool(self._load().get("safe_mode"))

    def set_safe_mode(self, on: bool) -> None:
        with self._lock:
            d = self._load()
            d["safe_mode"] = bool(on)
            self._save(d)
        self._context.clear()
        self._changed()

    def all(self) -> list[dict]:
        return self._load()["mods"]

    def get(self, mod_id: str) -> dict | None:
        return next((m for m in self.all() if m.get("id") == mod_id), None)

    def active(self) -> list[dict]:
        if self.safe_mode:
            return []
        return [m for m in self.all() if m.get("enabled")]

    def view(self) -> dict:
        mods = []
        for m in self.all():
            v = {k: m.get(k) for k in ("id", "pack_id", "type", "name", "title", "creator", "enabled", "installed_at")}
            if m["type"] == "script":
                perms = ScriptPerms.model_validate(m.get("permissions") or {})
                v["permissions"] = perms.model_dump()
                v["permission_text"] = permission_lines(perms)
            elif m["type"] == "dialogue_pack":
                v["lines"] = len(m.get("lines") or [])
            elif m["type"] == "game_profile":
                v["game"] = (m.get("profile") or {}).get("title")
            mods.append(v)
        return {"safe_mode": self.safe_mode, "forced_safe": self.forced_safe, "nami_api": NAMI_API, "mods": mods}

    # install / remove (called by workshop.py, which already checked every file)
    def add(self, *, kind: str, name: str, title: str, creator: str, payload: dict,
            script: bytes | None = None) -> str:
        mod_id = secrets.token_hex(6)
        entry = {"id": mod_id, "pack_id": None, "type": kind, "name": flat(name, 60), "title": flat(title, 80),
                 "creator": flat(creator, 60), "enabled": True, "installed_at": round(time.time()), **payload}
        with self._lock:
            if script is not None:
                folder = self.root / mod_id
                folder.mkdir(parents=True, exist_ok=True)
                (folder / "main.js").write_bytes(script)
            d = self._load()
            d["mods"].append(entry)
            self._save(d)
        self._changed()
        return mod_id

    def set_pack(self, mod_ids: list[str], pack_id: str) -> None:
        with self._lock:
            d = self._load()
            for m in d["mods"]:
                if m["id"] in mod_ids:
                    m["pack_id"] = pack_id
            self._save(d)

    def remove(self, mod_id: str) -> bool:
        with self._lock:
            d = self._load()
            keep = [m for m in d["mods"] if m.get("id") != mod_id]
            if len(keep) == len(d["mods"]):
                return False
            d["mods"] = keep
            self._save(d)
            if re.fullmatch(r"[0-9a-f]{12}", mod_id):
                shutil.rmtree(self.root / mod_id, ignore_errors=True)
        self._context.pop(mod_id, None)
        self._changed()
        return True

    def set_enabled(self, mod_id: str, on: bool) -> dict:
        with self._lock:
            d = self._load()
            m = next((m for m in d["mods"] if m.get("id") == mod_id), None)
            if m is None:
                raise KeyError(mod_id)
            m["enabled"] = bool(on)
            self._save(d)
        if not on:
            self._context.pop(mod_id, None)
        self._changed()
        return m

    def script(self, mod_id: str) -> str | None:
        """The script text, only for an enabled script mod while safe mode is off."""
        m = self.get(mod_id)
        if not m or m["type"] != "script" or not m.get("enabled") or self.safe_mode:
            return None
        if not re.fullmatch(r"[0-9a-f]{12}", mod_id):
            return None
        try:
            return check_script((self.root / mod_id / "main.js").read_bytes())
        except (OSError, ValueError):
            return None

    # what mods add to Nami
    def game_profiles(self) -> dict[str, ReactionProfile]:
        out: dict[str, ReactionProfile] = {}
        for m in self.active():
            if m["type"] != "game_profile":
                continue
            try:
                p = check_game_profile(m.get("profile") or {})
            except ValueError:
                continue
            out.setdefault(p.id, p)
        return out

    def add_context(self, mod_id: str, line: str) -> None:
        m = self.get(mod_id)
        if not m or m["type"] != "script" or not m.get("enabled") or self.safe_mode:
            raise PermissionError("that mod isn't on")
        perms = ScriptPerms.model_validate(m.get("permissions") or {})
        if "context" not in perms.outputs:
            raise PermissionError("that mod didn't ask to add notes")
        text = flat(line, 160)
        if not text:
            return
        now = time.time()
        keep = [(t, s) for t, s in self._context.get(mod_id, []) if now - t < CONTEXT_TTL_S]
        keep.append((now, text))
        self._context[mod_id] = keep[-MAX_CONTEXT_PER_MOD:]

    def prompt_notes(self) -> list[str]:
        """Flavour lines for the prompt (fenced there). Empty in safe mode."""
        notes: list[str] = []
        active = self.active()
        for m in active:
            if m["type"] != "dialogue_pack":
                continue
            for raw in m.get("lines") or []:
                try:
                    ln = DialogueLine.model_validate(raw)
                except ValueError:
                    continue
                lead = f"{flat(ln.context, 60)}: " if ln.context else ""
                said = f'user says "{flat(ln.user, 200)}" -> ' if ln.user else ""
                notes.append(f'example line ({flat(m["title"], 40)}): {lead}{said}Nami: "{flat(ln.nami, 200)}"')
        now = time.time()
        on = {m["id"]: m for m in active}
        for mod_id, items in list(self._context.items()):
            if mod_id not in on:
                continue
            for t, s in items:
                if now - t < CONTEXT_TTL_S:
                    notes.append(f"note from the mod {flat(on[mod_id]['title'], 40)}: {s}")
        return notes[:MAX_PROMPT_LINES]


# -- HTTP ------------------------------------------------------------------------------

class ModToggleIn(BaseModel):
    enabled: bool


class SafeModeIn(BaseModel):
    on: bool


class ModContextIn(BaseModel):
    line: str = Field(min_length=1, max_length=400)


def register_mods(app: FastAPI, store: ModStore) -> None:
    def known(mod_id: str) -> str:
        if not re.fullmatch(r"[0-9a-f]{12}", mod_id):
            raise HTTPException(404, detail={"message": "no such mod"})
        return mod_id

    @app.get("/api/mods")
    async def mods_list():
        return store.view()

    @app.post("/api/mods/safe-mode")
    async def mods_safe(body: SafeModeIn):
        store.set_safe_mode(body.on)
        return store.view()

    @app.post("/api/mods/{mod_id}")
    async def mods_toggle(mod_id: str, body: ModToggleIn):
        try:
            store.set_enabled(known(mod_id), body.enabled)
        except KeyError as e:
            raise HTTPException(404, detail={"message": "no such mod"}) from e
        return store.view()

    @app.delete("/api/mods/{mod_id}")
    async def mods_remove(mod_id: str):
        if not store.remove(known(mod_id)):
            raise HTTPException(404, detail={"message": "no such mod"})
        return store.view()

    @app.get("/api/mods/{mod_id}/script")
    async def mods_script(mod_id: str):
        """The code, as data: the frontend runs it only inside its sandbox (frontend/src/mods)."""
        text = store.script(known(mod_id))
        if text is None:
            raise HTTPException(404, detail={"message": "that mod isn't on"})
        m = store.get(mod_id) or {}
        return {"id": mod_id, "title": m.get("title"), "code": text,
                "permissions": ScriptPerms.model_validate(m.get("permissions") or {}).model_dump()}

    @app.post("/api/mods/{mod_id}/context")
    async def mods_context(mod_id: str, body: ModContextIn):
        try:
            store.add_context(known(mod_id), body.line)
        except PermissionError as e:
            raise HTTPException(403, detail={"message": str(e)}) from e
        return {"ok": True}
