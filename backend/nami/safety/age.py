"""The 18+ gate. Asks month and year of birth (neutral: no hint of the right answer).

Stored in data/age.json, and only one of:
  {"age_ok": true}      18 or older
  {"refused": true}     under 18 (nothing else: not the date, not the age)
The birth month/year is used once and dropped. Developers running from source can switch the
gate off with NAMI_AGE_GATE=off in .env; shipped builds must not set it (docs/SAFETY_PROTOCOL.md).
"""

from __future__ import annotations

import json
import threading
from datetime import date
from pathlib import Path

MIN_AGE = 18


def is_adult(birth_year: int, birth_month: int, today: date) -> bool:
    """True only when they're 18 for sure. Born in this month 18 years ago: we don't know the
    day, so not yet (they can come back next month)."""
    months = (today.year - birth_year) * 12 + (today.month - birth_month)
    return months > MIN_AGE * 12


class AgeGate:
    def __init__(self, path: Path, enabled: bool = True):
        self.path = Path(path)
        self.enabled = enabled
        self._lock = threading.Lock()

    def _read(self) -> dict:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def status(self) -> dict:
        if not self.enabled:
            return {"required": False, "age_ok": True, "refused": False}
        d = self._read()
        refused = d.get("refused") is True
        return {"required": True, "age_ok": d.get("age_ok") is True and not refused, "refused": refused}

    def answer(self, birth_year: int, birth_month: int, today: date | None = None) -> dict:
        today = today or date.today()
        if self.status()["refused"]:
            return self.status()       # one answer: no retrying with a different year
        ok = is_adult(birth_year, birth_month, today)
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"age_ok": True} if ok else {"refused": True}) + "\n", encoding="utf-8")
            tmp.replace(self.path)
        return self.status()
