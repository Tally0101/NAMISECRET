"""Phone notifications (docs/PHONE.md, "Notifications"): Web Push to the phone page, or a Discord DM.

What she may send, and nothing else (CLAUDE.md: no guilt or dependency mechanics, so never
"I miss you" or "where are you?"):
  reminder  a reminder or alarm the player set themselves ("remind me at 6 to ...")
  reply     her answer to a phone message, when the phone page was closed before it arrived
  recap     the weekly "Our week" recap video finished rendering
  build     her Minecraft build finished
Each kind has its own switch. At most DAILY_CAP a day (default 6), and none in quiet hours
(22:00-08:00 by default) except reminders, because the player picked that time themselves.

Web Push (RFC 8030 + 8291 encryption + 8292 VAPID) via pywebpush 2.5 (MPL-2.0, unmodified).
Browsers only allow push on HTTPS, so the phone page has to be opened through Tailscale's HTTPS
name (phone_tls.py). The VAPID private key is made on first use in data/phone/vapid.json
(git-ignored) and is never returned by any endpoint; phones only get the public key.
Texts stay short and generic by default ("your 6:00 PM reminder"): push content is end-to-end
encrypted to the browser, but less is safer on a lock screen.
"""

from __future__ import annotations

import asyncio
import base64
import functools
import json
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

from .companions import _atomic_write

log = logging.getLogger("nami.phone.push")

KINDS = ("reminder", "reply", "recap", "build")
DAILY_CAP_MAX = 6
SUBS_PER_DEVICE = 3
# Browser push services. A subscription must point at one of these, so a paired phone can't make
# the PC send requests anywhere else.
PUSH_HOSTS = ("fcm.googleapis.com", "push.apple.com", "push.services.mozilla.com",
              "notify.windows.com", "push.microsoft.com")
TTL = {"reminder": 3600, "reply": 6 * 3600, "recap": 24 * 3600, "build": 6 * 3600, "test": 600}


def push_host_ok(endpoint: str) -> bool:
    try:
        u = urlparse(endpoint)
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    return u.scheme == "https" and not u.username and u.port in (None, 443) and \
        any(host == h or host.endswith("." + h) for h in PUSH_HOSTS) and len(endpoint) <= 1000


def _b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _hhmm(s: str) -> int | None:
    try:
        h, m = s.split(":")
        h, m = int(h), int(m)
    except (ValueError, AttributeError):
        return None
    return h * 60 + m if 0 <= h < 24 and 0 <= m < 60 else None


def in_quiet_hours(now: datetime, start: str, end: str) -> bool:
    a, b, t = _hhmm(start), _hhmm(end), now.hour * 60 + now.minute
    if a is None or b is None or a == b:
        return False
    return a <= t < b if a < b else (t >= a or t < b)


@dataclass
class NotifySettings:
    channel: str = "push"               # push | discord | off
    kinds: dict = field(default_factory=lambda: {k: True for k in KINDS})
    quiet_start: str = "22:00"
    quiet_end: str = "08:00"
    daily_cap: int = DAILY_CAP_MAX
    details: bool = False               # show the reminder's own words instead of a generic line

    @classmethod
    def load(cls, raw: object) -> NotifySettings:
        s = cls()
        if not isinstance(raw, dict):
            return s
        if raw.get("channel") in ("push", "discord", "off"):
            s.channel = raw["channel"]
        if isinstance(raw.get("kinds"), dict):
            s.kinds = {k: bool(raw["kinds"].get(k, True)) for k in KINDS}
        for k in ("quiet_start", "quiet_end"):
            if isinstance(raw.get(k), str) and (raw[k] == "" or _hhmm(raw[k]) is not None):
                setattr(s, k, raw[k])
        if isinstance(raw.get("daily_cap"), int):
            s.daily_cap = max(0, min(DAILY_CAP_MAX, raw["daily_cap"]))
        s.details = raw.get("details") is True
        return s


class PushGone(Exception):
    """The push service says this subscription no longer exists (404/410)."""


