"""A failing brain retries once, then another brain answers (nami/intelligence/fallback.py)."""
from __future__ import annotations

import asyncio

from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.fallback import FallbackProvider
from nami.intelligence.providers import ChatMessage, MockProvider, ProviderError


class Flaky(MockProvider):
    def __init__(self, name: str, fails: int, retryable: bool = True):
        super().__init__(seed=1)
        self.name, self.fails, self.retryable, self.calls = name, fails, retryable, 0

    async def respond(self, instructions, messages):
        self.calls += 1
        if self.calls <= self.fails:
            raise ProviderError(self.name, "rate limited", retryable=self.retryable)
        r = await super().respond(instructions, messages)
        r.provider = self.name
        return r


async def no_sleep(_s):
    return None


def run(p):
    return asyncio.run(p.respond("hi", [ChatMessage("user", "hello")]))


def test_retries_once_on_a_retryable_error():
    main = Flaky("openai", fails=1)
    r = run(FallbackProvider(main, lambda cur: [], sleep=no_sleep))
    assert main.calls == 2 and r.provider == "openai" and r.fallback_from is None


def test_falls_back_to_the_next_brain():
    main, backup = Flaky("openai", fails=5), Flaky("anthropic", fails=0)
    r = run(FallbackProvider(main, lambda cur: [backup], sleep=no_sleep))
    assert r.provider == "anthropic" and r.fallback_from == "openai" and main.calls == 2


def test_non_retryable_skips_the_retry_but_still_falls_back():
    main, backup = Flaky("openai", fails=5, retryable=False), Flaky("nvidia", fails=0)
    r = run(FallbackProvider(main, lambda cur: [backup], sleep=no_sleep))
    assert main.calls == 1 and r.provider == "nvidia"


def test_raises_the_first_error_when_every_brain_fails():
    main, backup = Flaky("openai", fails=5), Flaky("anthropic", fails=5)
    try:
        run(FallbackProvider(main, lambda cur: [backup], sleep=no_sleep))
    except ProviderError as e:
        assert e.provider == "openai"
    else:
        raise AssertionError("should have raised")


def test_backups_use_only_brains_with_keys_and_never_in_mock_mode(settings):
    from nami.intelligence.fallback import backups_for
    settings.chat_provider = "openai"
    settings.anthropic_api_key, settings.nvidia_api_key = None, None
    assert backups_for(settings)("openai") == []
    settings.chat_provider = "mock"
    assert backups_for(settings)("nvidia") == []


def test_chat_reply_says_which_brain_answered(settings):
    main = Flaky("openai", fails=1)          # one retryable failure, then fine
    c = TestClient(create_app(settings, provider=main))
    r = c.post("/api/chat", json={"session_id": "s", "text": "hey"}).json()
    assert r["provider"] == "openai" and r["fallback_from"] is None and main.calls == 2


def test_health_reports_brain_and_helpers(client):
    h = client.get("/api/health").json()
    assert h["ok"] is True and h["brain"]["name"] == "mock"
    assert set(h["helpers"]) == {"minecraft", "discord", "phone"}
    assert h["helpers"]["discord"]["state"] in ("off", "error") or isinstance(h["helpers"]["discord"]["state"], str)
    assert "sk-test" not in str(h)
