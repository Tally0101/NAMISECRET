"""NAMI cloud brain: the Plus / Gamer plans sold on the website.

The website's /api/ai/v1 is OpenAI-compatible Chat Completions. The app sends the player's
licence key as the bearer token; the server picks the model for the player's plan (Gamer gets
the stronger one), counts the month's messages and holds the real AI key as a server secret,
so no vendor key ever ships inside the app. Personality and memories arrive in
`instructions` exactly as for the other providers.
"""

from __future__ import annotations

import time

import openai

from ...expression.events import classify_text
from .base import REPLY_SCHEMA, ChatMessage, ChatResult, ProviderError, Usage
from .nvidia_provider import clean_reply
from .parsing import parse_action, parse_structured_reply


class NamiCloudProvider:
    name = "nami-cloud"

    def __init__(self, license_key: str, cloud_url: str, client: openai.AsyncOpenAI | None = None):
        self.model = "plan"  # replaced by the model the server reports
        self._client = client or openai.AsyncOpenAI(
            api_key=license_key, base_url=f"{cloud_url.rstrip('/')}/api/ai/v1", timeout=60.0)

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        t0 = time.perf_counter()
        try:
            resp = await self._client.chat.completions.create(
                model="plan",  # the server ignores this and uses the plan's model
                messages=[{"role": "system", "content": instructions}]
                + [{"role": m.role, "content": m.content} for m in messages],
                max_tokens=1024,
                response_format={
                    "type": "json_schema",
                    "json_schema": {"name": "nami_reply", "schema": REPLY_SCHEMA, "strict": True},
                },
            )
        except openai.AuthenticationError as e:
            raise ProviderError(self.name, "licence key not recognised (check Settings → NAMI plan)") from e
        except openai.PermissionDeniedError as e:
            raise ProviderError(self.name, "your NAMI plan isn't active (renew it on the website)") from e
        except openai.RateLimitError as e:
            raise ProviderError(self.name, "this month's messages are used up (they reset on renewal)") from e
        except openai.APIStatusError as e:
            raise ProviderError(self.name, f"NAMI cloud error {e.status_code}",
                                retryable=e.status_code >= 500) from e
        except openai.APIConnectionError as e:
            raise ProviderError(self.name, "can't reach the NAMI cloud", retryable=True) from e
        latency = (time.perf_counter() - t0) * 1000
        if not resp.choices:
            raise ProviderError(self.name, "empty response", retryable=True)
        raw = clean_reply(resp.choices[0].message.content or "")
        text, expr = parse_structured_reply(raw)
        u = resp.usage
        # "plan:" keeps local spend tracking from pricing it: the player pays a flat monthly plan
        self.model = f"plan:{getattr(resp, 'model', None) or 'nami'}"
        return ChatResult(
            text=text,
            expression=expr or classify_text(text),
            provider=self.name,
            model=self.model,
            usage=Usage(input_tokens=(u.prompt_tokens if u else 0) or 0,
                        output_tokens=(u.completion_tokens if u else 0) or 0),
            latency_ms=latency,
            action=parse_action(raw),
        )
