"""Twitch channel points for Chat vs Nami (checked against dev.twitch.tv docs, see docs/RESEARCH.md).

The streamer makes their OWN Twitch app (dev.twitch.tv/console, client type "Public") and pastes
its Client ID into NAMI. No client secret exists for a public client, so none is ever needed.
- Sign-in: Device Code Grant Flow. POST id.twitch.tv/oauth2/device -> the streamer opens
  twitch.tv/activate and types the code; we poll id.twitch.tv/oauth2/token. Scope:
  channel:manage:redemptions (create our rewards, read redemptions, refund/fulfil them).
- Public-client refresh tokens are one-time use; the new pair is saved every refresh.
- Rewards: POST helix/channel_points/custom_rewards (affiliates/partners only, max 50 per
  channel). Only the app that created a reward can update its redemptions, so we create our own.
- Redemptions: EventSub over WebSocket (wss://eventsub.wss.twitch.tv/ws), subscribe to
  channel.channel_points_custom_reward_redemption.add v1 within 10 s of session_welcome.
- Refund / fulfil: PATCH helix/channel_points/custom_rewards/redemptions?id&broadcaster_id&reward_id
  {"status": "CANCELED" | "FULFILLED"}.
The token file lives in the data folder (git-ignored); nothing here returns a token to the UI.
"""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Awaitable, Callable
from pathlib import Path

ID = "https://id.twitch.tv/oauth2"
HELIX = "https://api.twitch.tv/helix"
WS_URL = "wss://eventsub.wss.twitch.tv/ws"
SCOPES = "channel:manage:redemptions"
SUB_TYPE = "channel.channel_points_custom_reward_redemption.add"


class TwitchError(Exception):
    pass


