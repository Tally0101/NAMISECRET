"""The player's choice about crash reports and anonymous usage counts. Both off by default.

Stored in data/telemetry.json: {"crash_reports": bool, "usage_counts": bool, "asked": bool}.
"""

from __future__ import annotations

import json
import threading
from pathlib import Path


class Consent:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        self._data = self._read()

    def _read(self) -> dict:
        try:
            d = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            d = {}
        d = d if isinstance(d, dict) else {}
        return {"crash_reports": d.get("crash_reports") is True, "usage_counts": d.get("usage_counts") is True,
                "asked": d.get("asked") is True}

    @property
    def crash_reports(self) -> bool:
        return self._data["crash_reports"]

    @property
    def usage_counts(self) -> bool:
        return self._data["usage_counts"]

    def snapshot(self) -> dict:
        return dict(self._data)

    def set(self, crash_reports: bool | None = None, usage_counts: bool | None = None) -> dict:
        with self._lock:
            if crash_reports is not None:
                self._data["crash_reports"] = bool(crash_reports)
            if usage_counts is not None:
                self._data["usage_counts"] = bool(usage_counts)
            self._data["asked"] = True
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self._data, indent=2) + "\n", encoding="utf-8")
            tmp.replace(self.path)
        return self.snapshot()
