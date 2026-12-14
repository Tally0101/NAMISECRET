"""Phone companion (feature 20): text your companion from your phone on your home network.

Security model (see docs/PHONE.md and docs/PRIVACY.md):
- The main API stays on 127.0.0.1 and is never reachable from the network.
- The phone gets a *separate, tiny* server that is OFF by default. When switched on in the
  app, it listens on the home network (default port 8766) and serves only the phone page
  and four phone endpoints: pair, me, history, chat (+ unpair). Nothing else of NAMI's API.
- Requests from outside private networks (home LAN ranges, loopback, link-local and the
  100.64.0.0/10 range Tailscale uses) are refused, so a port-forward can't expose it.
- A phone must pair first: the PC shows a 6-digit code (5 minutes, one use, 5 tries). Pairing
  returns a random 256-bit device token; only its SHA-256 is stored. The PC can remove a
  device at any time, which kills its token at once.
- No CORS headers are sent, so other websites can't call it from a browser, and a strict
  Content-Security-Policy is set on the page.
- Plain HTTP on the home network: someone already on the same Wi-Fi could read the texts.
  For encryption, use Tailscale (WireGuard) as described in docs/PHONE.md. With Tailscale's HTTPS
  name switched on (phone_tls.py) the page is served over HTTPS, which notifications need.
- Notifications (phone_push.py): a paired phone can subscribe to Web Push; removing or unpairing a
  phone deletes its subscriptions at once.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import ipaddress
import json
import logging
import secrets
import socket
import threading
import time
from collections import deque
from collections.abc import Awaitable, Callable
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from .companions import _atomic_write

log = logging.getLogger("nami.phone")

DEFAULT_PORT = 8766
CODE_TTL = 300.0
CODE_TRIES = 5
MAX_DEVICES = 5
CHAT_PER_MINUTE = 20
PAIR_FAILS_PER_10_MIN = 10
TAILSCALE_NET = ipaddress.ip_network("100.64.0.0/10")


def client_allowed(host: str | None) -> bool:
    """Only home-network, loopback, link-local and Tailscale addresses may talk to the phone server."""
    if not host:
        return False
    try:
        ip = ipaddress.ip_address(host.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    if ip.is_loopback or ip.is_link_local:
        return True
    if isinstance(ip, ipaddress.IPv4Address) and ip in TAILSCALE_NET:
        return True
    # is_private also covers 0.0.0.0/8 and documentation ranges; good enough as an allow-list
    # for a home network, and never true for a public internet address.
    return ip.is_private and not ip.is_unspecified


def host_allowed(host_header: str | None) -> bool:
    """Defence against DNS rebinding: the page must be opened by IP address, a one-word PC name,
    a .local name or a Tailscale .ts.net name, never through some website's domain."""
    if not host_header:
        return False
    h = host_header.strip().lower()
    if h.startswith("["):  # [ipv6]:port
        h = h[1:h.find("]")] if "]" in h else h
    elif h.count(":") == 1:
        h = h.split(":", 1)[0]
    try:
        ipaddress.ip_address(h)
        return True
    except ValueError:
        pass
    if not h or not all(c.isalnum() or c in "-." for c in h):
        return False
    return "." not in h or h.endswith((".local", ".ts.net")) or h == "localhost"


