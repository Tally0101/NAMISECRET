"""Diagnostics, consent and opt-in crash/usage reporting routes."""

from __future__ import annotations

import platform
import sys
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .consent import Consent
from .crash import CrashReporter
from .logs import tail
from .usage import BadEvent, UsageCounter


class ConsentIn(BaseModel):
    crash_reports: bool | None = None
    usage_counts: bool | None = None


class FrontendErrorIn(BaseModel):
    kind: str = Field(pattern="^(react|window|promise|webgl)$")
    message: str = Field(min_length=1, max_length=2000)
    stack: str | None = Field(default=None, max_length=8000)
    where: str | None = Field(default=None, max_length=120)


class EventIn(BaseModel):
    name: str = Field(max_length=40)
    props: dict[str, str] = Field(default_factory=dict)


def register_telemetry(app: FastAPI, data_dir: Path, consent: Consent, crash: CrashReporter,
                       usage: UsageCounter, version: str) -> None:
    def status() -> dict:
        # whether a destination exists, never the DSN or app key themselves
        return {**consent.snapshot(), "crash_available": crash.available, "usage_available": usage.available,
                "crash_started": crash.started}

    @app.get("/api/telemetry")
    async def telemetry_status():
        return status()

    @app.post("/api/telemetry")
    async def telemetry_set(body: ConsentIn):
        consent.set(body.crash_reports, body.usage_counts)
        crash.start()
        return status()

    @app.post("/api/telemetry/error")
    async def telemetry_error(body: FrontendErrorIn):
        """An error from the app window. Logged locally (scrubbed in diagnostics); sent to
        Sentry only with consent."""
        import logging
        logging.getLogger("nami.frontend").error("%s error: %s", body.kind, body.message[:300])
        return {"sent": crash.report_frontend(body.kind, body.message, body.stack, body.where)}

    @app.post("/api/telemetry/event")
    async def telemetry_event(body: EventIn):
        try:
            sent = await usage.track(body.name, body.props)
        except BadEvent as e:
            raise HTTPException(400, str(e)) from e
        return {"sent": sent}

    @app.get("/api/diagnostics")
    async def diagnostics(lines: int = 200):
        """For Settings → Copy diagnostics: version, platform, the last log lines (scrubbed)."""
        return {"version": version, "python": sys.version.split()[0],
                "os": f"{platform.system()} {platform.release()}", "machine": platform.machine(),
                "log": tail(data_dir, max(1, min(lines, 500)))}
