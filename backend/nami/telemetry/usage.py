"""Anonymous usage counts to Aptabase, only with the player's consent and only when an app key
is configured (NAMI_APTABASE_KEY, e.g. A-US-1234567890). Nothing is sent otherwise.

Closed list of events and property values (never chat text, names, memories or file paths).
Aptabase has no device ids, cookies or fingerprinting; the session id here is random per app run.
API shape (POST {host}/api/v0/event, App-Key header, JSON body with timestamp, sessionId,
eventName, systemProps, props) copied from aptabase-js packages/shared.ts, checked 2026-12-14
(docs/RESEARCH.md). We call the HTTP API directly with httpx, so no SDK is bundled.
"""

from __future__ import annotations

import logging
import random
import time
from collections.abc import Callable
from datetime import UTC, datetime

import httpx

log = logging.getLogger("nami.telemetry")

HOSTS = {"US": "https://us.aptabase.com", "EU": "https://eu.aptabase.com"}

PANELS = ("chat", "settings", "memory", "play", "everyday", "style", "life", "companions", "phone",
          "discord", "photo", "overlay", "minecraft", "console", "rally")
EVENTS: dict[str, dict[str, tuple | type]] = {
    "app_started": {"quality": ("high", "low"), "fps": ("<20", "20-40", "40-55", "55+"),
                    "brain": ("none", "free", "own", "plan", "offline")},
    "onboarding_step": {"step": ("hello", "name", "voice", "brain", "tour", "done", "skipped")},
    "feature_opened": {"panel": PANELS},
    "call_started": {"kind": ("free", "own_key", "plan")},
    "game_profile": {"game": ("minecraft", "roblox", "farming", "shooter", "rpg", "other")},
    "crash_recovered": {"where": ("app", "avatar", "backend")},
}


class BadEvent(ValueError):
    pass


def validate(name: str, props: dict | None) -> dict[str, str]:
    """Only known events, only known props, only known values. Anything else is refused."""
    spec = EVENTS.get(name)
    if spec is None:
        raise BadEvent(f"unknown event {name!r}")
    out: dict[str, str] = {}
    for k, v in (props or {}).items():
        allowed = spec.get(k)
        if allowed is None or not isinstance(v, str) or v not in allowed:
            raise BadEvent(f"{name}: {k} not allowed")
        out[k] = v
    return out


class UsageCounter:
    def __init__(self, app_key: str | None, consent: Callable[[], bool], version: str = "0.1.0",
                 client: httpx.AsyncClient | None = None):
        self.app_key = app_key
        self.consent = consent
        self.version = version
        self._client = client
        self.session_id = f"{int(time.time())}{random.randint(0, 99_999_999):08d}"
        self.sent = 0

    @property
    def url(self) -> str | None:
        parts = (self.app_key or "").split("-")
        if len(parts) != 3 or parts[1] not in HOSTS:
            return None
        return f"{HOSTS[parts[1]]}/api/v0/event"

    @property
    def available(self) -> bool:
        return self.url is not None

    async def track(self, name: str, props: dict | None = None) -> bool:
        clean = validate(name, props)       # refuse bad events even when sending is off
        if not (self.consent() and self.url):
            return False
        body = {"timestamp": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
                "sessionId": self.session_id, "eventName": name,
                "systemProps": {"locale": "", "isDebug": False, "appVersion": self.version, "sdkVersion": "nami-http@1"},
                "props": clean}
        client = self._client or httpx.AsyncClient(timeout=5.0)
        try:
            r = await client.post(self.url, json=body, headers={"App-Key": self.app_key or ""})
            ok = r.status_code < 300
        except httpx.HTTPError:
            ok = False
        finally:
            if self._client is None:
                await client.aclose()
        self.sent += ok
        return ok
