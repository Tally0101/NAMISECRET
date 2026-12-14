from datetime import datetime

import pytest

from nami.memory.facts import MemoryError_, MemoryStore, format_for_prompt, similar
from nami.personality.core import SharedMemory
from nami.telemetry.budget import BudgetExceeded, Limits, SpendLedger
from nami.telemetry.costs import CostBook


class Clock:
    def __init__(self, t: float):
        self.t = t

    def __call__(self) -> float:
        return self.t


# -- memories -------------------------------------------------------------------

def test_only_approved_memories_are_retrieved(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    ms.add("Sam's favourite PS2 game is Silent Hill 2", category="preference", status="pending")
    assert ms.retrieve("what's my favourite ps2 game?") == []
    m = ms.list(status="pending")[0]
    ms.update(m.id, status="approved")
    got = ms.retrieve("what's my favourite ps2 game?")
    assert [x.id for x in got] == [m.id]
    assert ms.get(m.id).use_count == 1


def test_duplicates_are_merged_not_added(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    a, created = ms.add("He is saving for an apartment in LA", status="approved")
    b, created2 = ms.add("he is saving for an apartment in LA!", status="pending")
    assert created and not created2 and a.id == b.id
    assert similar("making a fighting game", "playing chess tonight") < 0.3


def test_validation(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    with pytest.raises(MemoryError_):
        ms.add("x", category="secrets")
    with pytest.raises(MemoryError_):
        ms.add("", category="general")
    m, _ = ms.add("likes cats", status="approved")
    with pytest.raises(MemoryError_):
        ms.update(m.id, kind="rumour")


def test_core_sync_mirrors_the_file(tmp_path):
    ms = MemoryStore(tmp_path / "m.db")
    core = [SharedMemory(id="m001", text="You joked about dial-up internet.", category="inside_joke", kind="joke_or_fiction"),
            SharedMemory(id="m002", text="They made a song called neon tide.", category="project")]
    assert ms.sync_core(core) == 2
    assert ms.sync_core(core) == 0
    core[0] = SharedMemory(id="m001", text="You joked that dial-up internet is the final boss.", category="inside_joke",
                           kind="joke_or_fiction")
    assert ms.sync_core(core[:1]) == 2  # one edited, one removed
    assert [m.id for m in ms.list(origin="core")] == ["core_m001"]
    # core memories are already in the prompt, so retrieval skips them by default
    assert ms.retrieve("dial-up internet final boss") == []


def test_prompt_lines_label_jokes():
    ms_line = format_for_prompt([type("M", (), {"text": "Nami v1.2 dental update", "kind": "joke_or_fiction",
                                                 "category": "inside_joke"})()])
    assert "not a real event" in ms_line[0]


# -- spending -------------------------------------------------------------------

def test_ledger_totals_and_limits(tmp_path):
    clock = Clock(datetime(2026, 12, 13, 12).timestamp())
    ledger = SpendLedger(tmp_path / "s.db", Limits(daily_usd=1.0, monthly_usd=3.0), clock=clock)
    ledger.record(0.5, kind="chat")
    assert ledger.totals()["daily_status"] == "ok"
    ledger.record(0.35, kind="voice")
    assert ledger.totals()["daily_status"] == "warning"
    ledger.record(0.2, kind="voice")
    with pytest.raises(BudgetExceeded, match="daily"):
        ledger.check()
    clock.t = datetime(2026, 12, 14, 9).timestamp()  # next day: daily resets, monthly doesn't
    ledger.check()
    ledger.limits.daily_usd = 10.0
    ledger.record(2.0, kind="chat")
    with pytest.raises(BudgetExceeded, match="monthly"):
        ledger.check()
    ledger.limits.monthly_usd = None
    ledger.check()
    assert ledger.totals()["month_by_feature"] == {"chat": 2.5, "voice": 0.55}


def test_per_minute_pricing():
    book = CostBook(prices={"gpt-live-1.1": {"active_per_min": 0.05, "standby_per_min": 0.02}})
    assert book.per_minute("gpt-live-1.1", 120, 60) == pytest.approx(0.12)
    assert book.per_minute("unknown", 60) is None


# -- API ------------------------------------------------------------------------

def test_memory_api_and_core_protection(client):
    mems = client.get("/api/memories").json()["memories"]
    assert any(m["origin"] == "core" for m in mems)  # seeded from the example shared memories
    r = client.post("/api/memories", json={"text": "Favourite fighting game is Tekken 3", "category": "preference"})
    assert r.status_code == 200 and r.json()["memory"]["status"] == "approved"
    mid = r.json()["memory"]["id"]
    assert client.patch(f"/api/memories/{mid}", json={"kind": "inference"}).json()["memory"]["kind"] == "inference"
    assert client.patch(f"/api/memories/{mid}", json={"category": "nope"}).status_code == 422
    core_id = next(m["id"] for m in mems if m["origin"] == "core")
    assert client.delete(f"/api/memories/{core_id}").status_code == 409
    assert client.delete(f"/api/memories/{mid}").status_code == 200


def test_chat_uses_relevant_memories(client):
    client.post("/api/memories", json={"text": "Favourite fighting game is Tekken 3", "category": "preference"})
    r = client.post("/api/chat", json={"session_id": "s1", "text": "what fighting game should we play?"}).json()
    assert [m["text"] for m in r["memories_used"]] == ["Favourite fighting game is Tekken 3"]


def test_spend_api_and_limits(client):
    t = client.get("/api/spend").json()
    assert t["daily_limit_usd"] == 5.0 and t["today_usd"] == 0
    t = client.post("/api/spend/limits", json={"daily_usd": 0.0, "monthly_usd": None}).json()
    assert t["daily_status"] == "blocked"
    r = client.post("/api/realtime/session", json={})
    assert r.status_code == 429 and r.json()["detail"]["budget"] is True
    assert client.post("/api/spend/limits", json={"daily_usd": -1}).status_code == 422


def test_router_loads_and_falls_back(tmp_path):
    import json as _json

    from nami.config import REPO_ROOT
    from nami.intelligence.router import Router

    r = Router.load(REPO_ROOT / "config" / "router.json")
    assert r.route("chat").model == "gpt-6.2-sol"
    assert r.route("voice").provider == "openai-realtime"
    assert r.route("unknown-job") == r.route("chat")
    bad = tmp_path / "r.json"
    bad.write_text(_json.dumps({"routes": {"chat": {"provider": "openai"}, "evil": {"provider": "x", "model": "y"}}}))
    r2 = Router.load(bad)
    assert r2.route("chat").model == "gpt-6.2-sol"  # incomplete route ignored, default kept
    assert "evil" not in r2.describe()
