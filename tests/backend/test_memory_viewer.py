"""Memory viewer: edit, pin, delete and "forget everything". Made-up memories only."""

import sqlite3

import pytest

from nami.memory.facts import MemoryError_, MemoryStore


def test_pinned_memories_always_reach_the_prompt(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    pin, _ = ms.add("Prefers to be called Captain", status="approved")
    other, _ = ms.add("Collects retro handhelds", status="approved")
    assert ms.retrieve("what's for dinner?") == []
    ms.update(pin.id, pinned=True)
    assert [m.id for m in ms.retrieve("what's for dinner?")] == [pin.id]
    # a relevant memory still comes after the pinned one, and isn't counted twice
    got = [m.id for m in ms.retrieve("any retro handhelds lately?")]
    assert got == [pin.id, other.id]
    ms.update(pin.id, pinned=False)
    assert ms.retrieve("what's for dinner?") == []


def test_pending_pins_stay_out_of_the_prompt(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    m, _ = ms.add("Has a cat named Biscuit", status="pending")
    ms.update(m.id, pinned=True)
    assert ms.retrieve("hello") == []
    assert ms.pinned() == [] and len(ms.pinned(include_pending=True)) == 1


def test_pin_limit(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    ids = [ms.add(f"made up fact number {w}", status="approved")[0].id
           for w in ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliet", "kilo"]]
    for i in ids[: MemoryStore.PIN_LIMIT]:
        ms.update(i, pinned=True)
    with pytest.raises(MemoryError_):
        ms.update(ids[-1], pinned=True)
    ms.update(ids[0], pinned=True)  # re-pinning a pinned one is fine


def test_edit_normalises_whitespace(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    m, _ = ms.add("likes cats", status="approved")
    assert ms.update(m.id, text="  likes   cats and dogs ").text == "likes cats and dogs"


def test_forget_all_keeps_core_and_optionally_pins(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    ms.add("core thing", origin="core", status="approved", mem_id="core_x")
    keep, _ = ms.add("pinned thing", status="approved")
    ms.update(keep.id, pinned=True)
    ms.add("plain thing", status="approved")
    ms.add("pending thing", status="pending")
    assert ms.forget_all(keep_pinned=True) == 2
    assert {m.id for m in ms.list()} == {"core_x", keep.id}
    assert ms.forget_all() == 1
    assert [m.id for m in ms.list()] == ["core_x"]


def test_old_databases_get_the_pinned_column(tmp_path):
    db = tmp_path / "old.db"
    con = sqlite3.connect(db)
    con.executescript("""CREATE TABLE memories (id TEXT PRIMARY KEY, text TEXT NOT NULL, category TEXT NOT NULL,
        kind TEXT NOT NULL, origin TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
        evidence TEXT NOT NULL DEFAULT '[]', created_at REAL NOT NULL, updated_at REAL NOT NULL,
        last_used_at REAL, use_count INTEGER NOT NULL DEFAULT 0);
        INSERT INTO memories VALUES ('u1','old memory','general','fact','user','','approved','[]',1,1,NULL,0);""")
    con.commit()
    con.close()
    ms = MemoryStore(db)
    assert ms.get("u1").pinned is False
    assert ms.update("u1", pinned=True).pinned is True


# -- API ------------------------------------------------------------------------

def test_api_edit_pin_and_core_is_read_only(client):
    mems = client.get("/api/memories").json()["memories"]
    core_id = next(m["id"] for m in mems if m["origin"] == "core")
    assert client.patch(f"/api/memories/{core_id}", json={"text": "changed"}).status_code == 409
    assert client.patch(f"/api/memories/{core_id}", json={"pinned": True}).status_code == 409
    mid = client.post("/api/memories", json={"text": "Main is a speedrunner"}).json()["memory"]["id"]
    r = client.patch(f"/api/memories/{mid}", json={"text": "Mains a speedrun category", "pinned": True}).json()
    assert r["memory"]["pinned"] is True and r["memory"]["text"] == "Mains a speedrun category"
    used = client.post("/api/chat", json={"session_id": "s1", "text": "hey"}).json()["memories_used"]
    assert [m["id"] for m in used] == [mid]


def test_api_forget_all_needs_the_phrase(client):
    client.post("/api/memories", json={"text": "Made-up fact for the test"})
    client.post("/api/chat", json={"session_id": "s1", "text": "hi"})
    assert client.post("/api/memories/forget-all", json={}).status_code == 422
    assert client.post("/api/memories/forget-all", json={"confirm": "yes"}).status_code == 422
    r = client.post("/api/memories/forget-all",
                    json={"confirm": "forget everything", "conversation_log": True}).json()
    assert r["deleted"] >= 1 and r["turns_deleted"] >= 1 and r["kept_core"] >= 1
    left = client.get("/api/memories").json()["memories"]
    assert left and all(m["origin"] == "core" for m in left)
    assert client.get("/api/memory/turns").json()["turns"] == []
