"""Crash reports and usage counts: opt-in, scrubbed, closed event list (docs/PRIVACY.md)."""

from __future__ import annotations

import asyncio
import json
import logging

import httpx
import pytest

from nami.telemetry.consent import Consent
from nami.telemetry.crash import CrashReporter, scrub_event
from nami.telemetry.logs import setup_logging, tail
from nami.telemetry.scrub import scrub_text
from nami.telemetry.usage import BadEvent, UsageCounter, validate


def fake_event() -> dict:
    return {
        "message": r"crash reading C:\Users\Taliesin jacobs\Documents\NAMI\data\nami.sqlite3",
        "request": {"data": {"text": "my secret chat message"}, "headers": {"authorization": "Bearer abc"}},
        "user": {"ip_address": "10.0.0.2", "username": "tally"},
        "server_name": "TALIESIN-PC",
        "breadcrumbs": {"values": [{"message": "user said: my secret chat message"}]},
        "extra": {"chat": "my secret chat message"},
        "contexts": {"os": {"name": "Windows"}, "trace": {"x": 1}, "state": {"chat": "my secret chat message"}},
        "exception": {"values": [{
            "type": "ValueError",
            "value": "bad key sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX for someone@example.com",
            "stacktrace": {"frames": [{
                "filename": "C:/Users/Taliesin jacobs/Documents/NAMI/backend/nami/app.py",
                "abs_path": "C:\\\\Users\\\\Taliesin jacobs\\\\Documents\\\\NAMI\\\\backend\\\\nami\\\\app.py",
                "vars": {"text": "my secret chat message"},
                "context_line": "reply = 'my secret chat message'",
                "pre_context": ["x"], "post_context": ["y"],
            }]},
        }]},
    }


def test_scrubber_removes_chat_paths_and_keys():
    out = json.dumps(scrub_event(fake_event()))
    for bad in ("my secret chat message", "Taliesin", "sk-proj-", "someone@example.com", "TALIESIN-PC",
                "10.0.0.2", "Bearer abc", "context_line"):
        assert bad not in out, bad
    assert "C:\\\\Users\\\\~" in out or "C:/Users/~" in out
    assert "ValueError" in out and '"os"' in out


def test_scrub_text_cases():
    assert scrub_text("/home/tally/nami/x.py") == "/home/~/nami/x.py"
    assert scrub_text("nvapi-abcdefghijklmnopqrstuv") == "<key>"
    assert scrub_text("key NAMI-AB12-CD34-EF56-GH78") == "key <licence>"
    assert scrub_text("user 123456789012345678 joined") == "user <id> joined"
    assert scrub_text("D:\\Users\\Bob\\file") == "D:\\Users\\~\\file"


def test_sentry_never_starts_without_consent_or_dsn(tmp_path):
    calls = []
    consent = Consent(tmp_path / "telemetry.json")
    assert consent.snapshot() == {"crash_reports": False, "usage_counts": False, "asked": False}
    r = CrashReporter("https://k@o1.ingest.sentry.io/1", lambda: consent.crash_reports, init=lambda **kw: calls.append(kw))
    assert r.start() is False and calls == []                  # consent off
    assert CrashReporter(None, lambda: True, init=lambda **kw: calls.append(kw)).start() is False and calls == []
    consent.set(crash_reports=True)
    assert r.start() is True and len(calls) == 1
    kw = calls[0]
    assert kw["auto_enabling_integrations"] is False and kw["max_breadcrumbs"] == 0
    assert kw["data_collection"]["stack_frame_variables"] is False and kw["data_collection"]["user_info"] is False
    assert kw["data_collection"]["http_bodies"] == [] and kw["server_name"] == "nami"
    assert kw["before_send"](fake_event(), {}) is not None
    consent.set(crash_reports=False)                           # switched off later: everything dropped
    assert kw["before_send"](fake_event(), {}) is None
    assert Consent(tmp_path / "telemetry.json").snapshot()["asked"] is True


