"""Nami on the game: the mirror hub passes only clean, known events, and only while listened to."""
from __future__ import annotations

import asyncio
import json

from nami.desk import DeskLauncher, MirrorEvent, MirrorHub, clean


def test_clean_clamps_mouth_and_validates_expressions():
    assert clean(MirrorEvent(t="mouth", m=[2, -1, 0.5])) == {"t": "mouth", "m": [1.0, 0.0, 0.5, 0.0]}
    # six numbers (timed lip sync adds ih, ou) pass through; the app sends these since the viseme change
    assert clean(MirrorEvent(t="mouth", m=[0.5, 0.2, 0.1, 0, 0.3, 2])) == {"t": "mouth", "m": [0.5, 0.2, 0.1, 0.0, 0.3, 1.0]}
    e = clean(MirrorEvent(t="expr", expression={"emotion": "happy", "intensity": 7, "gesture": "wave", "x": "<script>"}))
    assert e["expression"]["emotion"] == "happy" and 0 < e["expression"]["intensity"] <= 1.0
    assert "x" not in e["expression"]
    bad = clean(MirrorEvent(t="expr", expression={"emotion": "rm -rf"}))
    assert bad["expression"]["emotion"] == "neutral"


def test_clean_drops_unknown_gestures_and_empty_events():
    assert clean(MirrorEvent(t="gesture", gesture="wave"))["gesture"] == "wave"
    assert clean(MirrorEvent(t="gesture", gesture="eval(1)")) == {"t": "drop"}
    assert clean(MirrorEvent(t="say")) == {"t": "drop"}
    assert clean(MirrorEvent(t="phase", phase="speaking")) == {"t": "phase", "phase": "speaking"}


def test_hub_fans_out_and_drops_old_events_when_full():
    async def run():
        hub = MirrorHub()
        assert hub.publish([{"t": "phase", "phase": "idle"}]) == 0   # nobody listening: nothing kept
        q = hub.subscribe()
        assert hub.publish([{"t": "drop"}, {"t": "say", "text": "hi"}]) == 1
        assert json.loads(q.get_nowait()) == {"t": "say", "text": "hi"}
        for i in range(200):
            hub.publish([{"t": "mouth", "m": [i / 200, 0, 0, 0]}])
        assert q.qsize() <= 64
        hub.unsubscribe(q)
        assert hub.publish([{"t": "phase", "phase": "idle"}]) == 0
    asyncio.run(run())


def test_mirror_endpoint_and_status(client):
    r = client.post("/api/desk/mirror", json={"events": [{"t": "mouth", "m": [0.5, 0.2, 0.1, 0]}]})
    assert r.status_code == 200 and r.json() == {"listeners": 0}
    assert client.post("/api/desk/mirror", json={"events": [{"t": "eval"}]}).status_code == 422
    s = client.get("/api/desk/status").json()
    assert s["state"] == "stopped" and s["listeners"] == 0


def test_launcher_refuses_without_folder(tmp_path):
    import pytest
    from fastapi import HTTPException
    launcher = DeskLauncher(tmp_path / "missing")
    try:
        launcher.start()
    except HTTPException as e:
        assert e.status_code in (404, 409)
    else:
        pytest.fail("start() should refuse when the overlay app isn't there")
