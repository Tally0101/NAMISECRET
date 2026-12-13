"""Screen watching: Tally shares a window or the whole screen, Nami watches along and reacts.

Opt-in and visible (CLAUDE.md, docs/PRIVACY.md): the app only sends frames while Tally has
sharing switched on (the browser's own picker chooses the window or screen, and its "stop
sharing" bar ends it). Frames are looked at once and dropped: nothing is written to disk or
memory. What she saw is kept only as a short one-line note in memory (RAM) while sharing is
on, so chat replies know what's on screen; stopping clears it.
"""

from __future__ import annotations

import base64
import random
import re
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

MAX_IMAGE_BYTES = 1_500_000
MIN_GAP_S = 5.0            # server-side floor between looks, whatever the app sends
_DATA_URL = re.compile(r"^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$")

SCREEN_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "seen": {"type": "string", "description": "one plain sentence: what's on the screen now"},
        "speak": {"type": "boolean", "description": "true only if this is worth saying something about"},
        "line": {"type": "string", "description": "if speak: one short in-character line, else empty"},
    },
    "required": ["seen", "speak", "line"],
}

SCREEN_TASK = """
## Watching Tally's screen
Tally is sharing their screen with you so you can hang out and watch along. Every so often you
get a picture of it. Answer with JSON only: {{"seen": ..., "speak": ..., "line": ...}}.
- seen: one plain sentence about what's on screen now (the app, game, video or page, and what's
  happening). If you see private things (passwords, emails or messages from other people,
  addresses, card or account numbers), write only "private stuff on screen" and don't repeat them.
- speak: true only when it's worth a comment: something new or fun happened, Tally seems stuck,
  or there's a natural thing to say. Most pictures need no comment; never comment on the same
  thing twice in a row.
- line: if speak is true, ONE short line out loud to Tally (max 20 words), in character, reacting
  to what's on screen. Otherwise "".
Never read private details out loud. Never claim you did anything on their computer: you only watch.
What you saw recently (oldest first):
{recent}
"""


WATCH_MIN_GAP_S = 12.0     # watch party: look less often than in games
WATCH_REACT_S = (20.0, 40.0)   # ...and react at most once every 20-40 s
MAX_HEARD = 6

WATCH_TASK = """
## Watch party with Tally
Tally shared a video, show or stream to watch TOGETHER with you, like friends on a couch. Every so
often you get a picture of it, plus what was said in it lately (speech turned into text; may have
mistakes). Answer with JSON only: {{"seen": ..., "speak": ..., "line": ...}}.
- seen: one plain sentence about what's happening in the video now (scene, who, what). If the
  picture is all black, write "black screen" (protected videos like Netflix show black).
- speak: true only for a real moment: a big plot twist, a joke worth laughing at, something cute,
  a cliffhanger, or a natural point to ask Tally what they think. Most pictures need no comment.
  {quiet}
- line: if speak, ONE short reaction out loud (max 18 words), like a friend on the couch: laugh,
  gasp, guess what happens next, or ask Tally's opinion. Never narrate the whole scene, never
  spoil things you know about the show. Otherwise "".
What you saw recently (oldest first):
{recent}
What was said in the video lately:
{heard}
"""
QUIET_ON = "Tally asked you to stay quiet during intense scenes: only speak at calm moments or big laughs."


class ScreenError(Exception):
    pass


def check_image(url: str) -> str:
    """Only small inline JPEG/PNG/WebP pictures, never links."""
    m = _DATA_URL.match(url or "")
    if not m:
        raise ScreenError("send the picture as a data:image/jpeg;base64 URL")
    if len(m.group(2)) * 3 // 4 > MAX_IMAGE_BYTES:
        raise ScreenError("picture too large")
    try:
        base64.b64decode(m.group(2), validate=True)
    except ValueError as e:
        raise ScreenError("bad picture data") from e
    return url


def clean(text: object, limit: int) -> str:
    return " ".join(str(text or "").split())[:limit]


@dataclass
class Look:
    seen: str
    speak: bool
    line: str
    model: str = ""
    input_tokens: int = 0
    output_tokens: int = 0


@dataclass
class ScreenWatch:
    """Runtime-only state of one sharing session."""

    clock: Callable[[], float] = time.monotonic
    active: bool = False
    recent: deque = field(default_factory=lambda: deque(maxlen=4))
    last_look: float = -1e9
    last_line: str = ""
    mode: str = "game"                 # game: watching Tally play / browse; watch: watch party
    quiet: bool = False                # watch party: stay quiet during intense scenes
    heard: deque = field(default_factory=lambda: deque(maxlen=MAX_HEARD))
    next_speak: float = -1e9
    rng: random.Random = field(default_factory=random.Random)

    def start(self, mode: str = "game") -> None:
        self.active = True
        self.mode = mode if mode in ("game", "watch") else "game"
        self.recent.clear()
        self.heard.clear()
        self.last_line = ""
        self.next_speak = -1e9

    def stop(self) -> None:
        self.active = False
        self.recent.clear()
        self.heard.clear()
        self.last_line = ""
        self.quiet = False

    def hear(self, text: str) -> None:
        """Speech from the shared tab's sound (watch party), already turned into text. RAM only."""
        t = clean(text, 300)
        if self.active and self.mode == "watch" and t:
            self.heard.append(t)

    def summary(self) -> str | None:
        return self.recent[-1] if self.active and self.recent else None

    def task(self) -> str:
        recent = "\n".join(f"- {s}" for s in self.recent) or "- (nothing yet)"
        if self.mode == "watch":
            heard = "\n".join(f"- {h}" for h in self.heard) or "- (nothing heard)"
            return WATCH_TASK.format(recent=recent, heard=heard, quiet=QUIET_ON if self.quiet else "")
        return SCREEN_TASK.format(recent=recent)

    async def look(self, image_url: str, ask: Callable[[str, str], Awaitable[Look]]) -> Look | None:
        """Look at one frame. None = skipped (not sharing, or too soon)."""
        if not self.active:
            raise ScreenError("screen sharing is off")
        check_image(image_url)
        now = self.clock()
        if now - self.last_look < (WATCH_MIN_GAP_S if self.mode == "watch" else MIN_GAP_S):
            return None
        self.last_look = now
        look = await ask(self.task(), image_url)
        look.seen = clean(look.seen, 240)
        look.line = clean(look.line, 160) if look.speak else ""
        look.speak = bool(look.line) and look.line != self.last_line
        if self.mode == "watch" and look.speak:
            if now < self.next_speak:
                look.speak = False          # reacted recently: let the show breathe
            else:
                self.next_speak = now + self.rng.uniform(*WATCH_REACT_S)
        if not look.speak:
            look.line = ""
        if look.seen:
            self.recent.append(look.seen)
        if look.speak:
            self.last_line = look.line
        return look
