"""HTTP routes for the play-together features (clips, co-host, mini-games, watch party, stats).

Kept out of app.py so other work on the app doesn't collide: create_app() builds a PlayDeps
with what these routes need and calls register_play() once, before the page fallback.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..expression import validate_expression
from ..intelligence.providers import ChatMessage, ProviderError
from ..personality import build_instructions
from ..telemetry.costs import UsageReport
from .clips import ClipError, ClipStore
from .cohost import COHOST_TASK, ChatMsg, CoHost
from .stats import PlayStats, StatsError, load_achievements
from .trivia import TriviaBank, knowme_round


@dataclass
class PlayDeps:
    settings: object
    provider: Callable[[], object]          # current chat provider
    personality: Callable[[], object]       # current nami_core personality
    mood: Callable[[], str]
    situation: Callable[[], str | None]
    memories: object                        # MemoryStore
    budget_check: Callable[[], None]
    ledger: object
    costs: object
    watch: object                           # ScreenWatch
    clips: ClipStore | None = None


class GameResultIn(BaseModel):
    game: str = Field(max_length=20)
    result: str = Field(max_length=10)
    seconds: float = Field(default=0, ge=0, le=86_400)


class BumpIn(BaseModel):
    key: str = Field(max_length=30)
    n: float = Field(default=1, ge=0, le=86_400)


class ClipFinishIn(BaseModel):
    seconds: float = Field(default=30, ge=3, le=120)
    total_seconds: float | None = Field(default=None, ge=0, le=600)
    auto: bool = False                      # Nami saved it herself (auto-clips)
    caption: str | None = Field(default=None, max_length=600)


class TriviaIn(BaseModel):
    topic: str = Field(default="general", max_length=40)
    fresh: bool = False


class CoHostIn(BaseModel):
    twitch_channel: str | None = Field(default=None, max_length=60)
    youtube_video_id: str | None = Field(default=None, max_length=200)
    reply_every_s: int | None = Field(default=None, ge=1, le=600)
    mods_only: bool | None = None
    thank_events: bool | None = None
    blocklist: list[str] | None = Field(default=None, max_length=200)


class TestChatIn(BaseModel):
    user: str = Field(default="viewer", max_length=40)
    text: str = Field(min_length=1, max_length=500)
    kind: str = Field(default="message", pattern="^(message|sub|gift|raid|follow)$")
    mod: bool = False


class HeardIn(BaseModel):
    text: str = Field(min_length=1, max_length=600)


class QuietIn(BaseModel):
    quiet: bool


def register_play(app: FastAPI, d: PlayDeps) -> dict:
    data_dir: Path = d.settings.data_dir
    from ..config import REPO_ROOT  # the shipped files (repo, or the packaged bundle)

    stats = PlayStats(data_dir / "nami.sqlite3", load_achievements(REPO_ROOT / "config" / "achievements.json"))
    clips = d.clips or ClipStore()
    bank = TriviaBank(data_dir / "trivia_cache.json")

    def record(kind: str):
        def _rec(result) -> float | None:
            u = result.usage
            cost = d.costs.estimate(UsageReport(model=result.model, text_in=u.input_tokens - u.cached_input_tokens,
                                                text_cached_in=u.cached_input_tokens, text_out=u.output_tokens))
            d.ledger.record(cost, kind=kind, model=result.model)
            return cost
        return _rec

    def unlocked_view(new) -> list[dict]:
        values, have = stats.values(), stats.unlocked()
        return [stats.view(a, values, have) for a in new]

    # -- stats + achievements --------------------------------------------------------
    @app.get("/api/play/stats")
    async def play_stats():
        return stats.snapshot()

    @app.post("/api/play/stats/game")
    async def play_game_result(body: GameResultIn):
        try:
            new = stats.record_game(body.game, body.result, body.seconds)
        except StatsError as e:
            raise HTTPException(400, str(e)) from e
        return {**stats.snapshot(), "new": unlocked_view(new)}

    @app.post("/api/play/stats/bump")
    async def play_bump(body: BumpIn):
        try:
            new = stats.bump(body.key, body.n)
        except StatsError as e:
            raise HTTPException(400, str(e)) from e
        return {"new": unlocked_view(new)}

    # -- clips --------------------------------------------------------------------
    def clip_error(e: ClipError) -> HTTPException:
        return HTTPException(e.status, detail={"message": str(e)})

    @app.get("/api/clips")
    async def clips_list():
        return {**clips.status(), "clips": clips.list()}

    @app.post("/api/clips/begin")
    async def clips_begin():
        return {"id": clips.begin()}

    @app.post("/api/clips/{cid}/part/{index}")
    async def clips_part(cid: str, index: int, request: Request):
        data = await request.body()
        try:
            clips.add_part(cid, index, data)
        except ClipError as e:
            raise clip_error(e) from e
        return {"ok": True}

    @app.post("/api/clips/{cid}/finish")
    async def clips_finish(cid: str, body: ClipFinishIn):
        try:
            out = await run_in_threadpool(clips.finish, cid, body.seconds, body.total_seconds, body.auto, body.caption)
        except ClipError as e:
            raise clip_error(e) from e
        new = [] if body.auto else stats.bump("clips_made")   # trophies count the clips Tally saves
        return {**out, "new": unlocked_view(new)}

    @app.get("/api/clips/file/{name}")
    async def clips_file(name: str):
        p = clips.path(name)
        if p is None:
            raise HTTPException(404, "no such clip")
        return FileResponse(p)

    @app.delete("/api/clips/file/{name}")
    async def clips_delete(name: str):
        try:
            return {"deleted": await run_in_threadpool(clips.delete, name)}
        except ClipError as e:
            raise clip_error(e) from e

    @app.post("/api/clips/open-folder")
    async def clips_open():
        return {"opened": await run_in_threadpool(clips.open_folder), "folder": str(clips.out_dir)}

    # -- mini-game questions ----------------------------------------------------------
    @app.post("/api/play/trivia")
    async def play_trivia(body: TriviaIn):
        return await bank.round(body.topic, d.provider(), d.budget_check, record("trivia"), fresh=body.fresh)

    @app.post("/api/play/knowme")
    async def play_knowme():
        mems = d.memories.list(status="approved")
        try:
            return await knowme_round(mems, d.provider(), d.budget_check, record("game_talk"))
        except ProviderError as e:
            raise HTTPException(503, detail={"message": str(e)}) from e
        except Exception as e:  # noqa: BLE001 - BudgetExceeded
            raise HTTPException(429, detail={"message": str(e)}) from e

    # -- stream co-host -------------------------------------------------------------
    async def cohost_reply(name: str, text: str):
        p = d.provider()
        if getattr(p, "name", "mock") == "mock":
            return None
        d.budget_check()
        # no memories on stream, and a public-stream rule set on top of her personality
        instructions = build_instructions(d.personality(), mode="voice", mood=d.mood()) + "\n" + COHOST_TASK
        result = await p.respond(instructions, [ChatMessage("user", f"[stream chat] {name} says: {text}")])
        record("cohost")(result)
        expr = validate_expression(result.expression.model_dump(), source="model").model_dump()
        return result.text, expr

    cohost = CoHost(data_dir / "cohost.json", cohost_reply, youtube_key=getattr(d.settings, "youtube_api_key", None))
    app.state.cohost = cohost

    @app.get("/api/cohost")
    async def cohost_get(since: int = 0):
        return cohost.snapshot(since)

    @app.put("/api/cohost/settings")
    async def cohost_settings(body: CoHostIn):
        cohost.update({k: v for k, v in body.model_dump().items() if v is not None})
        return cohost.snapshot()

    @app.post("/api/cohost/start")
    async def cohost_start():
        await cohost.start()
        new = stats.bump("cohost_sessions")
        return {**cohost.snapshot(), "new": unlocked_view(new)}

    @app.post("/api/cohost/stop")
    async def cohost_stop():
        await cohost.stop()
        return cohost.snapshot()

    @app.post("/api/cohost/test")
    async def cohost_test(body: TestChatIn):
        """Pretend chat message (for trying the overlay without going live)."""
        if not cohost.active:
            raise HTTPException(409, detail={"message": "start co-host mode first"})
        kept = cohost.receive(ChatMsg("test", body.user, body.text, mod=body.mod, kind=body.kind))
        return {"kept": kept, **cohost.snapshot()}

    @app.get("/overlay")
    async def overlay_page():
        page = Path(d.settings.frontend_dist) / "overlay.html"
        if not page.is_file():
            raise HTTPException(404, "overlay page not built: run npm run build in frontend/")
        return FileResponse(page)

    # -- watch party (extends screen watching) -----------------------------------------
    @app.post("/api/play/watch/heard")
    async def watch_heard(body: HeardIn):
        if not d.watch.active or d.watch.mode != "watch":
            raise HTTPException(409, detail={"message": "watch party is off"})
        d.watch.hear(body.text)
        return {"heard": len(d.watch.heard)}

    @app.post("/api/play/watch/quiet")
    async def watch_quiet(body: QuietIn):
        d.watch.quiet = body.quiet
        return {"quiet": d.watch.quiet}

    return {"stats": stats, "clips": clips, "cohost": cohost, "bank": bank, "started": time.time()}
