"""Schema versions/migrations (nami/datastore.py) and local backups + restore (nami/backup.py)."""
from __future__ import annotations

import json
import sqlite3
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nami import datastore
from nami.app import create_app
from nami.backup import BackupManager
from nami.intelligence.providers import MockProvider
from nami.memory.facts import MemoryStore
from nami.memory.store import ConversationStore


# -- migrations -------------------------------------------------------------------
def test_migrate_runs_steps_once_and_records_version(tmp_path: Path):
    db = datastore.connect(tmp_path / "x.sqlite3")
    steps = ["CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY);",
             datastore.add_column("t", "name", "TEXT")]
    assert datastore.migrate(db, "t", steps) == 2
    assert datastore.migrate(db, "t", steps) == 2          # second run: nothing to do
    assert "name" in datastore.columns(db, "t")
    steps.append("CREATE INDEX IF NOT EXISTS t_name ON t(name);")
    assert datastore.migrate(db, "t", steps) == 3
    assert datastore.versions(tmp_path / "x.sqlite3") == {"t": 3}


def test_wal_and_busy_timeout(tmp_path: Path):
    db = datastore.connect(tmp_path / "x.sqlite3")
    assert db.execute("PRAGMA journal_mode").fetchone()[0].lower() == "wal"
    assert db.execute("PRAGMA busy_timeout").fetchone()[0] == datastore.BUSY_TIMEOUT_MS


def test_failed_step_rolls_back_everything(tmp_path: Path):
    db = datastore.connect(tmp_path / "x.sqlite3")
    with pytest.raises(sqlite3.OperationalError):
        datastore.migrate(db, "t", ["CREATE TABLE t (id INTEGER);", "THIS IS NOT SQL;"])
    assert datastore.version(db, "t") == 0
    assert db.execute("SELECT name FROM sqlite_master WHERE name='t'").fetchone() is None


def test_refuses_data_from_a_newer_version(tmp_path: Path):
    db = datastore.connect(tmp_path / "x.sqlite3")
    datastore.migrate(db, "t", ["CREATE TABLE t (id INTEGER);", "CREATE TABLE u (id INTEGER);"])
    with pytest.raises(RuntimeError, match="newer NAMI"):
        datastore.migrate(db, "t", ["CREATE TABLE t (id INTEGER);"])


def test_old_unversioned_database_upgrades_without_losing_rows(tmp_path: Path):
    """An install from before versioning: tables exist, no schema_versions, no new columns."""
    path = tmp_path / "nami.sqlite3"
    raw = sqlite3.connect(path)
    raw.executescript("""
        CREATE TABLE turns (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL,
          created_at REAL NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, channel TEXT NOT NULL,
          provider TEXT, model TEXT, personality_version TEXT, expression TEXT);
        INSERT INTO turns (session_id, created_at, role, text, channel) VALUES ('s', 1, 'user', 'hello', 'text');
        CREATE TABLE memories (id TEXT PRIMARY KEY, text TEXT NOT NULL, category TEXT NOT NULL,
          kind TEXT NOT NULL, origin TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
          evidence TEXT NOT NULL DEFAULT '[]', created_at REAL NOT NULL, updated_at REAL NOT NULL,
          last_used_at REAL, use_count INTEGER NOT NULL DEFAULT 0);
        INSERT INTO memories (id, text, category, kind, origin, status, created_at, updated_at)
          VALUES ('m1', 'likes silent hill', 'preferences', 'fact', 'user', 'approved', 1, 1);
    """)
    raw.commit()
    raw.close()
    store = ConversationStore(path)
    mem = MemoryStore(path)
    assert {"speaker"} <= datastore.columns(store._db, "turns")
    assert {"pinned"} <= datastore.columns(mem._db, "memories")
    assert mem._db.execute("SELECT text FROM memories").fetchone()[0] == "likes silent hill"
    assert store._db.execute("SELECT count(*) FROM turns").fetchone()[0] == 1
    v = datastore.versions(path)
    assert v["turns"] == 2 and v["memories"] == 2


# -- backups ------------------------------------------------------------------------
def _seed(data: Path, core: Path) -> None:
    data.mkdir(parents=True, exist_ok=True)
    db = datastore.connect(data / "nami.sqlite3")
    db.execute("CREATE TABLE IF NOT EXISTS notes (t TEXT)")
    db.execute("INSERT INTO notes VALUES ('first')")
    db.commit()
    db.close()
    (data / "decor.json").write_text('{"posters": 1}')
    (data / "twitch_token.json").write_text('{"token": "SECRET"}')
    (data / "voices").mkdir()
    (data / "voices" / "big.onnx").write_bytes(b"x" * 10)
    (data / "companions").mkdir()
    (data / "companions" / "companions.json").write_text("[]")
    (data / "companions" / "avatar.vrm").write_bytes(b"vrm")
    core.mkdir(parents=True, exist_ok=True)
    (core / "user_profile.json").write_text('{"name": "player"}')
    (core / "identity.md").write_text("shipped file, not personal")


