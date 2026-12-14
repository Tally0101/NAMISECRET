"""HTTP routes for the safety module (registered by app.create_app)."""

from __future__ import annotations

from fastapi import FastAPI
from pydantic import BaseModel, Field

from .age import AgeGate
from .crisis import CRISIS_REPLY, CrisisCheck
from .disclosure import AI_NOTICE, AI_REMINDER


class SafetyCheckIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    session_id: str = Field(default="", max_length=64)


class AgeIn(BaseModel):
    birth_year: int = Field(ge=1900, le=2100)
    birth_month: int = Field(ge=1, le=12)


def register_safety(app: FastAPI, crisis: CrisisCheck, age: AgeGate) -> None:
    @app.get("/api/safety")
    async def safety_info():
        """Fixed texts the app shows (so the frontend never makes its own), the age gate, and
        whether the moderation layer is on. Counts only; never any text the player said."""
        return {"crisis_reply": CRISIS_REPLY, "ai_notice": AI_NOTICE, "ai_reminder": AI_REMINDER,
                "moderation": crisis.moderation_available, "age": age.status()}

    @app.post("/api/safety/check")
    async def safety_check(body: SafetyCheckIn):
        """Check one thing the player said (live voice transcripts: the backend never hears
        those otherwise). On a hit the app ends the call and shows the crisis card."""
        v = await crisis.check(body.text, body.session_id)
        return {**v.public(), "reply": CRISIS_REPLY if v.crisis else None}

    @app.get("/api/safety/age")
    async def age_status():
        return age.status()

    @app.post("/api/safety/age")
    async def age_answer(body: AgeIn):
        """Month + year of birth, used once and dropped: only age_ok or refused is stored."""
        return age.answer(body.birth_year, body.birth_month)
