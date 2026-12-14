"""HTTP routes for photo mode (/api/photos) and the Discord status (/api/presence).

Kept out of app.py and play/routes.py: create_app() calls register_share() once.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..config import Settings
from .photos import MAX_BYTES, PhotoError, PhotoStore
from .presence import ACTIVITIES, MINIGAMES, Presence, app_id_from_token


class PresenceIn(BaseModel):
    activity: str = Field(default="hangout", max_length=16)
    title: str | None = Field(default=None, max_length=200)
    minigame: str | None = Field(default=None, max_length=16)


class PresenceSettingsIn(BaseModel):
    enabled: bool | None = None
    show_game: bool | None = None


def register_share(app: FastAPI, settings: Settings, *, photos: PhotoStore | None = None,
                   presence: Presence | None = None) -> dict:
    photos = photos or PhotoStore()
    if presence is None:
        app_id = settings.discord_app_id or app_id_from_token(settings.discord_bot_token)
        presence = Presence(settings.data_dir, app_id=app_id, site_url=settings.site_url)

    def err(e: PhotoError) -> HTTPException:
        return HTTPException(e.status, str(e))

    # -- photo mode -------------------------------------------------------------
    @app.get("/api/photos")
    async def photos_list():
        return {**photos.status(), "site_url": settings.site_url, "photos": photos.list()}

    @app.post("/api/photos")
    async def photos_save(request: Request, format: str = "photo"):
        size = int(request.headers.get("content-length") or 0)
        if size > MAX_BYTES:
            raise HTTPException(413, "picture too large")
        data = await request.body()
        try:
            out = await run_in_threadpool(photos.save, data, format)
        except PhotoError as e:
            raise err(e) from e
        play = getattr(app.state, "play", None)
        stats = play.get("stats") if isinstance(play, dict) else None
        new: list[dict] = []
        if stats is not None:
            try:
                got = stats.bump("photos_taken")
                values, have = stats.values(), stats.unlocked()
                new = [stats.view(a, values, have) for a in got]
            except Exception:  # noqa: BLE001 - a trophy counter must never lose the picture
                logging.getLogger("nami").warning("photo share: trophy counter failed", exc_info=True)
                new = []
        return {**out, "unlocked": new}

    @app.get("/api/photos/file/{name}")
    async def photos_file(name: str):
        p = photos.path(name)
        if p is None:
            raise HTTPException(404, "no such picture")
        return FileResponse(p, media_type="image/png")

    @app.delete("/api/photos/file/{name}")
    async def photos_delete(name: str):
        try:
            return {"deleted": await run_in_threadpool(photos.delete, name)}
        except PhotoError as e:
            raise err(e) from e

    @app.post("/api/photos/file/{name}/wallpaper")
    async def photos_wallpaper(name: str):
        try:
            return {"ok": await run_in_threadpool(photos.set_wallpaper, name)}
        except PhotoError as e:
            raise err(e) from e

    @app.post("/api/photos/open-folder")
    async def photos_open():
        return {"opened": await run_in_threadpool(photos.open_folder), "folder": str(photos.out_dir)}

    # -- "Playing with Nami" Discord status ----------------------------------------
    @app.get("/api/presence")
    async def presence_status():
        return presence.status()

    @app.post("/api/presence")
    async def presence_update(body: PresenceIn):
        if body.activity not in ACTIVITIES:
            raise HTTPException(400, "unknown activity")
        mg = body.minigame if body.minigame in MINIGAMES else None
        return presence.update(body.activity, body.title, mg)

    @app.post("/api/presence/clear")
    async def presence_clear():
        presence.clear()
        return presence.status()

    @app.post("/api/presence/settings")
    async def presence_settings(body: PresenceSettingsIn):
        return await run_in_threadpool(presence.configure, body.enabled, body.show_game)

    return {"photos": photos, "presence": presence}
