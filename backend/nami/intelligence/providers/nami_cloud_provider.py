"""NAMI cloud brain: the Plus / Gamer plans sold on the website.

The website's /api/ai/v1 is OpenAI-compatible Chat Completions. The app sends the player's
licence key as the bearer token; the server picks the model for the player's plan (Gamer gets
the stronger one), counts the month's messages and holds the real AI key as a server secret,
so no vendor key ever ships inside the app. Personality and memories arrive in
`instructions` exactly as for the other providers.
"""

from __future__ import annotations

import time
from typing import Callable

import openai

from ...expression.events import classify_text
from .base import REPLY_SCHEMA, ChatMessage, ChatResult, ProviderError, Usage
from .nvidia_provider import clean_reply
from .parsing import parse_action, parse_structured_reply


PURPOSES = ("chat", "screen", "minecraft", "game")
ALLOWANCE_CODES = ("allowance_used", "allowance_daily", "allowance_voice")

FREE_BRAIN_HINT = ("Your NAMI plan's allowance is used up for now. Nami can keep talking with the free "
                   "offline brain (Settings → Offline brain) or your own AI key (Settings → Advanced).")


class PlanAllowanceError(ProviderError):
    """The plan's month (or today's share) is used up. The app falls back to a free brain."""

    def __init__(self, code: str, message: str):
        super().__init__("nami-cloud", message)
        self.code = code


def cloud_client(license_key: str, cloud_url: str, purpose: str = "chat") -> openai.AsyncOpenAI:
    """OpenAI-compatible client for the website's plan brain. X-NAMI-Purpose tells the site which
    feature the request is for (usage by feature; voice has its own endpoints)."""
    return openai.AsyncOpenAI(api_key=license_key, base_url=f"{cloud_url.rstrip('/')}/api/ai/v1",
                              timeout=60.0, default_headers={"X-NAMI-Purpose": purpose})


def error_code(e: openai.APIStatusError) -> str:
    code = getattr(e, "code", None)
    if not code and isinstance(getattr(e, "body", None), dict):
        code = (e.body.get("error") or e.body).get("code")
    return str(code or "")


class NamiCloudProvider:
    name = "nami-cloud"

    def __init__(self, license_key: str, cloud_url: str, client: openai.AsyncOpenAI | None = None,
                 purpose: str = "chat", fallback: Callable[[], object | None] | None = None):
        self.model = "plan"  # replaced by the model the server reports
        self.purpose = purpose if purpose in PURPOSES else "chat"
        self._key, self._url = license_key, cloud_url
        self._client = client or cloud_client(license_key, cloud_url, self.purpose)
        self._fallback = fallback
        self._tagged: dict[str, NamiCloudProvider] = {}
        # set when the plan ran out and a free brain answered instead; the app shows it once
        self.notice: str | None = None
        self._ran_out: str | None = None

    def tagged(self, purpose: str) -> "NamiCloudProvider":
        """The same plan brain, counted as another feature (Minecraft, game talk)."""
        if purpose == self.purpose:
            return self
        if purpose not in self._tagged:
            client = self._client.with_options(default_headers={"X-NAMI-Purpose": purpose})
            self._tagged[purpose] = NamiCloudProvider(self._key, self._url, client, purpose, self._fallback)
        return self._tagged[purpose]

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        try:
            result = await self._respond(instructions, messages)
            self._ran_out = None
            return result
        except PlanAllowanceError as e:
            free = self._fallback() if self._fallback else None
            if free is None:
                raise ProviderError(self.name, f"{e} {FREE_BRAIN_HINT}") from e
            try:
                result = await free.respond(instructions, messages)
            except ProviderError as e2:
                raise ProviderError(self.name, f"{e} {FREE_BRAIN_HINT}") from e2
            if self._ran_out != e.code:  # tell the player once, not on every message
                self._ran_out = e.code
                self.notice = (str(e).removeprefix("nami-cloud: ").capitalize()
                               + f". Nami is using the free brain ({getattr(free, 'name', 'free')}) until then.")
            return result

    async def _respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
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
            if error_code(e) == "key_paused":
                raise ProviderError(self.name, "this licence key was used from too many places today, so "
                                    "it's paused until tomorrow (keys are for one player)") from e
            raise ProviderError(self.name, "your NAMI plan isn't active (renew it on the website)") from e
        except openai.RateLimitError as e:
            code = error_code(e)
            if code in ALLOWANCE_CODES:
                raise PlanAllowanceError(code, "today's share of your plan is used up (back tomorrow)"
                                         if code == "allowance_daily" else
                                         "this month's plan allowance is used up (it resets next month)") from e
            raise ProviderError(self.name, "too many requests, slowing down", retryable=True) from e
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
