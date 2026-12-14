"""One way to open NAMI's SQLite database and upgrade its tables safely.

Every store (memories, turns, reminders, bond, journal, ...) lives in data/nami.sqlite3 and used to
open its own connection with its own CREATE TABLE IF NOT EXISTS plus ad-hoc ALTERs. That works until
an update changes a table: then an old install either breaks or loses data.

Now each store opens the file with :func:`connect` (WAL journal, busy timeout) and lists its schema as
numbered steps for :func:`migrate`. The applied step number per store is kept in the
``schema_versions`` table (one row per store, because the stores share one file and SQLite's
``PRAGMA user_version`` is per file). Rules for steps:

- Never edit or remove a step that has shipped. Add a new step at the end.
- A step must be safe to run on a database that already has its change (old installs made before
  versioning existed start at version 0 and replay every step). Use ``IF NOT EXISTS`` and
  :func:`add_column` for that.
- All steps for one store run in one transaction: if one fails, none of them stick.
"""
from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Callable, Sequence, Union

Step = Union[str, Callable[[sqlite3.Connection], None]]

BUSY_TIMEOUT_MS = 5000


def connect(path: Path | str, *, row_factory=None) -> sqlite3.Connection:
    """Open the database the same way everywhere: shared across threads (callers hold a lock),
    WAL journal (a sudden close can't leave a half-written page), and a busy timeout so two
    stores writing at once wait instead of failing."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(str(path), check_same_thread=False, timeout=BUSY_TIMEOUT_MS / 1000)
    db.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS}")
    try:
        db.execute("PRAGMA journal_mode = WAL")
    except sqlite3.OperationalError:  # e.g. a read-only or network location: keep the default journal
        pass
    if row_factory is not None:
        db.row_factory = row_factory
    return db


def _ensure_table(db: sqlite3.Connection) -> None:
    db.execute("CREATE TABLE IF NOT EXISTS schema_versions ("
               " component TEXT PRIMARY KEY, version INTEGER NOT NULL, updated_at REAL)")


def version(db: sqlite3.Connection, component: str) -> int:
    _ensure_table(db)
    row = db.execute("SELECT version FROM schema_versions WHERE component = ?", (component,)).fetchone()
    return int(row[0]) if row else 0


def migrate(db: sqlite3.Connection, component: str, steps: Sequence[Step]) -> int:
    """Bring ``component``'s tables up to ``len(steps)``. Returns the version now in place.

    Refuses to run when the database was written by a newer NAMI (more steps applied than this
    build knows): opening it would risk writing rows the newer tables don't expect."""
    current = version(db, component)
    target = len(steps)
    if current > target:
        raise RuntimeError(
            f"{component}: the saved data is from a newer NAMI (schema {current}, this build knows {target}). "
            "Update NAMI, or restore a backup made by this version.")
    if current == target:
        return current
    import time
    if db.in_transaction:
        db.commit()
    try:
        db.execute("BEGIN")
        for step in steps[current:]:
            if callable(step):
                step(db)
            else:
                for stmt in _statements(step):
                    db.execute(stmt)
        db.execute("INSERT INTO schema_versions (component, version, updated_at) VALUES (?,?,?) "
                   "ON CONFLICT(component) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at",
                   (component, target, time.time()))
        db.execute("COMMIT")
    except Exception:
        db.execute("ROLLBACK")
        raise
    return target


def _statements(script: str) -> list[str]:
    """Split a schema script into statements (sqlite3's executescript would commit our transaction)."""
    out, buf = [], ""
    for line in script.splitlines(keepends=True):
        buf += line
        if sqlite3.complete_statement(buf):
            if buf.strip():
                out.append(buf.strip())
            buf = ""
    if buf.strip():
        out.append(buf.strip())
    return out


def columns(db: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in db.execute(f"PRAGMA table_info({table})").fetchall()}


def add_column(table: str, column: str, decl: str) -> Callable[[sqlite3.Connection], None]:
    """A migration step that adds a column only if it isn't there yet (old installs may have it)."""
    def step(db: sqlite3.Connection) -> None:
        if column not in columns(db, table):
            db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")
    step.__name__ = f"add_column_{table}_{column}"
    return step


def versions(path: Path | str) -> dict[str, int]:
    """Every store's schema version in a database file (for Settings, bug reports and tests)."""
    path = Path(path)
    if not path.exists():
        return {}
    db = sqlite3.connect(str(path))
    try:
        has = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_versions'").fetchone()
        if not has:
            return {}
        return {c: int(v) for c, v in db.execute("SELECT component, version FROM schema_versions")}
    finally:
        db.close()
