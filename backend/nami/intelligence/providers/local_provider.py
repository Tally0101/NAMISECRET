"""Offline brain: a small model running on this PC (Ollama, or any OpenAI-compatible local server).

No key, no internet, no per-message cost. Nami's personality and memories arrive in
`instructions` exactly as for the other providers, and the reply is the same JSON
(reply + emotion + gesture + action), validated before anything reaches the avatar.

API shapes checked on docs.ollama.com on 2026-12-13 (docs/RESEARCH.md):
- POST {base}/api/chat {model, messages, format: <JSON schema>, think, stream, keep_alive,
  options{num_predict, temperature, num_ctx}} -> {message.content, prompt_eval_count,
  prompt_eval_duration, eval_count, eval_duration, load_duration, total_duration} (durations in ns).
- GET {base}/api/tags lists downloaded models; POST {base}/api/pull {model, stream} downloads one.
- OpenAI-compatible servers (llama.cpp's llama-server, LM Studio): POST {base}/v1/chat/completions.

Known Ollama issue (github.com/ollama/ollama/issues/14645): some versions ignore `format` for
qwen3.5 when `think` is false, so a plain-text reply is accepted too (heuristic expression).
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass

import httpx

from ...expression.events import classify_text
from .base import REPLY_SCHEMA, ChatMessage, ChatResult, ProviderError, Usage
from .nvidia_provider import clean_reply
from .parsing import parse_action, parse_structured_reply

OLLAMA_URL = "http://127.0.0.1:11434"
# Default: Qwen3.5 4B (~3.3 GB text weights, Apache-2.0). Lighter choice for slow PCs: qwen3.5:2b.
DEFAULT_MODEL = "qwen3.5:4b"
LIGHT_MODEL = "qwen3.5:2b"
SUGGESTED_MODELS = (
    {"id": "qwen3.5:2b", "label": "Light (fastest, simpler chat)"},
    {"id": "qwen3.5:4b", "label": "Balanced (recommended to try first)"},
    {"id": "qwen3.5:9b", "label": "Smarter (needs a strong PC)"},
)


@dataclass
class LocalStats:
    """What the last reply cost in time on this PC (measured, not promised)."""
    load_ms: float = 0.0
    prompt_tokens: int = 0
    prompt_ms: float = 0.0
    output_tokens: int = 0
    output_ms: float = 0.0
    total_ms: float = 0.0

    @property
    def tokens_per_s(self) -> float:
        return round(self.output_tokens / (self.output_ms / 1000), 1) if self.output_ms > 0 else 0.0

    def as_dict(self) -> dict:
        return {"load_ms": round(self.load_ms), "prompt_tokens": self.prompt_tokens,
                "prompt_ms": round(self.prompt_ms), "output_tokens": self.output_tokens,
                "output_ms": round(self.output_ms), "total_ms": round(self.total_ms),
                "tokens_per_s": self.tokens_per_s}


def speed_advice(stats: LocalStats, model: str) -> dict:
    """Turn a measured reply into plain advice. Thresholds are ours (a short reply is ~40 tokens)."""
    tps, total = stats.tokens_per_s, stats.total_ms / 1000
    if tps <= 0:
        return {"verdict": "unknown", "message": "No speed measured yet."}
    if tps >= 12 and total <= 8:
        return {"verdict": "good", "message": f"{tps} tokens/s, {total:.0f} s for a reply: chat feels fine on this PC."}
    if tps >= 6 and total <= 20:
        msg = f"{tps} tokens/s, {total:.0f} s for a reply: usable, a little slow."
        if model != LIGHT_MODEL:
            msg += f" Try {LIGHT_MODEL} for quicker replies."
        return {"verdict": "ok", "message": msg}
    msg = f"{tps} tokens/s, {total:.0f} s for a reply: too slow for comfortable chat."
    msg += f" Try {LIGHT_MODEL}, close the game while chatting," if model != LIGHT_MODEL else " Close other apps,"
    msg += " or use a free online brain (NVIDIA key) instead."
    return {"verdict": "slow", "message": msg}


def _ns_ms(v) -> float:
    return (v or 0) / 1e6


class LocalProvider:
    name = "local"

    def __init__(self, base_url: str = OLLAMA_URL, model: str = DEFAULT_MODEL, api: str = "ollama",
                 num_ctx: int = 8192, client: httpx.AsyncClient | None = None):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.api = api if api in ("ollama", "openai") else "ollama"
        self.num_ctx = num_ctx
        # first reply loads the model from disk: allow minutes, not seconds
        self._client = client or httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=3.0))
        self.last = LocalStats()

    # -- errors in the player's words --------------------------------------
    def _not_running(self, e: Exception) -> ProviderError:
        what = "Ollama" if self.api == "ollama" else "the local model server"
        err = ProviderError(self.name, f"{what} isn't running at {self.base_url}. Start it (ollama.com) and try again",
                            retryable=True)
        err.__cause__ = e
        return err

    def _status_error(self, r: httpx.Response) -> ProviderError:
        body = r.text[:300].lower()
        if r.status_code == 404 and "not found" in body:
            return ProviderError(self.name, f"model '{self.model}' isn't downloaded yet. "
                                            f"Press Download in Settings, or run: ollama pull {self.model}")
        if "memory" in body:
            return ProviderError(self.name, f"not enough memory for '{self.model}'. Try {LIGHT_MODEL}")
        return ProviderError(self.name, f"local server error {r.status_code}", retryable=r.status_code >= 500)

    # -- chat ---------------------------------------------------------------
    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        msgs = [{"role": "system", "content": instructions}] + [{"role": m.role, "content": m.content}
                                                               for m in messages]
        t0 = time.perf_counter()
        try:
            if self.api == "ollama":
                raw, stats = await self._ollama(msgs)
            else:
                raw, stats = await self._openai(msgs)
        except httpx.ConnectError as e:
            raise self._not_running(e) from e
        except httpx.TimeoutException as e:
            raise ProviderError(self.name, "the local model took too long (over 5 minutes)", retryable=True) from e
        except httpx.HTTPError as e:
            raise ProviderError(self.name, "couldn't talk to the local model", retryable=True) from e
        stats.total_ms = stats.total_ms or (time.perf_counter() - t0) * 1000
        self.last = stats
        raw = clean_reply(raw)
        text, expr = parse_structured_reply(raw)
        if not text:
            raise ProviderError(self.name, "the local model gave an empty reply", retryable=True)
        return ChatResult(
            text=text, expression=expr or classify_text(text), provider=self.name, model=self.model,
            usage=Usage(input_tokens=stats.prompt_tokens, output_tokens=stats.output_tokens),
            latency_ms=stats.total_ms, action=parse_action(raw),
        )

    async def _ollama(self, msgs: list[dict]) -> tuple[str, LocalStats]:
        r = await self._client.post(f"{self.base_url}/api/chat", json={
            "model": self.model, "messages": msgs, "format": REPLY_SCHEMA, "think": False,
            "stream": False, "keep_alive": "30m",
            "options": {"temperature": 0.8, "num_predict": 400, "num_ctx": self.num_ctx},
        })
        if r.status_code != 200:
            raise self._status_error(r)
        d = r.json()
        stats = LocalStats(load_ms=_ns_ms(d.get("load_duration")), prompt_tokens=int(d.get("prompt_eval_count") or 0),
                           prompt_ms=_ns_ms(d.get("prompt_eval_duration")),
                           output_tokens=int(d.get("eval_count") or 0), output_ms=_ns_ms(d.get("eval_duration")),
                           total_ms=_ns_ms(d.get("total_duration")))
        return (d.get("message") or {}).get("content") or "", stats

    async def _openai(self, msgs: list[dict]) -> tuple[str, LocalStats]:
        t0 = time.perf_counter()
        r = await self._client.post(f"{self.base_url}/v1/chat/completions", json={
            "model": self.model, "messages": msgs, "max_tokens": 400, "temperature": 0.8, "stream": False,
            "response_format": {"type": "json_schema",
                                "json_schema": {"name": "nami_reply", "schema": REPLY_SCHEMA, "strict": True}},
        })
        if r.status_code != 200:
            raise self._status_error(r)
        d = r.json()
        total = (time.perf_counter() - t0) * 1000
        u = d.get("usage") or {}
        choices = d.get("choices") or [{}]
        # OpenAI-style servers don't split prompt and output time: count the whole reply as output time
        stats = LocalStats(prompt_tokens=int(u.get("prompt_tokens") or 0), output_tokens=int(u.get("completion_tokens") or 0),
                           output_ms=total, total_ms=total)
        return (choices[0].get("message") or {}).get("content") or "", stats

    # -- models on this PC ---------------------------------------------------
    async def status(self) -> dict:
        """Is the local server up, and which models are downloaded? Never raises."""
        try:
            if self.api == "ollama":
                r = await self._client.get(f"{self.base_url}/api/tags", timeout=3.0)
                names = [m.get("name") or m.get("model") for m in (r.json().get("models") or [])] if r.status_code == 200 else []
            else:
                r = await self._client.get(f"{self.base_url}/v1/models", timeout=3.0)
                names = [m.get("id") for m in (r.json().get("data") or [])] if r.status_code == 200 else []
        except (httpx.HTTPError, ValueError):
            return {"running": False, "models": [], "has_model": False}
        names = [n for n in names if isinstance(n, str)]
        has = self.model in names or f"{self.model}:latest" in names
        return {"running": r.status_code == 200, "models": names, "has_model": has}

    async def pull(self, model: str, progress) -> None:
        """Download a model with Ollama, calling progress(done_bytes, total_bytes, status)."""
        if self.api != "ollama":
            raise ProviderError(self.name, "downloading models only works with Ollama")
        try:
            async with self._client.stream("POST", f"{self.base_url}/api/pull",
                                           json={"model": model, "stream": True}, timeout=None) as r:
                if r.status_code != 200:
                    raise ProviderError(self.name, f"download failed ({r.status_code})")
                async for line in r.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        d = json.loads(line)
                    except ValueError:
                        continue
                    if d.get("error"):
                        raise ProviderError(self.name, f"download failed: {str(d['error'])[:200]}")
                    progress(int(d.get("completed") or 0), int(d.get("total") or 0), str(d.get("status") or ""))
        except httpx.ConnectError as e:
            raise self._not_running(e) from e
        except httpx.HTTPError as e:
            raise ProviderError(self.name, "download interrupted", retryable=True) from e
