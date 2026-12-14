"""Phone notifications (phone_push.py, phone_tls.py): subscribe rules, unpair, quiet hours, daily cap,
410 cleanup, real Web Push encryption, Tailscale HTTPS. No network."""

import base64
import json
import os
import subprocess
from datetime import datetime
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import MockProvider
from nami.phone_push import (
    NotifySettings,
    PhoneNotifier,
    PushGone,
    in_quiet_hours,
    push_host_ok,
    reminder_line,
    send_webpush,
)
from nami.phone_tls import PhoneTls, TlsError

FCM = "https://fcm.googleapis.com/fcm/send/abc123"
KEYS = {"p256dh": "B" + "A" * 86, "auth": "c2VjcmV0c2VjcmV0"}


def at(h: int, m: int = 0) -> float:
    return datetime(2026, 12, 14, h, m).timestamp()


class Clock:
    def __init__(self, t: float):
        self.t = t

    def __call__(self):
        return self.t


def notifier(tmp_path, t=None, sender=None):
    sent = []

    def fake(sub, payload, **kw):
        sent.append((sub["endpoint"], json.loads(payload), kw))

    n = PhoneNotifier(tmp_path, clock=Clock(t or at(12)), sender=sender or fake)
    return n, sent


def phone_client(app):
    return TestClient(app.state.phone_app(), client=("192.168.1.20", 50000), base_url="http://192.168.1.5:8766")


def paired(app):
    phone = phone_client(app)
    token = phone.post("/phone-api/pair", json={"code": app.state.phone_hub.new_code()["code"]}).json()["token"]
    return phone, {"authorization": f"Bearer {token}"}


@pytest.mark.parametrize("url,ok", [
    (FCM, True), ("https://web.push.apple.com/QGx", True), ("https://updates.push.services.mozilla.com/wpush/v2/x", True),
    ("https://wns2-par02p.notify.windows.com/w/?token=x", True),
    ("http://fcm.googleapis.com/x", False), ("https://evil.example/x", False), ("https://fcm.googleapis.com.evil.io/x", False),
    ("https://192.168.1.1/x", False), ("https://user@fcm.googleapis.com/x", False), ("https://fcm.googleapis.com:8443/x", False),
])
def test_only_real_push_services(url, ok):
    assert push_host_ok(url) is ok


def test_subscribe_needs_a_paired_phone_and_unpair_deletes_it(settings):
    app = create_app(settings, provider=MockProvider())
    phone = phone_client(app)
    body = {"endpoint": FCM, "keys": KEYS}
    assert phone.post("/phone-api/push/subscribe", json=body).status_code == 401
    assert phone.get("/phone-api/push/key").status_code == 401
    phone, auth = paired(app)
    key = phone.get("/phone-api/push/key", headers=auth).json()["key"]
    assert len(base64.urlsafe_b64decode(key + "==")) == 65          # uncompressed P-256 public key
    bad = phone.post("/phone-api/push/subscribe", json={**body, "endpoint": "https://evil.example/x"}, headers=auth)
    assert bad.status_code == 400
    assert phone.post("/phone-api/push/subscribe", json=body, headers=auth).status_code == 200
    n = app.state.notifier
    dev = app.state.phone_hub.public_devices()[0]["id"]
    assert n.device_count() == {dev: 1}
    assert phone.post("/phone-api/unpair", headers=auth).status_code == 200
    assert n.device_count() == {}


def test_pc_remove_deletes_subscriptions_and_no_endpoint_returns_the_private_key(settings):
    app = create_app(settings, provider=MockProvider())
    phone, auth = paired(app)
    phone.post("/phone-api/push/subscribe", json={"endpoint": FCM, "keys": KEYS}, headers=auth)
    assert phone.get("/phone-api/push/key", headers=auth).status_code == 200   # makes the key pair
    pc = TestClient(app)
    v = pc.get("/api/phone").json()
    assert v["devices"][0]["notifications"] is True and v["notify"]["channel"] == "push"
    private = json.loads((settings.data_dir / "phone" / "vapid.json").read_text())["private_pem"]
    secret_line = private.splitlines()[1]
    for r in (pc.get("/api/phone"), phone.get("/phone-api/push/key", headers=auth),
              pc.post("/api/phone/notify", json={"daily_cap": 3})):
        assert secret_line not in r.text and "PRIVATE" not in r.text
    pc.delete(f"/api/phone/devices/{v['devices'][0]['id']}")
    assert app.state.notifier.device_count() == {}


