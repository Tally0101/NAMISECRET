"""App updates: the relay between the desktop shell's updater and the app's "Update ready" banner.

The desktop shell (frontend/src-tauri/src/updater.rs) checks for a new version, downloads it
and verifies its signature, then tells the backend here. The app page (which has no Tauri
access by design) shows "Update ready: restart now or later" from GET /api/app-update and,
when the player picks "Restart now" and nothing is running, asks for the install; the shell
polls this and installs. Nothing installs during a call, a game session or a Minecraft run.

State is in memory only: a restart forgets it, and the shell reports again after its next check.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from typing import Callable

VERSION_RE = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$")


@dataclass
class AppUpdate:
    """One pending update. `busy` returns what's running right now (empty = safe to install)."""

    busy: Callable[[], list[str]] = lambda: []
    version: str | None = None
    notes: str = ""
    reported_at: float = 0.0
    install_requested: bool = False
    dismissed: bool = False
    _log: list[str] = field(default_factory=list)

    def report(self, version: str, notes: str | None = None) -> dict:
        """The shell found and downloaded `version` (signature already verified by the shell)."""
        version = (version or "").strip()
        if not VERSION_RE.match(version):
            raise ValueError("not a version number")
        if version != self.version:
            self.install_requested = False
            self.dismissed = False
        self.version = version
        self.notes = re.sub(r"\s+", " ", notes or "").strip()[:600]
        self.reported_at = time.time()
        return self.view()

    def request_install(self) -> dict:
        """The player pressed "Restart now". Refused while something is running."""
        if not self.version:
            raise LookupError("no update is ready")
        busy = self.busy()
        if busy:
            raise RuntimeError("Finish first: " + ", ".join(busy))
        self.install_requested = True
        return self.view()

    def later(self) -> dict:
        """Hide the banner for this session (the shell asks again after its next check)."""
        self.dismissed = True
        self.install_requested = False
        return self.view()

    def view(self) -> dict:
        busy = self.busy()
        return {
            "available": {"version": self.version, "notes": self.notes} if self.version else None,
            "dismissed": self.dismissed,
            # the shell installs only when this is true; re-checked here so a game started after
            # the click still blocks it
            "install": bool(self.install_requested and not busy),
            "busy": busy,
        }
