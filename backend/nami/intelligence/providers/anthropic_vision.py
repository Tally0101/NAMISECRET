"""Claude vision for the game policy and screen watching: one picture in, validated JSON out.

Kept here because vendor SDKs are only imported under intelligence/providers.
Images go in as base64 `image` blocks and answers come back through structured outputs
(`output_config.format`), with server-side refusal fallbacks on, like the chat provider
(claude-api reference: Python README "image" input + structured outputs, checked 2026-12-14).
"""

from __future__ import annotations

import json
import re
import time

import anthropic

from ...gaming.policy import (
    DECISION_SCHEMA,
    MAX_PRESSES,
    POLICY_INSTRUCTIONS,
    Decision,
    PolicyError,
    validate_decision,
)
from .anthropic_provider import FALLBACK_BETA

_DATA_URL = re.compile(r"^data:(image/(?:jpeg|png|webp|gif));base64,(.+)$", re.DOTALL)


def image_block(url: str) -> dict:
    """A data:image/...;base64 URL as a Claude image block (a plain https URL goes by reference)."""
    m = _DATA_URL.match(url)
    if m:
        return {"type": "image", "source": {"type": "base64", "media_type": m.group(1), "data": m.group(2)}}
    return {"type": "image", "source": {"type": "url", "url": url}}


def _answer_text(resp) -> str | None:
    if getattr(resp, "stop_reason", None) == "refusal":
        return None
    return next((b.text for b in resp.content if getattr(b, "type", None) == "text"), "")


async def _create(client, model: str, effort: str, system: str, content: list[dict], schema: dict,
                  max_tokens: int):
    return await client.beta.messages.create(
        model=model, max_tokens=max_tokens, system=system,
        messages=[{"role": "user", "content": content}],
        output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
        betas=[FALLBACK_BETA], fallbacks="default",
    )


class AnthropicPolicy:
    """Claude looks at the game frame and picks buttons (nami/gaming)."""
    name = "anthropic"

    def __init__(self, api_key: str, model: str, effort: str = "low",
                 client: anthropic.AsyncAnthropic | None = None):
        self.model = model
        self.effort = effort
        self._client = client or anthropic.AsyncAnthropic(api_key=api_key, timeout=60.0)

    async def decide(self, *, hints: str, frame_url: str, log: list[str], goal: str | None) -> Decision:
        notes = "Your last moves (oldest first):\n" + ("\n".join(log[-8:]) if log else "(none yet)")
        if goal:
            notes += f"\n\nTally asked: {goal}"
        t0 = time.perf_counter()
        try:
            resp = await _create(self._client, self.model, self.effort,
                                 POLICY_INSTRUCTIONS.format(max=MAX_PRESSES, hints=hints),
                                 [image_block(frame_url), {"type": "text", "text": notes}],
                                 DECISION_SCHEMA, 4096)
        except anthropic.AuthenticationError as e:
            raise PolicyError("the Claude key was rejected") from e
        except anthropic.NotFoundError as e:
            raise PolicyError(f"model '{self.model}' not found") from e
        except anthropic.RateLimitError as e:
            raise PolicyError("rate limited or out of credit", retryable=True) from e
        except anthropic.APIStatusError as e:
            raise PolicyError(f"API error {e.status_code}", retryable=e.status_code >= 500) from e
        except anthropic.APIConnectionError as e:
            raise PolicyError("network error", retryable=True) from e
        raw_text = _answer_text(resp)
        if raw_text is None:
            raise PolicyError("Claude passed on this frame", retryable=True)
        try:
            raw = json.loads(raw_text)
        except ValueError as e:
            raise PolicyError("the model's answer wasn't valid JSON", retryable=True) from e
        d = validate_decision(raw)
        u = resp.usage
        d.model = getattr(resp, "model", self.model)
        cached = getattr(u, "cache_read_input_tokens", 0) or 0
        d.input_tokens = (u.input_tokens or 0) + cached
        d.cached_input_tokens = cached
        d.output_tokens = u.output_tokens or 0
        d.latency_ms = (time.perf_counter() - t0) * 1000
        return d


class AnthropicLook:
    """Claude looks at one screen picture and answers with Nami's JSON (screen.py)."""
    name = "anthropic"

    def __init__(self, api_key: str, model: str, effort: str = "low",
                 client: anthropic.AsyncAnthropic | None = None):
        self.model = model
        self.effort = effort
        self._client = client or anthropic.AsyncAnthropic(api_key=api_key, timeout=45.0)

    async def look(self, system: str, text: str, image_url: str, schema: dict):
        from ...screen import Look, ScreenError

        try:
            resp = await _create(self._client, self.model, self.effort, system,
                                 [image_block(image_url), {"type": "text", "text": text}], schema, 2048)
        except anthropic.APIError as e:
            raise ScreenError(f"Claude couldn't look ({type(e).__name__})") from e
        raw = _answer_text(resp)
        if raw is None:
            raise ScreenError("Claude passed on this picture")
        try:
            data = json.loads(raw)
        except ValueError as e:
            raise ScreenError("the answer wasn't JSON") from e
        u = resp.usage
        cached = getattr(u, "cache_read_input_tokens", 0) or 0
        return Look(seen=str(data.get("seen", "")), game=str(data.get("game", "") or ""),
                    speak=bool(data.get("speak")), line=str(data.get("line", "")),
                    model=getattr(resp, "model", self.model),
                    input_tokens=(u.input_tokens or 0) + cached, output_tokens=u.output_tokens or 0)
