"""Timed lip sync: phonemes / characters -> visemes, and /api/tts/timed. No network, no Piper voice."""

import base64
import json
from types import SimpleNamespace

import httpx
import numpy as np
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import MockProvider
from nami.voice import visemes as vz
from nami.voice.tts import ELEVENLABS_TIMED_URL, ElevenLabsEngine, PiperEngine, TtsService


def test_alignments_map_sounds_to_mouth_shapes_and_keep_timing():
    # "hi, Nami" as espeak-ish phonemes with Piper-style lengths (numpy, like Piper returns)
    items = [("^", 0.05), ("h", np.float32(0.06)), ("ˈa", 0.1), ("ɪ", 0.05), (",", 0.2),
             ("n", 0.05), ("ˈɑ", 0.12), ("ː", 0.05), ("m", 0.08), ("i", 0.1), ("$", 0.0)]
    track = vz.from_alignments(items, start=1.0)
    json.dumps(track)                                   # plain floats only
    vis = [s["v"] for s in track]
    assert vis[:3] == ["rest", "rest", "aa"] and "ih" in vis and "mm" in vis
    assert track[0]["t"] == 1.0
    end = track[-1]["t"] + track[-1]["d"]
    assert abs(end - (1.0 + sum(float(s) for _, s in items))) < 0.003
    # the length mark extends the "ɑ" instead of adding a new shape
    aa = [s for s in track if s["v"] == "aa"]
    assert any(abs(s["d"] - 0.17) < 0.002 for s in aa)


def test_lips_close_on_m_b_p_and_pauses_rest():
    track = vz.from_phonemes(list("mˈɑmə bɪp."), duration=2.0)
    vis = [s["v"] for s in track]
    assert vis.count("mm") >= 3 and vis[-1] == "rest"
    assert abs(track[-1]["t"] + track[-1]["d"] - 2.0) < 0.003
    # vowels get more time than consonants
    first_m, first_a = track[0], track[1]
    assert first_a["d"] > first_m["d"]


def test_character_timings_and_text_fallback():
    track = vz.from_characters(list("Hey mom"), [0, .1, .2, .3, .4, .5, .6], [.1, .2, .3, .4, .5, .6, .7])
    assert [s["v"] for s in track] == ["rest", "ee", "ih", "rest", "mm", "oh", "mm"]
    t2 = vz.from_text("Okay, bye!", 1.5)
    assert t2 and abs(t2[-1]["t"] + t2[-1]["d"] - 1.5) < 0.003
    assert all(s["v"] in vz.VISEMES for s in t2)
    assert vz.from_text("", 1.0) == [] and vz.from_text("hi", 0) == []


class FakeChunk:
    def __init__(self, phonemes, seconds, aligned):
        self.sample_rate = 16000
        self.audio_int16_bytes = b"\0\0" * int(16000 * seconds)
        self.phonemes = phonemes
        self.phoneme_alignments = ([SimpleNamespace(phoneme=p, num_samples=int(16000 * seconds / len(phonemes)))
                                    for p in phonemes] if aligned else None)


def test_piper_timed_falls_back_to_spreading_phonemes(tmp_path, monkeypatch):
    eng = PiperEngine(tmp_path)
    (tmp_path / "en_US-test-low.onnx").write_bytes(b"x")
    (tmp_path / "en_US-test-low.onnx.json").write_text("{}")
    voice = SimpleNamespace(config=SimpleNamespace(sample_rate=16000),
                            synthesize=lambda text, include_alignments=False: iter([
                                FakeChunk(list("haɪ"), 0.5, aligned=True), FakeChunk(list("bɑɪ"), 0.5, aligned=False)]))
    monkeypatch.setattr(PiperEngine, "_module", staticmethod(lambda: object()))
    monkeypatch.setattr(eng, "_voice", lambda mod, v: voice)
    audio, mime, track, source = eng.synthesize_timed("en_US-test-low", "hi bye")
    assert mime == "audio/wav" and audio[:4] == b"RIFF" and source == "phonemes"
    assert abs(track[-1]["t"] + track[-1]["d"] - 1.0) < 0.003
    assert any(s["t"] >= 0.5 and s["v"] == "mm" for s in track)   # second sentence starts at 0.5 s


def test_elevenlabs_timed_uses_character_alignment():
    def handler(req: httpx.Request):
        assert str(req.url).startswith(ELEVENLABS_TIMED_URL.format(voice_id="21m00Tcm4TlvDq8ikWAM"))
        return httpx.Response(200, json={
            "audio_base64": base64.b64encode(b"ID3mp3").decode(),
            "alignment": {"characters": list("ma"), "character_start_times_seconds": [0, 0.1],
                          "character_end_times_seconds": [0.1, 0.3]}})

    eng = ElevenLabsEngine("xi", client=httpx.Client(transport=httpx.MockTransport(handler)))
    audio, mime, track, source = eng.synthesize_timed("21m00Tcm4TlvDq8ikWAM", "ma")
    assert audio == b"ID3mp3" and source == "characters"
    assert [s["v"] for s in track] == ["mm", "aa"]


def test_timed_endpoint_returns_audio_and_visemes(settings, tmp_path):
    svc = TtsService(tmp_path / "voices", "xi-SECRET")
    svc.piper.synthesize_timed = lambda voice, text: (  # type: ignore[method-assign]
        b"RIFFfake", "audio/wav", [{"t": 0, "d": 0.2, "v": "aa", "w": 1.0}], "alignment")
    c = TestClient(create_app(settings, provider=MockProvider(), tts=svc))
    r = c.post("/api/tts/timed", json={"text": "hi *waves*", "voice": "piper:en_US-hfc_female-medium"})
    assert r.status_code == 200 and "xi-SECRET" not in r.text
    body = r.json()
    assert base64.b64decode(body["audio"]) == b"RIFFfake" and body["mime"] == "audio/wav"
    assert body["visemes"][0]["v"] == "aa" and body["source"] == "alignment"
