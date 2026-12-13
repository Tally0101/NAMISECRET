"""HTTP endpoints for her life: /api/life (status), birthday, diary."""

from __future__ import annotations

from collections.abc import Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .journal import Writer
from .service import Life


class PropIn(BaseModel):
    prop: str = Field(max_length=20)
    hidden: bool


class BirthdayIn(BaseModel):
    birthday: str | None = Field(default=None, max_length=5)   # MM-DD, or null to forget it


def life_router(life: Life, writer: Callable[[], Writer | None]) -> APIRouter:
    """`writer` is a callable returning the diary writer to use right now (None: offline template)."""
    r = APIRouter(prefix="/api/life")

    @r.get("")
    async def status():
        life.touch()
        return life.status()

    @r.get("/routine")
    async def routine():
        return {"blocks": [b.to_dict() for b in life.routine().blocks]}

    @r.post("/birthday")
    async def birthday(body: BirthdayIn):
        try:
            life.set_birthday(body.birthday or None)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        return life.status()

    @r.post("/story/seen")
    async def story_seen():
        life.story_seen()
        return life.status()

    @r.post("/story/prop")
    async def story_prop(body: PropIn):
        """Put one of her things away (or back out). Tally decides what stays in the room."""
        try:
            life.story_prop(body.prop, body.hidden)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        return life.status()

    @r.get("/journal")
    async def journal(catch_up: bool = True):
        written = await life.catch_up_journal(writer()) if catch_up else 0
        return {"entries": [e.to_dict() for e in life.journal.list()], "written": written}

    @r.post("/journal/today")
    async def journal_today():
        e = await life.write_today(writer())
        if e is None:
            raise HTTPException(409, "Nothing to write about yet: chat with Nami today first.")
        return {"entry": e.to_dict(), "entries": [x.to_dict() for x in life.journal.list()]}

    @r.delete("/journal/{day}")
    async def journal_delete(day: str):
        if not life.journal.delete(day):
            raise HTTPException(404, "no entry for that day")
        return {"deleted": day}

    return r