def test_backup_contents_skip_secrets_and_big_files(tmp_path: Path):
    data, core = tmp_path / "data", tmp_path / "core"
    _seed(data, core)
    b = BackupManager(data, core)
    info = b.make("manual")
    with zipfile.ZipFile(data / "backups" / info.name) as z:
        names = set(z.namelist())
        manifest = json.loads(z.read("manifest.json"))
    assert {"data/nami.sqlite3", "data/decor.json", "data/companions/companions.json",
            "core/user_profile.json", "manifest.json"} <= names
    assert not any("token" in n or n.endswith((".onnx", ".vrm")) or "identity" in n for n in names)
    assert manifest["reason"] == "manual" and manifest["files"]


def test_keeps_only_the_newest(tmp_path: Path):
    data, core = tmp_path / "data", tmp_path / "core"
    _seed(data, core)
    t = [1_800_000_000.0]
    b = BackupManager(data, core, keep=3, clock=lambda: t[0])
    for _ in range(5):
        b.make("daily")
        t[0] += 60
    assert len(b.list()) == 3


def test_make_if_due_once_a_day(tmp_path: Path):
    data, core = tmp_path / "data", tmp_path / "core"
    _seed(data, core)
    t = [1_800_000_000.0]
    b = BackupManager(data, core, clock=lambda: t[0])
    assert b.make_if_due() is not None
    t[0] += 3600
    assert b.make_if_due() is None
    t[0] += 24 * 3600
    assert b.make_if_due() is not None


def test_restore_puts_data_back_and_backs_up_first(tmp_path: Path):
    data, core = tmp_path / "data", tmp_path / "core"
    _seed(data, core)
    t = [1_800_000_000.0]
    b = BackupManager(data, core, clock=lambda: t[0])
    first = b.make("manual")
    # Things change after the backup...
    db = datastore.connect(data / "nami.sqlite3")
    db.execute("INSERT INTO notes VALUES ('second')")
    db.commit()
    db.close()
    (data / "rewards.json").write_text("{}")
    (core / "user_profile.json").write_text('{"name": "changed"}')
    t[0] += 60
    b.request_restore(first.name)
    assert b.pending_restore() == first.name
    assert b.apply_pending_restore() == first.name
    assert b.pending_restore() is None
    rows = sqlite3.connect(data / "nami.sqlite3").execute("SELECT t FROM notes").fetchall()
    assert rows == [("first",)]
    assert not (data / "rewards.json").exists()
    assert json.loads((core / "user_profile.json").read_text())["name"] == "player"
    assert (data / "twitch_token.json").exists()           # never in backups, never removed
    assert any(x.reason == "before-restore" for x in b.list())


def test_restore_refuses_unsafe_zips(tmp_path: Path):
    data, core = tmp_path / "data", tmp_path / "core"
    _seed(data, core)
    b = BackupManager(data, core)
    (data / "backups").mkdir(exist_ok=True)
    bad = data / "backups" / "nami-backup-20270101-000000-manual.zip"
    with zipfile.ZipFile(bad, "w") as z:
        z.writestr("manifest.json", "{}")
        z.writestr("data/../../evil.txt", "x")
    with pytest.raises(ValueError):
        b.request_restore(bad.name)
    with pytest.raises(ValueError):
        b.path("../nami.sqlite3")


# -- HTTP -----------------------------------------------------------------------------
def test_backup_routes_and_restart_restore(settings):
    app = create_app(settings, provider=MockProvider())
    with TestClient(app) as c:
        made = c.post("/api/backups", json={"reason": "manual"}).json()
        assert made["reason"] == "manual"
        listed = c.get("/api/backups").json()
        assert listed["backups"][0]["name"] == made["name"] and listed["schema"]["memories"] >= 2
        dl = c.get(f"/api/backups/file/{made['name']}")
        assert dl.status_code == 200 and dl.headers["content-type"] == "application/zip"
        assert c.get("/api/backups/file/..%2F..%2Fnami.sqlite3").status_code in (400, 404)
        assert c.post("/api/backups", json={"reason": "before-restore"}).status_code == 422
        assert c.post("/api/backups/restore", json={"name": made["name"]}).json()["restart_required"]
        assert c.get("/api/backups").json()["pending_restore"] == made["name"]
        assert c.delete("/api/backups/restore").json() == {"cancelled": True}
        c.post("/api/backups/restore", json={"name": made["name"]})
    app2 = create_app(settings, provider=MockProvider())
    with TestClient(app2) as c:
        assert c.get("/api/backups").json()["restored_at_start"] == made["name"]


def test_forget_everything_also_deletes_backups_unless_kept(settings):
    app = create_app(settings, provider=MockProvider())
    with TestClient(app) as c:
        c.post("/api/backups", json={"reason": "manual"})
        r = c.post("/api/memories/forget-all", json={"confirm": "forget everything", "backups": False}).json()
        assert r["backups_deleted"] == 0 and len(c.get("/api/backups").json()["backups"]) == 1
        r = c.post("/api/memories/forget-all", json={"confirm": "forget everything"}).json()
        assert r["backups_deleted"] == 1 and c.get("/api/backups").json()["backups"] == []
