"""Use the player's own name in everything Nami is told, not the developer's.

NAMI was built for one player, so many prompts, tool descriptions and app notes say "Tally". A
buyer's Nami must call them by their own name (from the welcome screen, nami_core/user_profile.json),
or "the player" when they haven't given one. Rather than rewrite hundreds of strings across files that
many open branches also edit, every text that reaches a model passes through :func:`personalize`:
- :class:`NamedProvider` wraps the chat provider (all ``respond`` calls: chat, game talk, Minecraft,
  trivia, Discord, offline);
- app.py applies it to the voice-call instructions and the screen-watching prompts;
- the frontend says "the player" in notes it sends straight into a voice call (lib/personalize.ts);
  the name itself stays in the backend.
New code should say "the player" (or use the name) instead of a person's name.
"""
from __future__ import annotations

import re
from typing import Callable

from .intelligence.providers.base import ChatMessage, ChatProvider, ChatResult

DEV_NAME = "Tally"
_WORD = re.compile(r"\bTally\b")
_SAFE = re.compile(r"[^\w .'\-]", re.UNICODE)


def clean_name(name: str | None) -> str | None:
    """The name as the player typed it, made safe to put in a prompt (no newlines or markup)."""
    if not name:
        return None
    n = " ".join(_SAFE.sub("", " ".join(str(name).split())).split())[:40].strip(" .'-")
    return n or None


def personalize(text: str, name: str | None) -> str:
    if not text or DEV_NAME not in text:
        return text
    n = clean_name(name)
    if n:
        return _WORD.sub(n, text)

    def generic(m: re.Match) -> str:
        before = text[:m.start()].rstrip(" \"'*(")
        start = not before or before[-1] in ".!?:\n"
        return "The player" if start else "the player"
    return _WORD.sub(generic, text)


class NamedProvider:
    """A chat provider that personalizes the instructions and app-written lines before sending."""

    def __init__(self, inner: ChatProvider, name: Callable[[], str | None]):
        self.inner = inner
        self._name = name

    @property
    def name(self) -> str:
        return self.inner.name

    @property
    def model(self) -> str:
        return self.inner.model

    def __getattr__(self, attr):          # anything else (e.g. vision helpers) goes to the real provider
        return getattr(self.inner, attr)

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        n = self._name()
        msgs = [ChatMessage(m.role, personalize(m.content, n)) for m in messages]
        return await self.inner.respond(personalize(instructions, n), msgs)


def unwrap(p) -> ChatProvider:
    """The real provider under the wrappers (for isinstance checks)."""
    from .intelligence.fallback import FallbackProvider
    while isinstance(p, (NamedProvider, FallbackProvider)):
        p = p.inner
    return p


class ProviderHolder(dict):
    """app.py's ``holder``: stores the raw provider, hands out a :class:`NamedProvider` for "provider"."""

    def __init__(self, provider: ChatProvider, name: Callable[[], str | None],
                 backups: Callable[[str], list[ChatProvider]] | None = None):
        super().__init__(provider=provider)
        self._name = name
        self._backups = backups

    def __getitem__(self, key):
        v = super().__getitem__(key)
        if key == "provider" and not isinstance(v, NamedProvider):
            if self._backups is not None:   # retry, then another brain (intelligence/fallback.py)
                from .intelligence.fallback import FallbackProvider
                v = FallbackProvider(v, self._backups)
            return NamedProvider(v, self._name)
        return v
