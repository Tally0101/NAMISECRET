"""Conversation log (Sprint 1) — the foundation for persistent memory.

SQLite, local only. Sprint 3 adds structured memory records (category,
provenance, confidence, user-editable) on top of this; the `turns` table is the
raw source those records will reference.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    created_at REAL NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('voice', 'text')),
    provider TEXT,
    model TEXT,
    personality_version TEXT,
    expression TEXT
);
CREATE INDEX IF NOT EXISTS turns_session ON turns(session_id, created_at);
"""


@dataclass
class Turn:
    id: int
    session_id: str
    created_at: float
    role: str
    text: str
    channel: str
    provider: str | None
    model: str | None
    personality_version: str | None
    expression: dict | None
    # duo mode: which companion said an assistant line ("nami" or a companion id; None = the active one)
    speaker: str | None = None


class ConversationStore:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._db.executescript(SCHEMA)
        cols = {r[1] for r in self._db.execute("PRAGMA table_info(turns)").fetchall()}
        if "speaker" not in cols:  # added for duo mode; older logs just have no speaker
            self._db.execute("ALTER TABLE turns ADD COLUMN speaker TEXT")
        self._db.commit()

    def add(self, *, session_id: str, role: str, text: str, channel: str,
            provider: str | None = None, model: str | None = None,
            personality_version: str | None = None, expression: dict | None = None,
            created_at: float | None = None, speaker: str | None = None) -> int:
        with self._lock:
            cur = self._db.execute(
                "INSERT INTO turns (session_id, created_at, role, text, channel, provider, model,"
                " personality_version, expression, speaker) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (session_id, created_at or time.time(), role, text, channel, provider, model,
                 personality_version, json.dumps(expression) if expression else None, speaker),
            )
            self._db.commit()
            return int(cur.lastrowid)

    def recent(self, session_id: str | None = None, limit: int = 50) -> list[Turn]:
        q = "SELECT * FROM turns"
        args: tuple = ()
        if session_id:
            q += " WHERE session_id = ?"
            args = (session_id,)
        q += " ORDER BY created_at DESC, id DESC LIMIT ?"
        with self._lock:
            rows = self._db.execute(q, (*args, limit)).fetchall()
        return [self._row(r) for r in reversed(rows)]

    def delete(self, turn_id: int) -> bool:
        with self._lock:
            cur = self._db.execute("DELETE FROM turns WHERE id = ?", (turn_id,))
            self._db.commit()
            return cur.rowcount > 0

    def clear(self) -> int:
        with self._lock:
            cur = self._db.execute("DELETE FROM turns")
            self._db.commit()
            return cur.rowcount

    def export(self) -> list[dict]:
        with self._lock:
            rows = self._db.execute("SELECT * FROM turns ORDER BY created_at, id").fetchall()
        return [asdict(self._row(r)) for r in rows]

    @staticmethod
    def _row(r: tuple) -> Turn:
        return Turn(id=r[0], session_id=r[1], created_at=r[2], role=r[3], text=r[4],
                    channel=r[5], provider=r[6], model=r[7], personality_version=r[8],
                    expression=json.loads(r[9]) if r[9] else None,
                    speaker=r[10] if len(r) > 10 else None)

    def close(self) -> None:
        self._db.close()
