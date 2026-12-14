"""Application settings.

Settings come from environment variables, optionally loaded from a `.env` file
at the repository root. Secrets (API keys) are only ever read here and handed to
provider adapters; they are never returned by any API endpoint.
"""

from __future__ import annotations

import os
import re
import shutil
import sys
from pathlib import Path

from pydantic import BaseModel, Field

# Where the shipped files are (nami_core/, config/, frontend/dist). In a source checkout
# that's the repo; in the packaged app (PyInstaller, see packaging/) it's the unpacked
# bundle. NAMI_RESOURCE_DIR overrides both.
FROZEN = bool(getattr(sys, "frozen", False))
_BUNDLE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[2]))
REPO_ROOT = Path(os.environ.get("NAMI_RESOURCE_DIR") or (_BUNDLE if FROZEN else Path(__file__).resolve().parents[2]))


def user_root() -> Path:
    """Where the player's own files live: .env, data/, license, their avatars and rooms.

    Source checkout: the repo (as before). Packaged app: NAMI_HOME (the desktop shell sets
    it to the app-data folder) or %APPDATA%/NAMI, so an update never touches personal data.
    """
    home = os.environ.get("NAMI_HOME")
    if home:
        return Path(home)
    if not FROZEN:
        return REPO_ROOT
    base = os.environ.get("APPDATA") or str(Path.home() / ".local" / "share")
    return Path(base) / "NAMI"


def prepare_user_root(root: Path) -> None:
    """Packaged app, first run: make the user folders and an editable copy of nami_core/
    (personal files such as user_profile.json are never shipped; players add their own)."""
    if root == REPO_ROOT:
        return
    for sub in ("data", "avatars", "rooms", "animations"):
        (root / sub).mkdir(parents=True, exist_ok=True)
    core = root / "nami_core"
    if not core.is_dir() and (REPO_ROOT / "nami_core").is_dir():
        # never copy a developer's personal files, even when running from a checkout
        shutil.copytree(REPO_ROOT / "nami_core", core, ignore=shutil.ignore_patterns(
            "user_profile.json", "shared_memories.json", "conversation_history.json"))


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
    nvidia_api_key: str | None = None
    elevenlabs_api_key: str | None = None
    # NAMI Plus / Gamer plan: the licence key from the website (sent only to cloud_url)
    nami_license_key: str | None = None
    # Stream co-host: read YouTube live chat (Twitch chat needs no key)
    youtube_api_key: str | None = None
    # Discord voice calls: Nami's own bot account (Developer Portal -> Bot -> Reset Token)
    discord_bot_token: str | None = None
    # "Playing with Nami" Discord status: the Discord application whose name shows ("Playing NAMI").
    # Not a secret. Empty = use the bot application from DISCORD_BOT_TOKEN when there is one.
    discord_app_id: str | None = None
    # The NAMI website: Discord status button and share links on photos and clips (None = no link)
    site_url: str | None = None

    # Text (non-realtime) conversation provider: anthropic | openai | nvidia | local | mock
    chat_provider: str = "mock"
    anthropic_model: str = "claude-opus-5-5"
    anthropic_effort: str = "low"
    openai_chat_model: str = "gpt-5.4-mini"
    nvidia_chat_model: str = "nvidia/nemotron-3.5-super-vl-120b-a12b"
    nvidia_reasoning_effort: str = "none"  # none | low | high (none = fastest replies)
    # NVIDIA model that looks at game frames (Nemotron VL reads images; free endpoint)
    nvidia_vision_model: str = "nvidia/nemotron-3.5-super-vl-120b-a12b"
    # Offline mode: a model on this PC. "ollama" (default) or "openai" (llama.cpp llama-server, LM Studio)
    local_url: str = "http://127.0.0.1:11434"
    local_model: str = "qwen3.5:4b"
    local_api: str = "ollama"
    local_ctx: int = 8192
    # Free voice calls: local speech-to-text (faster-whisper model name, CPU int8)
    stt_model: str = "base.en"

    # Voice for text-chat replies: "piper:<voice>", "elevenlabs:<voice_id>" or "browser"
    tts_voice: str = "piper:en_US-hfc_female-medium"

    # Realtime speech-to-speech
    realtime_model: str = "gpt-realtime-2.1-mini"
    realtime_voice: str = "marin"
    realtime_vad: str = "semantic_vad"  # semantic_vad | server_vad

    # Nami's character: identity, behavior, profile, memories (see nami_core/README.md)
    core_dir: Path = Field(default=REPO_ROOT / "nami_core")
    state_defaults_path: Path = Field(default=REPO_ROOT / "nami_core" / "character_state.json")
    router_path: Path = Field(default=REPO_ROOT / "config" / "router.json")
    pricing_path: Path = Field(default=REPO_ROOT / "config" / "pricing.json")
    data_dir: Path = Field(default=REPO_ROOT / "data")
    avatars_dir: Path = Field(default=REPO_ROOT / "assets" / "avatars")
    # extra rooms (user-supplied 3D models, may carry their own licences; git-ignored)
    rooms_dir: Path = Field(default=REPO_ROOT / "assets" / "rooms")
    animations_dir: Path = Field(default=REPO_ROOT / "assets" / "animations")
    frontend_dist: Path = Field(default=REPO_ROOT / "frontend" / "dist")

    # Spending limits (estimated USD). None = no limit. "off" in .env disables one.
    daily_limit_usd: float | None = 5.0
    monthly_limit_usd: float | None = 40.0

    # The .env file keys are read from (and that the welcome screen saves keys to).
    # None = next to data_dir (the repo root in a checkout).
    env_path: Path | None = None

    # NAMI website (room short codes, friend invites; docs/ROOMS.md). None = not live yet.
    cloud_url: str | None = None

    host: str = "127.0.0.1"
    port: int = 8765
    # Phone companion server (off until switched on in the app; home network only)
    phone_port: int = 8766

    @property
    def available_providers(self) -> list[str]:
        out = ["mock"]
        if self.anthropic_api_key:
            out.append("anthropic")
        if self.openai_api_key:
            out.append("openai")
        if self.nvidia_api_key:
            out.append("nvidia")
        if self.nami_license_key and self.cloud_url:
            out.append("nami-cloud")
        out.append("local")  # offline mode needs no key (the app checks the local server is running)
        return out

    @property
    def plan_voice_available(self) -> bool:
        """Live voice through the NAMI plan (the website holds the voice key)."""
        return bool(self.nami_license_key and self.cloud_url)

    @property
    def realtime_available(self) -> bool:
        return bool(self.openai_api_key) or self.plan_voice_available


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, "") else default


