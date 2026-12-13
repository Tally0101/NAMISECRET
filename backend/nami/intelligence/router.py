"""Intelligence router: which provider/model handles each job.

Routes come from config/router.json. The router never changes who Nami is
(that's nami_core/); it only picks the engine. Unknown jobs fall back to the
chat route.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

JOBS = ("chat", "voice", "gaming", "memory_extraction")


@dataclass(frozen=True)
class Route:
    job: str
    provider: str
    model: str
    why: str = ""


DEFAULTS = {
    "chat": Route("chat", "openai", "gpt-6.2-sol"),
    "voice": Route("voice", "openai-realtime", "gpt-realtime-2.1-mini"),
    "gaming": Route("gaming", "openai", "gpt-6.2-sol"),
    "memory_extraction": Route("memory_extraction", "openai", "gpt-6.2-sol"),
}


class Router:
    def __init__(self, routes: dict[str, Route], candidates: dict[str, list[str]] | None = None):
        self.routes = {**DEFAULTS, **routes}
        self.candidates = candidates or {}

    @classmethod
    def load(cls, path: Path) -> Router:
        try:
            raw = json.loads(Path(path).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return cls({})
        routes = {}
        for job, r in (raw.get("routes") or {}).items():
            if job in JOBS and isinstance(r, dict) and r.get("provider") and r.get("model"):
                routes[job] = Route(job, str(r["provider"]), str(r["model"]), str(r.get("why", "")))
        return cls(routes, raw.get("candidates") or {})

    def route(self, job: str) -> Route:
        return self.routes.get(job, self.routes["chat"])

    def describe(self) -> dict:
        return {j: {"provider": r.provider, "model": r.model} for j, r in self.routes.items()}
