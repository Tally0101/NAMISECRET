"""Live voice on a NAMI plan (no OpenAI key on this PC).

The website mints the voice session and keeps its secret; this backend relays the app's WebRTC
offer to the website (so the browser only ever talks to 127.0.0.1) and passes on the app's
once-a-minute "still talking" ticks. The website bills minutes by its own clock and hangs up when
the plan's voice time runs out; a minute before, it says so and Nami says goodbye.
"""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from ..intelligence.providers.base import ProviderError

ALLOWANCE_MESSAGES = {
    "allowance_used": "this month's plan allowance is used up (it resets next month)",
    "allowance_daily": "today's share of your plan is used up (back tomorrow)",
    "allowance_voice": "this month's live voice time is used up; text chat still works",
}


@dataclass
class PlanCall:
    nami_call: str
    expires_at: int
    model: str
    voice: str | None
    minutes_left: int


def _error(r: httpx.Response) -> ProviderError:
    try:
        err = r.json().get("error") or {}
    except ValueError:
        err = {}
    code = str(err.get("code") or "")
    if code in ALLOWANCE_MESSAGES:
        e = ProviderError("nami-cloud", ALLOWANCE_MESSAGES[code])
        e.code = code  # type: ignore[attr-defined]
        return e
    if r.status_code == 401:
        return ProviderError("nami-cloud", "licence key not recognised (check Settings → NAMI plan)")
    if r.status_code == 403:
        return ProviderError("nami-cloud", str(err.get("message") or "your NAMI plan isn't active"))
    return ProviderError("nami-cloud", str(err.get("message") or f"NAMI cloud error {r.status_code}"),
                         retryable=r.status_code >= 500)


class PlanVoice:
    def __init__(self, cloud_url: str, licence: str, client: httpx.AsyncClient | None = None):
        self.base = cloud_url.rstrip("/") + "/api/ai/v1/realtime"
        self.licence = licence
        self._client = client

    def _c(self) -> httpx.AsyncClient:
        return self._client or httpx.AsyncClient(timeout=20.0)

    def _auth(self) -> dict:
        return {"Authorization": f"Bearer {self.licence}"}

    async def _post(self, path: str, **kw) -> httpx.Response:
        c = self._c()
        try:
            return await c.post(self.base + path, headers={**self._auth(), **kw.pop("headers", {})}, **kw)
        except httpx.HTTPError as e:
            raise ProviderError("nami-cloud", "can't reach the NAMI website", retryable=True) from e
        finally:
            if c is not self._client:
                await c.aclose()

    async def start(self, session: dict) -> PlanCall:
        r = await self._post("/client_secrets", json={"session": session})
        if r.status_code != 200:
            raise _error(r)
        d = r.json()
        return PlanCall(nami_call=str(d["nami_call"]), expires_at=int(d.get("expires_at") or 0),
                        model=str(d.get("model") or "plan"), voice=d.get("voice"),
                        minutes_left=int(d.get("minutes_left") or 0))

    async def connect(self, nami_call: str, sdp: str) -> str:
        r = await self._post("/calls", params={"nami_call": nami_call}, content=sdp.encode(),
                             headers={"Content-Type": "application/sdp"})
        if r.status_code not in (200, 201):
            raise _error(r)
        return r.text

    async def tick(self, nami_call: str, ended: bool = False) -> dict:
        r = await self._post("/minutes", json={"nami_call": nami_call, "ended": ended})
        if r.status_code != 200:
            raise _error(r)
        d = r.json()
        return {"ended": bool(d.get("ended")), "minutes_left": int(d.get("minutes_left") or 0),
                "end_in_seconds": d.get("end_in_seconds")}
