"""Clip button (feature 1): save the last ~30 seconds as a vertical MP4.

The app records its own 9:16 picture (Nami, plus the shared game window only while the
"watching" pill is on, plus burned-in captions) in short WebM pieces and keeps only the last
few in memory. When Tally clips, it uploads those pieces here; we join them with ffmpeg,
keep the last N seconds and write an MP4 into Videos/NAMI. Pieces are deleted after joining.
Without ffmpeg the pieces are kept as WebM files in the same folder.
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path

MAX_PART_BYTES = 40_000_000      # one ~10 s piece at the app's bitrate is far smaller
MAX_PARTS = 8
MAX_PENDING = 3                  # unfinished clips kept at once
CLIP_SECONDS = 30
MAX_CAPTION = 600
_ID = re.compile(r"^[a-f0-9]{12}$")


class ClipError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def default_clips_dir() -> Path:
    env = os.environ.get("NAMI_CLIPS_DIR")
    if env:
        return Path(env)
    return Path.home() / "Videos" / "NAMI"


def find_ffmpeg() -> str | None:
    """System ffmpeg first, then the one bundled with imageio-ffmpeg (if installed)."""
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg  # type: ignore[import-not-found]
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:  # noqa: BLE001 - optional dependency
        logging.getLogger("nami").warning("clips: optional dependency missing", exc_info=True)
        return None


def clean_caption(text: str | None) -> str | None:
    """Plain text only (it goes into a .txt beside the clip): no control characters, bounded."""
    if not text:
        return None
    t = "".join(ch for ch in text if ch in "\n" or ch.isprintable())[:MAX_CAPTION].strip()
    return t or None


@dataclass
class Pending:
    created: float
    parts: dict[int, Path] = field(default_factory=dict)


class ClipStore:
    def __init__(self, out_dir: Path | None = None, ffmpeg: str | None | bool = True,
                 clock=time.time, runner=subprocess.run):
        self.out_dir = out_dir or default_clips_dir()
        self._ffmpeg = find_ffmpeg() if ffmpeg is True else (ffmpeg or None)
        self.clock = clock
        self.run = runner
        self._lock = threading.Lock()
        self._tmp = Path(tempfile.mkdtemp(prefix="nami-clip-"))
        self._pending: dict[str, Pending] = {}

    @property
    def ffmpeg(self) -> str | None:
        return self._ffmpeg

    def status(self) -> dict:
        return {"folder": str(self.out_dir), "mp4": bool(self._ffmpeg)}

    def begin(self) -> str:
        with self._lock:
            while len(self._pending) >= MAX_PENDING:   # drop the oldest unfinished upload
                self._discard(min(self._pending, key=lambda c: self._pending[c].created))
            cid = uuid.uuid4().hex[:12]
            self._pending[cid] = Pending(self.clock())
            return cid

    def add_part(self, cid: str, index: int, data: bytes) -> None:
        if not _ID.match(cid or ""):
            raise ClipError("bad clip id")
        if not 0 <= index < MAX_PARTS:
            raise ClipError("too many pieces")
        if len(data) > MAX_PART_BYTES:
            raise ClipError("piece too large", 413)
        if len(data) < 64 or data[:4] != b"\x1a\x45\xdf\xa3":    # EBML magic: WebM/Matroska only
            raise ClipError("pieces must be WebM video")
        with self._lock:
            p = self._pending.get(cid)
            if p is None:
                raise ClipError("unknown clip", 404)
            path = self._tmp / f"{cid}-{index}.webm"
            path.write_bytes(data)
            p.parts[index] = path

    def _discard(self, cid: str) -> None:
        p = self._pending.pop(cid, None)
        for f in (p.parts.values() if p else []):
            f.unlink(missing_ok=True)

    def finish(self, cid: str, seconds: float = CLIP_SECONDS, total_seconds: float | None = None,
               auto: bool = False, caption: str | None = None) -> dict:
        """Join the pieces into one MP4 (last `seconds`). Returns {file, mp4, seconds}.

        `auto` marks a clip Nami saved herself (file name ends in _auto); `caption` is written
        beside it as a .txt, ready to paste when posting."""
        with self._lock:
            p = self._pending.pop(cid, None)
        if p is None or not p.parts:
            raise ClipError("nothing to save", 404)
        parts = [p.parts[i] for i in sorted(p.parts)]
        self.out_dir.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y-%m-%d_%H-%M-%S", time.localtime(self.clock())) + ("_auto" if auto else "")
        text = clean_caption(caption)
        try:
            if not self._ffmpeg:
                saved = []
                for i, f in enumerate(parts):
                    dest = self.out_dir / f"NAMI_{stamp}_part{i + 1}.webm"
                    shutil.move(str(f), dest)
                    saved.append(dest.name)
                self._write_caption(self.out_dir / saved[-1], text)
                return {"file": saved[-1], "files": saved, "mp4": False, "folder": str(self.out_dir),
                        "auto": auto, "caption": text}
            dest = self.out_dir / f"NAMI_{stamp}.mp4"
            self._join(parts, dest, seconds, total_seconds)
            self._write_caption(dest, text)
            return {"file": dest.name, "files": [dest.name], "mp4": True, "folder": str(self.out_dir),
                    "auto": auto, "caption": text}
        finally:
            for f in parts:
                f.unlink(missing_ok=True)

    def _join(self, parts: list[Path], dest: Path, seconds: float, total: float | None) -> None:
        listing = self._tmp / f"{dest.stem}.txt"
        listing.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
        cmd = [self._ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
               "-f", "concat", "-safe", "0", "-i", str(listing)]
        if total and total > seconds:
            cmd += ["-ss", f"{total - seconds:.2f}"]          # keep only the last N seconds
        tail = ["-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(dest)]
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
        err = ""
        try:
            # H.264 plays everywhere (TikTok, Reels); plain MPEG-4 if this ffmpeg has no x264
            for video in (["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"], ["-c:v", "mpeg4", "-q:v", "4"]):
                try:
                    r = self.run(cmd + video + tail, capture_output=True, timeout=180, creationflags=flags)
                except (OSError, subprocess.TimeoutExpired) as e:
                    raise ClipError(f"ffmpeg failed: {e}", 500) from e
                if getattr(r, "returncode", 1) == 0:
                    return
                err = (getattr(r, "stderr", b"") or b"").decode("utf-8", "replace")[-300:]
        finally:
            listing.unlink(missing_ok=True)
        raise ClipError(f"ffmpeg failed: {err.strip() or 'unknown error'}", 500)

    @staticmethod
    def _write_caption(clip: Path, text: str | None) -> None:
        if text:
            clip.with_suffix(".txt").write_text(text + "\n", encoding="utf-8")

    @staticmethod
    def _read_caption(clip: Path) -> str | None:
        side = clip.with_suffix(".txt")
        try:
            return side.read_text(encoding="utf-8")[:MAX_CAPTION].strip() or None if side.is_file() else None
        except OSError:
            return None

    def list(self, limit: int = 30) -> list[dict]:
        if not self.out_dir.is_dir():
            return []
        files = [f for f in self.out_dir.iterdir() if f.suffix in (".mp4", ".webm") and f.name.startswith("NAMI_")]
        files.sort(key=lambda f: f.stat().st_mtime, reverse=True)
        return [{"file": f.name, "bytes": f.stat().st_size, "at": f.stat().st_mtime,
                 "auto": "_auto" in f.stem, "caption": self._read_caption(f)} for f in files[:limit]]

    def delete(self, name: str) -> list[str]:
        """Remove one saved clip and its caption (only our own NAMI_ files in the clips folder)."""
        p = self.path(name)
        if p is None:
            raise ClipError("no such clip", 404)
        gone = [p.name]
        p.unlink()
        side = p.with_suffix(".txt")
        if side.is_file():
            side.unlink()
            gone.append(side.name)
        return gone

    def path(self, name: str) -> Path | None:
        if not re.match(r"^NAMI_[\w.-]+\.(mp4|webm)$", name or ""):
            return None
        p = (self.out_dir / name).resolve()
        if p.parent != self.out_dir.resolve() or not p.is_file():
            return None
        return p

    def open_folder(self) -> bool:
        self.out_dir.mkdir(parents=True, exist_ok=True)
        if sys.platform == "win32":
            os.startfile(str(self.out_dir))  # type: ignore[attr-defined]  # noqa: S606 - our own folder
            return True
        return False
