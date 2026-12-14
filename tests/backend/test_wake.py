"""'Hey Nami' wake word: off by default, fires on a high score, pauses while she talks or a call
runs, and never opens the microphone without a model. Uses a fake microphone and fake model:
the real model is trained separately (docs/WAKE_WORD.md), so clip-based accuracy tests wait
for it."""

import asyncio
import json
import time

import numpy as np
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import MockProvider
from nami.voice.wake import Detector, WakeService, threshold_for


class FakeMic:
    opened = 0
    closed = 0

    def __init__(self):
        FakeMic.opened += 1

    def read(self):
        time.sleep(0.005)
        return np.zeros(1280, np.int16)

    def close(self):
        FakeMic.closed += 1


class ScriptedModel:
    """Scores from a script, then silence."""
    def __init__(self, scores):
        self.scores = list(scores)
        self.resets = 0

    def predict(self, audio):
        return {"hey_nami": self.scores.pop(0) if self.scores else 0.0}

    def reset(self):
        self.resets += 1


def make(tmp_path, scores=(), model=True, extra_pause=lambda: None):
    path = tmp_path / "hey_nami.onnx"
    if model:
        path.write_bytes(b"onnx")
    m = ScriptedModel(scores)
    svc = WakeService(path, tmp_path / "wake.json", mic_factory=FakeMic, model_factory=lambda p: m,
                      runtime_check=lambda: None, extra_pause=extra_pause)
    return svc, m


def wait_for(cond, timeout=2.0):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.01)
    return False


def test_sensitivity_maps_to_a_sane_threshold():
    assert threshold_for(0) == 0.85 and threshold_for(1) == 0.35 and threshold_for(0.5) == 0.6
    assert threshold_for(7) == 0.35 and threshold_for(-1) == 0.85


def test_detector_fires_once_per_phrase():
    d = Detector(threshold=0.6, refractory=2.5)
    assert not d.step(0.59, 0.0)
    assert d.step(0.9, 1.0)
    assert not d.step(0.95, 1.08)          # same "hey nami", next frame
    assert not d.step(0.95, 3.4)
    assert d.step(0.95, 3.6)


def test_off_by_default_and_no_microphone_until_enabled(tmp_path):
    svc, _ = make(tmp_path)
    st = svc.status()
    assert st["enabled"] is False and st["listening"] is False and st["available"] is True
    opened = FakeMic.opened
    svc.start()
    time.sleep(0.1)
    assert FakeMic.opened == opened        # the loop runs but never opens the mic while off
    svc.stop()


def test_enabling_without_a_model_is_refused(tmp_path):
    svc, _ = make(tmp_path, model=False)
    st = svc.configure(enabled=True)
    assert st["enabled"] is False and "model" in st["error"] and st["available"] is False


def test_hears_the_phrase_publishes_an_event_and_remembers_the_choice(tmp_path):
    svc, model = make(tmp_path, scores=[0.1, 0.2, 0.97, 0.9, 0.1])

    async def run():
        q = svc.subscribe()
        svc.configure(enabled=True, sensitivity=0.5)
        evs = []
        while not any(e["type"] == "wake" for e in evs):
            evs.append(await asyncio.wait_for(q.get(), 2))
        return evs

    evs = asyncio.run(run())
    assert any(e == {"type": "status", "listening": True} for e in evs)
    assert [e["score"] for e in evs if e["type"] == "wake"] == [0.97]
    assert model.resets >= 2               # reset on start and after the hit
    assert svc.hits == 1
    assert json.loads((tmp_path / "wake.json").read_text()) == {"enabled": True, "sensitivity": 0.5}
    svc.stop()
    # a fresh service (next app start) remembers it was turned on
    again, _ = make(tmp_path)
    assert again.enabled is True


def test_pauses_close_the_microphone_while_she_talks_and_in_calls(tmp_path):
    busy = {"discord": False}
    svc, _ = make(tmp_path, extra_pause=lambda: "discord" if busy["discord"] else None)
    svc.configure(enabled=True)
    assert wait_for(lambda: svc.listening)
    closed = FakeMic.closed
    svc.pause("speaking", True)
    assert wait_for(lambda: not svc.listening) and FakeMic.closed > closed
    assert svc.status()["paused"] == ["speaking"]
    svc.pause("speaking", False)
    assert wait_for(lambda: svc.listening)
    busy["discord"] = True
    assert wait_for(lambda: not svc.listening)
    assert svc.status()["paused"] == ["discord"]
    busy["discord"] = False
    assert wait_for(lambda: svc.listening)
    assert svc.status()["cpu_ms_per_s"] is not None    # measured, not claimed
    svc.configure(enabled=False)
    assert wait_for(lambda: not svc.listening)
    svc.stop()


def test_api_is_opt_in_and_validates(settings, tmp_path):
    svc, _ = make(tmp_path, model=False)
    c = TestClient(create_app(settings, provider=MockProvider(), wake=svc))
    st = c.get("/api/wake").json()
    assert st["enabled"] is False and st["available"] is False and st["listening"] is False
    r = c.post("/api/wake", json={"enabled": True})
    assert r.status_code == 200 and r.json()["enabled"] is False
    assert c.post("/api/wake", json={"sensitivity": 3}).status_code == 422
    assert c.post("/api/wake/pause", json={"reason": "call", "on": True}).json()["paused"] == ["call"]
    assert c.post("/api/wake/pause", json={"reason": "nope", "on": True}).status_code == 422
