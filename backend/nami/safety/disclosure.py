"""'I'm an AI' notices (New York GBL Art. 47, California SB 243): one at the start of a
conversation, then a reminder every 3 hours of continuous use. Used for channels the backend
talks on directly (the phone page, Discord calls); the PC app runs its own pure timer
(frontend/src/state/aiReminder.ts) and the same texts.
"""

from __future__ import annotations

import time
from collections.abc import Callable

AI_NOTICE = "Just so you know: I'm Nami, an AI character. I'm not a real person."
AI_REMINDER = ("Quick reminder: I'm an AI, not a real person. We've been hanging out for a while, "
               "so maybe stretch, drink some water, and check in with your people too.")

REMIND_EVERY_S = 3 * 3600
# A gap this long ends a "session": the next message gets the start-of-conversation notice.
IDLE_RESET_S = 30 * 60


class DisclosureClock:
    """Per channel: when was the player last told she's an AI, and are they due again?"""

    def __init__(self, clock: Callable[[], float] = time.monotonic,
                 every_s: float = REMIND_EVERY_S, idle_reset_s: float = IDLE_RESET_S):
        self._clock = clock
        self.every_s = every_s
        self.idle_reset_s = idle_reset_s
        self._told: dict[str, float] = {}
        self._seen: dict[str, float] = {}

    def due(self, channel: str) -> str | None:
        """Call on each message in `channel`. Returns AI_NOTICE, AI_REMINDER or None, and marks it told."""
        now = self._clock()
        last_seen = self._seen.get(channel)
        self._seen[channel] = now
        if last_seen is None or now - last_seen >= self.idle_reset_s:
            self._told[channel] = now
            return AI_NOTICE
        if now - self._told.get(channel, now) >= self.every_s:
            self._told[channel] = now
            return AI_REMINDER
        return None

    def told(self, channel: str) -> None:
        """The notice was given some other way (e.g. her Discord intro)."""
        now = self._clock()
        self._told[channel] = self._seen[channel] = now
