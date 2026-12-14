"""Offline mode: the local (Ollama / llama.cpp) provider and its endpoints. No real server needed."""

import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import ChatMessage, ProviderError, make_provider
from nami.intelligence.providers.base import REPLY_SCHEMA
from nami.intelligence.providers.local_provider import LIGHT_MODEL, LocalProvider, LocalStats, speed_advice

REPLY = {"reply": "hiii, just woke up!", "emotion": "happy", "intensity": 0.6, "gesture": "wave",
         "action": {"type": "none", "target": ""}}


def ollama(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def chat_ok(seen: list):
    def handler(req: httpx.Request) -> httpx.Response:
        seen.append((req.url.path, json.loads(req.content or b"{}")))
        if req.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": "qwen3.5:4b"}, {"name": "qwen3.5:2b"}]})
        return httpx.Response(200, json={
            "message": {"role": "assistant", "content": json.dumps(REPLY)},
            "load_duration": 2_000_000_000, "prompt_eval_count": 900, "prompt_eval_duration": 3_000_000_000,
            "eval_count": 40, "eval_duration": 2_000_000_000, "total_duration": 7_000_000_000})
    return handler


def test_ollama_request_and_reply():
    seen: list = []
    p = LocalProvider(client=ollama(chat_ok(seen)))
    r = asyncio.run(p.respond("You are Nami.", [ChatMessage("user", "hey")]))
    path, body = seen[0]
    assert path == "/api/chat"
    assert body["model"] == "qwen3.5:4b" and body["stream"] is False and body["think"] is False
    assert body["format"] == REPLY_SCHEMA                      # same validated JSON as the cloud brains
    assert body["messages"][0] == {"role": "system", "content": "You are Nami."}
    assert r.text == "hiii, just woke up!" and r.expression.emotion.value == "happy"
    assert r.provider == "local" and r.usage.output_tokens == 40
    assert p.last.tokens_per_s == 20.0 and round(p.last.total_ms) == 7000 and round(p.last.load_ms) == 2000


def test_plain_text_reply_still_works():
    # some Ollama versions ignore `format` with think off (ollama issue 14645)
    def handler(req):
        return httpx.Response(200, json={"message": {"content": "<think>hm</think>oh hey!! :)"}, "eval_count": 5})
    r = asyncio.run(LocalProvider(client=ollama(handler)).respond("x", [ChatMessage("user", "hi")]))
    assert r.text == "oh hey!! :)" and r.action is None


def test_errors_in_plain_words():
    def missing(req):
        return httpx.Response(404, json={"error": "model 'qwen3.5:4b' not found"})
    with pytest.raises(ProviderError, match="isn't downloaded yet"):
        asyncio.run(LocalProvider(client=ollama(missing)).respond("x", [ChatMessage("user", "hi")]))

    def down(req):
        raise httpx.ConnectError("refused")
    with pytest.raises(ProviderError, match="isn't running") as e:
        asyncio.run(LocalProvider(client=ollama(down)).respond("x", [ChatMessage("user", "hi")]))
    assert e.value.retryable
    st = asyncio.run(LocalProvider(client=ollama(down)).status())
    assert st == {"running": False, "models": [], "has_model": False}


def test_status_lists_models():
    st = asyncio.run(LocalProvider(client=ollama(chat_ok([]))).status())
    assert st["running"] and st["has_model"] and "qwen3.5:2b" in st["models"]


def test_openai_compatible_server():
    seen = []

    def handler(req):
        seen.append((req.url.path, json.loads(req.content)))
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(REPLY)}}],
                                         "usage": {"prompt_tokens": 10, "completion_tokens": 8}})
    p = LocalProvider("http://127.0.0.1:8080", "any", api="openai", client=ollama(handler))
    r = asyncio.run(p.respond("x", [ChatMessage("user", "hi")]))
    assert seen[0][0] == "/v1/chat/completions"
    assert seen[0][1]["response_format"]["json_schema"]["schema"] == REPLY_SCHEMA
    assert r.text == REPLY["reply"] and r.usage.output_tokens == 8


def test_speed_advice():
    fast = LocalStats(output_tokens=60, output_ms=3000, total_ms=4000)
    assert speed_advice(fast, "qwen3.5:4b")["verdict"] == "good"
    ok = LocalStats(output_tokens=40, output_ms=5000, total_ms=12000)
    a = speed_advice(ok, "qwen3.5:4b")
    assert a["verdict"] == "ok" and LIGHT_MODEL in a["message"]
    slow = LocalStats(output_tokens=40, output_ms=20000, total_ms=40000)
    assert speed_advice(slow, LIGHT_MODEL)["verdict"] == "slow"
    assert speed_advice(LocalStats(), "x")["verdict"] == "unknown"


def test_make_provider_local_needs_no_key(settings):
    p = make_provider("local", settings)
    assert p.name == "local" and p.model == settings.local_model
    assert "local" in settings.available_providers


def test_local_endpoints(settings, tmp_path):
    c = TestClient(create_app(settings.model_copy(update={"local_url": "http://127.0.0.1:9"})))
    st = c.get("/api/local").json()
    assert st["running"] is False and st["active"] is False
    assert any(m["id"] == "qwen3.5:2b" for m in st["suggested"])
    assert c.post("/api/local", json={"model": "rm -rf /"}).status_code == 400
    r = c.post("/api/local", json={"model": "qwen3.5:2b", "use": True})
    assert r.status_code == 200 and r.json()["active"] is True
    cfg = c.get("/api/config").json()
    assert cfg["chat_provider"] == "local" and cfg["chat_model"] == "qwen3.5:2b"
    env = (tmp_path / ".env").read_text()   # survives a restart
    assert "NAMI_CHAT_PROVIDER=local" in env and "NAMI_LOCAL_MODEL=qwen3.5:2b" in env
    # nothing running: chat says so instead of hanging
    r = c.post("/api/chat", json={"session_id": "s", "text": "hi"})
    assert r.status_code == 503 and "isn't running" in r.json()["detail"]["message"]


def test_bench_measures_two_real_replies(settings):
    seen: list = []
    p = LocalProvider(client=ollama(chat_ok(seen)))
    c = TestClient(create_app(settings, provider=p))
    r = c.post("/api/local/bench")
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["warm"]["tokens_per_s"] == 20.0 and b["advice"]["verdict"] in ("good", "ok", "slow")
    chats = [body for path, body in seen if path == "/api/chat"]
    assert len(chats) == 2 and "Nami" in chats[0]["messages"][0]["content"]   # her real prompt
    assert c.get("/api/local").json()["bench"]["model"] == "qwen3.5:4b"
