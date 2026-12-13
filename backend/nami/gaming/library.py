"""Tally's emulators and games, remembered between sessions in data/games.json.

data/ is git-ignored: these are paths on Tally's own PC and never leave it.
Only an emulator whose program name we know can be launched, only with a game file
that exists, and only with the fixed arguments from profiles.py (no shell).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import threading
from dataclasses import asdict
from pathlib import Path

from .profiles import EMULATORS, GAME_EXTENSIONS, GameEntry, guess_profile


class LibraryError(ValueError):
    pass


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40] or "game"


class GameLibrary:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        self.emulators: dict[str, dict] = {}      # kind -> {"exe": str, "keys": {...}}
        self.games: list[GameEntry] = []
        self.last_game: str | None = None
        self.setup_done: dict[str, bool] = {}     # game id -> Tally ticked the setup list
        self._load()

    # -- persistence -----------------------------------------------------------
    def _load(self) -> None:
        try:
            d = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        self.emulators = {k: v for k, v in d.get("emulators", {}).items() if k in EMULATORS}
        self.games = [GameEntry(**g) for g in d.get("games", []) if g.get("emulator") in EMULATORS]
        self.last_game = d.get("last_game")
        self.setup_done = d.get("setup_done", {})

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        d = {"emulators": self.emulators, "games": [asdict(g) for g in self.games],
             "last_game": self.last_game, "setup_done": self.setup_done}
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, indent=2), encoding="utf-8")
        tmp.replace(self.path)

    # -- emulators ---------------------------------------------------------------
    def detect(self) -> dict[str, str]:
        """Look in the usual install places for emulators not set up yet."""
        out = {}
        for kind, prof in EMULATORS.items():
            for p in prof.common_paths:
                full = Path(os.path.expandvars(p))
                if full.is_file():
                    out[kind] = str(full)
                    break
        return out

    def set_emulator(self, kind: str, exe: str, keys: dict[str, str] | None = None) -> None:
        prof = EMULATORS.get(kind)
        if not prof:
            raise LibraryError(f"unknown emulator '{kind}'")
        p = Path(exe.strip().strip('"'))
        if p.name.lower() not in prof.exe_names and not (
                p.name.lower().startswith(kind) and p.suffix.lower() == ".exe"):
            raise LibraryError(f"that doesn't look like {prof.label} ({', '.join(prof.exe_names)})")
        if not p.is_file():
            raise LibraryError("no program at that path")
        with self._lock:
            cur = self.emulators.get(kind, {})
            cur["exe"] = str(p)
            if keys is not None:
                cur["keys"] = self._check_keys(keys)
            self.emulators[kind] = cur
            self.save()

    def set_keys(self, kind: str, keys: dict[str, str]) -> None:
        if kind not in EMULATORS:
            raise LibraryError(f"unknown emulator '{kind}'")
        with self._lock:
            self.emulators.setdefault(kind, {})["keys"] = self._check_keys(keys)
            self.save()

    @staticmethod
    def _check_keys(keys: dict[str, str]) -> dict[str, str]:
        from .profiles import BUTTONS
        from .winapi import FORBIDDEN_KEYS, SCANCODES
        out = {}
        for b, k in keys.items():
            k = str(k).lower().strip()
            if b not in BUTTONS:
                raise LibraryError(f"unknown button '{b}'")
            if k not in SCANCODES or k in FORBIDDEN_KEYS:
                raise LibraryError(f"key '{k}' can't be used for {b}")
            out[b] = k
        return out

    def keys_for(self, kind: str) -> dict[str, str]:
        keys = dict(EMULATORS[kind].keys)
        keys.update(self.emulators.get(kind, {}).get("keys", {}))
        return keys

    # -- games ---------------------------------------------------------------------
    def add_game(self, path: str, emulator: str, title: str | None = None) -> GameEntry:
        if emulator not in EMULATORS:
            raise LibraryError(f"unknown emulator '{emulator}'")
        p = Path(path.strip().strip('"'))
        if p.suffix.lower() not in GAME_EXTENSIONS:
            raise LibraryError(f"game files are {', '.join(GAME_EXTENSIONS)}")
        if not p.is_file():
            raise LibraryError("no game file at that path")
        title = (title or p.stem).strip()[:80]
        with self._lock:
            existing = next((g for g in self.games if g.path == str(p)), None)
            if existing:
                existing.title, existing.emulator = title, emulator
                entry = existing
            else:
                gid, n = _slug(title), 2
                base = gid
                while any(g.id == gid for g in self.games):
                    gid, n = f"{base}-{n}", n + 1
                entry = GameEntry(id=gid, title=title, path=str(p), emulator=emulator,
                                  profile=guess_profile(title, str(p)))
                self.games.append(entry)
            self.last_game = entry.id
            self.save()
        return entry

    def remove_game(self, gid: str) -> None:
        with self._lock:
            self.games = [g for g in self.games if g.id != gid]
            if self.last_game == gid:
                self.last_game = self.games[0].id if self.games else None
            self.save()

    def game(self, gid: str | None) -> GameEntry | None:
        gid = gid or self.last_game
        return next((g for g in self.games if g.id == gid), None)

    def find_by_words(self, text: str) -> GameEntry | None:
        """'play ff7' -> the FF7 entry, if Tally added it."""
        t = text.lower()
        from .profiles import GAMES
        for g in self.games:
            prof = GAMES.get(g.profile or "")
            words = (g.title.lower(),) + (prof.keywords if prof else ())
            if any(w and w in t for w in words):
                return g
        return None

    def mark_setup(self, gid: str, done: bool) -> None:
        with self._lock:
            self.setup_done[gid] = done
            self.save()

    # -- launch ---------------------------------------------------------------------
    def launch_command(self, entry: GameEntry) -> list[str]:
        emu = self.emulators.get(entry.emulator, {}).get("exe")
        if not emu:
            raise LibraryError(f"set up {EMULATORS[entry.emulator].label} first")
        if not Path(emu).is_file():
            raise LibraryError("the emulator isn't at the saved path any more")
        if not Path(entry.path).is_file():
            raise LibraryError("the game file isn't at the saved path any more")
        return [emu] + [a.replace("{game}", entry.path) for a in EMULATORS[entry.emulator].launch]

    def launch(self, entry: GameEntry) -> subprocess.Popen:
        cmd = self.launch_command(entry)
        with self._lock:
            self.last_game = entry.id
            self.save()
        # cwd = the emulator's folder: ePSXe looks for its bios/plugins next to itself
        return subprocess.Popen(cmd, cwd=str(Path(cmd[0]).parent), shell=False)

    def public(self) -> dict:
        """What the UI gets. Paths stay (they're Tally's own, shown back to Tally only)."""
        from .profiles import GAMES
        return {
            "emulators": [
                {"kind": k, "label": p.label, "exe": self.emulators.get(k, {}).get("exe"),
                 "keys": self.keys_for(k), "default_keys": p.keys, "consoles": list(p.consoles)}
                for k, p in EMULATORS.items()],
            "games": [
                {**asdict(g), "known": bool(g.profile),
                 "setup": list(GAMES[g.profile].setup) if g.profile in GAMES else [],
                 "setup_done": self.setup_done.get(g.id, False)}
                for g in self.games],
            "last_game": self.last_game,
        }
