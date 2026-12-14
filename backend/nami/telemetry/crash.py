"""Crash reports to Sentry, only with the player's consent and only when a DSN is configured
(NAMI_SENTRY_DSN, set by whoever ships the build). Nothing is sent otherwise.

Privacy (docs/PRIVACY.md): no user identity, no request bodies/headers/query strings, no local
variables, no source lines, no breadcrumbs (they could hold log lines). Auto-enabled
integrations are off, so the OpenAI/Anthropic/FastAPI integrations never attach prompts or chat
text. `before_send` drops the event when consent is off and scrubs every remaining string
(user folders, e-mails, key-shaped strings): see scrub.py.
"""

from __future__ import annotations

import logging
import platform
from collections.abc import Callable
from typing import Any

from .scrub import scrub

log = logging.getLogger("nami.telemetry")

# Fields that could carry chat text or personal data: removed outright.
_DROP = ("request", "user", "breadcrumbs", "extra", "server_name", "modules", "spans", "_meta")
SAMPLE_RATE = 1.0     # lower to 0.25 after launch if the free tier runs out (plan doc §2)


def scrub_event(event: dict[str, Any]) -> dict[str, Any]:
    ev = {k: v for k, v in event.items() if k not in _DROP}
    for exc in (ev.get("exception") or {}).get("values", []) or []:
        for frame in (exc.get("stacktrace") or {}).get("frames", []) or []:
            for k in ("vars", "pre_context", "context_line", "post_context"):
                frame.pop(k, None)
    for th in (ev.get("threads") or {}).get("values", []) or []:
        for frame in (th.get("stacktrace") or {}).get("frames", []) or []:
            for k in ("vars", "pre_context", "context_line", "post_context"):
                frame.pop(k, None)
    contexts = ev.get("contexts")
    if isinstance(contexts, dict):
        ev["contexts"] = {k: v for k, v in contexts.items() if k in ("os", "runtime", "nami")}
    return scrub(ev)


class CrashReporter:
    def __init__(self, dsn: str | None, consent: Callable[[], bool], release: str = "nami@0.1.0",
                 init: Callable[..., Any] | None = None):
        self.dsn = dsn
        self.consent = consent
        self.release = release
        self._init = init
        self.started = False

    @property
    def available(self) -> bool:
        return bool(self.dsn)

    def before_send(self, event: dict, _hint: dict | None = None) -> dict | None:
        if not self.consent():
            return None
        return scrub_event(event)

    def start(self) -> bool:
        """Start Sentry once, when there's a DSN and the player said yes. Turning consent off
        later doesn't need a restart: before_send drops everything."""
        if self.started or not self.dsn or not self.consent():
            return self.started
        init = self._init
        if init is None:
            try:
                import sentry_sdk
            except ImportError:
                log.warning("crash reports: sentry-sdk not installed")
                return False
            init = sentry_sdk.init
        init(
            dsn=self.dsn, release=self.release, environment="production",
            sample_rate=SAMPLE_RATE, traces_sample_rate=0.0, max_breadcrumbs=0,
            server_name="nami", auto_enabling_integrations=False, attach_stacktrace=False,
            before_send=self.before_send, before_breadcrumb=lambda _c, _h=None: None,
            data_collection={
                "user_info": False, "cookies": {"mode": "off"}, "http_headers": {"request": {"mode": "off"}},
                "http_bodies": [], "url_query_params": {"mode": "off"}, "database_query_data": False,
                "stack_frame_variables": False, "frame_context_lines": 0,
            },
        )
        try:
            import sentry_sdk
            sentry_sdk.set_context("nami", {"platform": platform.system(), "python": platform.python_version()})
        except Exception:  # noqa: BLE001 - tests inject a fake init
            pass
        self.started = True
        log.info("crash reports on")
        return True

    def report_frontend(self, kind: str, message: str, stack: str | None, where: str | None) -> bool:
        """An error from the app window (React crash, WebGL context lost) sent through the backend's client."""
        if not (self.started and self.consent()):
            return False
        import sentry_sdk
        with sentry_sdk.new_scope() as scope:
            scope.set_tag("source", "frontend")
            scope.set_tag("kind", kind)
            if where:
                scope.set_tag("where", where[:60])
            if stack:
                scope.set_context("nami", {"stack": stack[:4000]})
            sentry_sdk.capture_message(f"[{kind}] {message[:500]}", level="error")
        return True
