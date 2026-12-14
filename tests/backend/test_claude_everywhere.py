"""Claude as one of Nami's brains: vision (games + screen), the Settings picker, voice calls."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace as NS

from fastapi.testclient import TestClient

from nami.app import create_app
from nami.config import Settings, load_settings, save_choices
from nami.intelligence.providers.anthropic_provider import AnthropicProvider
from nami.intelligence.providers.anthropic_vision import (
    AnthropicLook,
    AnthropicPolicy,
    image_block,
)

MOVE = {"scene": "battle", "thought": "attack", "say": "", "moment": "", "help": "",
        "buttons": [{"button": "cross", "hold_ms": 90}], "wait_ms": 900}


class FakeMessages:
    def __init__(self, text: str, stop="end_turn"):
        self.text, self.stop, self.calls = text, stop, []

    async def create(self, **kw):
        self.calls.append(kw)
        return NS(stop_reason=self.stop, model="claude-opus-5-5",
                  content=[NS(type="thinking", thinking=""), NS(type="text", text=self.text)],
                  usage=NS(input_tokens=300, output_tokens=40, cache_read_input_tokens=1000))


def _client(text: str, stop="end_turn"):
    fake = FakeMessages(text, stop)
    return fake, NS(beta=NS(messages=fake))


def test_image_block_from_data_url():
    assert image_block("data:image/jpeg;base64,AAA=") == {
        "type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": "AAA="}}
    assert image_block("https://x/y.png")["source"] == {"type": "url", "url": "https://x/y.png"}


def test_claude_policy_sends_the_frame_and_reads_the_move():
    fake, client = _client(json.dumps(MOVE))
    pol = AnthropicPolicy("k", "claude-opus-5-5", "low", client=client)
    d = asyncio.run(pol.decide(hints="FF7", frame_url="data:image/jpeg;base64,AAA", log=["x"], goal="heal Cloud"))
    kw = fake.calls[0]
    parts = kw["messages"][0]["content"]
    assert parts[0]["type"] == "image" and parts[0]["source"]["data"] == "AAA"
    assert "Tally asked: heal Cloud" in parts[1]["text"]
    assert kw["output_config"]["format"]["type"] == "json_schema" and kw["fallbacks"] == "default"
    assert "thinking" not in kw and "tool_choice" not in kw
    assert d.presses[0].button == "cross"
    # Claude's input_tokens leaves out cache reads; NAMI counts them inside input
    assert d.input_tokens == 1300 and d.cached_input_tokens == 1000


def test_claude_policy_refusal_is_a_retryable_error():
    from nami.gaming.policy import PolicyError

    _, client = _client("", stop="refusal")
    pol = AnthropicPolicy("k", "m", client=client)
    try:
        asyncio.run(pol.decide(hints="", frame_url="data:image/png;base64,AAA", log=[], goal=None))
    except PolicyError as e:
        assert e.retryable
    else:
        raise AssertionError("expected PolicyError")


def test_claude_looks_at_the_screen():
    fake, client = _client('{"seen":"a boss fight","game":"Elden Ring","speak":true,"line":"dodge!"}')
    look = asyncio.run(AnthropicLook("k", "claude-haiku-5-5", client=client).look(
        "sys", "what now?", "data:image/jpeg;base64,AAA", {"type": "object"}))
    assert look.seen == "a boss fight" and look.speak and look.line == "dodge!"
    assert look.input_tokens == 1300 and fake.calls[0]["model"] == "claude-haiku-5-5"


def test_chat_usage_counts_cache_reads_inside_input():
    _, client = _client('{"reply":"hey","emotion":"happy","intensity":0.5,"gesture":"wave"}')
    r = asyncio.run(AnthropicProvider("k", "claude-opus-5-5", client=client).respond("i", []))
    assert r.usage.input_tokens == 1300 and r.usage.cached_input_tokens == 1000


def _claude_app(settings: Settings, **upd):
    s = settings.model_copy(update={"anthropic_api_key": "sk-ant-SECRET-1234567890", "chat_provider": "anthropic", **upd})
    _, client = _client("{}")
    return s, create_app(s, provider=AnthropicProvider("k", s.anthropic_model, client=client))


def test_claude_brain_sees_games_and_screen(settings):
    _, app = _claude_app(settings)  # an OpenAI key is set too: the picked brain still wins
    with TestClient(app) as c:
        v = c.get("/api/gamer").json()
        assert v["vision_ready"] is True and v["vision_provider"] == "anthropic"
        assert c.get("/api/screen").json()["vision_provider"] == "anthropic"
        cfg = c.get("/api/config").json()
        assert cfg["chat_provider"] == "anthropic" and "sk-ant-SECRET" not in json.dumps(cfg)
        assert cfg["anthropic_models"] == ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]
    assert isinstance(app.state.gamer.policy_factory(), AnthropicPolicy)


def test_calls_use_claude_unless_live_voice_is_picked(settings):
    _, app = _claude_app(settings)
    with TestClient(app) as c:
        cfg = c.get("/api/config").json()
        assert cfg["realtime_available"] and cfg["call_via"] == "free" and cfg["call_mode"] == "auto"
        assert c.post("/api/config", json={"call_mode": "live"}).json()["call_via"] == "live"
        assert c.post("/api/config", json={"call_mode": "nope"}).status_code == 400
        # OpenAI brain + auto -> live voice; no OpenAI key -> Claude answers calls
        assert c.post("/api/config", json={"call_mode": "auto", "chat_provider": "openai"}).json()["call_via"] == "live"
    assert Settings(chat_provider="anthropic").call_via("anthropic") == "free"
    assert Settings().call_via("mock") is None


def test_settings_picks_are_remembered_in_env(settings):
    s, app = _claude_app(settings)
    env = s.data_dir.parent / ".env"
    with TestClient(app) as c:
        cfg = c.post("/api/config", json={"anthropic_model": "claude-sonnet-5-5"}).json()
        assert cfg["chat_model"] == "claude-sonnet-5-5" and cfg["anthropic_model"] == "claude-sonnet-5-5"
        assert c.post("/api/config", json={"anthropic_model": "gpt-9"}).status_code == 400
        c.post("/api/config", json={"chat_provider": "openai"})
        c.post("/api/config", json={"chat_provider": "anthropic", "call_mode": "free"})
    text = env.read_text()
    assert "NAMI_CHAT_PROVIDER=anthropic" in text and "NAMI_ANTHROPIC_MODEL=claude-sonnet-5-5" in text
    assert "NAMI_CALL_MODE=free" in text and "SECRET" not in text


def _private_environ(monkeypatch):
    """load_settings() copies .env into os.environ: give it a throwaway copy so nothing leaks."""
    import os

    monkeypatch.setattr(os, "environ", {k: v for k, v in os.environ.items()
                                        if not k.startswith(("NAMI_", "OPENAI_", "ANTHROPIC_", "NVIDIA_"))})


def test_picked_brain_wins_on_restart(tmp_path, monkeypatch):
    _private_environ(monkeypatch)
    for k in ("NAMI_CHAT_PROVIDER", "NAMI_ANTHROPIC_MODEL", "NAMI_CALL_MODE", "OPENAI_API_KEY", "ANTHROPIC_API_KEY",
              "NVIDIA_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    env = tmp_path / ".env"
    env.write_text("OPENAI_API_KEY=sk-test-aaaaaaaaaaaaaaaa\nANTHROPIC_API_KEY=sk-ant-bbbbbbbbbbbbbbbb\n")
    s = load_settings(env)
    assert s.chat_provider == "openai"  # router default when nothing was picked
    save_choices(s, chat_provider="anthropic", anthropic_model="claude-haiku-5-5", call_mode="free")
    for k in ("NAMI_CHAT_PROVIDER", "NAMI_ANTHROPIC_MODEL", "NAMI_CALL_MODE", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    s2 = load_settings(env)
    assert (s2.chat_provider, s2.anthropic_model, s2.call_mode) == ("anthropic", "claude-haiku-5-5", "free")


def test_only_claude_key_picks_claude(tmp_path, monkeypatch):
    _private_environ(monkeypatch)
    for k in ("NAMI_CHAT_PROVIDER", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "NVIDIA_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    env = tmp_path / ".env"
    env.write_text("ANTHROPIC_API_KEY=sk-ant-bbbbbbbbbbbbbbbb\nNVIDIA_API_KEY=nvapi-cccccccccccccccc\n")
    assert load_settings(env).chat_provider == "anthropic"
