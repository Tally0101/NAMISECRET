"""Application settings.

Settings come from environment variables, optionally loaded from a `.env` file
at the repository root. Secrets (API keys) are only ever read here and handed to
provider adapters; they are never returned by any API endpoint.
"""

from __future__ import annotations

import os
from pathlib import Path

from pydantic import BaseModel, Field

REPO_ROOT = Path(__file__).resolve().parents[2]


def load_dotenv(path: Path) -> None:
    """Minimal .env loader (KEY=VALUE lines). Existing env vars win."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


class Settings(BaseModel):
    openai_api_key: str | None = None
    anthropic_api_key: str | None = None

    # Text (non-realtime) conversation provider: anthropic | openai | mock
    chat_provider: str = "mock"
    anthropic_model: str = "claude-opus-5-5"
    anthropic_effort: str = "low"
    openai_chat_model: str = "gpt-5.4-mini"

    # Realtime speech-to-speech
    realtime_model: str = "gpt-realtime-2.1-mini"
    realtime_voice: str = "marin"
    realtime_vad: str = "semantic_vad"  # semantic_vad | server_vad

    # Nami's character: identity, behavior, profile, memories (see nami_core/README.md)
    core_dir: Path = Field(default=REPO_ROOT / "nami_core")
    state_defaults_path: Path = Field(default=REPO_ROOT / "nami_core" / "character_state.json")
    pricing_path: Path = Field(default=REPO_ROOT / "config" / "pricing.json")
    data_dir: Path = Field(default=REPO_ROOT / "data")
    avatars_dir: Path = Field(default=REPO_ROOT / "assets" / "avatars")
    frontend_dist: Path = Field(default=REPO_ROOT / "frontend" / "dist")

    host: str = "127.0.0.1"
    port: int = 8765

    @property
    def available_providers(self) -> list[str]:
        out = ["mock"]
        if self.anthropic_api_key:
            out.append("anthropic")
        if self.openai_api_key:
            out.append("openai")
        return out

    @property
    def realtime_available(self) -> bool:
        return bool(self.openai_api_key)


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, "") else default


def load_settings(env_file: Path | None = None) -> Settings:
    load_dotenv(env_file or REPO_ROOT / ".env")
    s = Settings(
        openai_api_key=_env("OPENAI_API_KEY"),
        anthropic_api_key=_env("ANTHROPIC_API_KEY"),
    )
    overrides = {
        "chat_provider": _env("NAMI_CHAT_PROVIDER"),
        "anthropic_model": _env("NAMI_ANTHROPIC_MODEL"),
        "anthropic_effort": _env("NAMI_ANTHROPIC_EFFORT"),
        "openai_chat_model": _env("NAMI_OPENAI_CHAT_MODEL"),
        "realtime_model": _env("NAMI_REALTIME_MODEL"),
        "realtime_voice": _env("NAMI_REALTIME_VOICE"),
        "realtime_vad": _env("NAMI_REALTIME_VAD"),
        "data_dir": _env("NAMI_DATA_DIR"),
        "host": _env("NAMI_HOST"),
        "port": _env("NAMI_PORT"),
    }
    # Voice defaults come from nami_core/voice_config.json unless .env overrides them.
    from .personality.core import (
        read_voice_config,  # local import: avoid a cycle at import time
    )

    vc = read_voice_config(s.core_dir)
    for key, value in (("realtime_model", vc.realtime_model), ("realtime_voice", vc.voice),
                       ("realtime_vad", vc.turn_detection)):
        if overrides[key] is None and value:
            overrides[key] = value
    s = s.model_copy(update={k: v for k, v in overrides.items() if v is not None})
    s.data_dir = Path(s.data_dir)
    s.port = int(s.port)
    if s.chat_provider not in s.available_providers:
        # Requested provider has no key: fall back to the best available one.
        s.chat_provider = next(
            (p for p in ("anthropic", "openai") if p in s.available_providers), "mock"
        )
    return s
