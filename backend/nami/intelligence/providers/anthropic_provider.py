"""Anthropic (Claude) text provider.

Uses the official `anthropic` SDK with structured outputs so replies arrive as
JSON with an expression event. Server-side refusal fallbacks are enabled with
`fallbacks="default"`.
"""

from __future__ import annotations

import time

import anthropic

from ...expression.events import classify_text
from .base import REPLY_SCHEMA, ChatMessage, ChatResult, ProviderError, Usage
from .parsing import parse_action, parse_structured_reply

FALLBACK_BETA = "server-side-fallback-2026-07-01"


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, api_key: str, model: str, effort: str = "low",
                 client: anthropic.AsyncAnthropic | None = None):
        self.model = model
        self.effort = effort
        self._client = client or anthropic.AsyncAnthropic(api_key=api_key, timeout=30.0)

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        t0 = time.perf_counter()
        try:
            resp = await self._client.beta.messages.create(
                model=self.model,
                max_tokens=2048,
                # Cache breakpoint on the system prompt: it starts with Nami's fixed
                # identity text (prompt.build_instructions puts it first), so repeat
                # turns read it at ~0.1x price. Prompts under the model's minimum
                # cacheable length simply don't cache (no error).
                system=[{"type": "text", "text": instructions,
                         "cache_control": {"type": "ephemeral"}}],
                messages=[{"role": m.role, "content": m.content} for m in messages],
                output_config={
                    "effort": self.effort,
                    "format": {"type": "json_schema", "schema": REPLY_SCHEMA},
                },
                betas=[FALLBACK_BETA],
                fallbacks="default",
            )
        except anthropic.AuthenticationError as e:
            raise ProviderError(self.name, "API key was rejected") from e
        except anthropic.PermissionDeniedError as e:
            raise ProviderError(self.name, "API key lacks permission for this model") from e
        except anthropic.NotFoundError as e:
            raise ProviderError(self.name, f"model '{self.model}' not found") from e
        except anthropic.RateLimitError as e:
            raise ProviderError(self.name, "rate limited, try again shortly", retryable=True) from e
        except anthropic.APIStatusError as e:
            raise ProviderError(self.name, f"API error {e.status_code}",
                                retryable=e.status_code >= 500) from e
        except anthropic.APIConnectionError as e:
            raise ProviderError(self.name, "network error", retryable=True) from e
        latency = (time.perf_counter() - t0) * 1000

        if resp.stop_reason == "refusal":
            text, expr, action = "Mm, I'm gonna pass on that one. What else is up?", None, None
        else:
            raw = next((b.text for b in resp.content if b.type == "text"), "")
            text, expr = parse_structured_reply(raw)
            action = parse_action(raw)
        u = resp.usage
        # Claude's input_tokens leaves out cache reads; the rest of NAMI counts them inside input.
        cached = getattr(u, "cache_read_input_tokens", 0) or 0
        return ChatResult(
            text=text,
            expression=expr or classify_text(text),
            provider=self.name,
            model=getattr(resp, "model", self.model),
            usage=Usage(
                input_tokens=(u.input_tokens or 0) + cached,
                output_tokens=u.output_tokens or 0,
                cached_input_tokens=cached,
            ),
            latency_ms=latency,
            action=action,
        )
