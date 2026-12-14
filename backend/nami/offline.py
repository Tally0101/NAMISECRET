"""Offline mode: Nami's brain runs on this PC (Ollama), no internet, no key, no cost.

Endpoints on the local API (127.0.0.1 only):
- GET  /api/local         settings, is Ollama running, downloaded models, last measured speed
- POST /api/local         {model, use}: pick the model; use=true makes it Nami's brain (saved in .env)
- POST /api/local/pull    {model}: download a model with Ollama (progress in GET /api/local)
- POST /api/local/bench   time two real replies on this PC (first one includes loading the model)

Voice calls are already offline with it: free call = faster-whisper + this model + Piper.
Speed depends entirely on the PC, so the app measures it instead of promising anything.
"""

from __future__ import annotations

import asyncio
import re
from typing import Callable

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .config import Settings, _set_env_lines, env_file_of
from .intelligence.providers import ChatMessage, ProviderError, make_provider
from .personalize import unwrap
from .intelligence.providers.local_provider import SUGGESTED_MODELS, LocalProvider, LocalStats, speed_advice

MODEL_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}(:[A-Za-z0-9._-]{1,40})?$")
BENCH_LINE = "Hey! How's your day going? Tell me one thing you did today."


class LocalIn(BaseModel):
    model: str = Field(min_length=1, max_length=120)
    use: bool = True


class PullIn(BaseModel):
    model: str = Field(min_length=1, max_length=120)


def check_model_name(name: str) -> str:
    name = name.strip()
    if not MODEL_NAME.match(name):
        raise HTTPException(400, "That isn't a model name (like qwen3.5:4b).")
    return name


def register_offline(app: FastAPI, settings: Settings, holder: dict, instructions: Callable[[], str]) -> None:
    """`holder["provider"]` is Nami's current brain; `instructions()` builds her real text prompt."""
    pulls: dict[str, dict] = {}
    last: dict[str, dict | None] = {"bench": None}

    def local() -> LocalProvider:
        p = unwrap(holder["provider"])
        if isinstance(p, LocalProvider):
            return p
        return LocalProvider(settings.local_url, settings.local_model, settings.local_api, settings.local_ctx)

    @app.get("/api/local")
    async def local_status():
        p = local()
        st = await p.status()
        return {"active": holder["provider"].name == "local", "model": settings.local_model,
                "url": settings.local_url, "api": settings.local_api, "suggested": list(SUGGESTED_MODELS),
                **st, "pulls": pulls, "last": p.last.as_dict() if p.last.total_ms else None,
                "bench": last["bench"]}

    @app.post("/api/local")
    async def use_local(body: LocalIn):
        settings.local_model = check_model_name(body.model)
        values = {"NAMI_LOCAL_MODEL": settings.local_model}
        if body.use:
            settings.chat_provider = "local"
            holder["provider"] = make_provider("local", settings)
            values["NAMI_CHAT_PROVIDER"] = "local"
        elif isinstance(unwrap(holder["provider"]), LocalProvider):
            holder["provider"] = make_provider("local", settings)
        _set_env_lines(env_file_of(settings), values)
        return await local_status()

    @app.post("/api/local/pull")
    async def pull_model(body: PullIn):
        name = check_model_name(body.model)
        if pulls.get(name, {}).get("state") == "downloading":
            return pulls[name]
        entry = pulls[name] = {"state": "downloading", "done": 0, "total": 0, "status": "starting", "error": None}

        def progress(done: int, total: int, status: str) -> None:
            if total:
                entry["done"], entry["total"] = done, total
            entry["status"] = status

        async def run() -> None:
            try:
                await local().pull(name, progress)
                entry["state"] = "done"
            except ProviderError as e:
                entry["state"], entry["error"] = "failed", str(e)

        asyncio.get_running_loop().create_task(run())
        return entry

    @app.post("/api/local/bench")
    async def bench():
        """Two real replies with Nami's full prompt: the first loads the model, the second is a normal turn."""
        p = local()
        prompt = instructions()
        runs: list[LocalStats] = []
        try:
            for _ in range(2):
                await p.respond(prompt, [ChatMessage("user", BENCH_LINE)])
                runs.append(p.last)
        except ProviderError as e:
            raise HTTPException(502, detail={"provider": "local", "message": str(e), "retryable": e.retryable}) from e
        warm = runs[-1]
        result = {"model": p.model, "first": runs[0].as_dict(), "warm": warm.as_dict(),
                  "advice": speed_advice(warm, p.model)}
        last["bench"] = result
        return result
