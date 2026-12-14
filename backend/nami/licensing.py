"""NAMI plan licence (Plus / Gamer) for the cloud brain.

A licence key comes from the website after checkout (website/functions). The app keeps it in
<user folder>/license.json, sends it only to the NAMI cloud (Authorization header), and never
returns it from any endpoint: /api/license shows the last four characters at most.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import httpx

# NAMI-XXXX-XXXX-XXXX-XXXX, Crockford base32 (no I, L, O, U); same format as website/functions/_lib/keys.ts
KEY_RE = re.compile(r"^NAMI(-[0-9A-HJKMNP-TV-Z]{4}){4}$")


def normalize_key(raw: str) -> str | None:
    key = re.sub(r"\s+", "", raw or "").upper()
    return key if KEY_RE.match(key) else None


def read_license_key(path: Path) -> str | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return normalize_key(str(data.get("key", ""))) if isinstance(data, dict) else None


def write_license_key(path: Path, key: str | None) -> None:
    if key is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"key": key}), encoding="utf-8")
    os.replace(tmp, path)


def masked(key: str | None) -> str | None:
    return f"NAMI-…-{key[-4:]}" if key else None


async def plan_status(cloud_url: str, key: str, client: httpx.AsyncClient | None = None) -> dict:
    """Ask the NAMI cloud which plan this key has and how much of the month is used."""
    own = client is None
    client = client or httpx.AsyncClient(timeout=10.0)
    try:
        r = await client.get(f"{cloud_url.rstrip('/')}/api/ai/v1/me", headers={"Authorization": f"Bearer {key}"})
    except httpx.HTTPError:
        return {"ok": False, "error": "Can't reach the NAMI website right now."}
    finally:
        if own:
            await client.aclose()
    if r.status_code == 401:
        return {"ok": False, "error": "That licence key wasn't recognised."}
    if r.status_code != 200:
        return {"ok": False, "error": f"NAMI website answered {r.status_code}."}
    body = r.json()
    allowed = ("tier", "status", "messages_used", "messages_cap", "period", "renews_at", "owns_app",
               "allowance_used_pct", "today_used_pct", "chat_messages_left", "voice_minutes_left",
               "resets_on", "warning")
    return {"ok": True, **{k: body.get(k) for k in allowed}}
