"""FastAPI application: a modular monolith wiring all backend subsystems.

Run: `uv run python -m nami` from backend/ (see README).
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
import time
import uuid
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .companions import BUILTIN_ID, CompanionStore, personality_for, register_companions
from .config import (
    ANTHROPIC_MODELS,
    REPO_ROOT,
    BadKeyError,
    Settings,
    load_settings,
    save_api_key,
    save_choices,
)
from .decor import ROOM_PATTERN as DECOR_ROOM_PATTERN
from .decor import DecorLayout, DecorStore
from .duo import DuoStore, Speaker, duo_history, duo_note, follow_up_note, register_duo, who_first
from .desk import register_desk
from .everyday import Everyday
from .everyday import make_router as everyday_router
from .expression import CharacterState, StateConfig, classify_text, validate_expression
from .gaming.agent import GamerAgent
from .gaming.library import GameLibrary, LibraryError
from .gaming.luanti import token_ok as luanti_token_ok
from .gaming.minecraft import McSettings, MinecraftAgent, MinecraftError
from .gaming.reactions import load_profiles as load_reaction_profiles
from .gaming.talk import GameTalk
from .gaming.winapi import desktop as windows_desktop
from .intelligence.providers import (
    ChatMessage,
    ChatProvider,
    ProviderError,
    make_provider,
)
from .intelligence.providers.anthropic_vision import AnthropicLook, AnthropicPolicy
from .intelligence.providers.nvidia_vision import NvidiaLook, NvidiaPolicy
from .intelligence.providers.nami_cloud_vision import CloudLook, CloudPolicy
from .intelligence.providers.openai_vision import OpenAILook, OpenAIPolicy
from .intelligence.router import Router
from .app_update import AppUpdate
from .licensing import masked, normalize_key, plan_status, write_license_key
from .life import Life, life_router
from .life.journal import JOURNAL_TASK
from .memory import ConversationStore
from .memory.facts import MemoryError_, MemoryStore, format_for_prompt
from .language import LanguageStore, whisper_model_for
from .mods import ModStore, register_mods
from .personality import CoreCache
from .personality import build_instructions as compose_instructions
from .phone_push import PhoneNotifier, reminder_line
from .phone_tls import PhoneTls
from .phone import (
    PhoneHub,
    PhoneServer,
    build_phone_app,
    continuity_note,
    register_phone,
)
from .play.recap import RecapStore, Renderer, register_recap
from .play.routes import PlayDeps, register_play
from .rooms import CloudClient, register_rooms

from .offline import register_offline

from .play.share_routes import register_share
from .scene import SceneReport, SceneStatus, validate_action
from .screen import SCREEN_SCHEMA, ScreenError, ScreenWatch
from .coach import Coach
from .workshop import Workshop, register_workshop
from .safety import CRISIS_REPLY, AgeGate, CrisisCheck, DisclosureClock, SafetyLedger
from .safety.routes import register_safety
from .telemetry.budget import BudgetExceeded, Limits, SpendLedger
from .telemetry.consent import Consent
from .telemetry.crash import CrashReporter
from .telemetry.routes import register_telemetry
from .telemetry.usage import UsageCounter
from .telemetry.costs import CostBook, UsageReport, realtime_usage_from_response_done
from .voice.discord_call import DiscordCall, DiscordError
from .voice.plan_voice import PlanVoice
from .voice.realtime import RealtimeSessionFactory, build_session_config
from .voice.stt import LocalTranscriber, SttError, Transcriber
from .voice.own_voice import read_own_voice
from .voice.tts import ELEVENLABS_MODEL, TtsError, TtsService
from .voice.wake import PAUSE_REASONS, WakeService
from .world import WorldState, load_world, save_world

log = logging.getLogger("nami")

ALLOWED_ORIGINS = [
    "http://localhost:5173", "http://127.0.0.1:5173",  # Vite dev server
    "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",  # Tauri
]
# Host names the local API answers to. Checking the Host header stops "DNS rebinding": a website
# that points its own domain at 127.0.0.1 would otherwise pass the Origin check below (its Origin
# and Host match each other) and could read memories or start paid sessions. "testserver" is the
# name FastAPI's TestClient uses; it is not a registrable domain, so no website can use it.
LOCAL_HOSTNAMES = frozenset({"127.0.0.1", "localhost", "::1", "testserver"})
HISTORY_TURNS = 16  # recent turns sent to text providers (not the whole log)
APP_VERSION = "0.1.0"


def make_moderator(settings: Settings):
    """The crisis check's second layer: OpenAI moderation when there's an OpenAI key (free)."""
    if not settings.openai_api_key:
        return None
    from .intelligence.providers.openai_moderation import OpenAIModeration
    return OpenAIModeration(settings.openai_api_key)


class LanguageIn(BaseModel):
    language: str = Field(pattern=r"^[a-z]{2}$")


class AppUpdateIn(BaseModel):
    version: str = Field(max_length=40)
    notes: str | None = Field(default=None, max_length=4000)


class ChatIn(BaseModel):
    session_id: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=4000)


class TurnIn(BaseModel):
    session_id: str = Field(min_length=1, max_length=64)
    role: str = Field(pattern=r"^(user|assistant)$")
    text: str = Field(min_length=1, max_length=8000)
    channel: str = Field(default="voice", pattern=r"^(voice|text)$")


class WakeIn(BaseModel):
    enabled: bool | None = None
    sensitivity: float | None = Field(default=None, ge=0, le=1)


class WakePauseIn(BaseModel):
    reason: Literal[PAUSE_REASONS]  # type: ignore[valid-type]
    on: bool


class TtsIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    voice: str = Field(min_length=1, max_length=120)
    session_id: str | None = None


class TtsDownloadIn(BaseModel):
    voice: str = Field(min_length=1, max_length=120)


class UsageIn(BaseModel):
    session_id: str = Field(min_length=1, max_length=64)
    model: str = Field(max_length=100)
    usage: dict


class TextIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class MemoryIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    category: str = "general"
    kind: str = "fact"


class MemoryPatch(BaseModel):
    text: str | None = Field(default=None, min_length=1, max_length=1000)
    category: str | None = None
    kind: str | None = None
    status: str | None = None
    pinned: bool | None = None


class ForgetAllIn(BaseModel):
    # The panel sends this exact phrase after the player confirms, so a stray request can't wipe her memory.
    confirm: Literal["forget everything"]
    keep_pinned: bool = False
    conversation_log: bool = False


class LimitsIn(BaseModel):
    daily_usd: float | None = Field(default=None, ge=0, le=10_000)
    monthly_usd: float | None = Field(default=None, ge=0, le=100_000)


class ConfigIn(BaseModel):
    """Settings picks. Each one is optional and remembered in .env."""
    chat_provider: str | None = None
    anthropic_model: str | None = None
    call_mode: str | None = None  # auto | live | free


class PlanTickIn(BaseModel):
    nami_call: str = Field(pattern=r"^vc_[A-Za-z0-9]{8,40}$")
    ended: bool = False


class LicenseIn(BaseModel):
    key: str = Field(max_length=64)
class ApiKeyIn(BaseModel):
    provider: str = Field(max_length=20)
    key: str = Field(max_length=300)


class ProfileNameIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class EmulatorIn(BaseModel):
    kind: str = Field(max_length=20)
    exe: str = Field(max_length=500)


class KeysIn(BaseModel):
    kind: str = Field(max_length=20)
    keys: dict[str, str]


class GameIn(BaseModel):
    path: str = Field(max_length=500)
    emulator: str = Field(max_length=20)
    title: str | None = Field(default=None, max_length=80)


class GameStartIn(BaseModel):
    game_id: str | None = Field(default=None, max_length=60)
    text: str | None = Field(default=None, max_length=400)   # "play ff7": pick the game from words
    launch: bool = True
    goal: str | None = Field(default=None, max_length=200)


class GoalIn(BaseModel):
    goal: str | None = Field(default=None, max_length=200)


class PressIn(BaseModel):
    game_id: str | None = Field(default=None, max_length=60)
    button: str = Field(max_length=20)


class SetupIn(BaseModel):
    done: bool


class BrowseIn(BaseModel):
    what: str = Field(pattern="^(emulator|game)$")


class MomentIn(BaseModel):
    game: str = Field(pattern="^(rally|console|room|notice|trivia|rhythm|cards|knowme|watch|garden)$")
    kind: str = Field(max_length=40)
    detail: str = Field(max_length=300)
    important: bool = False
    session_id: str | None = Field(default=None, max_length=64)


class ResultIn(BaseModel):
    game: str = Field(pattern="^(rally|console)$")
    summary: str = Field(min_length=3, max_length=300)
    # who won, from Nami's side (moods + friendship points); optional for older frontends
    outcome: str | None = Field(default=None, pattern="^(nami_won|nami_lost|together_won|together_lost|draw)$")


class McConnectIn(BaseModel):
    host: str = Field(default="127.0.0.1", max_length=253)
    port: int = Field(default=25565, ge=1, le=65535)
    owner: str = Field(default="", max_length=20)
    username: str = Field(default="Nami", min_length=1, max_length=20)
    version: str | None = Field(default=None, max_length=12, pattern=r"^[0-9.]+$")
    game: Literal["minecraft", "luanti"] = "minecraft"


class LuantiInstallIn(BaseModel):
    folder: str | None = Field(default=None, max_length=400)


class LuantiLinkIn(BaseModel):
    events: list[dict] | None = Field(default=None, max_length=300)


class McTalkIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class McSharingIn(BaseModel):
    on: bool


class McDoIn(BaseModel):
    command: str = Field(min_length=1, max_length=80)


class McChallengeIn(BaseModel):
    op: str = Field(pattern="^(start|end|tally_done|split|finished|found)$")
    kind: str | None = Field(default=None, pattern="^(blueprint|hide_seek|protect|speedrun|hardcore)$")
    blueprint: str | None = Field(default=None, max_length=20)
    role: str | None = Field(default=None, pattern="^(nami_hides|nami_seeks)$")


class DcJoinIn(BaseModel):
    channel_id: str | None = Field(default=None, pattern=r"^[0-9]{5,25}$")


class DcModeIn(BaseModel):
    mode: str = Field(pattern="^(name|chatty)$")


class DcIgnoreIn(BaseModel):
    user_id: str = Field(pattern=r"^[0-9]{5,25}$")
    on: bool = True


class ScreenLookIn(BaseModel):
    image: str = Field(min_length=30, max_length=2_100_000)
    session_id: str | None = Field(default=None, max_length=64)


class ScreenStartIn(BaseModel):
    mode: str = Field(default="game", pattern="^(game|watch)$")   # watch = watch party
    game: str | None = Field(default=None, pattern="^[a-z0-9_]{2,30}$")  # reaction profile, or auto


class ScreenGameIn(BaseModel):
    game: str = Field(pattern="^[a-z0-9_]{2,30}$")


class CoachSettingsIn(BaseModel):
    recap: bool | None = None
    no_spoilers: bool | None = None


class SessionIn(BaseModel):
    session_id: str | None = Field(default=None, max_length=64)


def host_is_local(host_header: str | None, allowed: frozenset[str] | set[str] = LOCAL_HOSTNAMES) -> bool:
    """True when the Host header names this PC's loopback (any port), e.g. 127.0.0.1:8765."""
    if not host_header:
        return False
    h = host_header.strip().lower()
    if h.startswith("["):  # [::1]:8765
        end = h.find("]")
        if end < 0:
            return False
        h = h[1:end]
    elif h.count(":") == 1:
        h = h.split(":", 1)[0]
    return h.rstrip(".") in allowed