def test_real_sentry_init_accepts_our_options(tmp_path):
    import sentry_sdk
    sent = []

    class T(sentry_sdk.Transport):
        def capture_envelope(self, envelope):
            sent.append(envelope)

    def init(**kw):
        sentry_sdk.init(transport=T(), **kw)

    r = CrashReporter("https://public@o1.ingest.sentry.io/1", lambda: True, init=init)
    assert r.start()
    try:
        try:
            raise RuntimeError(r"boom in C:\Users\Someone\NAMI")
        except RuntimeError:
            sentry_sdk.capture_exception()
        assert r.report_frontend("webgl", "context lost", "at Stage (/home/someone/x.js)", "avatar")
        sentry_sdk.flush()
        body = b"".join(item.payload.get_bytes() for env in sent for item in env.items).decode("utf-8", "replace")
        assert "boom" in body and "Someone" not in body and "someone" not in body and "context lost" in body
    finally:
        sentry_sdk.init(dsn=None)


def test_usage_events_are_a_closed_list():
    assert validate("feature_opened", {"panel": "memory"}) == {"panel": "memory"}
    for name, props in (("chat_message", {}), ("feature_opened", {"panel": "my diary about Jo"}),
                        ("app_started", {"text": "hi"}), ("call_started", {"kind": 3})):
        with pytest.raises(BadEvent):
            validate(name, props)


def test_usage_sends_only_with_consent_and_key():
    seen = []

    def handler(req: httpx.Request):
        seen.append(req)
        return httpx.Response(200)

    on = {"v": False}
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    u = UsageCounter("A-US-1234567890", lambda: on["v"], client=client)
    assert asyncio.run(u.track("feature_opened", {"panel": "chat"})) is False and seen == []
    on["v"] = True
    assert asyncio.run(u.track("feature_opened", {"panel": "chat"})) is True
    req = seen[0]
    assert str(req.url) == "https://us.aptabase.com/api/v0/event" and req.headers["App-Key"] == "A-US-1234567890"
    body = json.loads(req.content)
    assert body["eventName"] == "feature_opened" and body["props"] == {"panel": "chat"}
    assert set(body) == {"timestamp", "sessionId", "eventName", "systemProps", "props"}
    assert UsageCounter(None, lambda: True).available is False
    assert UsageCounter("bad", lambda: True).available is False


def test_log_file_and_diagnostics(tmp_path, client, settings):
    path = setup_logging(settings.data_dir)
    try:
        logging.getLogger("nami.test").warning(r"opened C:\Users\Taliesin jacobs\x with sk-abcdefghijklmnopqrstu")
        for h in logging.getLogger().handlers:
            h.flush()
        assert path.name == "nami.log" and path.parent.name == "logs"
        lines = tail(settings.data_dir)
        assert any("opened" in x for x in lines)
        assert not any("Taliesin" in x or "sk-abc" in x for x in lines)
        d = client.get("/api/diagnostics").json()
        assert d["version"] and any("opened" in x for x in d["log"])
    finally:
        root = logging.getLogger()
        for h in list(root.handlers):
            if isinstance(h, logging.FileHandler):
                root.removeHandler(h)
                h.close()


def test_telemetry_routes(client, settings):
    s = client.get("/api/telemetry").json()
    assert s["crash_reports"] is False and s["usage_counts"] is False
    assert s["crash_available"] is False and s["usage_available"] is False   # no DSN/key in tests
    s = client.post("/api/telemetry", json={"crash_reports": True}).json()
    assert s["crash_reports"] is True and s["crash_started"] is False        # no DSN: nothing starts
    assert client.post("/api/telemetry/event", json={"name": "feature_opened", "props": {"panel": "chat"}}).json() == {"sent": False}
    assert client.post("/api/telemetry/event", json={"name": "chat", "props": {"text": "hi"}}).status_code == 400
    r = client.post("/api/telemetry/error", json={"kind": "react", "message": "x is undefined"})
    assert r.json() == {"sent": False}
    assert client.post("/api/telemetry/error", json={"kind": "other", "message": "x"}).status_code == 422
