from __future__ import annotations

import shutil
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


SHARED_CORE = ("identity.md", "personality.md", "behavior.md", "dialogue_examples.json",
               "preferences.json", "character_state.json", "voice_config.json")


@pytest.fixture(autouse=True)
def no_real_moderation(monkeypatch):
    """Tests never call OpenAI moderation (the test settings carry a fake OpenAI key)."""
    import nami.app
    monkeypatch.setattr(nami.app, "make_moderator", lambda _settings: None)


@pytest.fixture
def core_dir(tmp_path: Path) -> Path:
    """The shipped shared core files plus the *example* personal files, so tests
    never depend on (or leak) the real user's profile and memories."""
    d = tmp_path / "nami_core"
    d.mkdir()
    src = REPO_ROOT / "nami_core"
    for name in SHARED_CORE:
        shutil.copy(src / name, d / name)
    for name in ("user_profile", "shared_memories"):
        shutil.copy(src / f"{name}.example.json", d / f"{name}.json")
    return d


@pytest.fixture
def settings(tmp_path: Path, core_dir: Path) -> Settings:
    return Settings(
        openai_api_key="sk-test-SECRET",
        anthropic_api_key=None,
        chat_provider="mock",
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "no-dist",
        core_dir=core_dir,
        state_defaults_path=REPO_ROOT / "nami_core" / "character_state.json",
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
