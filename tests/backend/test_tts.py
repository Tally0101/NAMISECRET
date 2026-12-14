"""Text-to-speech for chat replies: Piper (local) and ElevenLabs (paid), no network."""

import httpx
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import MockProvider
from nami.voice.tts import (
    ELEVENLABS_URL,
    ElevenLabsEngine,
    TtsError,
    TtsService,
    speakable,
)



def make_service(tmp_path, key=None):
    svc = TtsService(tmp_path / "voices", key)
    calls = []

    def synth(voice, text):
        calls.append((voice, text))
        return b"RIFFfake", "audio/wav"

    svc.piper.synthesize = synth  # type: ignore[method-assign]
    return svc, calls


def test_speakable_strips_stage_directions_markdown_and_emoji():
    assert speakable("Hey **Tally**! *giggles* gg 🎮 https://x.y/z") == "Hey Tally! gg a link"


def test_voice_list_has_defaults_and_browser_fallback(tmp_path):
    svc = TtsService(tmp_path / "voices", None)
    ids = [v["id"] for v in svc.voices()]
    assert "piper:en_US-hfc_female-medium" in ids and ids[-1] == "browser"
    assert not any(i.startswith("elevenlabs:") for i in ids)  # no key, no paid voices
    assert any(i.startswith("elevenlabs:") for i in (v["id"] for v in TtsService(tmp_path, "xi").voices()))


def test_piper_rejects_odd_names_and_missing_voices(tmp_path):
    svc = TtsService(tmp_path / "voices", None)
    for bad in ("../../etc/passwd", "en_US-nope-medium"):
        try:
            svc.piper.synthesize(bad, "hi")
        except TtsError as e:
            assert e.status in (404, 400)
        else:
            raise AssertionError("should fail")


def test_elevenlabs_request_shape_and_errors():
    seen = {}

    def handler(req: httpx.Request):
        seen["url"], seen["key"], seen["body"] = str(req.url), req.headers["xi-api-key"], req.content
        return httpx.Response(200, content=b"ID3mp3")

    eng = ElevenLabsEngine("xi-secret", client=httpx.Client(transport=httpx.MockTransport(handler)))
    audio, mime = eng.synthesize("21m00Tcm4TlvDq8ikWAM", "hey")
    assert audio == b"ID3mp3" and mime == "audio/mpeg"
    assert seen["url"].startswith(ELEVENLABS_URL.format(voice_id="21m00Tcm4TlvDq8ikWAM"))
    assert b'"model_id":"eleven_flash_v2_5"' in seen["body"].replace(b" ", b"")
    bad = ElevenLabsEngine("k", client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(401))))
    try:
        bad.synthesize("21m00Tcm4TlvDq8ikWAM", "hey")
    except TtsError as e:
        assert "rejected" in str(e)


def test_tts_endpoint_returns_audio_and_never_leaks_keys(settings, tmp_path):
    svc, calls = make_service(tmp_path, key="xi-SECRET")
    c = TestClient(create_app(settings, provider=MockProvider(), tts=svc))
    r = c.get("/api/tts/voices")
    assert r.status_code == 200 and "xi-SECRET" not in r.text
    r = c.post("/api/tts", json={"text": "hi *waves* there", "voice": "piper:en_US-hfc_female-medium"})
    assert r.status_code == 200 and r.headers["content-type"] == "audio/wav" and r.content == b"RIFFfake"
    assert calls == [("en_US-hfc_female-medium", "hi there")]
    assert c.post("/api/tts", json={"text": "hi", "voice": "nope:x"}).status_code == 400


def test_elevenlabs_tts_is_budgeted_and_recorded(settings, tmp_path):
    svc, _ = make_service(tmp_path, key="xi")
    svc.eleven.synthesize = lambda voice, text: (b"ID3", "audio/mpeg")  # type: ignore[method-assign]
    c = TestClient(create_app(settings, provider=MockProvider(), tts=svc))
    r = c.post("/api/tts", json={"text": "x" * 1000, "voice": "elevenlabs:21m00Tcm4TlvDq8ikWAM"})
    assert r.status_code == 200
    spend = c.get("/api/spend").json()
    assert abs(spend["today_usd"] - 0.04) < 1e-6


def test_without_piper_the_default_voice_is_the_computers_own(tmp_path, monkeypatch):
    """The paid packaged app ships without Piper (GPL-3.0, docs/LICENSING.md)."""
    from nami.voice.tts import KokoroEngine, PiperEngine

    monkeypatch.setattr(PiperEngine, "_module", staticmethod(lambda: None))
    monkeypatch.setattr(KokoroEngine, "_module", staticmethod(lambda: None))
    svc = TtsService(tmp_path / "voices", None)
    assert svc.resolve("nami") == "browser"
    assert not [v for v in svc.voices() if v["id"].startswith("piper:")]
