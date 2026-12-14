"""Nami's own licensed voice (docs/VOICE.md): licence gate, engine choice, realtime custom voice. No network."""

import httpx
import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.config import REPO_ROOT, load_settings
from nami.intelligence.providers import MockProvider
from nami.voice.own_voice import (
    OwnVoice,
    parse_own_voice,
    read_own_voice,
    realtime_voice_field,
    release_problems,
)
from nami.voice.realtime import build_session_config
from nami.voice.tts import KOKORO_FILES, KokoroEngine, TtsError, TtsService

LICENSED = {"contract_ref": "VA-0001 (business folder)", "actor_is_adult": True, "ai_synthesis": True,
            "commercial_use": True, "character_name": True}


def own(**kw) -> OwnVoice:
    raw = {"openai_voice_id": "voice_abc123", "elevenlabs_voice_id": "CloneVoice1234", "licence": LICENSED}
    raw.update(kw)
    return parse_own_voice(raw)


def test_committed_voice_config_is_safe_to_ship():
    v = read_own_voice(REPO_ROOT / "nami_core")
    assert release_problems(v) == []            # the paid build check: never a recorded voice without the contract
    assert v.offline_voice.startswith(("kokoro:", "piper:"))


def test_recorded_voice_is_unused_until_the_contract_says_so():
    v = own(licence={})
    assert v.has_recorded_voice and not v.licensed
    assert v.live_voice() is None and v.reply_voice() is None
    assert any("contract" in p for p in v.status()["problems"])
    # personal use needs adult + AI synthesis + a contract reference; selling also needs commercial + the name
    v2 = own(licence={"contract_ref": "VA-1", "actor_is_adult": True, "ai_synthesis": True})
    assert v2.live_voice() == "voice_abc123" and v2.reply_voice() == "CloneVoice1234"
    assert any("commercial" in p for p in release_problems(v2))
    assert release_problems(own()) == []


def test_bad_ids_are_dropped_not_trusted():
    v = parse_own_voice({"openai_voice_id": "marin; drop", "elevenlabs_voice_id": "../../x",
                         "offline_voice": "http://evil", "offline_speed": "fast", "licence": LICENSED})
    assert v.openai_voice_id == "" and v.elevenlabs_voice_id == ""
    assert v.offline_voice == "kokoro:af_heart" and v.offline_speed == 1.0
    assert parse_own_voice("nonsense") == OwnVoice()


def test_realtime_gets_custom_voice_as_object_and_presets_as_string():
    assert realtime_voice_field("marin") == "marin"
    assert realtime_voice_field("voice_abc123") == {"id": "voice_abc123"}
    cfg = build_session_config(model="m", voice="voice_abc123", instructions="i", vad="semantic_vad")
    assert cfg["audio"]["output"]["voice"] == {"id": "voice_abc123"}


def test_settings_use_own_voice_for_calls_unless_env_overrides(tmp_path, monkeypatch):
    import nami.voice.own_voice as ov

    monkeypatch.setattr(ov, "read_own_voice", lambda _core: own())
    monkeypatch.delenv("NAMI_REALTIME_VOICE", raising=False)
    env = tmp_path / "test.env"
    env.write_text("")
    assert load_settings(env).realtime_voice == "voice_abc123"
    monkeypatch.setenv("NAMI_REALTIME_VOICE", "marin")
    assert load_settings(env).realtime_voice == "marin"
    monkeypatch.setattr(ov, "read_own_voice", lambda _core: own(licence={}))   # no contract: stock voice
    monkeypatch.delenv("NAMI_REALTIME_VOICE")
    assert load_settings(env).realtime_voice == "marin"


def _svc(tmp_path, *, key=None, ov=None, kokoro=False, piper=False):
    svc = TtsService(tmp_path / "voices", key, own=ov or OwnVoice())
    calls = []
    for name, ready in (("kokoro", kokoro), ("piper", piper)):
        eng = getattr(svc, name)
        eng.__class__ = type(f"Fake{name}", (eng.__class__,), {"available": property(lambda self, r=ready: r)})
        eng.installed = lambda voice, r=ready: r  # type: ignore[method-assign]
        eng.synthesize = lambda voice, text, n=name: (calls.append((n, voice, text)), (b"RIFF", "audio/wav"))[1]
    svc.eleven.synthesize = lambda voice, text: (calls.append(("elevenlabs", voice, text)), (b"ID3", "audio/mpeg"))[1]
    return svc, calls


def test_nami_voice_picks_clone_then_kokoro_then_piper_then_browser(tmp_path):
    svc, _ = _svc(tmp_path, key="xi", ov=own(), kokoro=True, piper=True)
    assert svc.resolve("nami") == "elevenlabs:CloneVoice1234"
    assert svc.speaking("nami")["own_voice"] is True
    svc, _ = _svc(tmp_path, key=None, ov=own(), kokoro=True, piper=True)       # no ElevenLabs key
    assert svc.resolve("nami") == "kokoro:af_heart"
    svc, _ = _svc(tmp_path, key="xi", ov=own(licence={}), kokoro=False, piper=True)  # unlicensed clone
    assert svc.resolve("nami") == "piper:en_US-hfc_female-medium"
    svc, _ = _svc(tmp_path)
    assert svc.resolve("nami") == "browser"
    with pytest.raises(TtsError):
        svc.synthesize("nami", "hi")
    assert next(v for v in svc.voices() if v["id"] == "nami")["installed"] is False
    assert svc.resolve("piper:x") == "piper:x"     # explicit picks are left alone


def test_tts_endpoint_bills_nami_voice_when_it_is_the_clone(settings, tmp_path):
    svc, calls = _svc(tmp_path, key="xi-SECRET", ov=own(), kokoro=True)
    c = TestClient(create_app(settings, provider=MockProvider(), tts=svc))
    r = c.get("/api/tts/voices", params={"voice": "nami"})
    body = r.json()
    assert body["speaking"]["engine"] == "elevenlabs" and body["own_voice"]["replies"] is True
    assert "xi-SECRET" not in r.text
    r = c.post("/api/tts", json={"text": "x" * 1000, "voice": "nami"})
    assert r.status_code == 200 and r.headers["x-nami-voice-engine"] == "elevenlabs"
    assert calls[-1][:2] == ("elevenlabs", "CloneVoice1234")
    assert abs(c.get("/api/spend").json()["today_usd"] - 0.04) < 1e-6


def test_kokoro_download_checks_hashes(tmp_path):
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"not the real model")

    eng = KokoroEngine(tmp_path, client=httpx.Client(transport=httpx.MockTransport(handler)))
    eng.__class__ = type("K", (KokoroEngine,), {"available": property(lambda self: True)})
    with pytest.raises(TtsError, match="checksum"):
        eng.download()
    assert not any((tmp_path / "kokoro" / f).exists() for f in KOKORO_FILES)
    assert not list((tmp_path / "kokoro").glob("*.part"))
