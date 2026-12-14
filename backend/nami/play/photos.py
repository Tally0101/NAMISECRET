"""Photo mode (idea 3): save the pictures the app makes into Pictures/NAMI.

The app renders and decorates the picture itself (filters, frames, the "made with NAMI" tag)
and uploads one PNG; this only checks it really is a PNG of sane size and writes it with a
NAMI_ name. On Windows it can also set a saved picture as the desktop wallpaper.
Nothing leaves the PC.
"""

from __future__ import annotations

import os
import re
import struct
import sys
import threading
import time
from pathlib import Path

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MAX_BYTES = 30_000_000          # a 1080x2340 PNG is a few MB
MAX_SIDE = 4096
FORMATS = ("photo", "phone", "desktop", "square")
_NAME = re.compile(r"^NAMI_[\w.-]+\.png$")


class PhotoError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def default_photos_dir() -> Path:
    env = os.environ.get("NAMI_PHOTOS_DIR")
    if env:
        return Path(env)
    return Path.home() / "Pictures" / "NAMI"


def png_size(data: bytes) -> tuple[int, int]:
    """Width and height from the PNG header (IHDR is always the first chunk)."""
    if len(data) < 33 or data[:8] != PNG_MAGIC or data[12:16] != b"IHDR":
        raise PhotoError("pictures must be PNG")
    w, h = struct.unpack(">II", data[16:24])
    return w, h


def _set_windows_wallpaper(path: Path) -> bool:
    import ctypes  # Windows only

    SPI_SETDESKWALLPAPER = 20
    SPIF_UPDATEINIFILE, SPIF_SENDCHANGE = 0x01, 0x02
    ok = ctypes.windll.user32.SystemParametersInfoW(  # type: ignore[attr-defined]
        SPI_SETDESKWALLPAPER, 0, str(path), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)
    return bool(ok)


class PhotoStore:
    def __init__(self, out_dir: Path | None = None, clock=time.time, wallpaper=None, platform: str | None = None):
        self.out_dir = out_dir or default_photos_dir()
        self.clock = clock
        self._platform = platform or sys.platform
        self._wallpaper = wallpaper or _set_windows_wallpaper
        self._lock = threading.Lock()

    @property
    def can_set_wallpaper(self) -> bool:
        return self._platform == "win32"

    def status(self) -> dict:
        return {"folder": str(self.out_dir), "wallpaper": self.can_set_wallpaper}

    def save(self, data: bytes, fmt: str = "photo") -> dict:
        if len(data) > MAX_BYTES:
            raise PhotoError("picture too large", 413)
        w, h = png_size(data)
        if not (1 <= w <= MAX_SIDE and 1 <= h <= MAX_SIDE):
            raise PhotoError("picture size out of range")
        fmt = fmt if fmt in FORMATS else "photo"
        with self._lock:
            self.out_dir.mkdir(parents=True, exist_ok=True)
            stamp = time.strftime("%Y-%m-%d_%H-%M-%S", time.localtime(self.clock()))
            dest = self.out_dir / f"NAMI_{fmt}_{stamp}.png"
            n = 2
            while dest.exists():
                dest = self.out_dir / f"NAMI_{fmt}_{stamp}_{n}.png"
                n += 1
            dest.write_bytes(data)
        return {"file": dest.name, "folder": str(self.out_dir), "width": w, "height": h, "format": fmt}

    def list(self, limit: int = 30) -> list[dict]:
        if not self.out_dir.is_dir():
            return []
        files = [f for f in self.out_dir.iterdir() if _NAME.match(f.name)]
        files.sort(key=lambda f: f.stat().st_mtime, reverse=True)
        return [{"file": f.name, "bytes": f.stat().st_size, "at": f.stat().st_mtime} for f in files[:limit]]

    def path(self, name: str) -> Path | None:
        if not _NAME.match(name or ""):
            return None
        p = (self.out_dir / name).resolve()
        if p.parent != self.out_dir.resolve() or not p.is_file():
            return None
        return p

    def delete(self, name: str) -> str:
        p = self.path(name)
        if p is None:
            raise PhotoError("no such picture", 404)
        p.unlink()
        return p.name

    def set_wallpaper(self, name: str) -> bool:
        if not self.can_set_wallpaper:
            raise PhotoError("setting the wallpaper only works on Windows", 501)
        p = self.path(name)
        if p is None:
            raise PhotoError("no such picture", 404)
        return bool(self._wallpaper(p))

    def open_folder(self) -> bool:
        self.out_dir.mkdir(parents=True, exist_ok=True)
        if self._platform == "win32":
            os.startfile(str(self.out_dir))  # type: ignore[attr-defined]
            return True
        return False