# Keys the player can paste in the app (welcome screen): provider -> .env name
KEY_ENV = {"nvidia": "NVIDIA_API_KEY", "openai": "OPENAI_API_KEY", "anthropic": "ANTHROPIC_API_KEY"}
_KEY_CHARS = re.compile(r"^[A-Za-z0-9_\-.]{16,256}$")


class BadKeyError(ValueError):
    """A pasted key that can't be right (wrong characters, too short): message is for the player."""


def env_file_of(settings: Settings) -> Path:
    return Path(settings.env_path) if settings.env_path else Path(settings.data_dir).parent / ".env"


def _set_env_lines(path: Path, values: dict[str, str]) -> None:
    """Replace or append KEY=VALUE lines, keeping every other line (comments too)."""
    lines = path.read_text(encoding="utf-8").splitlines() if path.is_file() else []
    left = dict(values)
    out = []
    for raw in lines:
        name = raw.split("=", 1)[0].strip() if "=" in raw and not raw.lstrip().startswith("#") else None
        if name in left:
            out.append(f"{name}={left.pop(name)}")
        else:
            out.append(raw)
    out += [f"{k}={v}" for k, v in left.items()]
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text("\n".join(out) + "\n", encoding="utf-8")
    tmp.replace(path)


def save_api_key(settings: Settings, provider: str, key: str) -> None:
    """Store a key the player pasted in the app: in .env (git-ignored, read only by this module)
    and in the running settings, and make that provider the chat brain. Never echoed back."""
    if provider not in KEY_ENV:
        raise BadKeyError(f"NAMI can't use a key for '{provider}'.")
    key = key.strip()
    if not _KEY_CHARS.match(key):
        raise BadKeyError("That doesn't look like an API key. Copy the whole key and paste it again.")
    _set_env_lines(env_file_of(settings), {KEY_ENV[provider]: key, "NAMI_CHAT_PROVIDER": provider})
    setattr(settings, f"{provider}_api_key", key)
    settings.chat_provider = provider


