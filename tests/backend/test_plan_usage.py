"""NAMI plan for every AI feature: voice relay, screen looks, purposes, and the free-brain fallback."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace as NS

import httpx
import openai
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import ChatMessage, MockProvider, ProviderError
from nami.intelligence.providers.nami_cloud_provider import NamiCloudProvider, PlanAllowanceError
from nami.intelligence.providers.nami_cloud_vision import CloudLook

KEY = "NAMI-7K2M-Q9XA-B4CD-ZZ10"
CLOUD = "https://nami.example"


def openai_client(handler) -> openai.AsyncOpenAI:
    return openai.AsyncOpenAI(api_key=KEY, base_url=f"{CLOUD}/api/ai/v1", max_retries=0,
                              default_headers={"X-NAMI-Purpose": "chat"},
                              http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)))


def reply(text="hey!"):
    content = json.dumps({"text": text, "emotion": "happy", "gesture": "none", "intensity": 0.4})
    return {"id": "c1", "object": "chat.completion", "created": 1, "model": "gpt-6.2-sol",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}}


def test_purpose_header_tags_minecraft_and_game_talk():
    seen = []

    def handler(req: httpx.Request):
        seen.append(req.headers["x-nami-purpose"])
        return httpx.Response(200, json=reply())

    prov = NamiCloudProvider(KEY, CLOUD, client=openai_client(handler))
    asyncio.run(prov.respond("be Nami", [ChatMessage("user", "hi")]))
    asyncio.run(prov.tagged("minecraft").respond("be Nami", [ChatMessage("user", "mine")]))
    asyncio.run(prov.tagged("game").respond("be Nami", [ChatMessage("user", "gg")]))
    assert seen == ["chat", "minecraft", "game"]
    assert prov.tagged("minecraft") is prov.tagged("minecraft")


def test_used_up_plan_falls_back_to_the_free_brain_and_says_so_once():
    def handler(req):
        return httpx.Response(429, json={"error": {"message": "used up", "type": "nami_error", "code": "allowance_used"}})

    free = MockProvider(seed=1)
    prov = NamiCloudProvider(KEY, CLOUD, client=openai_client(handler), fallback=lambda: free)
    r = asyncio.run(prov.respond("be Nami", [ChatMessage("user", "hi")]))
    assert r.provider == "mock"
    assert prov.notice and "free brain" in prov.notice
    prov.notice = None
    asyncio.run(prov.respond("be Nami", [ChatMessage("user", "again")]))
    assert prov.notice is None  # not on every message

    # no free brain at all: a clear message that says what to do
    lone = NamiCloudProvider(KEY, CLOUD, client=openai_client(handler), fallback=lambda: None)
    try:
        asyncio.run(lone.respond("be Nami", [ChatMessage("user", "hi")]))
        raise AssertionError("expected an error")
    except ProviderError as e:
        assert "Offline brain" in str(e) and not isinstance(e, PlanAllowanceError)


def test_rate_limit_is_not_mistaken_for_a_used_up_plan():
    def handler(req):
        return httpx.Response(429, json={"error": {"message": "slow", "type": "nami_error", "code": "rate_limited"}})

    prov = NamiCloudProvider(KEY, CLOUD, client=openai_client(handler), fallback=lambda: MockProvider(seed=1))
    try:
        asyncio.run(prov.respond("be Nami", [ChatMessage("user", "hi")]))
        raise AssertionError("expected an error")
    except ProviderError as e:
        assert e.retryable and "too many requests" in str(e)


def test_cloud_screen_look_sends_the_picture_as_screen_and_skips_local_spend():
    sent = {}

    def handler(req: httpx.Request):
        sent["purpose"] = req.headers["x-nami-purpose"]
        sent["body"] = json.loads(req.content)
        body = reply()
        body["choices"][0]["message"]["content"] = json.dumps({"seen": "a boss fight", "game": "FF7", "speak": True, "line": "go!"})
        return httpx.Response(200, json=body)

    c = openai_client(handler).with_options(default_headers={"X-NAMI-Purpose": "screen"})
    look = asyncio.run(CloudLook(KEY, CLOUD, client=c).look("sys", "what now?", "data:image/jpeg;base64,AAAA", {"type": "object"}))
    assert sent["purpose"] == "screen"
    assert sent["body"]["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/jpeg")
    assert look.seen == "a boss fight" and look.model.startswith("plan:")


def plan_app(settings, handler):
    s = settings.model_copy(update={"cloud_url": CLOUD, "nami_license_key": KEY, "openai_api_key": None})
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return create_app(s, provider=MockProvider(seed=1), plan_http=http)


def test_plan_voice_call_is_minted_relayed_and_ticked_by_the_website(settings):
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request):
        seen.append(req)
        assert req.headers["authorization"] == f"Bearer {KEY}"
        if req.url.path == "/api/ai/v1/realtime/client_secrets":
            sess = json.loads(req.content)["session"]
            assert sess["instructions"] and sess["type"] == "realtime"
            return httpx.Response(200, json={"nami_call": "vc_" + "a" * 32, "expires_at": 99,
                                             "model": "gpt-realtime-2.1-mini", "voice": "marin", "minutes_left": 19})
        if req.url.path == "/api/ai/v1/realtime/calls":
            assert req.url.params["nami_call"] == "vc_" + "a" * 32 and req.content.startswith(b"v=0")
            return httpx.Response(201, text="v=0\r\nanswer", headers={"content-type": "application/sdp"})
        if req.url.path == "/api/ai/v1/realtime/minutes":
            ended = json.loads(req.content)["ended"]
            return httpx.Response(200, json={"ended": ended, "minutes_left": 0 if ended else 1,
                                             "end_in_seconds": None if ended else 60})
        return httpx.Response(404)

    with TestClient(plan_app(settings, handler)) as c:
        assert c.get("/api/config").json()["realtime_available"] is True
        s = c.post("/api/realtime/session", json={"session_id": "v1"}).json()
        assert s["plan"] is True and s["calls_url"].startswith("/api/realtime/plan/calls?nami_call=vc_")
        assert s["model"] == "plan:gpt-realtime-2.1-mini" and s["minutes_left"] == 19
        assert KEY not in json.dumps(s)
        r = c.post(s["calls_url"], content=b"v=0\r\noffer", headers={"Content-Type": "application/sdp"})
        assert r.status_code == 201 and r.text.startswith("v=0")
        t = c.post("/api/realtime/plan/minutes", json={"nami_call": s["client_secret"]}).json()
        assert t == {"ended": False, "minutes_left": 1, "end_in_seconds": 60}
        assert c.post("/api/realtime/plan/minutes", json={"nami_call": s["client_secret"], "ended": True}).json()["ended"]
        assert c.post("/api/realtime/plan/minutes", json={"nami_call": "../../x"}).status_code == 422


def test_used_up_voice_time_answers_429_so_the_app_can_use_the_free_call(settings):
    def handler(req):
        return httpx.Response(429, json={"error": {"code": "allowance_voice", "message": "voice used up"}})

    with TestClient(plan_app(settings, handler)) as c:
        r = c.post("/api/realtime/session", json={"session_id": "v2"})
        assert r.status_code == 429 and r.json()["detail"]["code"] == "allowance_voice"
