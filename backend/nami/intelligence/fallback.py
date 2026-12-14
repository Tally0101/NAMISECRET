"""Don't let her go quiet when one brain fails.

``FallbackProvider`` wraps the chosen chat provider. On a ``ProviderError`` it waits briefly and tries
once more if the error is retryable (rate limit, network), then tries the other cloud brains the player
has keys for (OpenAI, Claude, NVIDIA, in that order). The reply records which brain answered
(``ChatResult.provider``/``model``, so costs are counted against the right model) and which one failed
(``fallback_from``). If every brain fails, the first error is raised as before.

The local/offline brain is never a silent fallback: it can take minutes to load, and the player picks
it on purpose in the offline panel.
"""
from __future__ import annotations

import asyncio
import logging
import time
from collections import deque
from typing import Callable

from .providers import ChatMessage, ChatProvider, ChatResult, ProviderError, make_provider

log = logging.getLogger("nami.brain")

ORDER = ("openai", "anthropic", "nvidia")
RETRY_WAIT_S = 1.5
# The last few brain failures, for /api/health and bug reports (no prompts or replies, just what failed).
RECENT: deque[dict] = deque(maxlen=10)


def _note(provider: str, error: Exception, answered_by: str | None) -> None:
    RECENT.append({"at": time.time(), "provider": provider, "message": str(error)[:200],
                   "answered_by": answered_by})


def backups_for(settings) -> Callable[[str], list[ChatProvider]]:
    """Cloud brains with a key set, other than ``current`` (built when needed, then reused)."""
    built: dict[str, ChatProvider] = {}
    keys = {"openai": "openai_api_key", "anthropic": "anthropic_api_key", "nvidia": "nvidia_api_key"}

    def get(current: str) -> list[ChatProvider]:
        if getattr(settings, "chat_provider", None) == "mock":   # dev/test mode: never reach a real brain
            return []
        out = []
        for name in ORDER:
            if name == current or not getattr(settings, keys[name], None):
                continue
            if name not in built:
                try:
                    built[name] = make_provider(name, settings)
                except ProviderError:
                    continue
            out.append(built[name])
        return out
    return get


class FallbackProvider:
    def __init__(self, inner: ChatProvider, backups: Callable[[str], list[ChatProvider]],
                 sleep=asyncio.sleep, retry_wait: float = RETRY_WAIT_S):
        self.inner = inner
        self._backups = backups
        self._sleep = sleep
        self._wait = retry_wait

    @property
    def name(self) -> str:
        return self.inner.name

    @property
    def model(self) -> str:
        return self.inner.model

    def __getattr__(self, attr):
        return getattr(self.inner, attr)

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        try:
            return await self.inner.respond(instructions, messages)
        except ProviderError as first:
            log.warning("brain %s failed: %s", self.inner.name, first)
            if first.retryable:
                await self._sleep(self._wait)
                try:
                    return await self.inner.respond(instructions, messages)
                except ProviderError as again:
                    log.warning("brain %s failed again: %s", self.inner.name, again)
            if self.inner.name == "mock":
                raise
            for other in self._backups(self.inner.name):
                try:
                    result = await other.respond(instructions, messages)
                except ProviderError as e:
                    log.warning("backup brain %s failed too: %s", other.name, e)
                    continue
                log.info("brain %s answered instead of %s", other.name, self.inner.name)
                _note(self.inner.name, first, other.name)
                result.fallback_from = self.inner.name
                return result
            _note(self.inner.name, first, None)
            raise first