def lan_addresses() -> list[str]:
    """This PC's home-network IPv4 addresses (best effort, no packets sent)."""
    found: list[str] = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))  # UDP connect picks a route; nothing is sent
            found.append(s.getsockname()[0])
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            found.append(info[4][0])
    except OSError:
        pass
    out = []
    for a in found:
        ip = ipaddress.ip_address(a)
        if (ip.is_private or ip in TAILSCALE_NET) and not ip.is_loopback and a not in out:
            out.append(a)
    return out


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class PhoneHub:
    """Paired devices, the pairing code and the on/off setting (data/phone/, git-ignored)."""

    def __init__(self, root: Path, port: int = DEFAULT_PORT, clock: Callable[[], float] = time.time):
        self.root = Path(root)
        self.clock = clock
        self._lock = threading.Lock()
        self._code: dict | None = None
        self.port = port
        self._settings = self._read("phone.json", {"enabled": False})
        self.on_remove: list[Callable[[str], None]] = []   # e.g. drop the phone's push subscriptions

    def _read(self, name: str, default):
        try:
            return json.loads((self.root / name).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return default

    @property
    def enabled(self) -> bool:
        return bool(self._settings.get("enabled"))

    def set_enabled(self, on: bool) -> None:
        self._settings["enabled"] = bool(on)
        _atomic_write(self.root / "phone.json", json.dumps(self._settings))
        if not on:
            self._code = None

    # -- devices -------------------------------------------------------------
    def devices(self) -> list[dict]:
        return list(self._read("devices.json", {"devices": []}).get("devices", []))

    def _save_devices(self, items: list[dict]) -> None:
        _atomic_write(self.root / "devices.json", json.dumps({"devices": items}, indent=2))

    def public_devices(self) -> list[dict]:
        return [{k: d.get(k) for k in ("id", "name", "created_at", "last_seen")} for d in self.devices()]

    def remove(self, device_id: str) -> bool:
        with self._lock:
            items = self.devices()
            keep = [d for d in items if d["id"] != device_id]
            if len(keep) == len(items):
                return False
            self._save_devices(keep)
        for cb in self.on_remove:
            cb(device_id)
        return True

    def verify(self, token: str | None) -> dict | None:
        if not token or len(token) > 200:
            return None
        h = _hash(token)
        for d in self.devices():
            if secrets.compare_digest(d.get("token_sha256", ""), h):
                return d
        return None

    def touch(self, device_id: str) -> None:
        with self._lock:
            items = self.devices()
            for d in items:
                if d["id"] == device_id and self.clock() - (d.get("last_seen") or 0) > 60:
                    d["last_seen"] = self.clock()
                    self._save_devices(items)
                    return

    # -- pairing -------------------------------------------------------------
    def new_code(self) -> dict:
        with self._lock:
            code = f"{secrets.randbelow(1_000_000):06d}"
            self._code = {"code": code, "expires": self.clock() + CODE_TTL, "tries": CODE_TRIES}
            return self.code_info()

    def code_info(self) -> dict | None:
        c = self._code
        if not c or c["expires"] <= self.clock() or c["tries"] <= 0:
            return None
        return {"code": c["code"], "expires_in": round(c["expires"] - self.clock())}

    def cancel_code(self) -> None:
        self._code = None

    def pair(self, code: str, name: str) -> tuple[dict, str]:
        """Swap a valid code for a new device token. Raises ValueError with a friendly message."""
        with self._lock:
            c = self._code
            if not c or c["expires"] <= self.clock() or c["tries"] <= 0:
                self._code = None
                raise ValueError("No pairing code is active. On the PC, open 📱 Phone and press 'Pair a phone'.")
            if not secrets.compare_digest(c["code"], code.strip()):
                c["tries"] -= 1
                if c["tries"] <= 0:
                    self._code = None
                    raise ValueError("Too many wrong codes. Make a new code on the PC.")
                raise ValueError("That code doesn't match. Check the code on the PC.")
            self._code = None  # one use
            items = self.devices()
            if len(items) >= MAX_DEVICES:
                raise ValueError(f"Up to {MAX_DEVICES} phones can be paired. Remove one on the PC first.")
            token = secrets.token_urlsafe(32)
            device = {"id": secrets.token_hex(6), "name": name.strip()[:40] or "phone",
                      "token_sha256": _hash(token), "created_at": self.clock(), "last_seen": self.clock()}
            items.append(device)
            self._save_devices(items)
            return device, token


class _QuietServer:
    """A uvicorn server that runs inside NAMI's event loop without grabbing Ctrl+C."""

    def __new__(cls, config):
        import uvicorn

        class Quiet(uvicorn.Server):
            @contextlib.contextmanager
            def capture_signals(self):
                yield

        return Quiet(config)


class PhoneServer:
    """Starts/stops the phone server (0.0.0.0:<port>) in the running event loop."""

    def __init__(self, app_factory: Callable[[], FastAPI], port: int, tls=None):
        self.app_factory = app_factory
        self.port = port
        self.tls = tls                     # phone_tls.PhoneTls: HTTPS through Tailscale when switched on
        self._server = None
        self._task: asyncio.Task | None = None
        self._renewer: asyncio.Task | None = None
        self.error: str | None = None
        self.https = False

    @property
    def running(self) -> bool:
        return self._server is not None and bool(getattr(self._server, "started", False)) \
            and self._task is not None and not self._task.done()

    async def start(self) -> None:
        import uvicorn

        if self._task is not None and not self._task.done():
            return
        self.error = None
        files = None
        if self.tls is not None and self.tls.enabled:
            from fastapi.concurrency import run_in_threadpool

            await run_in_threadpool(self.tls.renew_if_due)
            files = self.tls.files()
        self.https = files is not None
        ssl = {"ssl_certfile": files[0], "ssl_keyfile": files[1]} if files else {}
        config = uvicorn.Config(self.app_factory(), host="0.0.0.0", port=self.port,
                                log_level="warning", access_log=False, lifespan="off", **ssl)
        self._server = _QuietServer(config)
        self._task = asyncio.create_task(self._server.serve())
        for _ in range(50):  # up to ~5 s for the socket to open
            await asyncio.sleep(0.1)
            if self._server.started or self._task.done():
                break
        if self._task.done() or not self._server.started:
            self.error = (f"Couldn't open port {self.port} on this PC. Another program may be using it "
                          "(set NAMI_PHONE_PORT in .env to pick another).")
            await self.stop()
            return
        if self.https and (self._renewer is None or self._renewer.done()):
            self._renewer = asyncio.create_task(self._renew_daily())

    async def restart(self) -> None:
        await self.stop()
        await self.start()

    async def _renew_daily(self) -> None:
        """Tailscale doesn't renew `tailscale cert` files: check once a day, restart when renewed."""
        from fastapi.concurrency import run_in_threadpool

        while self.running and self.https:
            await asyncio.sleep(24 * 3600)
            if self.tls is not None and await run_in_threadpool(self.tls.renew_if_due):
                await self.stop()
                await self.start()
                return

    async def stop(self) -> None:
        if self._renewer is not None and self._renewer is not asyncio.current_task():
            self._renewer.cancel()
            self._renewer = None
        if self._server is not None:
            self._server.should_exit = True
        if self._task is not None:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(self._task, timeout=5)
        self._server = None
        self._task = None


class PairIn(BaseModel):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    name: str = Field(default="phone", max_length=40)


class PhoneChatIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class PushKeysIn(BaseModel):
    p256dh: str = Field(min_length=20, max_length=200, pattern=r"^[A-Za-z0-9_-]+=*$")
    auth: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+=*$")


class PushSubIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
    keys: PushKeysIn


class PushUnsubIn(BaseModel):
    endpoint: str | None = Field(default=None, max_length=1000)


class PresenceIn(BaseModel):
    visible: bool


ChatFn = Callable[[str, str], Awaitable[dict]]


def phone_session(device_id: str) -> str:
    return f"phone-{device_id}"


SECURITY_HEADERS = {
    "content-security-policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
                               "connect-src 'self'; worker-src 'self'; manifest-src 'self'; "
                               "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
}


def build_phone_app(hub: PhoneHub, *, chat: ChatFn, history: Callable[[str, int], list[dict]],
                    me: Callable[[], dict], dist: Path, notifier=None) -> FastAPI:
    """The ONLY app the network can reach. Keep it this small."""
    app = FastAPI(title="NAMI phone", docs_url=None, redoc_url=None, openapi_url=None)
    pair_fails: deque[float] = deque()
    chat_times: dict[str, deque[float]] = {}

    @app.middleware("http")
    async def guard(request: Request, call_next):
        host = request.client.host if request.client else None
        if not client_allowed(host) or not host_allowed(request.headers.get("host")):
            return JSONResponse({"detail": "only devices on your home network can use this"}, status_code=403)
        if request.method == "POST" and request.headers.get("origin"):
            own = f"{request.url.scheme}://{request.headers.get('host', '')}"
            if request.headers["origin"] != own:
                return JSONResponse({"detail": "origin not allowed"}, status_code=403)
        resp = await call_next(request)
        for k, v in SECURITY_HEADERS.items():
            resp.headers.setdefault(k, v)
        if request.url.path.startswith("/phone-api/"):
            resp.headers["cache-control"] = "no-store"
        return resp

    def device(request: Request) -> dict:
        auth = request.headers.get("authorization", "")
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else None
        d = hub.verify(token)
        if d is None:
            raise HTTPException(401, detail={"message": "This phone isn't paired (or was removed). Pair it again."})
        hub.touch(d["id"])
        return d

    @app.post("/phone-api/pair")
    async def pair(body: PairIn):
        now = time.time()
        while pair_fails and now - pair_fails[0] > 600:
            pair_fails.popleft()
        if len(pair_fails) >= PAIR_FAILS_PER_10_MIN:
            raise HTTPException(429, detail={"message": "Too many tries. Wait a few minutes."})
        try:
            d, token = hub.pair(body.code, body.name)
        except ValueError as e:
            pair_fails.append(now)
            raise HTTPException(400, detail={"message": str(e)}) from e
        return {"token": token, "device": {"id": d["id"], "name": d["name"]}, **me()}

    @app.get("/phone-api/me")
    async def get_me(request: Request):
        d = device(request)
        return {"device": {"id": d["id"], "name": d["name"]}, **me()}

    @app.get("/phone-api/history")
    async def get_history(request: Request, limit: int = 60):
        d = device(request)
        return {"turns": history(phone_session(d["id"]), max(1, min(limit, 200)))}

    @app.post("/phone-api/chat")
    async def post_chat(request: Request, body: PhoneChatIn):
        d = device(request)
        q = chat_times.setdefault(d["id"], deque())
        now = time.time()
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= CHAT_PER_MINUTE:
            raise HTTPException(429, detail={"message": "Slow down a little: too many messages this minute."})
        q.append(now)
        result = await chat(phone_session(d["id"]), body.text)
        # The page was closed (or the phone locked) before her answer came: tell the phone.
        if notifier is not None and (not notifier.page_open(d["id"]) or await request.is_disconnected()):
            notifier.notify_soon("reply", "New message", detail=str(result.get("reply", ""))[:140],
                                 device_id=d["id"], tag="reply")
        return result

    @app.post("/phone-api/unpair")
    async def unpair(request: Request):
        d = device(request)
        hub.remove(d["id"])
        return {"ok": True}

    # -- notifications (phone_push.py): only on HTTPS, only for paired phones --------
    def need_notifier():
        if notifier is None:
            raise HTTPException(404)
        return notifier

    @app.get("/phone-api/push/key")
    async def push_key(request: Request):
        d = device(request)
        n = need_notifier()
        return {"key": n.public_key(), "channel": n.settings.channel,
                "subscribed": n.device_count().get(d["id"], 0) > 0}

    @app.post("/phone-api/push/subscribe")
    async def push_subscribe(request: Request, body: PushSubIn):
        d = device(request)
        try:
            need_notifier().subscribe(d["id"], body.endpoint, body.keys.p256dh, body.keys.auth)
        except ValueError as e:
            raise HTTPException(400, detail={"message": str(e)}) from e
        return {"ok": True}

    @app.post("/phone-api/push/unsubscribe")
    async def push_unsubscribe(request: Request, body: PushUnsubIn):
        d = device(request)
        return {"removed": need_notifier().unsubscribe(d["id"], body.endpoint)}

    @app.post("/phone-api/presence")
    async def presence(request: Request, body: PresenceIn):
        d = device(request)
        if notifier is not None:
            notifier.set_presence(d["id"], body.visible)
        return {"ok": True}

    # -- the phone page (built by Vite as dist/phone.html) ----------------------
    dist = Path(dist)

    def static(name: str, media: str | None = None) -> Response:
        p = (dist / name).resolve()
        if dist.resolve() not in p.parents or not p.is_file():
            raise HTTPException(404)
        return FileResponse(p, media_type=media)

    @app.get("/")
    async def index():
        if not (dist / "phone.html").is_file():
            return Response("The phone page isn't built yet. On the PC run: cd frontend && npm run build",
                            media_type="text/plain", status_code=503)
        return static("phone.html", "text/html")

    @app.get("/assets/{name}")
    async def assets(name: str):
        return static(f"assets/{name}")

    @app.get("/phone.webmanifest")
    async def manifest():
        return static("phone.webmanifest", "application/manifest+json")

    @app.get("/phone-icon.svg")
    async def icon():
        return static("phone-icon.svg", "image/svg+xml")

    @app.get("/phone-sw.js")
    async def service_worker():
        resp = static("phone-sw.js", "text/javascript")
        resp.headers["cache-control"] = "no-cache"
        resp.headers["service-worker-allowed"] = "/"
        return resp

    return app


class PhoneEnableIn(BaseModel):
    enabled: bool


class NotifyKindsIn(BaseModel):
    reminder: bool | None = None
    reply: bool | None = None
    recap: bool | None = None
    build: bool | None = None


class NotifyIn(BaseModel):
    channel: str | None = Field(default=None, pattern=r"^(push|discord|off)$")
    kinds: NotifyKindsIn | None = None
    quiet_start: str | None = Field(default=None, pattern=r"^(|([01]\d|2[0-3]):[0-5]\d)$")
    quiet_end: str | None = Field(default=None, pattern=r"^(|([01]\d|2[0-3]):[0-5]\d)$")
    daily_cap: int | None = Field(default=None, ge=0, le=6)
    details: bool | None = None


def register_phone(app: FastAPI, hub: PhoneHub, server: PhoneServer, notifier=None) -> None:
    """PC-side controls on the local (127.0.0.1) API. Call before the SPA fallback."""
    tls = server.tls

    def view() -> dict:
        addrs = lan_addresses()
        https_name = tls.name if tls is not None and tls.enabled else None
        urls = [f"https://{https_name}:{server.port}/"] if https_name and server.https else \
            [f"http://{a}:{server.port}/" for a in addrs]
        devices = hub.public_devices()
        counts = notifier.device_count() if notifier is not None else {}
        for d in devices:
            d["notifications"] = counts.get(d["id"], 0) > 0
        return {"enabled": hub.enabled, "running": server.running, "error": server.error,
                "port": server.port, "urls": urls, "https": bool(https_name and server.https),
                "https_name": https_name, "devices": devices,
                "pairing": hub.code_info() if server.running else None,
                "notify": notifier.view() if notifier is not None else None}

    @app.get("/api/phone")
    async def phone_status():
        return view()

    @app.post("/api/phone/enable")
    async def phone_enable(body: PhoneEnableIn):
        hub.set_enabled(body.enabled)
        if body.enabled:
            await server.start()
        else:
            await server.stop()
        return view()

    @app.post("/api/phone/pair")
    async def phone_pair():
        if not server.running:
            raise HTTPException(409, detail={"message": "Turn on 'Let my phone connect' first."})
        hub.new_code()
        return view()

    @app.delete("/api/phone/pair")
    async def phone_pair_cancel():
        hub.cancel_code()
        return view()

    @app.delete("/api/phone/devices/{device_id}")
    async def phone_remove(device_id: str):
        if not hub.remove(device_id):
            raise HTTPException(404, detail={"message": "no such device"})
        return view()

    @app.post("/api/phone/https")
    async def phone_https(body: PhoneEnableIn):
        """Serve the phone page over HTTPS with a Tailscale certificate (needed for notifications)."""
        from fastapi.concurrency import run_in_threadpool

        from .phone_tls import TlsError

        if tls is None:
            raise HTTPException(404)
        if body.enabled:
            try:
                await run_in_threadpool(tls.make)
            except TlsError as e:
                raise HTTPException(409, detail={"message": str(e)}) from e
        else:
            tls.turn_off()
        if hub.enabled:
            await server.restart()
        return view()

    @app.post("/api/phone/notify")
    async def phone_notify_set(body: NotifyIn):
        if notifier is None:
            raise HTTPException(404)
        raw = body.model_dump(exclude_none=True)
        if body.kinds is not None:
            raw["kinds"] = body.kinds.model_dump(exclude_none=True)
        notifier.update(raw)
        return view()

    @app.post("/api/phone/notify/test")
    async def phone_notify_test():
        from fastapi.concurrency import run_in_threadpool

        if notifier is None:
            raise HTTPException(404)
        result = await run_in_threadpool(notifier.notify, "test", "Test notification from NAMI. It works!")
        return {**view(), "test": result}


def continuity_note(turns: list, session_id: str, *, now: float | None = None, hours: float = 12,
                    limit: int = 6, user: str = "the user") -> str | None:
    """A short recap of the latest turns from *other* sessions (phone <-> PC), so the
    companion knows what was said elsewhere today. `turns` are recent turns, oldest first."""
    now = now or time.time()
    other = [t for t in turns if t.session_id != session_id and now - t.created_at <= hours * 3600]
    other = other[-limit:]
    if not other:
        return None
    lines = []
    for t in other:
        where = "by text from their phone" if t.session_id.startswith("phone-") else "at the PC"
        who = user if t.role == "user" else "You"
        text = t.text if len(t.text) <= 200 else t.text[:197] + "..."
        lines.append(f"- {who} ({where}): {text}")
    return "Earlier today, in another conversation (you remember this):\n" + "\n".join(lines)