def send_webpush(sub: dict, payload: str, *, private_pem: bytes, contact: str, ttl: int, urgency: str) -> None:
    from py_vapid import Vapid02
    from pywebpush import WebPushException, webpush

    try:
        webpush({"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
                data=payload, vapid_private_key=Vapid02.from_pem(private_pem),
                vapid_claims={"sub": contact}, ttl=ttl, timeout=10, headers={"Urgency": urgency})
    except WebPushException as e:
        status = getattr(e.response, "status_code", None)
        if status in (404, 410):
            raise PushGone() from e
        raise


class PhoneNotifier:
    def __init__(self, root: Path, *, clock: Callable[[], float] = time.time,
                 contact: str = "mailto:nami-push@example.com", sender: Callable[..., None] | None = None,
                 sender_name: Callable[[], str] = lambda: "Nami"):
        self.root = Path(root)
        self.clock = clock
        self.contact = contact
        self.sender = sender or send_webpush
        self.sender_name = sender_name
        self.discord_dm: Callable[[str], bool] | None = None   # set when her Discord bot exists
        self._lock = threading.RLock()
        self._presence: dict[str, bool] = {}     # device id -> phone page visible right now
        raw = self._read("notify.json", {})
        self.settings = NotifySettings.load(raw)
        self._sent: list[float] = [t for t in raw.get("sent", []) if isinstance(t, (int, float))] \
            if isinstance(raw, dict) else []

    # -- files -----------------------------------------------------------------
    def _read(self, name: str, default):
        try:
            return json.loads((self.root / name).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return default

    def _save_settings(self) -> None:
        _atomic_write(self.root / "notify.json", json.dumps({**asdict(self.settings), "sent": self._sent}))

    def _vapid(self) -> dict:
        """The VAPID key pair; made on first use. PRIVATE: only this module reads 'private_pem'."""
        with self._lock:
            data = self._read("vapid.json", None)
            if isinstance(data, dict) and data.get("private_pem") and data.get("public_key"):
                return data
            from cryptography.hazmat.primitives import serialization
            from cryptography.hazmat.primitives.asymmetric import ec

            key = ec.generate_private_key(ec.SECP256R1())
            pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                    serialization.NoEncryption()).decode()
            pub = key.public_key().public_bytes(serialization.Encoding.X962,
                                                serialization.PublicFormat.UncompressedPoint)
            data = {"private_pem": pem, "public_key": _b64url(pub), "created_at": self.clock()}
            self.root.mkdir(parents=True, exist_ok=True)
            _atomic_write(self.root / "vapid.json", json.dumps(data))
            return data

    def public_key(self) -> str:
        return self._vapid()["public_key"]

    # -- subscriptions -----------------------------------------------------------
    def _subs(self) -> list[dict]:
        return list(self._read("push.json", {"subs": []}).get("subs", []))

    def _save_subs(self, subs: list[dict]) -> None:
        _atomic_write(self.root / "push.json", json.dumps({"subs": subs}, indent=2))

    def subscribe(self, device_id: str, endpoint: str, p256dh: str, auth: str) -> None:
        if not push_host_ok(endpoint):
            raise ValueError("That isn't a browser push address NAMI knows.")
        with self._lock:
            subs = [s for s in self._subs() if s["endpoint"] != endpoint]
            mine = [s for s in subs if s["device_id"] == device_id]
            if len(mine) >= SUBS_PER_DEVICE:            # keep the newest few per phone
                drop = mine[0]["endpoint"]
                subs = [s for s in subs if s["endpoint"] != drop]
            subs.append({"device_id": device_id, "endpoint": endpoint, "p256dh": p256dh, "auth": auth,
                         "created_at": self.clock()})
            self._save_subs(subs)

    def unsubscribe(self, device_id: str, endpoint: str | None = None) -> int:
        with self._lock:
            subs = self._subs()
            keep = [s for s in subs if not (s["device_id"] == device_id and (endpoint is None or s["endpoint"] == endpoint))]
            self._save_subs(keep)
            return len(subs) - len(keep)

    def forget_device(self, device_id: str) -> None:
        """A phone was unpaired/removed: its subscriptions go at once."""
        self.unsubscribe(device_id)
        self._presence.pop(device_id, None)

    def device_count(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for s in self._subs():
            out[s["device_id"]] = out.get(s["device_id"], 0) + 1
        return out

    # -- presence (is the phone page open?) --------------------------------------
    def set_presence(self, device_id: str, visible: bool) -> None:
        self._presence[device_id] = visible

    def page_open(self, device_id: str) -> bool:
        return self._presence.get(device_id, True)

    # -- settings ------------------------------------------------------------------
    def update(self, raw: dict) -> NotifySettings:
        with self._lock:
            merged = {**asdict(self.settings), **{k: v for k, v in raw.items() if v is not None}}
            if isinstance(raw.get("kinds"), dict):
                merged["kinds"] = {**self.settings.kinds, **raw["kinds"]}
            self.settings = NotifySettings.load(merged)
            self._save_settings()
            return self.settings

    def view(self) -> dict:
        today = self._today_count()
        return {**asdict(self.settings), "sent_today": today, "devices": self.device_count(),
                "discord_ready": self.discord_dm is not None, "kinds_all": list(KINDS)}

    # -- sending -------------------------------------------------------------------
    def _today_count(self) -> int:
        day = datetime.fromtimestamp(self.clock()).date()
        self._sent = [t for t in self._sent if datetime.fromtimestamp(t).date() == day]
        return len(self._sent)

    def blocked(self, kind: str) -> str | None:
        """Why this notification may not go out now (None = it may)."""
        s = self.settings
        if s.channel == "off":
            return "notifications are off"
        if kind != "test" and not s.kinds.get(kind, False):
            return f"{kind} notifications are off"
        if kind not in ("reminder", "test") and in_quiet_hours(datetime.fromtimestamp(self.clock()),
                                                                s.quiet_start, s.quiet_end):
            return "quiet hours"
        if self._today_count() >= s.daily_cap:
            return "daily limit reached"
        return None

    def notify(self, kind: str, body: str, *, detail: str | None = None, device_id: str | None = None,
               tag: str | None = None) -> dict:
        """Send one notification (blocking: call from a thread, or use notify_soon). `detail` replaces
        `body` only when the player turned on 'show details'."""
        if kind not in KINDS and kind != "test":
            raise ValueError("unknown notification kind")
        with self._lock:
            why = self.blocked(kind)
            if why:
                return {"sent": 0, "skipped": why}
            text = (detail if detail and self.settings.details else body)[:140]
            title = self.sender_name()[:40] or "Nami"
            if self.settings.channel == "discord":
                ok = bool(self.discord_dm and self.discord_dm(f"{title}: {text}"))
                if ok:
                    self._sent.append(self.clock())
                    self._save_settings()
                return {"sent": int(ok), "skipped": None if ok else "her Discord bot isn't online"}
            subs = [s for s in self._subs() if device_id is None or s["device_id"] == device_id]
            if not subs:
                return {"sent": 0, "skipped": "no phone has notifications turned on"}
            payload = json.dumps({"title": title, "body": text, "tag": tag or kind, "url": "/"})
            vapid = self._vapid()
            sent, gone = 0, []
            for s in subs:
                try:
                    self.sender(s, payload, private_pem=vapid["private_pem"].encode(), contact=self.contact,
                                ttl=TTL.get(kind, 3600), urgency="high" if kind in ("reminder", "test") else "normal")
                    sent += 1
                except PushGone:
                    gone.append(s["endpoint"])
                except Exception as e:
                    log.warning("push to a phone failed: %s", type(e).__name__)
            if gone:
                self._save_subs([s for s in self._subs() if s["endpoint"] not in gone])
            if sent:
                self._sent.append(self.clock())
                self._save_settings()
            return {"sent": sent, "skipped": None if sent else "the push service didn't accept it", "removed": len(gone)}

    def notify_soon(self, kind: str, body: str, **kw) -> None:
        """Fire and forget, safe from the event loop (sending blocks on the network) or a thread."""
        job = functools.partial(self._safe_notify, kind, body, **kw)
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            job()
            return
        loop.run_in_executor(None, job)

    def _safe_notify(self, kind: str, body: str, **kw) -> None:
        try:
            self.notify(kind, body, **kw)
        except Exception:
            log.exception("notification failed")


def reminder_line(kind: str, due_at: float) -> str:
    when = datetime.fromtimestamp(due_at).strftime("%I:%M %p").lstrip("0")
    return f"Your {when} {'alarm' if kind == 'alarm' else 'reminder'}"