def load_settings(env_file: Path | None = None) -> Settings:
    home = user_root()
    prepare_user_root(home)
    env_file = env_file or home / ".env"
    load_dotenv(env_file)
    from .licensing import read_license_key  # local import: licensing imports nothing from here

    s = Settings(
        openai_api_key=_env("OPENAI_API_KEY"),
        anthropic_api_key=_env("ANTHROPIC_API_KEY"),
        nvidia_api_key=_env("NVIDIA_API_KEY"),
        elevenlabs_api_key=_env("ELEVENLABS_API_KEY"),
        youtube_api_key=_env("YOUTUBE_API_KEY"),
        nami_license_key=_env("NAMI_LICENSE_KEY"),
        env_path=env_file,
        discord_bot_token=_env("DISCORD_BOT_TOKEN"),
        discord_app_id=_env("NAMI_DISCORD_APP_ID"),
        site_url=_env("NAMI_SITE_URL"),
    )
    if home != REPO_ROOT:  # packaged app: personal files live in the user folder
        s = s.model_copy(update={
            "core_dir": home / "nami_core", "state_defaults_path": home / "nami_core" / "character_state.json",
            "data_dir": home / "data", "avatars_dir": home / "avatars",
            "rooms_dir": home / "rooms", "animations_dir": home / "animations"})
    overrides = {
        "chat_provider": _env("NAMI_CHAT_PROVIDER"),
        "anthropic_model": _env("NAMI_ANTHROPIC_MODEL"),
        "anthropic_effort": _env("NAMI_ANTHROPIC_EFFORT"),
        "openai_chat_model": _env("NAMI_OPENAI_CHAT_MODEL"),
        "nvidia_chat_model": _env("NAMI_NVIDIA_CHAT_MODEL"),
        "nvidia_reasoning_effort": _env("NAMI_NVIDIA_REASONING_EFFORT"),
        "nvidia_vision_model": _env("NAMI_NVIDIA_VISION_MODEL"),
        "stt_model": _env("NAMI_STT_MODEL"),
        "local_url": _env("NAMI_LOCAL_URL"),
        "local_model": _env("NAMI_LOCAL_MODEL"),
        "local_api": _env("NAMI_LOCAL_API"),
        "local_ctx": _env("NAMI_LOCAL_CTX"),
        "tts_voice": _env("NAMI_TTS_VOICE"),
        "realtime_model": _env("NAMI_REALTIME_MODEL"),
        "realtime_voice": _env("NAMI_REALTIME_VOICE"),
        "realtime_vad": _env("NAMI_REALTIME_VAD"),
        "data_dir": _env("NAMI_DATA_DIR"),
        "host": _env("NAMI_HOST"),
        "port": _env("NAMI_PORT"),
        "phone_port": _env("NAMI_PHONE_PORT"),
        "cloud_url": _env("NAMI_CLOUD_URL"),
    }
    # Model choices come from config/router.json unless .env overrides them.
    from .intelligence.router import (
        Router,  # local import: avoid a cycle at import time
    )

    router = Router.load(s.router_path)
    chat = router.route("chat")
    if chat.provider == "openai" and overrides["openai_chat_model"] is None:
        overrides["openai_chat_model"] = chat.model
    if chat.provider == "anthropic" and overrides["anthropic_model"] is None:
        overrides["anthropic_model"] = chat.model
    if chat.provider == "nvidia" and overrides["nvidia_chat_model"] is None:
        overrides["nvidia_chat_model"] = chat.model
    if chat.provider == "local" and overrides["local_model"] is None:
        overrides["local_model"] = chat.model
    if overrides["chat_provider"] is None and chat.provider in ("openai", "anthropic", "nvidia", "local"):
        overrides["chat_provider"] = chat.provider
    voice = router.route("voice")
    if voice.provider == "openai-realtime" and overrides["realtime_model"] is None:
        overrides["realtime_model"] = voice.model

    # Voice defaults come from nami_core/voice_config.json unless .env overrides them.
    from .personality.core import (
        read_voice_config,  # local import: avoid a cycle at import time
    )

    vc = read_voice_config(s.core_dir)
    for key, value in (("realtime_model", vc.realtime_model), ("realtime_voice", vc.voice),
                       ("realtime_vad", vc.turn_detection)):
        if overrides[key] is None and value:
            overrides[key] = value
    for key, env in (("daily_limit_usd", "NAMI_DAILY_LIMIT_USD"), ("monthly_limit_usd", "NAMI_MONTHLY_LIMIT_USD")):
        raw = _env(env)
        if raw is not None:
            overrides[key] = "off" if raw.strip().lower() in ("off", "none", "no") else float(raw)
    s = s.model_copy(update={k: v for k, v in overrides.items() if v is not None})
    for key in ("daily_limit_usd", "monthly_limit_usd"):
        if getattr(s, key) == "off":
            setattr(s, key, None)
    s.data_dir = Path(s.data_dir)
    if not s.nami_license_key:  # entered in Settings → NAMI plan
        s.nami_license_key = read_license_key(s.data_dir / "license.json")
    s.port = int(s.port)
    s.phone_port = int(s.phone_port)
    s.local_ctx = int(s.local_ctx)
    if s.chat_provider not in s.available_providers:
        # Requested provider has no key: fall back to the best available one.
        s.chat_provider = next(
            (p for p in ("nami-cloud", "openai", "anthropic", "nvidia") if p in s.available_providers), "mock"
        )
    return s