def test_quiet_hours_and_daily_cap(tmp_path):
    assert in_quiet_hours(datetime(2026, 1, 1, 23, 0), "22:00", "08:00")
    assert in_quiet_hours(datetime(2026, 1, 1, 7, 59), "22:00", "08:00")
    assert not in_quiet_hours(datetime(2026, 1, 1, 8, 0), "22:00", "08:00")
    assert not in_quiet_hours(datetime(2026, 1, 1, 3, 0), "", "")

    n, _ = notifier(tmp_path, t=at(23))
    n.subscribe("dev1", FCM, **KEYS)
    assert n.notify("build", "done")["skipped"] == "quiet hours"
    assert n.notify("reminder", "Your 11:00 PM reminder")["sent"] == 1   # they picked the time themselves
    n.clock.t = at(12)
    for _ in range(5):
        assert n.notify("reply", "New message")["sent"] == 1
    assert n.notify("reply", "New message")["skipped"] == "daily limit reached"   # 6 a day, reminder included
    n.clock.t = at(12) + 86400
    assert n.notify("reply", "New message")["sent"] == 1                           # a new day
    n.update({"kinds": {"reply": False}})
    assert n.notify("reply", "New message")["skipped"] == "reply notifications are off"
    n.update({"channel": "off"})
    assert n.notify("reminder", "x")["skipped"] == "notifications are off"
    assert NotifySettings.load({"daily_cap": 50}).daily_cap == 6                  # never more than 6


def test_texts_are_generic_unless_details_are_on(tmp_path):
    n, sent = notifier(tmp_path)
    n.subscribe("dev1", FCM, **KEYS)
    n.notify("reminder", reminder_line("reminder", at(18)), detail="⏰ take the bins out")
    assert sent[-1][1]["body"] == "Your 6:00 PM reminder" and sent[-1][1]["title"] == "Nami"
    n.update({"details": True})
    n.notify("reminder", reminder_line("reminder", at(18)), detail="⏰ take the bins out")
    assert sent[-1][1]["body"] == "⏰ take the bins out"
    with pytest.raises(ValueError):
        n.notify("miss_you", "where are you?")    # only the four kinds exist


def test_gone_subscription_is_removed(tmp_path):
    def gone(sub, payload, **kw):
        raise PushGone()

    n, _ = notifier(tmp_path, sender=gone)
    n.subscribe("dev1", FCM, **KEYS)
    r = n.notify("build", "done")
    assert r["sent"] == 0 and r["removed"] == 1 and n.device_count() == {}


def test_real_web_push_is_encrypted_and_signed(tmp_path, monkeypatch):
    """pywebpush end to end with a fake push service: the phone's keys can decrypt it."""
    import http_ece
    import pywebpush

    browser = ec.generate_private_key(ec.SECP256R1())
    pub = browser.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    auth = os.urandom(16)
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
    sub = {"endpoint": FCM, "p256dh": b64(pub), "auth": b64(auth)}
    seen = {}

    class Resp:
        def __init__(self, code):
            self.status_code, self.text, self.headers, self.reason = code, "", {}, ""

    def post(url, data=None, headers=None, timeout=None, **_):
        seen.update(url=url, data=data, headers=headers)
        return Resp(seen.get("code", 201))

    monkeypatch.setattr(pywebpush.requests, "post", post)
    n = PhoneNotifier(tmp_path)
    pem = n._vapid()["private_pem"].encode()
    send_webpush(sub, '{"title":"Nami","body":"hi"}', private_pem=pem, contact="mailto:x@example.com",
                 ttl=60, urgency="high")
    assert seen["url"] == FCM and seen["headers"]["Urgency"] == "high"
    assert seen["headers"]["Authorization"].startswith("vapid t=")
    plain = http_ece.decrypt(seen["data"], private_key=browser, auth_secret=auth, version="aes128gcm")
    assert json.loads(plain) == {"title": "Nami", "body": "hi"}
    seen["code"] = 410
    with pytest.raises(PushGone):
        send_webpush(sub, "{}", private_pem=pem, contact="mailto:x@example.com", ttl=60, urgency="normal")