def create_app(settings: Settings | None = None, *, provider: ChatProvider | None = None,
               realtime: RealtimeSessionFactory | None = None,
               tts: TtsService | None = None, game_desktop=None, game_policy=None,
               stt: Transcriber | None = None, screen_looker=None, minecraft_spawn=None,
               discord_spawn=None, wake: WakeService | None = None, plan_http=None) -> FastAPI:
    settings = settings or load_settings()
    language = LanguageStore(settings.data_dir / "language.json")
    mods = ModStore(settings.data_dir)

    def build_instructions(*args, **kwargs) -> str:
        """Every prompt gets the player's language rule and (fenced, before the ground rules)
        the flavour lines of enabled mods."""
        kwargs.setdefault("language", language.code)
        kwargs.setdefault("mod_notes", mods.prompt_notes())
        return compose_instructions(*args, **kwargs)

    core = CoreCache(settings.core_dir)
    core.get()  # fail fast at startup if nami_core/ is broken
    memories = MemoryStore(settings.data_dir / "nami.sqlite3")
    synced = {"fingerprint": None}

    def current_core():
        """Core files (hot-reloaded); keeps the memory table in step with shared_memories.json."""
        nc = core.get()
        if synced["fingerprint"] != nc.personality.fingerprint:
            memories.sync_core(nc.memories)
            synced["fingerprint"] = nc.personality.fingerprint
        return nc

    current_core()
    companions = CompanionStore(settings.data_dir / "companions", settings.avatars_dir)

    def persona():
        """Who is talking: Nami (nami_core/) or the custom companion the player made and picked."""
        nc = current_core()
        c = companions.active_companion()
        return personality_for(c, nc) if c else nc.personality

    duo = DuoStore(settings.data_dir / "companions")

    def persona_of(cid: str):
        """Personality of Nami or of one companion (duo mode needs both, not just the active one)."""
        nc = current_core()
        c = companions.get(cid) if cid != BUILTIN_ID else None
        return personality_for(c, nc) if c else nc.personality

    def speaker_of(cid: str) -> Speaker:
        c = companions.get(cid) if cid != BUILTIN_ID else None
        if c:
            return Speaker(c.id, c.name, c.tagline)
        return Speaker(BUILTIN_ID, current_core().personality.name, "the original NAMI companion")

    def duo_partner() -> str | None:
        """The second companion on stage, if duo mode is on and still makes sense."""
        pid = duo.partner()
        if not pid or pid == companions.active():
            return None
        return pid if pid == BUILTIN_ID or companions.get(pid) else None

    def call_voice() -> str | None:
        c = companions.active_companion()
        return c.realtime_voice if c else None

    state_cfg = StateConfig.load(settings.state_defaults_path)
    state_path = settings.data_dir / "character_state.runtime.json"
    state = CharacterState.load(state_cfg, state_path)
    store = ConversationStore(settings.data_dir / "nami.sqlite3")
    costs = CostBook.load(settings.pricing_path)
    limits_path = settings.data_dir / "limits.json"
    limits = Limits(daily_usd=settings.daily_limit_usd, monthly_usd=settings.monthly_limit_usd)
    try:  # limits changed in the app win over .env defaults
        saved = json.loads(limits_path.read_text(encoding="utf-8"))
        limits.daily_usd, limits.monthly_usd = saved.get("daily_usd"), saved.get("monthly_usd")
    except (OSError, ValueError):
        pass
    ledger = SpendLedger(settings.data_dir / "nami.sqlite3", limits)
    realtime = realtime or RealtimeSessionFactory(
        settings.openai_api_key, settings.realtime_model, settings.realtime_voice,
        settings.realtime_vad,
    )
    session_costs: dict[str, float] = {}
    scene = SceneStatus()
    everyday = Everyday(settings.data_dir / "nami.sqlite3", start_thread=True)  # reminders, focus, music
    scene.extras.append(everyday.describe)
    coach = Coach(settings.data_dir / "coach.json")   # post-game recap, hint-first help, no spoilers
    scene.extras.append(coach.standing_rules)
    own_voice = read_own_voice(settings.core_dir)   # her own licensed voice (docs/VOICE.md)
    tts = tts or TtsService(settings.data_dir / "voices", settings.elevenlabs_api_key, settings.tts_voice,
                            own=own_voice)
    holder: dict[str, ChatProvider] = {
        "provider": provider or make_provider(settings.chat_provider, settings)
    }

    # -- safety must-haves (backend/nami/safety, docs/SAFETY_PROTOCOL.md) ---------------
    safety_ledger = SafetyLedger(settings.data_dir / "safety.json")
    moderator_holder = {"m": make_moderator(settings)}
    crisis = CrisisCheck(safety_ledger, moderator=lambda: moderator_holder["m"])
    disclosure = DisclosureClock()
    age_gate = AgeGate(settings.data_dir / "age.json", enabled=settings.age_gate)
    app_crisis_calm = ("concerned", 0.35)

    # -- crash reports + anonymous usage counts: opt-in, off by default (telemetry/) --------
    consent = Consent(settings.data_dir / "telemetry.json")
    crash = CrashReporter(settings.sentry_dsn, lambda: consent.crash_reports, release=f"nami@{APP_VERSION}")
    crash.start()
    usage = UsageCounter(settings.aptabase_key, lambda: consent.usage_counts, version=APP_VERSION)

    # -- her life between conversations: moods, routine, diary, friendship, birthdays (backend/nami/life)
    life = Life(core_dir=settings.core_dir, data_dir=settings.data_dir, state=lambda: state,
                save_state=lambda: state.save(state_path))
    scene.life = life.describe

    def diary_writer():
        """The chat model writes diary entries (cheap, budgeted); offline/mock or over budget: template."""
        p = holder["provider"]
        if p.name == "mock":
            return None

        async def write(day: str, transcript: str):
            ledger.check()
            instructions = build_instructions(current_core().personality, mode="text",
                                              mood=state.mood_summary()) + "\n\n" + JOURNAL_TASK
            result = await p.respond(instructions, [ChatMessage("user", f"Chat log for {day}:\n{transcript}")])
            cost = costs.estimate(UsageReport(
                model=result.model, text_in=result.usage.input_tokens - result.usage.cached_input_tokens,
                text_cached_in=result.usage.cached_input_tokens, text_out=result.usage.output_tokens))
            ledger.record(cost, kind="journal", model=result.model)
            return result.text, result.model
        return write


    phone_hub = PhoneHub(settings.data_dir / "phone", port=settings.phone_port)
    phone_holder: dict = {}
    # phone notifications (Web Push or a Discord DM): only what the player set or asked for
    notifier = PhoneNotifier(settings.data_dir / "phone", contact=settings.push_contact,
                             sender_name=lambda: persona().name)
    phone_hub.on_remove.append(notifier.forget_device)
    phone_tls = PhoneTls(settings.data_dir / "phone")
    everyday.notify = lambda kind, due_at, text: notifier.notify("reminder", reminder_line(kind, due_at),
                                                                detail=f"⏰ {text}", tag=f"reminder-{int(due_at)}")

    @contextlib.asynccontextmanager
    async def lifespan(_app):
        phone_holder["loop"] = asyncio.get_running_loop()   # for Discord DMs sent from notification threads
        if phone_hub.enabled:  # the player switched the phone on earlier: bring it back
            await phone_holder["server"].start()
        yield
        await phone_holder["server"].stop()
        share = getattr(_app.state, "share", None)
        if share:
            share["presence"].close()

    app = FastAPI(title="NAMI backend", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.store = store
    app.state.everyday = everyday
    app.state.notifier = notifier
    app.state.phone_tls = phone_tls
    register_safety(app, crisis, age_gate)
    register_telemetry(app, settings.data_dir, consent, crash, usage, APP_VERSION)
    app.state.crisis = crisis
    app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS,
                       allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["content-type"])

    allowed_hosts = set(LOCAL_HOSTNAMES)
    if settings.host not in ("0.0.0.0", "::", ""):
        allowed_hosts.add(settings.host.lower())

    @app.middleware("http")
    async def origin_guard(request: Request, call_next):
        # Block other websites from driving the local API (it can mint paid sessions and holds
        # personal memories). 1) The Host must be this PC's loopback name (DNS rebinding).
        # 2) Any request a browser marks with a foreign Origin is refused, GETs included.
        if not host_is_local(request.headers.get("host"), allowed_hosts):
            return JSONResponse({"detail": "host not allowed"}, status_code=403)
        origin = request.headers.get("origin")
        if origin and origin != "null":
            own = f"http://{request.headers.get('host', '')}"
            if origin != own and origin not in ALLOWED_ORIGINS:
                return JSONResponse({"detail": "origin not allowed"}, status_code=403)
        elif origin == "null" and request.method in ("POST", "PUT", "PATCH", "DELETE"):
            # sandboxed frames and file:// pages send "null"; they never need to write
            return JSONResponse({"detail": "origin not allowed"}, status_code=403)
        return await call_next(request)

    def budget_check() -> None:
        try:
            ledger.check()
        except BudgetExceeded as e:
            raise HTTPException(429, detail={"budget": True, "scope": e.scope, "message": str(e) +
                                             ". Raise the limit in Settings or wait for the next day/month."}) from e

    def provider_error(e: ProviderError) -> HTTPException:
        return HTTPException(status_code=503 if e.retryable else 502,
                             detail={"provider": e.provider, "message": str(e),
                                     "retryable": e.retryable})

    # -- status / config ---------------------------------------------------
    @app.get("/api/health")
    async def health():
        return {"ok": True}

    @app.get("/api/config")
    async def get_config():
        p = holder["provider"]
        nc = core.get()
        who = persona()
        return {
            "chat_provider": p.name,
            "chat_model": p.model,
            "available_providers": settings.available_providers,
            "realtime_available": settings.realtime_available,
            # free call = local speech-to-text + this chat provider + Piper/browser voice
            "free_voice_available": p.name != "mock",
            # what the call button does now: "live" (OpenAI Realtime), "free" (the brain) or None
            "call_via": settings.call_via(p.name),
            "call_mode": settings.call_mode,
            "anthropic_model": settings.anthropic_model,
            "anthropic_models": list(ANTHROPIC_MODELS),
            "keys_set": {k: bool(v) for k, v in (("openai", settings.openai_api_key),
                         ("nvidia", settings.nvidia_api_key), ("anthropic", settings.anthropic_api_key))},
            "realtime_model": settings.realtime_model,
            "realtime_voice": settings.realtime_voice,
            "routes": Router.load(settings.router_path).describe(),
            "personality": {"name": who.name, "version": who.version,
                            "fingerprint": who.fingerprint, "custom": companions.active_companion() is not None,
                            # counts only: personal details never leave the backend
                            "user_profile_loaded": nc.user is not None,
                            "shared_memories": len(nc.memories)},
        }

    @app.post("/api/config")
    async def set_config(body: ConfigIn):
        """The Settings picker: which brain answers, which Claude model, how calls connect.
        Picks are saved to .env so they survive a restart."""
        name = body.chat_provider
        if name is not None and name not in settings.available_providers:
            raise HTTPException(400, f"provider '{name}' has no API key configured")
        if body.anthropic_model is not None and body.anthropic_model not in ANTHROPIC_MODELS:
            raise HTTPException(400, f"unknown Claude model '{body.anthropic_model}'")
        if body.call_mode is not None and body.call_mode not in ("auto", "live", "free"):
            raise HTTPException(400, f"unknown call mode '{body.call_mode}'")
        old_model = settings.anthropic_model
        if body.anthropic_model is not None:
            settings.anthropic_model = body.anthropic_model
        target = name or holder["provider"].name
        if name is not None or (target == "anthropic" and settings.anthropic_model != old_model):
            try:
                new = make_provider(target, settings)
            except ProviderError as e:
                settings.anthropic_model = old_model
                raise provider_error(e) from e
            holder["provider"] = new
        try:
            save_choices(settings, chat_provider=name, anthropic_model=body.anthropic_model,
                         call_mode=body.call_mode)
        except OSError:
            log.warning("couldn't save the Settings picks to .env; they last until restart")
        return await get_config()

    # -- NAMI plan (Plus / Gamer): licence key from the website ------------------
    license_path = settings.data_dir / "license.json"
    # room short codes + invites use the same website and licence key (docs/ROOMS.md)
    room_cloud = CloudClient(settings.cloud_url, settings.nami_license_key)

    @app.get("/api/license")
    async def get_license():
        key = settings.nami_license_key
        out = {"set": bool(key), "key_hint": masked(key), "cloud_url": settings.cloud_url,
               "active_brain": holder["provider"].name == "nami-cloud"}
        if key:
            out["plan"] = (await plan_status(settings.cloud_url, key) if settings.cloud_url
                           else {"ok": False, "error": "The NAMI website isn't set up in this copy of NAMI yet."})
        return out

    @app.post("/api/license")
    async def set_license(body: LicenseIn):
        key = normalize_key(body.key)
        if not key:
            raise HTTPException(400, "That doesn't look like a NAMI licence key (NAMI-XXXX-XXXX-XXXX-XXXX).")
        write_license_key(license_path, key)
        settings.nami_license_key = room_cloud.licence = key
        holder["provider"] = make_provider("nami-cloud", settings)  # paying for the plan = use it
        return await get_license()

    @app.delete("/api/license")
    async def clear_license():
        write_license_key(license_path, None)
        settings.nami_license_key = room_cloud.licence = None
        if holder["provider"].name == "nami-cloud":
            fallback = next((p for p in ("openai", "anthropic", "nvidia") if p in settings.available_providers), "mock")
            holder["provider"] = make_provider(fallback, settings)
        return await get_license()
    # -- welcome screen: the player's name and their own AI key ---------------
    @app.post("/api/keys")
    async def set_api_key(body: ApiKeyIn):
        """Save a pasted key to .env and switch Nami's brain to it. The answer is the usual
        config (which keys are set, as booleans), never the key."""
        try:
            save_api_key(settings, body.provider, body.key)
            holder["provider"] = make_provider(body.provider, settings)
        except BadKeyError as e:
            raise HTTPException(400, str(e)) from e
        except ProviderError as e:
            raise provider_error(e) from e
        if body.provider == "openai":
            realtime.set_api_key(settings.openai_api_key or "")
            moderator_holder["m"] = make_moderator(settings)
        return await get_config()

    @app.post("/api/profile/name")
    async def set_profile_name(body: ProfileNameIn):
        """What Nami calls the player. Written to nami_core/user_profile.json (personal,
        git-ignored); other fields there are kept. Not echoed back."""
        name = " ".join(body.name.split())
        if not name or any(not ch.isprintable() for ch in name):
            raise HTTPException(400, "Type the name you'd like Nami to call you.")
        path = settings.core_dir / "user_profile.json"
        try:
            data = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
        except ValueError:
            data = {}
        if not isinstance(data, dict):
            data = {}
        data["name"] = name
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(path)
        return {"ok": True, "user_profile_loaded": core.get().user is not None}

    # -- realtime voice ----------------------------------------------------
    @app.post("/api/realtime/session")
    async def realtime_session(body: SessionIn):
        if not settings.realtime_available:
            raise HTTPException(400, "Voice calls need a NAMI plan or your own OpenAI key (Settings)")
        budget_check()
        pins = [m for m in memories.pinned() if m.origin != "core"]
        recent = pins + sorted((m for m in memories.list(status="approved") if m.origin != "core" and not m.pinned),
                               key=lambda m: m.last_used_at or m.created_at, reverse=True)[:8]
        instructions = build_instructions(persona(), mode="voice", mood=state.mood_summary(),
                                          memories=format_for_prompt(recent),
                                          situation=situation(body.session_id or "voice"))
        if not settings.openai_api_key:   # no own key: live voice runs on the NAMI plan
            session = build_session_config(model="plan", voice=call_voice(), instructions=instructions,
                                           vad=settings.realtime_vad, language=language.code)
            try:
                c = await plan_voice().start(session)
            except ProviderError as e:
                raise plan_error(e) from e
            return {"session_id": body.session_id or uuid.uuid4().hex[:12],
                    "client_secret": c.nami_call, "expires_at": c.expires_at,
                    "model": f"plan:{c.model}", "voice": c.voice or call_voice(),
                    "calls_url": f"/api/realtime/plan/calls?nami_call={c.nami_call}",
                    "plan": True, "minutes_left": c.minutes_left}
        try:
            s = await realtime.create(instructions, voice=call_voice(), language=language.code)
        except ProviderError as e:
            raise provider_error(e) from e
        return {"session_id": body.session_id or uuid.uuid4().hex[:12],
                "client_secret": s.client_secret, "expires_at": s.expires_at,
                "model": s.model, "voice": s.voice, "calls_url": s.calls_url}

    def plan_voice() -> PlanVoice:
        return PlanVoice(settings.cloud_url or "", settings.nami_license_key or "", client=plan_http)

    def plan_error(e: ProviderError) -> HTTPException:
        code = getattr(e, "code", None)
        if code:  # allowance used up: the app switches to the free call if it can
            return HTTPException(429, detail={"provider": e.provider, "message": str(e), "code": code})
        return provider_error(e)

    @app.post("/api/realtime/plan/calls")
    async def plan_call_connect(nami_call: str, request: Request):
        """The app's WebRTC offer for a plan call, relayed to the website (same-origin for the app)."""
        if not settings.plan_voice_available:
            raise HTTPException(400, "No NAMI plan on this PC")
        sdp = (await request.body()).decode("utf-8", "replace")
        if not sdp.startswith("v=0") or len(sdp) > 20_000:
            raise HTTPException(400, "Expected an SDP offer")
        try:
            answer = await plan_voice().connect(nami_call, sdp)
        except ProviderError as e:
            raise plan_error(e) from e
        return Response(answer, status_code=201, media_type="application/sdp")

    @app.post("/api/realtime/plan/minutes")
    async def plan_call_tick(body: PlanTickIn):
        """Once a minute during a plan call (and at hang-up): the website bills and may end it."""
        if not settings.plan_voice_available:
            raise HTTPException(400, "No NAMI plan on this PC")
        try:
            return await plan_voice().tick(body.nami_call, body.ended)
        except ProviderError as e:
            raise plan_error(e) from e

    # -- text conversation -------------------------------------------------
    def situation(session_id: str, via: str = "pc") -> str:
        """What's true right now: the room, plus what was said in the other conversation today."""
        nc = current_core()
        parts = []
        if via == "phone":
            parts.append("Your user is texting you from their phone, away from the PC. They can't see you, "
                         "your room or your webcam right now, so don't use actions; just text back.")
        else:
            parts.append(scene.describe())
        recap = continuity_note(store.recent(limit=40), session_id, user=nc.user.name if nc.user else "the user")
        if recap:
            parts.append(recap)
        return "\n\n".join(p for p in parts if p)

    @app.post("/api/chat")
    async def chat(body: ChatIn):
        return await run_chat(body.session_id, body.text)

    def crisis_reply(session_id: str, via: str) -> dict:
        """The fixed crisis response: no model call, nothing generated, the player's words not stored."""
        expr = validate_expression({"emotion": app_crisis_calm[0], "intensity": app_crisis_calm[1],
                                    "gesture": "none"}, source="user")
        store.add(session_id=session_id, role="assistant", text=CRISIS_REPLY, channel="text",
                  provider="safety", model="fixed", personality_version=persona().version,
                  expression=expr.model_dump(), speaker=companions.active())
        if via == "phone":
            disclosure.told("phone")
        return {
            "reply": CRISIS_REPLY, "crisis": True, "expression": expr.model_dump(), "state": state.snapshot(),
            "action": None, "refused_action": None, "reminder": None,
            "provider": "safety", "model": "fixed", "latency_ms": 0.0,
            "usage": {"input_tokens": 0, "output_tokens": 0},
            "cost_usd": None, "session_cost_usd": session_costs.get(session_id), "memories_used": [],
        }

    async def run_chat(session_id: str, text: str, via: str = "pc") -> dict:
        body = ChatIn(session_id=session_id, text=text)
        # safety first: a crisis gets the fixed helpline reply, never a generated one
        verdict = await crisis.check(text, session_id)
        if verdict.crisis:
            return crisis_reply(session_id, via)
        p = holder["provider"]
        if p.name != "mock":
            budget_check()
        partner = duo_partner() if via == "pc" else None
        if partner:
            return await run_duo_chat(body, partner)
        recent = store.recent(body.session_id, limit=HISTORY_TURNS)
        me = companions.active()
        if any(t.speaker and t.speaker != me for t in recent):
            # this chat had a duo earlier: the other companion's lines aren't hers
            nc0 = current_core()
            others = {t.speaker: speaker_of(t.speaker).name for t in recent if t.speaker}
            history = duo_history(recent, speaker_of(me), others, default_speaker=me,
                                  user_name=nc0.user.name if nc0.user and nc0.user.name else "the user")
            if history and history[-1].role == "user":
                history[-1] = ChatMessage("user", history[-1].content + "\n" + body.text)
            else:
                history.append(ChatMessage("user", body.text))
        else:
            history = [ChatMessage(t.role, t.text) for t in recent]
            history.append(ChatMessage("user", body.text))
        store.add(session_id=body.session_id, role="user", text=body.text, channel="text")
        reminder = everyday.on_user_text(body.text)   # "remind me at 6 to ..." sets it before she answers
        life.on_user_turn("text")
        used = memories.retrieve(body.text)
        now_note = situation(body.session_id, via)
        help_rule = coach.chat_rule(body.session_id, body.text)   # "how do I beat this?": hint first
        if help_rule:
            now_note += "\n" + help_rule
        calm = crisis.calm_rule(body.session_id)                 # after a referral: gentle, no jokes
        if calm:
            now_note += "\n\n" + calm
        instructions = build_instructions(persona(), mode="text", mood=state.mood_summary(),
                                          memories=format_for_prompt(used), situation=now_note)
        try:
            result = await p.respond(instructions, history)
        except ProviderError as e:
            raise provider_error(e) from e
        expr = validate_expression(result.expression.model_dump(), source=result.expression.source)
        state.apply(expr)
        state.save(state_path)
        refused = None
        if via == "phone":
            result.action = None  # no room on the phone: nothing to perform
        if result.action is not None and not scene.allows(result.action):
            # the room can't do it: don't perform it, and tell the app so she can own it
            refused = result.action
            scene.report(SceneReport(event={"type": refused.type, "target": refused.target, "ok": False,
                                            "detail": "not possible in this room"}))
            result.action = None
        store.add(session_id=body.session_id, role="assistant", text=result.text,
                  channel="text", provider=result.provider, model=result.model,
                  personality_version=persona().version, expression=expr.model_dump(), speaker=me)
        cost = costs.estimate(UsageReport(
            model=result.model,
            text_in=result.usage.input_tokens - result.usage.cached_input_tokens,
            text_cached_in=result.usage.cached_input_tokens,
            text_out=result.usage.output_tokens))
        if cost:
            session_costs[body.session_id] = session_costs.get(body.session_id, 0.0) + cost
        ledger.record(cost, kind="chat", model=result.model, session_id=body.session_id)
        reply = result.text
        ai_notice = disclosure.due("phone") if via == "phone" else None   # the PC app shows its own
        if ai_notice:
            reply = f"({ai_notice})\n\n{reply}"
        return {
            "reply": reply, "ai_notice": ai_notice, "crisis": False, "expression": expr.model_dump(), "state": state.snapshot(),
            "action": result.action.model_dump() if result.action else None,
            "refused_action": refused.model_dump() if refused else None,
            "reminder": reminder,
            "provider": result.provider, "model": result.model,
            "latency_ms": round(result.latency_ms, 1),
            "usage": {"input_tokens": result.usage.input_tokens,
                      "output_tokens": result.usage.output_tokens},
            "cost_usd": cost, "session_cost_usd": session_costs.get(body.session_id),
            "memories_used": [{"id": m.id, "text": m.text, "kind": m.kind} for m in used],
            "plan_notice": take_plan_notice(),
        }

    def take_plan_notice() -> str | None:
        """Once, when the plan ran out and a free brain answered instead (the app shows a note)."""
        p = holder["provider"]
        note = getattr(p, "notice", None)
        if note:
            p.notice = None
        return note

    async def run_duo_chat(body: ChatIn, partner_id: str) -> dict:
        """Duo mode: the one the player addressed answers first, then the other adds a short line."""
        p = holder["provider"]
        nc = current_core()
        user_name = nc.user.name if nc.user and nc.user.name else "the user"
        lead, partner = speaker_of(companions.active()), speaker_of(partner_id)
        names = {lead.id: lead.name, partner.id: partner.name}
        store.add(session_id=body.session_id, role="user", text=body.text, channel="text")
        reminder = everyday.on_user_text(body.text)
        life.on_user_turn("text")
        used = memories.retrieve(body.text)
        first = who_first(body.text, lead, partner)
        order = [partner, lead] if first == "partner" else [lead, partner]
        out: dict[str, dict] = {}
        total_cost, total_in, total_out, latency = 0.0, 0, 0, 0.0
        for i, me in enumerate(order):
            other = partner if me is lead else lead
            turns = store.recent(body.session_id, limit=HISTORY_TURNS + 2)
            history = duo_history(turns, me, names, default_speaker=lead.id, user_name=user_name)
            situation_text = situation(body.session_id) + "\n\n" + duo_note(me, other, user_name)
            if i == 1:
                situation_text += "\n\n" + follow_up_note(order[0], user_name)
            instructions = build_instructions(persona_of(me.id), mode="text", mood=state.mood_summary(),
                                              memories=format_for_prompt(used), situation=situation_text)
            try:
                result = await p.respond(instructions, history)
            except ProviderError as e:
                if i == 0:
                    raise provider_error(e) from e
                break   # the second voice is a bonus: the first answer still stands
            expr = validate_expression(result.expression.model_dump(), source=result.expression.source)
            if me is lead:
                state.apply(expr)
                state.save(state_path)
            else:
                result.action = None   # only the lead walks around the room
            refused = None
            if result.action is not None and not scene.allows(result.action):
                refused = result.action
                scene.report(SceneReport(event={"type": refused.type, "target": refused.target, "ok": False,
                                                "detail": "not possible in this room"}))
                result.action = None
            store.add(session_id=body.session_id, role="assistant", text=result.text, channel="text",
                      provider=result.provider, model=result.model, personality_version=persona_of(me.id).version,
                      expression=expr.model_dump(), speaker=me.id)
            cost = costs.estimate(UsageReport(
                model=result.model, text_in=result.usage.input_tokens - result.usage.cached_input_tokens,
                text_cached_in=result.usage.cached_input_tokens, text_out=result.usage.output_tokens))
            ledger.record(cost, kind="chat", model=result.model, session_id=body.session_id)
            total_cost += cost or 0.0
            total_in += result.usage.input_tokens
            total_out += result.usage.output_tokens
            latency += result.latency_ms
            out["lead" if me is lead else "partner"] = {
                "id": me.id, "name": me.name, "reply": result.text, "expression": expr.model_dump(),
                "action": result.action.model_dump() if result.action else None,
                "refused_action": refused.model_dump() if refused else None,
                "provider": result.provider, "model": result.model}
            if i == 0 and p.name != "mock":
                try:
                    ledger.check()   # the second line only if the budget still allows it
                except BudgetExceeded:
                    break
        if total_cost:
            session_costs[body.session_id] = session_costs.get(body.session_id, 0.0) + total_cost
        main = out.get("lead") or out["partner"]
        return {
            "reply": main["reply"], "expression": main["expression"], "state": state.snapshot(),
            "action": main["action"], "refused_action": main["refused_action"], "reminder": reminder,
            "provider": main["provider"], "model": main["model"], "latency_ms": round(latency, 1),
            "usage": {"input_tokens": total_in, "output_tokens": total_out},
            "cost_usd": total_cost or None, "session_cost_usd": session_costs.get(body.session_id),
            "memories_used": [{"id": m.id, "text": m.text, "kind": m.kind} for m in used],
            "duo": {"order": [("lead" if sp is lead else "partner") for sp in order if ("lead" if sp is lead else "partner") in out],
                    "lead": out.get("lead"), "partner": out.get("partner")},
        }

    # -- voice turn logging + expression -------------------------------------
    @app.post("/api/turns")
    async def add_turn(body: TurnIn):
        if body.role == "user":
            # live voice: the backend only hears the words here, so check them here
            verdict = await crisis.check(body.text, body.session_id)
            if verdict.crisis:
                crisis_reply(body.session_id, "pc")
                return {"expression": classify_text("").model_dump(), "state": state.snapshot(),
                        "reminder": None, "crisis": True, "reply": CRISIS_REPLY}
        reminder = everyday.on_user_text(body.text) if body.role == "user" else None
        expr = classify_text(body.text)
        if body.role == "user":
            life.on_user_turn(body.channel)
        if body.role == "assistant":
            state.apply(expr)
            state.save(state_path)
        store.add(session_id=body.session_id, role=body.role, text=body.text,
                  channel=body.channel,
                  provider="openai-realtime" if body.channel == "voice" else None,
                  model=settings.realtime_model if body.channel == "voice" else None,
                  personality_version=persona().version if body.role == "assistant" else None,
                  expression=expr.model_dump() if body.role == "assistant" else None)
        return {"expression": expr.model_dump(), "state": state.snapshot(), "reminder": reminder}

    @app.post("/api/expression")
    async def expression(body: TextIn):
        """Classify a partial reply (first sentence) so the face reacts early."""
        return {"expression": classify_text(body.text).model_dump()}

    @app.post("/api/usage")
    async def add_usage(body: UsageIn):
        report = realtime_usage_from_response_done(body.model, body.usage)
        cost = costs.estimate(report)
        if cost:
            session_costs[body.session_id] = session_costs.get(body.session_id, 0.0) + cost
        ledger.record(cost, kind="voice", model=body.model, session_id=body.session_id)
        return {"cost_usd": cost, "session_cost_usd": session_costs.get(body.session_id),
                "spend": ledger.totals()}

    # -- Nami's body and webcam in the room (frontend performs, then reports) --
    @app.get("/api/scene")
    async def get_scene():
        return scene.snapshot()

    @app.post("/api/scene")
    async def report_scene(body: SceneReport):
        scene.report(body)
        return scene.snapshot()

    @app.post("/api/scene/validate")
    async def check_action(body: dict):
        """Validate a voice-call tool call before the frontend performs it."""
        a = validate_action(body)
        if a is not None and not scene.allows(a):
            return {"action": None, "reason": f"not possible in this room ({scene.room})"}
        return {"action": a.model_dump() if a else None}

    # -- text-to-speech for chat replies (Piper local, ElevenLabs optional) ---
    def tts_error(e: TtsError) -> HTTPException:
        return HTTPException(e.status, detail={"engine": e.engine, "message": str(e)})

    @app.get("/api/tts/voices")
    async def tts_voices(voice: str | None = None):
        picked = voice if voice and len(voice) <= 120 else tts.default_voice
        return {"voices": tts.voices(), "default": tts.default_voice,
                "piper_available": tts.piper.available, "kokoro_available": tts.kokoro.available,
                "speaking": tts.speaking(picked), "own_voice": tts.own.status(),
                "live_voice_custom": settings.realtime_voice.startswith("voice_")}

    @app.post("/api/tts/voices/download")
    async def tts_download(body: TtsDownloadIn):
        try:
            engine, voice = tts.engine(body.voice) if ":" in body.voice else (None, "")
        except TtsError as e:
            raise tts_error(e) from e
        if engine is tts.kokoro:
            job = tts.kokoro.download
        elif engine is tts.piper:
            job = lambda: tts.piper.download(voice)  # noqa: E731
        else:
            raise HTTPException(400, "only Kokoro and Piper voices can be downloaded")
        try:
            await run_in_threadpool(job)
        except TtsError as e:
            raise tts_error(e) from e
        return {"voices": tts.voices()}

    # -- free voice calls: local speech-to-text, then the chat provider, then Piper --
    stt = stt or LocalTranscriber(whisper_model_for(settings.stt_model, language.code),
                                  settings.data_dir / "whisper", language=language.code)
    if hasattr(stt, "set_language"):
        language.on_change(lambda code: stt.set_language(code, whisper_model_for(settings.stt_model, code)))

    # -- language: Nami's replies, speech-to-text, live calls (nami/language.py) --------
    @app.get("/api/language")
    async def language_get():
        return language.view()

    @app.post("/api/language")
    async def language_set(body: LanguageIn):
        try:
            language.set(body.language)
        except ValueError as e:
            raise HTTPException(400, detail={"message": str(e)}) from e
        return language.view()

    @app.get("/api/stt")
    async def stt_status():
        return stt.status()

    @app.post("/api/stt/warmup")
    async def stt_warmup():
        """Load (first time: download) the speech model before the call starts."""
        try:
            await stt.warm_up()
        except SttError as e:
            raise HTTPException(503, detail={"message": str(e)}) from e
        return stt.status()

    @app.post("/api/stt")
    async def stt_transcribe(request: Request):
        """One spoken turn as 16 kHz mono 16-bit WAV -> text. The audio is not stored."""
        data = await request.body()
        if len(data) > 2_000_000:
            raise HTTPException(413, detail={"message": "clip too long"})
        try:
            text = await stt.transcribe(data)
        except SttError as e:
            raise HTTPException(400 if "WAV" in str(e) or "longer" in str(e) else 503,
                                detail={"message": str(e)}) from e
        return {"text": text}

    @app.post("/api/tts")
    async def speak(body: TtsIn):
        real = tts.resolve(body.voice)   # "nami" -> her clone or the free voice that matches
        paid = real.startswith("elevenlabs:")
        if paid:
            budget_check()
        try:
            audio, mime = await run_in_threadpool(tts.synthesize, real, body.text)
        except TtsError as e:
            raise tts_error(e) from e
        if paid:
            ledger.record(costs.per_1k_chars(ELEVENLABS_MODEL, len(body.text)), kind="tts",
                          model=ELEVENLABS_MODEL, session_id=body.session_id)
        return Response(audio, media_type=mime, headers={"cache-control": "no-store",
                                                         "x-nami-voice-engine": real.partition(":")[0]})

    @app.post("/api/tts/timed")
    async def speak_timed(body: TtsIn):
        """Same voice as /api/tts, plus mouth shapes timed to the audio (voice/visemes.py)."""
        import base64

        paid = body.voice.startswith("elevenlabs:")
        if paid:
            budget_check()
        try:
            audio, mime, track, source = await run_in_threadpool(tts.synthesize_timed, body.voice, body.text)
        except TtsError as e:
            raise tts_error(e) from e
        if paid:
            ledger.record(costs.per_1k_chars(ELEVENLABS_MODEL, len(body.text)), kind="tts",
                          model=ELEVENLABS_MODEL, session_id=body.session_id)
        return JSONResponse({"audio": base64.b64encode(audio).decode("ascii"), "mime": mime,
                             "visemes": track, "source": source}, headers={"cache-control": "no-store"})

    # -- long-term memories (approved facts, jokes, preferences) -------------
    @app.get("/api/memories")
    async def list_memories(status: str | None = None):
        return {"memories": [m.to_dict() for m in memories.list(status=status)]}

    @app.post("/api/memories")
    async def add_memory(body: MemoryIn):
        # Typed by the user in the memory panel: approved straight away.
        try:
            m, created = memories.add(body.text, category=body.category, kind=body.kind,
                                      origin="user", source="typed in the memory panel", status="approved")
        except MemoryError_ as e:
            raise HTTPException(422, str(e)) from e
        return {"memory": m.to_dict(), "created": created}

    @app.post("/api/memories/forget-all")
    async def forget_all_memories(body: ForgetAllIn):
        deleted = memories.forget_all(keep_pinned=body.keep_pinned)
        turns = store.clear() if body.conversation_log else 0
        return {"deleted": deleted, "turns_deleted": turns,
                "kept_core": len(memories.list(origin="core"))}

    @app.patch("/api/memories/{mem_id}")
    async def edit_memory(mem_id: str, body: MemoryPatch):
        if mem_id.startswith("core_"):
            raise HTTPException(409, "This one comes from nami_core/shared_memories.json: edit it there.")
        try:
            m = memories.update(mem_id, **body.model_dump())
        except KeyError as e:
            raise HTTPException(404, "no such memory") from e
        except MemoryError_ as e:
            raise HTTPException(422, str(e)) from e
        return {"memory": m.to_dict()}

    @app.delete("/api/memories/{mem_id}")
    async def delete_memory(mem_id: str):
        if mem_id.startswith("core_"):
            raise HTTPException(409, "This one comes from nami_core/shared_memories.json: remove it there.")
        if not memories.delete(mem_id):
            raise HTTPException(404, "no such memory")
        return {"deleted": mem_id}

    # -- spending monitor ----------------------------------------------------
    @app.get("/api/spend")
    async def get_spend():
        return ledger.totals()

    @app.post("/api/spend/limits")
    async def set_limits(body: LimitsIn):
        ledger.limits.daily_usd = body.daily_usd
        ledger.limits.monthly_usd = body.monthly_usd
        limits_path.parent.mkdir(parents=True, exist_ok=True)
        limits_path.write_text(json.dumps(body.model_dump()), encoding="utf-8")
        return ledger.totals()

    # -- character state ---------------------------------------------------
    @app.get("/api/state")
    async def get_state():
        state.decay()
        return {"state": state.snapshot(), "mood": state.mood_summary()}

    @app.post("/api/state/reset")
    async def reset_state():
        nonlocal state
        state = CharacterState(state_cfg)
        state.save(state_path)
        return {"state": state.snapshot()}

    # -- memory (conversation log) controls --------------------------------
    @app.get("/api/memory/turns")
    async def list_turns(limit: int = 100):
        return {"turns": [t.__dict__ for t in store.recent(limit=min(limit, 500))]}

    @app.delete("/api/memory/turns/{turn_id}")
    async def delete_turn(turn_id: int):
        if not store.delete(turn_id):
            raise HTTPException(404, "not found")
        return {"deleted": turn_id}

    @app.delete("/api/memory/turns")
    async def clear_turns():
        return {"deleted": store.clear()}

    @app.get("/api/memory/export")
    async def export_turns():
        return JSONResponse({"personality_version": persona().version,
                             "turns": store.export()},
                            headers={"Content-Disposition": "attachment; filename=nami-memory.json"})

    # -- world state (persistent part of the character-state manager) --------
    world_path = settings.data_dir / "world_state.json"

    @app.get("/api/world")
    async def get_world():
        return load_world(world_path).model_dump()

    @app.put("/api/world")
    async def put_world(body: WorldState):
        save_world(world_path, body)
        return body.model_dump()

    # -- Nami plays emulator games on Tally's PC (backend/nami/gaming) --------
    library = GameLibrary(settings.data_dir / "games.json")
    policy_holder: dict = {"p": game_policy}

    def vision_provider() -> str | None:
        """Who looks at the game and the screen: the brain picked in Settings when it can see
        (Claude, OpenAI, NVIDIA, the NAMI plan), else the first of those with a key (offline/mock brains can't)."""
        keys = {"anthropic": settings.anthropic_api_key, "openai": settings.openai_api_key,
                "nvidia": settings.nvidia_api_key}
        brain = holder["provider"].name
        if brain == "nami-cloud" and settings.nami_license_key and settings.cloud_url:
            return "nami-cloud"   # the NAMI plan looks too (no key of the player's own needed)
        if keys.get(brain):
            return brain
        return next((p for p in ("anthropic", "openai", "nvidia") if keys[p]), None)

    def make_policy():
        want = vision_provider()
        p = policy_holder["p"]
        if p is not None and (game_policy is not None or (getattr(p, "name", None) == want
                                                           and (want != "anthropic" or p.model == settings.anthropic_model))):
            return p
        if want == "anthropic":
            policy_holder["p"] = AnthropicPolicy(settings.anthropic_api_key, settings.anthropic_model,
                                                 settings.anthropic_effort)
        elif want == "nvidia":
            policy_holder["p"] = NvidiaPolicy(settings.nvidia_api_key, settings.nvidia_vision_model)
        elif want == "nami-cloud":
            policy_holder["p"] = CloudPolicy(settings.nami_license_key, settings.cloud_url)
        elif want == "openai":
            route = Router.load(settings.router_path).route("gaming")
            policy_holder["p"] = OpenAIPolicy(settings.openai_api_key, route.model)
        else:
            policy_holder["p"] = None
        return policy_holder["p"]

    def record_game_cost(d) -> float | None:
        cost = costs.estimate(UsageReport(model=d.model, text_in=d.input_tokens - d.cached_input_tokens,
                                          text_cached_in=d.cached_input_tokens, text_out=d.output_tokens))
        ledger.record(cost, kind="game", model=d.model)
        return cost

    def set_playing(label: str) -> None:
        scene.report(SceneReport(playing=label))

    def talk_instructions(game: str, query: str) -> str:
        # what she remembers about games with Tally first, then whatever fits the moment
        past = sorted(memories.list(status="approved", origin="game"), key=lambda m: m.created_at)[-5:]
        extra = [m for m in memories.retrieve(query, k=4) if m.origin != "game"]
        return build_instructions(persona(), mode="text", mood=state.mood_summary(),
                                  memories=format_for_prompt(past + extra), situation=scene.describe())

    def record_talk_cost(result) -> float | None:
        cost = costs.estimate(UsageReport(
            model=result.model, text_in=result.usage.input_tokens - result.usage.cached_input_tokens,
            text_cached_in=result.usage.cached_input_tokens, text_out=result.usage.output_tokens))
        ledger.record(cost, kind="game_talk", model=result.model)
        return cost

    def provider_for(purpose: str):
        """The chat brain, counted on the plan as `purpose` (Minecraft, game talk)."""
        p = holder["provider"]
        return p.tagged(purpose) if hasattr(p, "tagged") else p

    talk = GameTalk(lambda: provider_for("game"), talk_instructions, ledger.check, record_talk_cost)

    def remember_game(text: str) -> None:
        memories.add(text, category="gaming", kind="fact", origin="game",
                     source="reported by the app", status="approved")

    gamer = GamerAgent(library, game_desktop if game_desktop is not None else windows_desktop(),
                       make_policy, ledger.check, record_game_cost, set_playing,
                       talk=lambda g, k, d, imp: talk.react(g, k, d, important=imp), remember=remember_game)
    app.state.gamer = gamer

    def lib_error(e: Exception) -> HTTPException:
        return HTTPException(400, detail={"message": str(e)})

    def gamer_view(since: int = 0) -> dict:
        lib = library.public()
        have = {e["kind"] for e in lib["emulators"] if e["exe"]}
        return {"library": lib, "detected": {k: v for k, v in library.detect().items() if k not in have},
                "agent": gamer.snapshot(since),
                "vision_ready": game_policy is not None or vision_provider() is not None,
                "vision_provider": "test" if game_policy is not None else vision_provider()}

    @app.post("/api/game/moment")
    async def game_moment(body: MomentIn):
        """A big moment in a game: Nami's own line (or fallback=true: use the canned one)."""
        r = await talk.react(body.game, body.kind, body.detail, important=body.important)
        if r.expression:
            expr = validate_expression(r.expression, source="model")
            state.apply(expr)
            state.save(state_path)
        if r.line and body.session_id:
            store.add(session_id=body.session_id, role="assistant", text=r.line, channel="text",
                      provider=holder["provider"].name, model=holder["provider"].model,
                      personality_version=persona().version, expression=r.expression)
        return {"line": r.line, "expression": r.expression, "fallback": r.fallback, "reason": r.reason,
                "cost_usd": r.cost}

    @app.post("/api/game/result")
    async def game_result(body: ResultIn):
        """Save a finished game's result (reported by the app, not the model) as a memory."""
        text = f"On {time.strftime('%Y-%m-%d')}: {body.summary}"
        m, created = memories.add(text, category="gaming", kind="fact", origin="game",
                                  source="reported by the app", status="approved")
        if body.outcome:
            life.on_game(body.outcome)
        return {"memory": m.to_dict(), "created": created, "state": state.snapshot()}

    @app.get("/api/gamer")
    async def gamer_get(since: int = 0):
        return gamer_view(since)

    @app.get("/api/gamer/status")
    async def gamer_status(since: int = 0):
        return gamer.snapshot(since)

    @app.get("/api/gamer/frame")
    async def gamer_frame():
        url = gamer.last_frame()
        if not url:
            raise HTTPException(404, "no frame yet")
        import base64
        return Response(base64.b64decode(url.split(",", 1)[1]), media_type="image/jpeg",
                        headers={"cache-control": "no-store"})

    @app.post("/api/gamer/emulator")
    async def gamer_emulator(body: EmulatorIn):
        try:
            library.set_emulator(body.kind, body.exe)
        except LibraryError as e:
            raise lib_error(e) from e
        return gamer_view()

    @app.post("/api/gamer/keys")
    async def gamer_keys(body: KeysIn):
        try:
            library.set_keys(body.kind, body.keys)
        except LibraryError as e:
            raise lib_error(e) from e
        return gamer_view()

    @app.post("/api/gamer/browse")
    async def gamer_browse(body: BrowseIn):
        """Open a file picker on this PC (the browser can't see full paths)."""
        from .gaming.picker import pick_file
        path = await run_in_threadpool(pick_file, body.what)
        return {"path": path}

    @app.post("/api/gamer/games")
    async def gamer_add_game(body: GameIn):
        try:
            g = library.add_game(body.path, body.emulator, body.title)
        except LibraryError as e:
            raise lib_error(e) from e
        return {**gamer_view(), "added": g.id}

    @app.delete("/api/gamer/games/{gid}")
    async def gamer_remove_game(gid: str):
        library.remove_game(gid)
        return gamer_view()

    @app.post("/api/gamer/games/{gid}/setup")
    async def gamer_setup(gid: str, body: SetupIn):
        if not library.game(gid):
            raise HTTPException(404, "no such game")
        library.mark_setup(gid, body.done)
        return gamer_view()

    @app.post("/api/gamer/start")
    async def gamer_start(body: GameStartIn):
        entry = library.game(body.game_id) if body.game_id else None
        if entry is None and body.text:
            entry = library.find_by_words(body.text)
        entry = entry or library.game(None)
        if entry is None:
            raise HTTPException(400, detail={"message": "add a game in the Play panel first", "setup": True})
        if gamer.policy_factory() is not None and settings.chat_provider != "mock":
            budget_check()
        try:
            await gamer.start(entry, launch=body.launch, goal=body.goal)
        except LibraryError as e:
            raise lib_error(e) from e
        return gamer_view()

    @app.post("/api/gamer/pause")
    async def gamer_pause():
        await gamer.pause("Paused")
        return gamer.snapshot()

    @app.post("/api/gamer/resume")
    async def gamer_resume():
        await gamer.resume()
        return gamer.snapshot()

    @app.post("/api/gamer/stop")
    async def gamer_stop():
        await gamer.stop()
        return gamer.snapshot()

    @app.post("/api/gamer/answer")
    async def gamer_answer(body: GoalIn):
        """Tally's reply while she plays (an answer to her question, or a tip)."""
        await gamer.answer(body.goal or "")
        return gamer.snapshot()

    @app.post("/api/gamer/goal")
    async def gamer_goal(body: GoalIn):
        gamer.set_goal(body.goal)
        return gamer.snapshot()

    @app.post("/api/gamer/press")
    async def gamer_press(body: PressIn):
        entry = library.game(body.game_id)
        if entry is None:
            raise HTTPException(400, detail={"message": "add a game first"})
        try:
            key = await gamer.press_test(entry, body.button)
        except LibraryError as e:
            raise lib_error(e) from e
        return {"button": body.button, "key": key}

    # -- Minecraft: Nami joins Tally's world as a player (gaming/minecraft.py) -------
    def mc_instructions(query: str) -> str:
        past = sorted(memories.list(status="approved", origin="game"), key=lambda m: m.created_at)[-5:]
        extra = [m for m in memories.retrieve(query, k=3) if m.origin != "game"]
        return build_instructions(persona(), mode="text", mood=state.mood_summary(),
                                  memories=format_for_prompt(past + extra))

    def record_mc_cost(result) -> float | None:
        cost = costs.estimate(UsageReport(
            model=result.model, text_in=result.usage.input_tokens - result.usage.cached_input_tokens,
            text_cached_in=result.usage.cached_input_tokens, text_out=result.usage.output_tokens))
        ledger.record(cost, kind="minecraft", model=result.model)
        return cost

    mc = MinecraftAgent(REPO_ROOT, lambda: provider_for("minecraft"), mc_instructions, ledger.check, record_mc_cost,
                        on_playing=lambda label: scene.report(SceneReport(playing=label)),
                        remember=remember_game, spawn=minecraft_spawn,
                        records_path=settings.data_dir / "mc_challenges.json",
                        skills_path=settings.data_dir / "mc_skills.json", data_dir=settings.data_dir)
    app.state.minecraft = mc
    mc.notify = lambda line: notifier.notify_soon("build", line, tag="build")

    async def mc_shutdown():   # never leave her bot running in someone's world
        await mc.disconnect(quiet=True)
    app.router.on_shutdown.append(mc_shutdown)

    def mc_error(e: Exception) -> HTTPException:
        return HTTPException(400, detail={"message": str(e)})

    @app.get("/api/minecraft")
    async def mc_status(since: int = 0):
        return mc.snapshot(since)

    @app.post("/api/minecraft/install")
    async def mc_install():
        try:
            return await mc.install()
        except (MinecraftError, TimeoutError) as e:
            raise mc_error(e) from e

    @app.post("/api/minecraft/connect")
    async def mc_connect(body: McConnectIn):
        try:
            return await mc.connect(McSettings(**body.model_dump()))
        except MinecraftError as e:
            raise mc_error(e) from e

    @app.post("/api/minecraft/disconnect")
    async def mc_disconnect():
        return await mc.disconnect()

    @app.post("/api/minecraft/talk")
    async def mc_talk(body: McTalkIn):
        verdict = await crisis.check(body.text, "minecraft")
        if verdict.crisis:   # don't pass it to her in-game self: show the helplines in the app
            return {"crisis": True, "reply": CRISIS_REPLY, "line": None, "action": None}
        try:
            return await mc.talk(body.text)
        except MinecraftError as e:
            raise mc_error(e) from e

    @app.post("/api/minecraft/challenge")
    async def mc_challenge(body: McChallengeIn):
        try:
            if body.op == "start":
                return mc.challenge_start(body.kind or "", {"blueprint": body.blueprint, "role": body.role})
            if body.op == "end":
                return mc.challenge_end()
            return mc.challenge_mark(body.op)
        except MinecraftError as e:
            raise mc_error(e) from e

    # Her skill book (gaming/skills.py): what she learned works. Local only; sharing is opt-in
    # and has no server yet, so the switch only records the choice (docs/SKILLS.md).
    @app.get("/api/minecraft/skills")
    async def mc_skills():
        return mc.skills.public()

    @app.delete("/api/minecraft/skills/{rid}")
    async def mc_skill_forget(rid: str):
        if not mc.skills.forget(rid):
            raise HTTPException(404, detail={"message": "no such recipe"})
        return mc.skills.public()

    @app.delete("/api/minecraft/skills")
    async def mc_skills_forget_all():
        mc.skills.forget_all()
        return mc.skills.public()

    @app.post("/api/minecraft/skills/sharing")
    async def mc_skills_sharing(body: McSharingIn):
        mc.skills.set_sharing(body.on)
        return mc.skills.public()

    # Luanti: same agent, her body is the nami_buddy mod (gaming/luanti.py). The mod polls this.
    @app.post("/api/luanti/install")
    async def lt_install(body: LuantiInstallIn):
        try:
            return mc.luanti_install(body.folder or None, port=settings.port)
        except MinecraftError as e:
            raise mc_error(e) from e

    @app.post("/api/luanti/link")
    async def lt_link(body: LuantiLinkIn, x_nami_token: str | None = Header(default=None)):
        if not luanti_token_ok(settings.data_dir, x_nami_token):
            raise HTTPException(403, detail={"message": "wrong or missing link token: reinstall the mod from NAMI"})
        return mc.luanti_poll(body.events or [])

    @app.post("/api/minecraft/do")
    async def mc_do(body: McDoIn):
        from .gaming.minecraft import parse_do
        action = parse_do(body.command)
        if action is None:
            raise HTTPException(400, detail={"message": f"unknown command: {body.command}"})
        try:
            return await mc.act(action)
        except MinecraftError as e:
            raise mc_error(e) from e

    # -- Discord: Nami joins Tally's voice calls with friends (voice/discord_call.py) ----
    # Her own bot account; the token goes to the bot process only, never into a response.
    def record_dc_cost(result) -> float | None:
        cost = costs.estimate(UsageReport(
            model=result.model, text_in=result.usage.input_tokens - result.usage.cached_input_tokens,
            text_cached_in=result.usage.cached_input_tokens, text_out=result.usage.output_tokens))
        ledger.record(cost, kind="discord", model=result.model)
        return cost

    def remember_call(text: str) -> None:
        memories.add(text, category="conversation_history", kind="fact", origin="game",
                     source="reported by the app", status="approved")

    def dc_instructions(query: str) -> str:
        return build_instructions(persona(), mode="text", mood=state.mood_summary(),
                                  memories=format_for_prompt(memories.retrieve(query, k=4)))

    dc = DiscordCall(REPO_ROOT, settings.discord_bot_token, get_provider=lambda: holder["provider"],
                     instructions=dc_instructions, transcriber=stt, tts=tts, budget_check=ledger.check,
                     record_cost=record_dc_cost, voice=(getattr(tts, "offline_voice", lambda: None)() or settings.tts_voice),
                     on_call=lambda label: scene.report(SceneReport(playing=label)),
                     remember=remember_call, spawn=discord_spawn, safety=crisis)
    app.state.discord = dc

    def dc_dm(text: str) -> bool:
        """Notification by Discord DM (called from a worker thread): only to the bot's owner."""
        loop = phone_holder.get("loop")
        if loop is None or loop.is_closed():
            return False
        try:
            return asyncio.run_coroutine_threadsafe(dc.dm(text), loop).result(timeout=10)
        except Exception:  # noqa: BLE001
            return False
    notifier.discord_dm = dc_dm

    async def dc_shutdown():   # never leave her sitting in someone's call
        await dc.stop()
    app.router.on_shutdown.append(dc_shutdown)

    # ---- app updates (desktop shell's updater <-> "Update ready" banner; nami/app_update.py) ----
    def update_busy() -> list[str]:
        busy = []
        if gamer.playing_label():
            busy.append("your game session")
        if mc.playing_label():
            busy.append("the Minecraft run")
        if dc.call_label():
            busy.append("the Discord call")
        return busy

    app_update = AppUpdate(busy=update_busy)
    app.state.app_update = app_update

    @app.get("/api/app-update")
    async def app_update_get():
        return app_update.view()

    @app.post("/api/app-update/available")
    async def app_update_available(body: AppUpdateIn):
        try:
            return app_update.report(body.version, body.notes)
        except ValueError as e:
            raise HTTPException(400, str(e)) from e

    @app.post("/api/app-update/install")
    async def app_update_install():
        try:
            return app_update.request_install()
        except LookupError as e:
            raise HTTPException(404, str(e)) from e
        except RuntimeError as e:
            raise HTTPException(409, str(e)) from e

    @app.post("/api/app-update/later")
    async def app_update_later():
        return app_update.later()

    def dc_error(e: Exception) -> HTTPException:
        return HTTPException(400, detail={"message": str(e)})

    @app.get("/api/discord")
    async def dc_status(since: int = 0):
        return dc.snapshot(since)

    @app.post("/api/discord/install")
    async def dc_install():
        try:
            return await dc.install()
        except (DiscordError, TimeoutError) as e:
            raise dc_error(e) from e

    @app.post("/api/discord/start")
    async def dc_start():
        try:
            return await dc.start()
        except DiscordError as e:
            raise dc_error(e) from e

    @app.post("/api/discord/stop")
    async def dc_stop():
        return await dc.stop()

    @app.post("/api/discord/join")
    async def dc_join(body: DcJoinIn):
        try:
            return await dc.join(body.channel_id)
        except DiscordError as e:
            raise dc_error(e) from e

    @app.post("/api/discord/leave")
    async def dc_leave():
        return await dc.leave()

    @app.post("/api/discord/mode")
    async def dc_mode(body: DcModeIn):
        return dc.set_mode(body.mode)

    @app.post("/api/discord/ignore")
    async def dc_ignore(body: DcIgnoreIn):
        try:
            return dc.ignore(body.user_id, body.on)
        except DiscordError as e:
            raise dc_error(e) from e

    # -- "Hey Nami" wake word (voice/wake.py): opt-in, microphone read here, nothing stored ----
    # Paused while she talks or a call runs (the app reports those) and while her Discord bot
    # sits in a voice channel, so she never wakes herself up.
    wake = wake or WakeService(settings.wake_model, settings.data_dir / "wake.json",
                               extra_pause=lambda: "discord" if dc.phase == "in_call" else None)
    app.state.wake = wake
    if wake.enabled:
        wake.configure(enabled=True)   # re-check the model/microphone and start listening
    app.router.on_shutdown.append(lambda: wake.stop())

    @app.get("/api/wake")
    async def wake_status():
        return wake.status()

    @app.post("/api/wake")
    async def wake_set(body: WakeIn):
        return await run_in_threadpool(wake.configure, body.enabled, body.sensitivity)

    @app.post("/api/wake/pause")
    async def wake_pause(body: WakePauseIn):
        return wake.pause(body.reason, body.on)

    @app.get("/api/wake/events")
    async def wake_events(request: Request):
        q = wake.subscribe()

        async def events():
            try:
                yield "retry: 2000\n\n"
                yield f"data: {json.dumps({'type': 'status', **wake.status()})}\n\n"
                while True:
                    if await request.is_disconnected():
                        break
                    try:
                        ev = await asyncio.wait_for(q.get(), timeout=15)
                        yield f"data: {json.dumps(ev)}\n\n"
                    except asyncio.TimeoutError:
                        yield ": keep-alive\n\n"
            finally:
                wake.unsubscribe(q)

        return StreamingResponse(events(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    # -- screen watching: Tally shares a window/screen, Nami watches along --------
    # Opt-in only (the browser picker + a visible "watching" pill); frames are looked at once
    # and dropped. Nothing is stored: no chat turns, no memories, nothing on disk.
    base_profiles = load_reaction_profiles(settings.router_path.parent / "game_reactions.json")
    watch = ScreenWatch(profiles=base_profiles | {k: v for k, v in mods.game_profiles().items()
                                                  if k not in base_profiles})

    def mods_changed():
        """Game-profile mods join the 🎮 list; built-in games win a name clash."""
        extra = {k: v for k, v in mods.game_profiles().items() if k not in base_profiles}
        watch.profiles = base_profiles | extra
        if watch.game not in ("auto", *watch.profiles):
            watch.game = "auto"
    mods.on_change(mods_changed)
    looker_holder: dict = {"l": screen_looker}

    def screen_note() -> str | None:
        if not watch.active:
            return None
        title = watch.game_title()
        return (watch.summary() or "nothing yet") + (f" (Tally is playing {title})" if title else "")
    scene.screen = screen_note

    def make_looker():
        if screen_looker is not None:
            return screen_looker
        want = vision_provider()
        cur = looker_holder["l"]
        if cur is not None and getattr(cur, "name", None) == want and (
                want != "anthropic" or cur.model == settings.anthropic_model):
            return cur
        if want == "anthropic":
            looker_holder["l"] = AnthropicLook(settings.anthropic_api_key, settings.anthropic_model,
                                               settings.anthropic_effort)
        elif want == "nvidia":
            looker_holder["l"] = NvidiaLook(settings.nvidia_api_key, settings.nvidia_vision_model)
        elif want == "nami-cloud":
            looker_holder["l"] = CloudLook(settings.nami_license_key, settings.cloud_url)
        elif want == "openai":
            looker_holder["l"] = OpenAILook(settings.openai_api_key, Router.load(settings.router_path).route("gaming").model)
        else:
            looker_holder["l"] = None
        return looker_holder["l"]

    def screen_view() -> dict:
        return {"active": watch.active, "seen": watch.summary(), "mode": watch.mode, "quiet": watch.quiet,
                "game": watch.game, "detected": watch.detected, "game_title": watch.game_title(),
                "vision_provider": "test" if screen_looker is not None else vision_provider()}

    @app.get("/api/screen/games")
    async def screen_games():
        """Games she has a reaction profile for (config/game_reactions.json); 'auto' detects."""
        return {"games": [p.view() for p in watch.profiles.values()], "game": watch.game}

    @app.post("/api/screen/game")
    async def screen_game(body: ScreenGameIn):
        try:
            watch.set_game(body.game)
        except ScreenError as e:
            raise HTTPException(400, detail={"message": str(e)}) from e
        return screen_view()

    @app.get("/api/screen")
    async def screen_status():
        return screen_view()

    @app.post("/api/screen/start")
    async def screen_start(body: ScreenStartIn | None = None):
        if make_looker() is None:
            raise HTTPException(400, detail={"message": "Nami needs NVIDIA_API_KEY (free) or OPENAI_API_KEY "
                                                        "in .env to see your screen"})
        try:
            watch.start(body.mode if body else "game", body.game if body else None)
        except ScreenError as e:
            raise HTTPException(400, detail={"message": str(e)}) from e
        if watch.mode == "game":
            coach.begin()            # notes for the post-game recap (RAM only)
        else:
            coach.forget()
        return screen_view()

    @app.post("/api/screen/stop")
    async def screen_stop():
        watch.stop()
        coach.end()
        return screen_view()

    @app.post("/api/screen/look")
    async def screen_look(body: ScreenLookIn):
        if not watch.active:
            raise HTTPException(409, detail={"message": "screen sharing is off"})
        looker = make_looker()
        if looker is None:
            raise HTTPException(400, detail={"message": "no vision model configured"})
        budget_check()

        async def ask(task: str, image_url: str):
            system = build_instructions(persona(), mode="text", mood=state.mood_summary(),
                                        situation=scene.describe()) + "\n" + task
            return await looker.look(system, "Here's Tally's screen right now.", image_url, SCREEN_SCHEMA)
        try:
            look = await watch.look(body.image, ask)
        except ScreenError as e:
            raise HTTPException(400 if "picture" in str(e) or "data" in str(e) else 502,
                                detail={"message": str(e)}) from e
        if look is None:
            return {"skipped": True, **screen_view()}
        if not watch.active:  # Tally stopped sharing while she was looking: say nothing
            return {"skipped": True, **screen_view()}
        if watch.mode == "game":
            coach.note(look.seen, watch.game_title())
        cost = costs.estimate(UsageReport(model=look.model, text_in=look.input_tokens, text_out=look.output_tokens))
        ledger.record(cost, kind="screen", model=look.model, session_id=body.session_id)
        expr = classify_text(look.line).model_dump() if look.speak else None
        return {"skipped": False, "speak": look.speak, "line": look.line, "expression": expr,
                "cost_usd": cost, **screen_view()}

    # -- post-game coach: recap after a game session (docs/COACH.md) -----------
    @app.get("/api/coach")
    async def coach_status():
        return coach.view()

    @app.post("/api/coach/settings")
    async def coach_settings(body: CoachSettingsIn):
        coach.set(recap=body.recap, no_spoilers=body.no_spoilers)
        return coach.view()

    @app.post("/api/coach/forget")
    async def coach_forget():
        coach.forget()
        return coach.view()

    @app.post("/api/coach/recap")
    async def coach_recap(body: SessionIn):
        why = coach.ready()
        if why is not None:
            return {"recap": None, "reason": why, **coach.view()}
        p = holder["provider"]
        text, cost = None, 0.0
        if p.name != "mock":
            try:
                ledger.check()
                instructions = build_instructions(persona(), mode="text", mood=state.mood_summary())
                result = await p.respond(instructions, [ChatMessage("user", coach.recap_prompt())])
                text = result.text
                cost = costs.estimate(UsageReport(
                    model=result.model, text_in=result.usage.input_tokens - result.usage.cached_input_tokens,
                    text_cached_in=result.usage.cached_input_tokens, text_out=result.usage.output_tokens))
                ledger.record(cost, kind="coach", model=result.model, session_id=body.session_id)
            except (ProviderError, BudgetExceeded):
                text = None              # offline or over budget: the kind template below
        recap = coach.build(text)
        if body.session_id:
            store.add(session_id=body.session_id, role="assistant", text=recap.line, channel="text",
                      personality_version=persona().version)
        return {"recap": recap.view(), "expression": classify_text(recap.line).model_dump(),
                "cost_usd": cost, **coach.view()}

    # -- play together: clips, stream co-host, mini-games, watch party, stats (nami/play) --
    app.state.play = register_play(app, PlayDeps(
        settings=settings, provider=lambda: holder["provider"], personality=persona,
        mood=lambda: state.mood_summary(), situation=scene.describe, memories=memories, budget_check=budget_check,
        ledger=ledger, costs=costs, watch=watch, minecraft=mc))
    # -- weekly "Our week" recap video (nami/play/recap.py) --------------------
    _play = app.state.play
    _recap_voice = getattr(tts, "offline_voice", lambda: None)() or "piper:en_US-hfc_female-medium"   # free, local: never paid for
    register_recap(app, RecapStore(
        settings.data_dir / "nami.sqlite3", stats_values=_play["stats"].values, unlocked=_play["stats"].unlocked,
        achievements=lambda: {a.id: a.title for a in _play["stats"].achievements},
        clips=lambda: _play["clips"].list(limit=200),
        diary=lambda: [e.to_dict() for e in life.journal.list(limit=21)]),
        Renderer(_play["clips"].ffmpeg, _play["clips"].out_dir, lambda text: tts.synthesize(_recap_voice, text)),
        notify=lambda line: notifier.notify_soon("recap", line, tag="recap"))

    # -- photo mode + "Playing with Nami" Discord status (nami/play/share_routes.py) --
    app.state.share = register_share(app, settings)
    # -- Nami on the game: see-through overlay window mirrors the app (nami/desk.py) --
    register_desk(app, Path(settings.frontend_dist), REPO_ROOT / "desk-overlay")
    # -- everyday helper: reminders and alarms, study buddy, music -------------
    app.include_router(everyday_router(everyday))
    app.include_router(life_router(life, diary_writer))

    # -- avatars (user-supplied VRM files in assets/avatars) -------------------
    avatars_dir = settings.avatars_dir
    if avatars_dir.is_dir():
        app.mount("/avatars", StaticFiles(directory=avatars_dir), name="avatars")

    @app.get("/api/avatars")
    async def list_avatars():
        files = sorted(p.name for p in avatars_dir.glob("*.vrm")) if avatars_dir.is_dir() else []
        # whole-model outfits for the wardrobe: assets/avatars/outfits/*.vrm
        outfits = sorted(p.name for p in (avatars_dir / "outfits").glob("*.vrm")) if avatars_dir.is_dir() else []
        return {"avatars": files, "default": "nami.vrm" if "nami.vrm" in files else
                (files[0] if files else None), "outfits": outfits}

    # -- room decorating layouts (data/decor.json) -----------------------------
    decor_store = DecorStore(settings.data_dir / "decor.json")

    @app.get("/api/decor")
    async def decor_all():
        return {"rooms": decor_store.all()}

    @app.put("/api/decor/{room}")
    async def decor_put(room: str, body: DecorLayout):
        if not re.match(DECOR_ROOM_PATTERN, room):
            raise HTTPException(400, "bad room name")
        return {"room": room, "items": decor_store.put(room, body)}

    # -- room codes + friend invites (nami/rooms.py, docs/ROOMS.md) -------------
    register_rooms(app, decor_store, settings.data_dir, room_cloud)

    # -- hand-made moves (user-supplied .vrma files in assets/animations) -----
    anims_dir = settings.animations_dir
    if anims_dir.is_dir():
        app.mount("/animations", StaticFiles(directory=anims_dir), name="animations")

    @app.get("/api/animations")
    async def list_animations():
        names = sorted(p.stem for p in anims_dir.glob("*.vrma")) if anims_dir.is_dir() else []
        return {"animations": names}

    # -- extra rooms (user-supplied models in assets/rooms/<name>/room.fbx) ----
    rooms_dir = settings.rooms_dir
    if rooms_dir.is_dir():
        app.mount("/rooms", StaticFiles(directory=rooms_dir), name="rooms")

    @app.get("/api/rooms")
    async def list_rooms():
        names = sorted(p.parent.name for p in rooms_dir.glob("*/room.fbx")) if rooms_dir.is_dir() else []
        return {"rooms": names}

    # -- custom companions (character creator) --------------------------------
    register_companions(app, companions, lambda: core.get().personality.name)

    # -- Creator Workshop: local .namipack import/export (nami/workshop.py, docs/WORKSHOP.md) --
    register_workshop(app, Workshop(settings.data_dir, settings.avatars_dir, settings.animations_dir,
                                    settings.rooms_dir, decor_store, companions, mods))
    # -- mods: data mods + sandboxed script mods built on packs (nami/mods.py, docs/MODDING.md) --
    register_mods(app, mods)

    # -- duo mode: a second companion in the room, taking turns -------------------
    def describe_speaker(cid: str) -> dict:
        c = companions.get(cid) if cid != BUILTIN_ID else None
        if c is None:
            return {"id": BUILTIN_ID, "name": current_core().personality.name, "builtin": True,
                    "voice": None, "has_avatar": True, "updated_at": 0}
        return {"id": c.id, "name": c.name, "builtin": False, "voice": c.voice,
                "has_avatar": c.avatar is not None, "updated_at": c.updated_at}

    register_duo(app, duo, lambda cid: cid == BUILTIN_ID or companions.get(cid) is not None,
                 companions.active, describe_speaker)

    # -- offline mode: a model on this PC (Ollama), measured on this PC ---------
    register_offline(app, settings, holder, lambda: build_instructions(
        persona(), mode="text", mood=state.mood_summary(), situation=scene.describe()))

    # -- phone companion: separate home-network server, off by default (docs/PHONE.md) --
    def phone_me() -> dict:
        who = persona()
        c = companions.active_companion()
        return {"companion": {"name": who.name, "tagline": c.tagline if c else "",
                              "voice": c.voice if c else None}}

    def phone_history(session_id: str, limit: int) -> list[dict]:
        return [{"role": t.role, "text": t.text, "at": t.created_at}
                for t in store.recent(session_id, limit=limit)]

    async def phone_chat(session_id: str, text: str) -> dict:
        r = await run_chat(session_id, text, via="phone")
        return {"reply": r["reply"], "emotion": r["expression"].get("emotion"), "at": time.time()}

    phone_holder["server"] = PhoneServer(
        lambda: build_phone_app(phone_hub, chat=phone_chat, history=phone_history, me=phone_me,
                                dist=settings.frontend_dist, notifier=notifier),
        settings.phone_port, tls=phone_tls)
    register_phone(app, phone_hub, phone_holder["server"], notifier)
    app.state.phone_hub = phone_hub
    app.state.phone_app = lambda: build_phone_app(phone_hub, chat=phone_chat, history=phone_history,
                                                  me=phone_me, dist=settings.frontend_dist, notifier=notifier)

    # -- frontend ------------------------------------------------------------
    dist: Path = settings.frontend_dist
    if dist.is_dir() and (dist / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}")
        async def spa(path: str):
            target = (dist / path).resolve()
            if path and target.is_file() and dist.resolve() in target.parents:
                return FileResponse(target)
            return FileResponse(dist / "index.html")

    return app
