"""Nami on NVIDIA's free tier: vision play, free voice calls (local speech-to-text)."""

from __future__ import annotations

import asyncio
import io
import struct
import wave
from types import SimpleNamespace as NS

import httpx
import openai
import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers.nvidia_provider import NVIDIA_BASE_URL
from nami.intelligence.providers.nvidia_vision import NvidiaPolicy, parse_json_object
from nami.voice.stt import SttError, clean_transcript, read_wav

MOVE = '{"scene":"battle","thought":"attack","say":"","moment":"","help":"","buttons":[{"button":"cross","hold_ms":90}],"wait_ms":900}'


class FakeCompletions:
    def __init__(self, content=MOVE, refuse_schema=False):
        self.calls = []
        self.content = content
        self.refuse_schema = refuse_schema

    async def create(self, **kw):
        self.calls.append(kw)
        if self.refuse_schema and "response_format" in kw:
            req = httpx.Request("POST", NVIDIA_BASE_URL + "/chat/completions")
            raise openai.BadRequestError("json_schema not supported", response=httpx.Response(400, request=req),
                                         body=None)
        return NS(model="nvidia/nemotron-3.5-super-vl-120b-a12b", choices=[NS(message=NS(content=self.content))],
                  usage=NS(prompt_tokens=1200, completion_tokens=40))


def _policy(**kw):
    fake = FakeCompletions(**kw)
    return fake, NvidiaPolicy("nvapi-test", "nvidia/nemotron-3.5-super-vl-120b-a12b",
                              client=NS(chat=NS(completions=fake)))


def test_nvidia_policy_sends_the_frame_and_reads_the_move():
    fake, pol = _policy()
    d = asyncio.run(pol.decide(hints="Final Fantasy VII", frame_url="data:image/jpeg;base64,AAA",
                               log=["x"], goal="heal Cloud"))
    kw = fake.calls[0]
    parts = kw["messages"][1]["content"]
    assert parts[1] == {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,AAA"}}
    assert "Tally asked: heal Cloud" in parts[0]["text"]
    assert kw["extra_body"] == {"chat_template_kwargs": {"enable_thinking": False}}
    assert kw["response_format"]["json_schema"]["strict"] is True
    assert d.presses[0].button == "cross" and d.input_tokens == 1200 and d.model.startswith("nvidia/")


def test_nvidia_policy_drops_json_schema_once_refused_and_parses_loose_json():
    fake, pol = _policy(content="<think>ok</think>Sure! " + MOVE + " good luck", refuse_schema=True)
    d = asyncio.run(pol.decide(hints="", frame_url="data:image/jpeg;base64,AAA", log=[], goal=None))
    assert d.presses[0].button == "cross" and pol.schema_ok is False
    assert len(fake.calls) == 2 and "response_format" not in fake.calls[1]
    asyncio.run(pol.decide(hints="", frame_url="data:,", log=[], goal=None))
    assert len(fake.calls) == 3  # no more retries with the schema
    with pytest.raises(ValueError):
        parse_json_object("no json here")


def test_vision_uses_nvidia_when_chat_runs_on_nvidia(settings):
    from nami.intelligence.providers.nvidia_provider import NvidiaProvider

    s = settings.model_copy(update={"openai_api_key": None, "nvidia_api_key": "nvapi-SECRET",
                                    "chat_provider": "nvidia"})
    prov = NvidiaProvider("nvapi-SECRET", "nvidia/x", client=NS())
    app = create_app(s, provider=prov)
    with TestClient(app) as c:
        v = c.get("/api/gamer").json()
        assert v["vision_ready"] is True and v["vision_provider"] == "nvidia"
        cfg = c.get("/api/config").json()
        assert cfg["keys_set"] == {"openai": False, "nvidia": True, "anthropic": False}
        assert cfg["free_voice_available"] is True and cfg["realtime_available"] is False
        assert "nvapi-SECRET" not in str(cfg)
    assert isinstance(app.state.gamer.policy_factory(), NvidiaPolicy)


def _wav(seconds=1.0, rate=16000, channels=1):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(struct.pack("<h", 1000) * int(seconds * rate) * channels)
    return buf.getvalue()


def test_read_wav_and_noise_filter():
    a = read_wav(_wav(0.5))
    assert len(a) == 8000 and abs(a[0] - 1000 / 32768) < 1e-6
    with pytest.raises(SttError):
        read_wav(_wav(0.5, rate=44100))
    with pytest.raises(SttError):
        read_wav(b"not audio")
    assert clean_transcript(" Thank you. ") == ""
    assert clean_transcript("you") == ""
    assert clean_transcript("  walk to the  bed ") == "walk to the bed"


class FakeStt:
    def __init__(self):
        self.clips = []
        self.warm = False

    def status(self):
        return {"engine": "fake", "model": "base.en", "state": "ready" if self.warm else "not_loaded", "error": None}

    async def warm_up(self):
        self.warm = True

    async def transcribe(self, wav):
        read_wav(wav)
        self.clips.append(wav)
        return "hey nami, play ff7"


def test_stt_endpoints(settings):
    from nami.intelligence.providers import MockProvider

    stt = FakeStt()
    with TestClient(create_app(settings, provider=MockProvider(seed=1), stt=stt)) as c:
        assert c.get("/api/stt").json()["state"] == "not_loaded"
        assert c.post("/api/stt/warmup").json()["state"] == "ready"
        r = c.post("/api/stt", content=_wav(1.0), headers={"content-type": "audio/wav"})
        assert r.json() == {"text": "hey nami, play ff7"}
        assert c.post("/api/stt", content=b"junk").status_code == 400
        assert c.post("/api/stt", content=b"0" * 2_000_001).status_code == 413
        assert len(stt.clips) == 1
