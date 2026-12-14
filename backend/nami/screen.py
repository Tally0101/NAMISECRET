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

from .gaming.reactions import AUTO, ReactionProfile, detect

MAX_IMAGE_BYTES = 1_500_000
MIN_GAP_S = 5.0            # server-side floor between looks, whatever the app sends
_DATA_URL = re.compile(r"^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$")

SCREEN_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "seen": {"type": "string", "description": "one plain sentence: what's on the screen now"},
        "game": {"type": "string", "description": "the game's name if a game you recognise is on screen, else empty"},
        "speak": {"type": "boolean", "description": "true only if this is worth saying something about"},
        "line": {"type": "string", "description": "if speak: one short in-character line, else empty"},
    },
    "required": ["seen", "game", "speak", "line"],
}

SCREEN_TASK = """
## Watching Tally's screen
Tally is sharing their screen with you so you can hang out and watch along. Every so often you
get a picture of it. Answer with JSON only: {{"seen": ..., "game": ..., "speak": ..., "line": ...}}.
- seen: one plain sentence about what's on screen now (the app, game, video or page, and what's
  happening). If you see private things (passwords, emails or messages from other people,
  addresses, card or account numbers), write only "private stuff on screen" and don't repeat them.
- speak: true only when it's worth a comment: something new or fun happened, Tally seems stuck,
  or there's a natural thing to say. Most pictures need no comment; never comment on the same
  thing twice in a row.
- game: the name of the game on screen if you recognise one (e.g. "Roblox"), else "".
- line: if speak is true, ONE short line out loud to Tally (max 20 words), in character, reacting
  to what's on screen. Otherwise "".
Never read private details out loud. Never claim you did anything on their computer: you only watch.
What you saw recently (oldest first):
{recent}
{game}"""


WATCH_MIN_GAP_S = 12.0     # watch party: look less often than in games
WATCH_REACT_S = (20.0, 40.0)   # ...and react at most once every 20-40 s
MAX_HEARD = 6

WATCH_TASK = """
## Watch party with Tally
Tally shared a video, show or stream to watch TOGETHER with you, like friends on a couch. Every so
often you get a picture of it, plus what was said in it lately (speech turned into text; may have
mistakes). Answer with JSON only: {{"seen": ..., "game": "", "speak": ..., "line": ...}}.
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
    game: str = ""
    model: str = ""
    input_tokens: int = 0
    output_tokens: int = 0


@dataclass
class ScreenWatch:
    """Runtime-only state of one sharing session."""

    clock: Callable[[], float] = lambda: time.monotonic()   # looked up per call (tests patch it)
    active: bool = False
    recent: deque = field(default_factory=lambda: deque(maxlen=4))
    last_look: float = -1e9
    last_line: str = ""
    mode: str = "game"                 # game: watching Tally play / browse; watch: watch party
    quiet: bool = False                # watch party: stay quiet during intense scenes
    heard: deque = field(default_factory=lambda: deque(maxlen=MAX_HEARD))
    next_speak: float = -1e9
    rng: random.Random = field(default_factory=random.Random)
    # game mode: per-game reaction profiles (gaming/reactions.py, config/game_reactions.json)
    profiles: dict[str, ReactionProfile] = field(default_factory=dict)
    game: str = AUTO                   # Tally's pick: a profile id, or auto = detect from the screen
    detected: str | None = None        # auto: the profile she recognised
    game_name: str = ""                # the game's name as she read it off the screen
    last_spoke: float = -1e9

    def set_game(self, game: str | None) -> None:
        g = game or AUTO
        if g != AUTO and g not in self.profiles:
            raise ScreenError(f"unknown game {g!r}")
        self.game = g

    def profile(self) -> ReactionProfile | None:
        if self.mode != "game":
            return None
        pid = self.game if self.game != AUTO else self.detected
        return self.profiles.get(pid) if pid else None

    def game_title(self) -> str | None:
        if not self.active or self.mode != "game":
            return None
        p = self.profile()
        if self.game_name and (p is None or self.game == AUTO):
            return self.game_name
        return p.title if p else None

    def start(self, mode: str = "game", game: str | None = None) -> None:
        if game is not None:
            self.set_game(game)
        self.active = True
        self.mode = mode if mode in ("game", "watch") else "game"
        self.detected = None
        self.game_name = ""
        self.last_spoke = -1e9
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
        self.detected = None
        self.game_name = ""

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
        p = self.profile()
        if p is not None:
            game = p.prompt()
        elif self.profiles:
            game = ("\nIf Tally is playing a game, name it in \"game\" so you can react to it the way "
                    "that game deserves.\n")
        else:
            game = ""
        return SCREEN_TASK.format(recent=recent, game=game)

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
        look.game = clean(look.game, 60)
        look.speak = bool(look.line) and look.line != self.last_line
        if self.mode == "game":
            if look.game:
                self.game_name = look.game
            if self.game == AUTO and self.profiles:
                found = detect(self.profiles, look.game, look.seen)
                if found:
                    self.detected = found
            p = self.profile()
            if look.speak and p is not None and now - self.last_spoke < p.gap_s:
                look.speak = False          # this game wants fewer comments (mid-fight, mid-round)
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
            self.last_spoke = now
        return look
