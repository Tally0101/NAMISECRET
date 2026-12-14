"""Nami's in-game reactions, written by her real chat brain.

Games call this on big moments only (match start, streaks, comebacks, match point, the end;
in emulator games, moments the game policy flags). The reply uses her full personality, mood
and what she remembers about past games with Tally, so lines aren't canned. It is rate-limited
and budget-checked; when it can't run (offline, limit, too soon) the caller uses its own
canned line instead.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from ..intelligence.providers import ChatMessage, ProviderError

MIN_GAP_S = 6.0          # ordinary moments: at most one model line every few seconds
MAX_LINE = 160

GAME_NAMES = {"rally": "Neon Rally", "console": "the console game", "room": "your room", "notice": "your room", "trivia": "trivia night",
              "rhythm": "Neon Beat (a rhythm game)", "cards": "Neon Eights (a card game)",
              "knowme": "\"How well do you know me?\" quiz", "watch": "the watch party",
              "garden": "Moonpatch Garden (the little garden you and Tally grow together)"}


@dataclass
class TalkResult:
    line: str | None
    expression: dict | None = None
    fallback: bool = False
    reason: str = ""
    cost: float | None = None


def moment_prompt(game: str, kind: str, detail: str) -> str:
    if game == "notice":
        return (f"[app: something changed around you, Tally didn't type this] {kind.replace('_', ' ')}: {detail}\n"
                "Say what you think to Tally in ONE short, natural line (max 20 words), in character. "
                "Be genuine; no action.")
    if game == "room":
        return (f"[app: something just happened, Tally didn't type this] {kind.replace('_', ' ')}: {detail}\n"
                "Tell Tally in ONE short, natural line (max 20 words), in character. If you said you'd do "
                "it, own that it didn't work. No action.")
    name = GAME_NAMES.get(game, game)
    return (f"[app: live game moment, Tally didn't type this] {name}, {kind.replace('_', ' ')}: {detail}\n"
            "React out loud to Tally right now, in character, in ONE short line (max 15 words). "
            "If it fits, use what you remember about your past games together (rivalry, rematches, "
            "jokes), but never invent results you don't remember. No action.")


def clean_line(text: str) -> str:
    t = " ".join((text or "").split()).strip().strip('"')
    if len(t) > MAX_LINE:
        cut = max(t.rfind(". ", 0, MAX_LINE), t.rfind("! ", 0, MAX_LINE), t.rfind("? ", 0, MAX_LINE))
        t = t[: cut + 1] if cut > 20 else t[:MAX_LINE].rsplit(" ", 1)[0] + "…"
    return t


class GameTalk:
    def __init__(self, get_provider: Callable[[], object],
                 instructions: Callable[[str, str], str],
                 budget_check: Callable[[], None],
                 record_cost: Callable[[object], float | None],
                 clock: Callable[[], float] = time.monotonic,
                 min_gap_s: float = MIN_GAP_S):
        self.get_provider = get_provider
        self.instructions = instructions     # (game, query) -> system prompt with memories
        self.budget_check = budget_check
        self.record_cost = record_cost
        self.clock = clock
        self.min_gap_s = min_gap_s
        self._last: dict[str, float] = {}

    def available(self) -> bool:
        return getattr(self.get_provider(), "name", "mock") != "mock"

    async def react(self, game: str, kind: str, detail: str, *, important: bool = False) -> TalkResult:
        p = self.get_provider()
        if getattr(p, "name", "mock") == "mock":
            return TalkResult(None, fallback=True, reason="offline")
        now = self.clock()
        if not important and now - self._last.get(game, -1e9) < self.min_gap_s:
            return TalkResult(None, fallback=True, reason="too soon")
        try:
            self.budget_check()
        except Exception:  # noqa: BLE001 - BudgetExceeded / HTTP wrapper
            logging.getLogger("nami").warning("game talk: budget or brain refused", exc_info=True)
            return TalkResult(None, fallback=True, reason="spending limit")
        self._last[game] = now
        detail = " ".join(detail.split())[:300]
        try:
            result = await p.respond(self.instructions(game, f"{GAME_NAMES.get(game, game)} {kind} {detail}"),
                                     [ChatMessage("user", moment_prompt(game, kind, detail))])
        except ProviderError as e:
            return TalkResult(None, fallback=True, reason=str(e))
        line = clean_line(result.text)
        cost = self.record_cost(result)
        if not line:
            return TalkResult(None, fallback=True, reason="empty", cost=cost)
        return TalkResult(line, expression=result.expression.model_dump(), cost=cost)


Talker = Callable[[str, str, bool], Awaitable[TalkResult]]
