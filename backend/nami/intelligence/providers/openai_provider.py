"""OpenAI text provider (Responses API with JSON-schema structured output)."""

from __future__ import annotations

import time

import openai

from ...expression.events import classify_text
from .base import REPLY_SCHEMA, ChatMessage, ChatResult, ProviderError, Usage
from .parsing import parse_action, parse_structured_reply


class OpenAIProvider:
    name = "openai"

    def __init__(self, api_key: str, model: str, client: openai.AsyncOpenAI | None = None):
        self.model = model
        self._client = client or openai.AsyncOpenAI(api_key=api_key, timeout=30.0)

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        t0 = time.perf_counter()
        try:
            resp = await self._client.responses.create(
                model=self.model,
                instructions=instructions,
                input=[{"role": m.role, "content": m.content} for m in messages],
                max_output_tokens=2048,
                text={
                    "format": {
                        "type": "json_schema",
                        "name": "nami_reply",
                        "schema": REPLY_SCHEMA,
                        "strict": True,
                    }
                },
            )
        except openai.AuthenticationError as e:
            raise ProviderError(self.name, "API key was rejected") from e
        except openai.NotFoundError as e:
            raise ProviderError(self.name, f"model '{self.model}' not found") from e
        except openai.RateLimitError as e:
            raise ProviderError(self.name, "rate limited or out of quota", retryable=True) from e
        except openai.APIStatusError as e:
            raise ProviderError(self.name, f"API error {e.status_code}",
                                retryable=e.status_code >= 500) from e
        except openai.APIConnectionError as e:
            raise ProviderError(self.name, "network error", retryable=True) from e
        latency = (time.perf_counter() - t0) * 1000

        text, expr = parse_structured_reply(resp.output_text)
        action = parse_action(resp.output_text)
        u = resp.usage
        cached = 0
        if u is not None and getattr(u, "input_tokens_details", None) is not None:
            cached = getattr(u.input_tokens_details, "cached_tokens", 0) or 0
        return ChatResult(
            text=text,
            expression=expr or classify_text(text),
            provider=self.name,
            model=getattr(resp, "model", self.model),
            usage=Usage(
                input_tokens=(u.input_tokens if u else 0) or 0,
                output_tokens=(u.output_tokens if u else 0) or 0,
                cached_input_tokens=cached,
            ),
            latency_ms=latency,
            action=action,
        )