def test_reply_push_only_when_the_page_was_closed(settings, monkeypatch):
    app = create_app(settings, provider=MockProvider())
    phone, auth = paired(app)
    calls = []
    monkeypatch.setattr(app.state.notifier, "notify_soon", lambda *a, **kw: calls.append((a, kw)))
    phone.post("/phone-api/chat", json={"text": "hi"}, headers=auth)
    assert calls == []                                       # page open: she answers in the page
    phone.post("/phone-api/presence", json={"visible": False}, headers=auth)
    phone.post("/phone-api/chat", json={"text": "still there?"}, headers=auth)
    assert calls and calls[0][0][0] == "reply" and calls[0][1]["device_id"]


def test_reminder_rings_push_once(settings, monkeypatch):
    app = create_app(settings, provider=MockProvider())
    ev = app.state.everyday
    got = []
    monkeypatch.setattr(app.state.notifier, "notify", lambda kind, body, **kw: got.append((kind, body, kw)))
    ev._toast = None
    ev.reminders.add("stretch", "reminder", ev._clock() - 5, "none")
    ev.check_toasts()
    ev.check_toasts()
    assert len(got) == 1 and got[0][0] == "reminder" and got[0][1].startswith("Your ")
    assert "stretch" in got[0][2]["detail"]


def test_discord_dm_channel(tmp_path):
    n, _ = notifier(tmp_path)
    n.update({"channel": "discord"})
    assert n.notify("build", "done")["skipped"] == "her Discord bot isn't online"
    msgs = []
    n.discord_dm = lambda text: msgs.append(text) or True
    assert n.notify("build", "Nami finished the Minecraft build")["sent"] == 1
    assert msgs == ["Nami: Nami finished the Minecraft build"]


# -- HTTPS through Tailscale ----------------------------------------------------------

def fake_tailscale(status: dict, cert_ok=True):
    def run(args):
        if args[1] == "status":
            return subprocess.CompletedProcess(args, 0, json.dumps(status), "")
        if cert_ok:
            cert, key = args[args.index("--cert-file") + 1], args[args.index("--key-file") + 1]
            Path(cert).write_text("CERT")
            Path(key).write_text("KEY")
            return subprocess.CompletedProcess(args, 0, "", "")
        return subprocess.CompletedProcess(args, 1, "", "500 Internal Server Error: your Tailscale account does not support getting TLS certs")
    return run


def test_tailscale_https_steps(tmp_path):
    with pytest.raises(TlsError, match="isn't installed"):
        PhoneTls(tmp_path, find=lambda: None).make()
    with pytest.raises(TlsError, match="Enable HTTPS"):
        PhoneTls(tmp_path, find=lambda: "tailscale", run=fake_tailscale({"CertDomains": None})).make()
    with pytest.raises(TlsError, match="tailscale cert failed"):
        PhoneTls(tmp_path, find=lambda: "tailscale",
                 run=fake_tailscale({"CertDomains": ["pc.tail1.ts.net"]}, cert_ok=False)).make()
    tls = PhoneTls(tmp_path, find=lambda: "tailscale", run=fake_tailscale({"CertDomains": ["pc.tail1.ts.net"]}))
    assert tls.make() == "pc.tail1.ts.net" and tls.enabled and tls.files()
    assert tls.needs_renewal()            # unreadable cert counts as due
    tls.turn_off()
    assert not tls.enabled


def test_pc_https_switch_reports_tailscale_problems(settings):
    app = create_app(settings, provider=MockProvider())
    pc = TestClient(app)
    tls = app.state.phone_tls
    tls.find = lambda: None
    r = pc.post("/api/phone/https", json={"enabled": True})
    assert r.status_code == 409 and "Tailscale" in r.json()["detail"]["message"]
    assert pc.post("/api/phone/notify/test").json()["test"]["skipped"] == "no phone has notifications turned on"