class TwitchPoints:
    def __init__(self, token_path: Path, client_id: Callable[[], str], *, http=None, connect_ws=None):
        self.path = token_path
        self.client_id = client_id
        self._http = http                    # injectable httpx.AsyncClient (tests)
        self._connect_ws = connect_ws        # injectable websocket connect (tests)
        self.token = self._load()
        self.pending: dict | None = None     # device flow in progress: user_code, verification_uri, expires
        self.status = ""
        self._poll: asyncio.Task | None = None
        self._listen: asyncio.Task | None = None

    # -- token file -----------------------------------------------------------------
    def _load(self) -> dict:
        try:
            t = json.loads(self.path.read_text(encoding="utf-8"))
            return t if t.get("access_token") else {}
        except (OSError, ValueError):
            return {}

    def _save(self, tok: dict) -> None:
        self.token = tok
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(tok), encoding="utf-8")

    def forget(self) -> None:
        self.token = {}
        self.pending = None
        try:
            self.path.unlink()
        except OSError:
            pass

    def public(self) -> dict:
        """What the UI may see: never the tokens."""
        return {"connected": bool(self.token.get("access_token")), "login": self.token.get("login"),
                "pending": self.pending, "status": self.status, "listening": bool(self._listen and not self._listen.done())}

    async def _client(self):
        if self._http is None:
            import httpx
            self._http = httpx.AsyncClient(timeout=15)
        return self._http

    # -- device code sign-in --------------------------------------------------------------
    async def begin_sign_in(self) -> dict:
        cid = self.client_id()
        if not cid:
            raise TwitchError("Paste your Twitch app's Client ID first")
        http = await self._client()
        r = await http.post(f"{ID}/device", data={"client_id": cid, "scopes": SCOPES})
        if r.status_code != 200:
            raise TwitchError(f"Twitch said {r.status_code}: check the Client ID and that the app is a Public client")
        d = r.json()
        self.pending = {"user_code": d.get("user_code"), "verification_uri": d.get("verification_uri"),
                        "expires_at": time.time() + float(d.get("expires_in", 1800))}
        if self._poll and not self._poll.done():
            self._poll.cancel()
        self._poll = asyncio.create_task(self._poll_token(cid, d["device_code"], float(d.get("interval", 5)),
                                                          float(d.get("expires_in", 1800))))
        return self.public()

    async def _poll_token(self, cid: str, device_code: str, interval: float, expires: float) -> None:
        http = await self._client()
        t0 = time.time()
        while time.time() - t0 < expires:
            await asyncio.sleep(max(1.0, interval))
            r = await http.post(f"{ID}/token", data={
                "client_id": cid, "scopes": SCOPES, "device_code": device_code,
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code"})
            if r.status_code == 200:
                tok = r.json()
                await self._finish_token(tok)
                self.pending = None
                self.status = f"signed in as {self.token.get('login')}"
                return
            msg = str(r.json().get("message", "")) if r.headers.get("content-type", "").startswith("application/json") else ""
            if "pending" in msg:
                continue
            if "slow_down" in msg:
                interval += 5
                continue
            self.pending = None
            self.status = f"sign-in failed: {msg or r.status_code}"
            return
        self.pending = None
        self.status = "sign-in code expired, try again"

    async def _finish_token(self, tok: dict) -> None:
        http = await self._client()
        v = await http.get(f"{ID}/validate", headers={"Authorization": f"OAuth {tok['access_token']}"})
        info = v.json() if v.status_code == 200 else {}
        self._save({"access_token": tok["access_token"], "refresh_token": tok.get("refresh_token"),
                    "user_id": info.get("user_id"), "login": info.get("login")})

    async def _refresh(self) -> bool:
        rt = self.token.get("refresh_token")
        if not rt:
            return False
        http = await self._client()
        r = await http.post(f"{ID}/token", data={"client_id": self.client_id(), "grant_type": "refresh_token",
                                                 "refresh_token": rt})
        if r.status_code != 200:
            self.status = "Twitch sign-in expired: sign in again"
            return False
        tok = r.json()
        self._save({**self.token, "access_token": tok["access_token"], "refresh_token": tok.get("refresh_token", rt)})
        return True

    async def _helix(self, method: str, path: str, **kw):
        if not self.token.get("access_token"):
            raise TwitchError("Sign in to Twitch first")
        http = await self._client()
        for attempt in (0, 1):
            headers = {"Authorization": f"Bearer {self.token['access_token']}", "Client-Id": self.client_id()}
            r = await http.request(method, f"{HELIX}{path}", headers=headers, **kw)
            if r.status_code == 401 and attempt == 0 and await self._refresh():
                continue
            return r
        return r

    # -- rewards ---------------------------------------------------------------------
    async def create_rewards(self, items: list[tuple[str, str, bool]], cost: int) -> dict[str, str]:
        """items: (key, title, needs_text). Returns reward id -> key for the ones created."""
        out: dict[str, str] = {}
        errors = []
        for key, title, needs_text in items:
            body = {"title": title[:45], "cost": cost, "is_enabled": True,
                    "is_global_cooldown_enabled": True, "global_cooldown_seconds": 30}
            if needs_text:
                body.update(prompt="Ask Nami to do something nice (mean requests get refunded)",
                            is_user_input_required=True)
            r = await self._helix("POST", f"/channel_points/custom_rewards?broadcaster_id={self.token.get('user_id')}",
                                  json=body)
            if r.status_code == 200:
                out[r.json()["data"][0]["id"]] = key
            elif r.status_code == 403:
                raise TwitchError("Twitch says no: channel points need an Affiliate or Partner channel")
            else:
                errors.append(f"{title}: {r.status_code}")
        if errors and not out:
            raise TwitchError("couldn't create rewards (" + "; ".join(errors)[:200] + ")")
        self.status = f"created {len(out)} rewards" + (f", {len(errors)} failed (same name already?)" if errors else "")
        return out

    async def set_status(self, reward_id: str, redemption_id: str, ok: bool) -> None:
        await self._helix("PATCH", "/channel_points/custom_rewards/redemptions",
                          params={"id": redemption_id, "broadcaster_id": self.token.get("user_id"),
                                  "reward_id": reward_id},
                          json={"status": "FULFILLED" if ok else "CANCELED"})

    # -- EventSub websocket ---------------------------------------------------------------
    def listen(self, on_redeem: Callable[[dict], Awaitable[None]]) -> None:
        if self._listen and not self._listen.done():
            return
        self._listen = asyncio.create_task(self._ws_loop(on_redeem))

    async def stop(self) -> None:
        for t in (self._listen, self._poll):
            if t and not t.done():
                t.cancel()
                try:
                    await t
                except (asyncio.CancelledError, Exception):  # noqa: BLE001
                    pass
        self._listen = None

    async def _ws_loop(self, on_redeem) -> None:
        url, backoff = WS_URL, 2.0
        while True:
            try:
                connect = self._connect_ws
                if connect is None:
                    import websockets
                    connect = websockets.connect
                async with connect(url) as ws:
                    keepalive = 30.0
                    while True:
                        raw = await asyncio.wait_for(ws.recv(), timeout=keepalive + 10)
                        msg = json.loads(raw)
                        mtype = msg.get("metadata", {}).get("message_type")
                        payload = msg.get("payload", {})
                        if mtype == "session_welcome":
                            sess = payload.get("session", {})
                            keepalive = float(sess.get("keepalive_timeout_seconds") or 30)
                            if url == WS_URL:          # after a reconnect the subscriptions carry over
                                await self._subscribe(sess["id"])
                            self.status = "listening for channel point redemptions"
                            backoff = 2.0
                        elif mtype == "session_reconnect":
                            url = payload.get("session", {}).get("reconnect_url") or WS_URL
                            break
                        elif mtype == "notification" and payload.get("subscription", {}).get("type") == SUB_TYPE:
                            await on_redeem(payload.get("event") or {})
                        elif mtype == "revocation":
                            self.status = "Twitch revoked the subscription: sign in again"
                            return
            except asyncio.CancelledError:
                raise
            except TwitchError as e:
                self.status = str(e)
                return
            except Exception as e:  # noqa: BLE001 - network: report and retry
                self.status = f"Twitch events: {e.__class__.__name__}, retrying in {int(backoff)} s"
                url = WS_URL
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, 60)

    async def _subscribe(self, session_id: str) -> None:
        r = await self._helix("POST", "/eventsub/subscriptions", json={
            "type": SUB_TYPE, "version": "1", "condition": {"broadcaster_user_id": self.token.get("user_id")},
            "transport": {"method": "websocket", "session_id": session_id}})
        if r.status_code not in (202, 409):
            raise TwitchError(f"couldn't subscribe to redemptions ({r.status_code})")
