from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.config import REPO_ROOT, Settings
from nami.intelligence.providers import MockProvider
from nami.voice.realtime import RealtimeSessionFactory


class FakeSecret:
    def __init__(self, value: str, expires_at: int):
        self.value = value
        self.expires_at = expires_at


class FakeMinter:
    def __init__(self):
        self.calls: list[dict] = []

    async def create(self, **kwargs):
        self.calls.append(kwargs)
        return FakeSecret("ek_test_123", 1_900_000_000)


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        openai_api_key="sk-test-SECRET",
        anthropic_api_key=None,
        chat_provider="mock",
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "no-dist",
        personality_path=REPO_ROOT / "config" / "nami_personality.md",
        state_defaults_path=REPO_ROOT / "config" / "character_state.json",
        pricing_path=REPO_ROOT / "config" / "pricing.json",
    )


@pytest.fixture
def minter() -> FakeMinter:
    return FakeMinter()


@pytest.fixture
def client(settings: Settings, minter: FakeMinter) -> TestClient:
    rt = RealtimeSessionFactory(settings.openai_api_key, settings.realtime_model,
                                settings.realtime_voice, settings.realtime_vad, minter=minter)
    app = create_app(settings, provider=MockProvider(seed=1), realtime=rt)
    return TestClient(app)
