"""Local backups of the player's data: before every update, once a day, and on demand.

A backup is one zip in data/backups/ holding:
- ``data/...``  every database (copied with SQLite's online backup, so it is consistent even while
  the app is writing) and the small settings/state files from data/;
- ``core/...``  the personal nami_core files (profile, shared memories, conversation history);
- ``manifest.json``  when, why, app version and each store's schema version.

Big or replaceable things are left out (downloaded voices and speech models, clips, photos, logs,
avatar files) and so are tokens and keys. Backups never leave this computer.

Restoring happens at the next start, before any store opens the database: the request is written to
``backups/restore-pending.json``, and :func:`apply_pending_restore` runs early in ``create_app``.
The data as it is right before the restore is backed up first, so a restore can itself be undone.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import tempfile
import threading
import time
import zipfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path, PurePosixPath

from pydantic import BaseModel, Field

from . import __version__, datastore

PERSONAL_CORE = ("user_profile.json", "shared_memories.json", "conversation_history.json")
# Folders under data/ that are big, downloaded again on demand, or media the player keeps elsewhere.
SKIP_DIRS = {"backups", "voices", "whisper", "logs", "clips", "photos", "recaps", "wake", "cache",
             "models", "incoming", "tmp", "__pycache__"}
SKIP_SUFFIXES = {".vrm", ".glb", ".fbx", ".vrma", ".mp4", ".webm", ".mkv", ".mov", ".png", ".jpg",
                 ".jpeg", ".gif", ".webp", ".wav", ".mp3", ".ogg", ".flac", ".m4a", ".onnx", ".bin",
                 ".gguf", ".pt", ".zip", ".namipack", ".log", ".pem", ".key", ".crt", ".tmp",
                 "-wal", "-shm", "-journal"}
SKIP_NAME = re.compile(r"(token|secret|\.env$)", re.I)
MAX_FILE_BYTES = 25 * 1024 * 1024
DB_SUFFIXES = (".sqlite3", ".sqlite", ".db")
NAME_RE = re.compile(r"^nami-backup-\d{8}-\d{6}(-\d+)?-[a-z0-9-]{1,24}\.zip$")
REASONS = {"daily", "manual", "before-update", "before-restore"}
PENDING = "restore-pending.json"
DAY = 24 * 3600


@dataclass
class BackupInfo:
    name: str
    created_at: float
    reason: str
    size: int
    files: int
    app_version: str

    def to_dict(self) -> dict:
        return dict(self.__dict__)


def _skip(rel: PurePosixPath, size: int) -> bool:
    if any(part in SKIP_DIRS for part in rel.parts[:-1]):
        return True
    name = rel.name
    if name == PENDING or SKIP_NAME.search(name):
        return True
    if any(name.lower().endswith(s) for s in SKIP_SUFFIXES):
        return True
    return size > MAX_FILE_BYTES


class BackupManager:
    def __init__(self, data_dir: Path, core_dir: Path, *, keep: int = 7, clock=time.time):
        self.data_dir = Path(data_dir)
        self.core_dir = Path(core_dir)
        self.dir = self.data_dir / "backups"
        self.keep = max(2, keep)
        self.clock = clock
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()

    # -- what goes in --------------------------------------------------------
    def _data_files(self) -> list[tuple[Path, str]]:
        out = []
        if not self.data_dir.exists():
            return out
        for root, dirs, files in os.walk(self.data_dir):
            rel_root = Path(root).relative_to(self.data_dir)
            dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not (rel_root == Path(".") and d.startswith(".")))
            for f in sorted(files):
                p = Path(root) / f
                rel = PurePosixPath(*(rel_root / f).parts)
                try:
                    size = p.stat().st_size
                except OSError:
                    continue
                if not p.is_file() or _skip(rel, size):
                    continue
                out.append((p, "data/" + str(rel)))
        return out

    def _core_files(self) -> list[tuple[Path, str]]:
        return [(self.core_dir / n, "core/" + n) for n in PERSONAL_CORE if (self.core_dir / n).is_file()]

    # -- make ------------------------------------------------------------------
    def make(self, reason: str = "manual") -> BackupInfo:
        if reason not in REASONS:
            raise ValueError(f"reason must be one of {sorted(REASONS)}")
        with self._lock:
            self.dir.mkdir(parents=True, exist_ok=True)
            now = self.clock()
            stamp = datetime.fromtimestamp(now).strftime("%Y%m%d-%H%M%S")
            name = f"nami-backup-{stamp}-{reason}.zip"
            n = 1
            while (self.dir / name).exists():
                n += 1
                name = f"nami-backup-{stamp}-{n}-{reason}.zip"
            tmp = self.dir / (name + ".tmp")
            members: list[str] = []
            with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED) as z:
                for path, arc in self._data_files() + self._core_files():
                    if path.suffix in DB_SUFFIXES:
                        # A consistent snapshot through SQLite, in memory: no temp file that
                        # Windows could keep locked.
                        z.writestr(arc, _snapshot_db(path))
                    else:
                        z.write(path, arc)
                    members.append(arc)
                schema = {}
                db = self.data_dir / "nami.sqlite3"
                if db.exists():
                    schema = datastore.versions(db)
                z.writestr("manifest.json", json.dumps({
                    "format": 1, "created_at": now, "reason": reason, "app_version": __version__,
                    "schema": schema, "files": members}, indent=2))
            os.replace(tmp, self.dir / name)
            self._prune()
            return self._info(self.dir / name)

    def make_if_due(self, reason: str = "daily", every: float = DAY) -> BackupInfo | None:
        last = self.last_created()
        if last is not None and self.clock() - last < every:
            return None
        return self.make(reason)

    def _prune(self) -> None:
        items = sorted(self._zips(), key=lambda p: p.stat().st_mtime, reverse=True)
        for old in items[self.keep:]:
            try:
                old.unlink()
            except OSError:
                pass

    # -- list ------------------------------------------------------------------
    def _zips(self) -> list[Path]:
        if not self.dir.exists():
            return []
        return [p for p in self.dir.iterdir() if p.is_file() and NAME_RE.match(p.name)]

    def _info(self, p: Path) -> BackupInfo:
        try:
            with zipfile.ZipFile(p) as z:
                m = json.loads(z.read("manifest.json"))
            return BackupInfo(p.name, float(m.get("created_at", p.stat().st_mtime)), str(m.get("reason", "?")),
                              p.stat().st_size, len(m.get("files", [])), str(m.get("app_version", "?")))
        except (OSError, KeyError, ValueError, zipfile.BadZipFile):
            return BackupInfo(p.name, p.stat().st_mtime, "unreadable", p.stat().st_size, 0, "?")

    def list(self) -> list[BackupInfo]:
        return sorted((self._info(p) for p in self._zips()), key=lambda b: b.created_at, reverse=True)

    def last_created(self) -> float | None:
        items = self.list()
        return items[0].created_at if items else None

    def path(self, name: str) -> Path:
        if not NAME_RE.match(name or ""):
            raise ValueError("not a backup name")
        p = self.dir / name
        if not p.is_file():
            raise FileNotFoundError(name)
        return p

    def clear(self) -> int:
        """Delete every backup (used by "forget everything", so old copies can't bring memories back)."""
        with self._lock:
            n = 0
            for p in self._zips():
                p.unlink(missing_ok=True)
                n += 1
            (self.dir / PENDING).unlink(missing_ok=True)
            return n

    # -- restore ---------------------------------------------------------------
    def request_restore(self, name: str) -> dict:
        p = self.path(name)
        _check_zip(p)
        self.dir.mkdir(parents=True, exist_ok=True)
        (self.dir / PENDING).write_text(json.dumps({"name": name, "requested_at": self.clock()}), encoding="utf-8")
        return {"name": name, "restart_required": True}

    def cancel_restore(self) -> bool:
        p = self.dir / PENDING
        if p.exists():
            p.unlink()
            return True
        return False

    def pending_restore(self) -> str | None:
        p = self.dir / PENDING
        try:
            return json.loads(p.read_text(encoding="utf-8")).get("name")
        except (OSError, ValueError):
            return None

    def apply_pending_restore(self) -> str | None:
        """Run before any store opens the database. Returns the restored backup's name, or None."""
        name = self.pending_restore()
        if not name:
            return None
        (self.dir / PENDING).unlink(missing_ok=True)   # never loop on a bad restore
        try:
            members = _check_zip(self.path(name))
        except (ValueError, FileNotFoundError, zipfile.BadZipFile):
            return None
        # Work from a copy: the safety backup below may prune the oldest zip, which could be this one.
        held = tempfile.TemporaryDirectory()
        src = Path(held.name) / name
        shutil.copy2(self.path(name), src)
        try:
            self.make("before-restore")
            self._restore_from(src, members)
        finally:
            held.cleanup()
        return name

    def _restore_from(self, src: Path, members: list[str]) -> None:
        # Remove what the backup set covers today, so files made after the backup don't linger.
        wanted = set(members)
        for path, arc in self._data_files():
            if path.suffix in DB_SUFFIXES and arc in wanted:
                continue   # overwritten in place below, through SQLite
            try:
                path.unlink(missing_ok=True)
            except OSError:   # a database still open elsewhere (Windows): leave it
                continue
            if path.suffix in DB_SUFFIXES:
                for extra in ("-wal", "-shm", "-journal"):
                    Path(str(path) + extra).unlink(missing_ok=True)
        with zipfile.ZipFile(src) as z:
            for arc in members:
                top, rel = arc.split("/", 1)
                dest = (self.data_dir if top == "data" else self.core_dir) / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                if dest.suffix in DB_SUFFIXES:
                    _load_db(z.read(arc), dest)
                    continue
                with z.open(arc) as fin, open(dest, "wb") as fout:
                    shutil.copyfileobj(fin, fout)

    # -- daily timer -------------------------------------------------------------
    def start(self, first_delay: float = 90.0, check_every: float = 3600.0) -> None:
        if self._thread is not None:
            return

        def loop() -> None:
            if self._stop.wait(first_delay):
                return
            while True:
                try:
                    self.make_if_due("daily")
                except Exception as e:   # a failed backup must never take the app down
                    import logging
                    logging.getLogger("nami.backup").warning("daily backup failed: %s", e)
                if self._stop.wait(check_every):
                    return

        self._thread = threading.Thread(target=loop, name="nami-backup", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()


def _snapshot_db(src: Path) -> bytes:
    """The database's bytes as of now, taken with SQLite's online backup (safe while in use)."""
    s = sqlite3.connect(f"file:{src.as_posix()}?mode=ro", uri=True)
    m = sqlite3.connect(":memory:")
    try:
        s.backup(m)
        data = bytearray(m.serialize())
        # A WAL database's header says "WAL" (bytes 18-19 = 2); such bytes can't be opened as a
        # single file later, so mark the snapshot as a plain rollback-journal database.
        if len(data) > 19:
            data[18] = data[19] = 1
        return bytes(data)
    finally:
        m.close()
        s.close()


def _load_db(data: bytes, dest: Path) -> None:
    """Replace a database's contents through SQLite itself. Works even if another connection
    still has the file open (Windows refuses to delete an open file)."""
    m = sqlite3.connect(":memory:")
    d = sqlite3.connect(str(dest))
    try:
        m.deserialize(data)
        m.backup(d)
    finally:
        d.close()
        m.close()


def _check_zip(p: Path) -> list[str]:
    """Only plain files under data/ or core/ (personal core names only); no absolute paths or '..'."""
    with zipfile.ZipFile(p) as z:
        if "manifest.json" not in z.namelist():
            raise ValueError("not a NAMI backup (no manifest)")
        out = []
        for info in z.infolist():
            n = info.filename
            if n == "manifest.json" or info.is_dir():
                continue
            pp = PurePosixPath(n)
            if pp.is_absolute() or ".." in pp.parts or "\\" in n or ":" in n:
                raise ValueError(f"unsafe path in backup: {n}")
            if pp.parts[0] == "core" and len(pp.parts) == 2 and pp.name in PERSONAL_CORE:
                out.append(n)
            elif pp.parts[0] == "data" and len(pp.parts) >= 2 and not _skip(PurePosixPath(*pp.parts[1:]), 0):
                out.append(n)
            else:
                raise ValueError(f"unexpected file in backup: {n}")
        return out


# -- HTTP routes (kept here so app.py only gains two lines) -----------------------
class MakeIn(BaseModel):
    reason: str = Field(default="manual", pattern="^(manual|before-update)$")


class RestoreIn(BaseModel):
    name: str = Field(max_length=80)


def register_backups(app, manager: BackupManager, restored: str | None = None) -> None:
    from fastapi import HTTPException
    from fastapi.responses import FileResponse

    def _get(name: str) -> Path:
        try:
            return manager.path(name)
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        except FileNotFoundError as e:
            raise HTTPException(404, "no such backup") from e

    @app.get("/api/backups")
    async def list_backups():
        db = manager.data_dir / "nami.sqlite3"
        return {"backups": [b.to_dict() for b in manager.list()], "keep": manager.keep,
                "pending_restore": manager.pending_restore(), "restored_at_start": restored,
                "schema": datastore.versions(db)}

    @app.post("/api/backups")
    async def make_backup(body: MakeIn | None = None):
        import asyncio
        info = await asyncio.to_thread(manager.make, (body or MakeIn()).reason)
        return info.to_dict()

    @app.get("/api/backups/file/{name}")
    async def download_backup(name: str):
        """Export my data: the backup zip itself (databases + settings + personal core files)."""
        return FileResponse(_get(name), media_type="application/zip", filename=name)

    @app.post("/api/backups/restore")
    async def restore_backup(body: RestoreIn):
        _get(body.name)
        try:
            return manager.request_restore(body.name)
        except (ValueError, zipfile.BadZipFile) as e:
            raise HTTPException(400, f"can't restore this backup: {e}") from e

    @app.delete("/api/backups/restore")
    async def cancel_restore():
        return {"cancelled": manager.cancel_restore()}
