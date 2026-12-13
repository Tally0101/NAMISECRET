"""NVIDIA text provider (build.nvidia.com, OpenAI-compatible Chat Completions).

Nami's personality and memories arrive in `instructions` exactly as for the
other providers. Endpoint and model checked on build.nvidia.com on 2026-12-13
(docs/MODELS.md). Thinking is switched with chat_template_kwargs.enable_thinking
(build.nvidia.com example + NIM "Get started with Nemotron 3.5 Super VL", 2026-12-13).
"""

from __future__ import annotations

import re
import time

import openai

from ...expression.events import classify_text
from .base import REPLY_SCHEMA, ChatMessage, ChatResult, ProviderError, Usage
from .parsing import parse_action, parse_structured_reply

NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1"
_THINK = re.compile(r"<think>.*?</think>", re.DOTALL)
_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")


def thinking_body(effort: str | None) -> dict:
    """extra_body for Nemotron: 'none' (default) turns thinking off for fast replies."""
    if not effort or effort == "none":
        return {"chat_template_kwargs": {"enable_thinking": False}}
    return {"chat_template_kwargs": {"enable_thinking": True}, "reasoning_effort": effort}


def clean_reply(raw: str) -> str:
    """Drop reasoning blocks and code fences some open models add around JSON."""
    text = _THINK.sub("", raw or "").strip()
    return _FENCE.sub("", text).strip()


class NvidiaProvider:
    name = "nvidia"

    def __init__(self, api_key: str, model: str, reasoning_effort: str = "none",
                 client: openai.AsyncOpenAI | None = None):
        self.model = model
        self.reasoning_effort = reasoning_effort
        self._client = client or openai.AsyncOpenAI(api_key=api_key, base_url=NVIDIA_BASE_URL,
                                                    timeout=60.0)

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        t0 = time.perf_counter()
        extra = thinking_body(self.reasoning_effort)
        try:
            resp = await self._client.chat.completions.create(
                model=self.model,
                messages=[{"role": "system", "content": instructions}]
                + [{"role": m.role, "content": m.content} for m in messages],
                max_tokens=2048,
                temperature=0.8,
                top_p=0.95,
                stream=False,
                response_format={
                    "type": "json_schema",
                    "json_schema": {"name": "nami_reply", "schema": REPLY_SCHEMA, "strict": True},
                },
                extra_body=extra,
            )
        except openai.AuthenticationError as e:
            raise ProviderError(self.name, "API key was rejected") from e
        except openai.NotFoundError as e:
            raise ProviderError(self.name, f"model '{self.model}' not found") from e
        except openai.RateLimitError as e:
            raise ProviderError(self.name, "rate limited (NVIDIA allows about 40 requests a minute)",
                                retryable=True) from e
        except openai.APIStatusError as e:
            if e.status_code == 402:
                raise ProviderError(self.name, "out of NVIDIA credits") from e
            raise ProviderError(self.name, f"API error {e.status_code}",
                                retryable=e.status_code >= 500) from e
        except openai.APIConnectionError as e:
            raise ProviderError(self.name, "network error", retryable=True) from e
        latency = (time.perf_counter() - t0) * 1000

        if not resp.choices:
            raise ProviderError(self.name, "empty response", retryable=True)
        raw = clean_reply(resp.choices[0].message.content or "")
        text, expr = parse_structured_reply(raw)
        u = resp.usage
        return ChatResult(
            text=text,
            expression=expr or classify_text(text),
            provider=self.name,
            model=getattr(resp, "model", None) or self.model,
            usage=Usage(
                input_tokens=(u.prompt_tokens if u else 0) or 0,
                output_tokens=(u.completion_tokens if u else 0) or 0,
                cached_input_tokens=0,
            ),
            latency_ms=latency,
            action=parse_action(raw),
        )
