"""NAMI plan licence: key handling, the cloud provider, and the /api/license endpoints."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace as NS

import httpx
import pytest
from fastapi.testclient import TestClient

from nami import config as cfg
from nami.app import create_app
from nami.intelligence.providers import ChatMessage, MockProvider, ProviderError, make_provider
from nami.intelligence.providers.nami_cloud_provider import NamiCloudProvider
from nami.licensing import masked, normalize_key, plan_status, read_license_key, write_license_key

KEY = "NAMI-7K2M-Q9XA-B4CD-ZZ10"


def test_key_format_is_normalized_and_checked():
    assert normalize_key(" nami-7k2m-q9xa-b4cd-zz10 \n") == KEY
    for bad in ("", "NAMI-1234", "nami-ILOU-0000-0000-0000", "sk-live-123", KEY + "-AAAA"):
        assert normalize_key(bad) is None
    assert masked(KEY) == "NAMI-…-ZZ10" and masked(None) is None


def test_license_file_roundtrip(tmp_path):
    p = tmp_path / "data" / "license.json"
    assert read_license_key(p) is None
    write_license_key(p, KEY)
    assert read_license_key(p) == KEY
    p.write_text("{broken", encoding="utf-8")
    assert read_license_key(p) is None
    write_license_key(p, None)
    assert not p.exists()


class FakeCompletions:
    def __init__(self):
        self.calls = []

    async def create(self, **kw):
        self.calls.append(kw)
        content = json.dumps({"text": "hey Tally!", "emotion": "happy", "gesture": "wave", "intensity": 0.5})
        return NS(model="gpt-6.3-astra", choices=[NS(message=NS(content=content))],
                  usage=NS(prompt_tokens=900, completion_tokens=30))


def test_cloud_provider_sends_schema_and_hides_the_real_model_from_spend_tracking():
    fake = FakeCompletions()
    prov = NamiCloudProvider(KEY, "https://nami.example", client=NS(chat=NS(completions=fake)))
    r = asyncio.run(prov.respond("be Nami", [ChatMessage("user", "hi")]))
    kw = fake.calls[0]
    assert kw["messages"][0] == {"role": "system", "content": "be Nami"}
    assert kw["response_format"]["json_schema"]["strict"] is True
    assert r.provider == "nami-cloud" and r.model == "plan:gpt-6.3-astra"
    assert r.usage.input_tokens == 900


def test_make_provider_needs_a_licence(settings):
    with pytest.raises(ProviderError):
        make_provider("nami-cloud", settings)
    s = settings.model_copy(update={"nami_license_key": KEY})
    assert "nami-cloud" not in s.available_providers  # no website address yet
    with pytest.raises(ProviderError):
        make_provider("nami-cloud", s)
    s = s.model_copy(update={"cloud_url": "https://nami.example"})
    assert "nami-cloud" in s.available_providers
    assert make_provider("nami-cloud", s).name == "nami-cloud"


def test_plan_status_reads_only_known_fields():
    def handler(req: httpx.Request) -> httpx.Response:
        assert req.headers["authorization"] == f"Bearer {KEY}"
        assert req.url.path == "/api/ai/v1/me"
        return httpx.Response(200, json={"tier": "gamer", "status": "active", "messages_used": 3,
                                         "messages_cap": 3000, "email": "someone@example.com"})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            return await plan_status("https://nami.example/", KEY, c)

    out = asyncio.run(run())
    assert out["ok"] and out["tier"] == "gamer" and "email" not in out

    async def run401():
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(401))) as c:
            return await plan_status("https://nami.example", KEY, c)

    assert asyncio.run(run401())["ok"] is False


def test_license_endpoints_never_return_the_key(settings, monkeypatch):
    async def fake_status(url, key, client=None):
        return {"ok": True, "tier": "plus"}

    monkeypatch.setattr("nami.app.plan_status", fake_status)
    settings = settings.model_copy(update={"cloud_url": "https://nami.example"})
    with TestClient(create_app(settings, provider=MockProvider(seed=1))) as c:
        assert c.get("/api/license").json()["set"] is False
        assert c.post("/api/license", json={"key": "nope"}).status_code == 400
        r = c.post("/api/license", json={"key": KEY.lower()})
        assert r.status_code == 200
        body = r.text
        assert KEY not in body and "7K2M" not in body
        j = r.json()
        assert j["set"] and j["active_brain"] and j["plan"]["tier"] == "plus" and j["key_hint"].endswith("ZZ10")
        assert c.get("/api/config").json()["chat_provider"] == "nami-cloud"
        assert KEY not in c.get("/api/config").text
        assert read_license_key(settings.data_dir / "license.json") == KEY
        j = c.delete("/api/license").json()
        assert j["set"] is False and c.get("/api/config").json()["chat_provider"] == "openai"


def test_packaged_app_keeps_personal_files_in_the_user_folder(tmp_path, monkeypatch):
    home = tmp_path / "NAMI"
    monkeypatch.setenv("NAMI_HOME", str(home))
    for var in ("NAMI_DATA_DIR", "NAMI_LICENSE_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "NVIDIA_API_KEY",
                "NAMI_CHAT_PROVIDER"):
        monkeypatch.delenv(var, raising=False)
    assert cfg.user_root() == home
    home.mkdir()
    (home / ".env").write_text("NAMI_CLOUD_URL=https://shop.example\n", encoding="utf-8")
    write_license_key(home / "data" / "license.json", KEY)
    monkeypatch.delenv("NAMI_CLOUD_URL", raising=False)
    s = cfg.load_settings()
    assert s.data_dir == home / "data" and s.core_dir == home / "nami_core"
    assert (home / "nami_core" / "identity.md").is_file()          # editable copy made on first run
    assert not (home / "nami_core" / "user_profile.json").exists()  # personal files never shipped
    assert s.nami_license_key == KEY and s.chat_provider == "nami-cloud"
    assert s.cloud_url == "https://shop.example"


def test_licence_entered_in_settings_reaches_room_codes_and_invites(settings, monkeypatch):
    """Short codes / invites (docs/ROOMS.md) use the same website and the key entered in Settings."""
    import nami.rooms as rooms_mod

    sent: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        sent.append(req)
        return httpx.Response(200, json={"code": "FRIEND-7K2M9X", "link": "https://shop.example/i/7K2M9X"})

    real_client = httpx.Client
    monkeypatch.setattr(rooms_mod.httpx, "Client", lambda **kw: real_client(transport=httpx.MockTransport(handler)))

    async def fake_status(url, key, client=None):
        return {"ok": True, "tier": "free"}

    monkeypatch.setattr("nami.app.plan_status", fake_status)
    s = settings.model_copy(update={"cloud_url": "https://shop.example"})
    with TestClient(create_app(s, provider=MockProvider(seed=1))) as c:
        assert c.post("/api/license", json={"key": KEY}).status_code == 200
        assert c.post("/api/invites").json()["code"] == "FRIEND-7K2M9X"
        assert str(sent[-1].url) == "https://shop.example/api/invites"
        assert sent[-1].headers["authorization"] == f"Bearer {KEY}"
        c.delete("/api/license")
        c.post("/api/invites")
        assert "authorization" not in sent[-1].headers
