"""OpenAI vision provider for the game policy (nami/gaming): one frame in, validated buttons out.

Kept here because vendor SDKs are only imported under intelligence/providers.
Image input + structured outputs on the Responses API: checked on
developers.openai.com (images-vision guide, gpt-6.2-sol model page) 2026-12-13.
"""

from __future__ import annotations

import json
import time

import openai

from ...gaming.policy import (
    DECISION_SCHEMA,
    MAX_PRESSES,
    POLICY_INSTRUCTIONS,
    Decision,
    PolicyError,
    validate_decision,
)


class OpenAIPolicy:
    name = "openai"

    def __init__(self, api_key: str, model: str, client: openai.AsyncOpenAI | None = None,
                 reasoning_effort: str | None = "low"):
        self.model = model
        self.reasoning_effort = reasoning_effort
        self._client = client or openai.AsyncOpenAI(api_key=api_key, timeout=45.0)

    async def decide(self, *, hints: str, frame_url: str, log: list[str], goal: str | None) -> Decision:
        notes = "Your last moves (oldest first):\n" + ("\n".join(log[-8:]) if log else "(none yet)")
        if goal:
            notes += f"\n\nTally asked: {goal}"
        kwargs = {}
        if self.reasoning_effort:
            kwargs["reasoning"] = {"effort": self.reasoning_effort}
        t0 = time.perf_counter()
        try:
            resp = await self._client.responses.create(
                model=self.model,
                instructions=POLICY_INSTRUCTIONS.format(max=MAX_PRESSES, hints=hints),
                input=[{"role": "user", "content": [
                    {"type": "input_text", "text": notes},
                    {"type": "input_image", "image_url": frame_url, "detail": "high"},
                ]}],
                max_output_tokens=1200,
                text={"format": {"type": "json_schema", "name": "game_move",
                                 "schema": DECISION_SCHEMA, "strict": True}},
                **kwargs,
            )
        except openai.AuthenticationError as e:
            raise PolicyError("the OpenAI key was rejected") from e
        except openai.NotFoundError as e:
            raise PolicyError(f"model '{self.model}' not found") from e
        except openai.RateLimitError as e:
            raise PolicyError("rate limited or out of quota", retryable=True) from e
        except openai.APIStatusError as e:
            raise PolicyError(f"API error {e.status_code}", retryable=e.status_code >= 500) from e
        except openai.APIConnectionError as e:
            raise PolicyError("network error", retryable=True) from e
        try:
            raw = json.loads(resp.output_text)
        except ValueError as e:
            raise PolicyError("the model's answer wasn't valid JSON", retryable=True) from e
        d = validate_decision(raw)
        u = resp.usage
        d.model = getattr(resp, "model", self.model)
        d.input_tokens = (u.input_tokens if u else 0) or 0
        d.output_tokens = (u.output_tokens if u else 0) or 0
        details = getattr(u, "input_tokens_details", None) if u else None
        d.cached_input_tokens = (getattr(details, "cached_tokens", 0) or 0) if details else 0
        d.latency_ms = (time.perf_counter() - t0) * 1000
        return d


class OpenAILook:
    """OpenAI looks at one screen picture and answers with Nami's JSON (screen.py)."""
    name = "openai"

    def __init__(self, api_key: str, model: str, client: openai.AsyncOpenAI | None = None):
        self.model = model
        self._client = client or openai.AsyncOpenAI(api_key=api_key, timeout=45.0)

    async def look(self, system: str, text: str, image_url: str, schema: dict):
        from ...screen import Look, ScreenError

        try:
            resp = await self._client.responses.create(
                model=self.model, instructions=system,
                input=[{"role": "user", "content": [{"type": "input_text", "text": text},
                                                    {"type": "input_image", "image_url": image_url, "detail": "low"}]}],
                max_output_tokens=600, reasoning={"effort": "low"},
                text={"format": {"type": "json_schema", "name": "screen_look", "schema": schema, "strict": True}})
        except openai.APIError as e:
            raise ScreenError(f"OpenAI couldn't look ({type(e).__name__})") from e
        try:
            data = json.loads(resp.output_text)
        except ValueError as e:
            raise ScreenError("the answer wasn't JSON") from e
        u = resp.usage
        return Look(seen=str(data.get("seen", "")), game=str(data.get("game", "") or ""), speak=bool(data.get("speak")), line=str(data.get("line", "")),
                    model=getattr(resp, "model", self.model),
                    input_tokens=(u.input_tokens if u else 0) or 0, output_tokens=(u.output_tokens if u else 0) or 0)
