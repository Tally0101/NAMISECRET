"""Post-game coach (idea 8): a friendly recap after a game session, hint-first help, no spoilers.

- Recap: while Tally shares their screen in game mode, the one-line "seen" notes from screen
  watching (screen.py) are collected here, in RAM only. When sharing stops, the app asks for a
  recap: two things Tally did well and one gentle tip, in Nami's voice. The notes are dropped
  as soon as the recap is made, dismissed, or 15 minutes pass. Nothing goes to disk or memory.
- Hint first: when Tally asks how to beat or solve something ("how do I beat this boss?"), she
  gives one small hint first; the full answer only when Tally asks again or says "just tell me".
- No spoilers: a switch that keeps story, endings, twists and secrets out of her lines.

Only the two switches are saved (data/coach.json). Tips are always kind: no grades, scores,
"you're bad at this", guilt or pressure (CLAUDE.md emotional rules).
"""

from __future__ import annotations

import json
import re
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

MAX_NOTES = 60
MIN_NOTES = 3                 # fewer notes than this: too little seen for an honest recap
MIN_SESSION_S = 90.0          # sessions shorter than this get no recap
KEEP_AFTER_STOP_S = 15 * 60   # notes left over after sharing stops are dropped after this
HINT_WINDOW_S = 10 * 60       # a second ask within this time gets the full answer

# -- asking for help ----------------------------------------------------------------------

_HELP = re.compile(
    r"\b(how (do|can|should|would) (i|we|you)\b.*\b(beat|kill|defeat|solve|pass|clear|get past|get through|"
    r"find|unlock|open|reach|get to|survive|win|do)\b"
    r"|how to (beat|kill|defeat|solve|pass|clear|get past|find|unlock|win)\b"
    r"|\b(i'?m|i am|we'?re) (so )?stuck\b|\bstuck (on|at|in)\b"
    r"|\b(give me|any|need) (a )?(hint|tip|clue)s?\b|\bwhat do i do (now|here|next)\b"
    r"|\bwhere (do|can) i find\b|\bwhat'?s the (trick|solution|answer) (to|for)\b"
    r"|\bhelp me (beat|with this|get past|solve)\b)",
    re.I)
_FULL = re.compile(
    r"\b(just tell me|tell me (the answer|how|everything)|full (answer|solution|walkthrough)|"
    r"spell it out|give me the (answer|solution)|i give up|still stuck|another hint|more help|"
    r"what'?s the answer|explain (it )?(fully|step by step)|step by step|spoil it)\b", re.I)

HINT_RULE = ("[coach] Tally is asking for help with a game. Give ONE small hint only: a nudge in the right "
             "direction (what to look at, try or think about), not the full solution. End by offering more "
             "if they want it. Keep it warm and short.")
FULL_RULE = ("[coach] Tally asked again or asked for the full answer: now explain the solution clearly in "
             "a few short steps, kindly.")
SPOILER_RULE = ("No-spoilers is ON: never reveal story events, twists, endings, character deaths, secret "
                "bosses or areas Tally hasn't reached yet. If an answer would need a spoiler, say so and "
                "give a spoiler-free hint instead.")
STANDING_RULE = ("Game help: when Tally asks how to beat or solve something in a game, give one small hint "
                 "first; give the full answer only if they ask again or say \"just tell me\".")


def is_help_ask(text: str) -> bool:
    return bool(_HELP.search(text or "")) or bool(_FULL.search(text or ""))


@dataclass
class HintLadder:
    """Per-conversation 'hint first, full answer second' state. Pure and clock-driven for tests."""

    clock: Callable[[], float] = lambda: time.monotonic()
    last_ask: dict[str, float] = field(default_factory=dict)

    def step(self, session_id: str, text: str) -> str | None:
        """'hint', 'full' or None (not a help question)."""
        now = self.clock()
        t = text or ""
        asks = bool(_HELP.search(t))
        wants_full = bool(_FULL.search(t))
        recent = now - self.last_ask.get(session_id, -1e9) < HINT_WINDOW_S
        if wants_full and (recent or asks):
            self.last_ask.pop(session_id, None)
            return "full"
        if not asks:
            return None
        if recent:                      # asked about it again: the hint wasn't enough
            self.last_ask.pop(session_id, None)
            return "full"
        self.last_ask[session_id] = now
        return "hint"


# -- the recap -------------------------------------------------------------------------------

RECAP_TASK = """[app: post-game recap, Tally didn't type this] Tally just finished a game session{game}
while sharing their screen with you. These are your own notes of what you saw, oldest first:
{notes}

Give Tally a short, friendly recap, like a supportive friend on the couch, never a harsh coach:
- two specific things Tally did well (from the notes, don't invent things you didn't see)
- one gentle, practical tip for next time, phrased as a suggestion ("next time, try...")
- no grades, scores, ranks, "bad", "terrible" or comparisons with other players
{spoilers}
Reply with ONLY these four lines:
WIN: <first thing they did well, max 20 words>
WIN: <second thing they did well, max 20 words>
TIP: <one tip, max 25 words>
SAY: <one short spoken line to Tally that wraps it up, max 30 words>"""

HARSH = re.compile(r"\b(terrible|awful|horrible|pathetic|trash|garbage|useless|stupid|dumb|sucks?|"
                   r"bad at|worst|noob|failure|disappointing|you failed|grade|score of|out of 10|/10)\b", re.I)


@dataclass
class Recap:
    wins: list[str]
    tip: str
    line: str
    game: str = ""
    source: str = "model"          # model | template

    def view(self) -> dict:
        return {"wins": self.wins, "tip": self.tip, "line": self.line, "game": self.game, "source": self.source}


def _clean(s: str, n: int) -> str:
    return " ".join(str(s or "").split())[:n]


def parse_recap(text: str) -> tuple[list[str], str, str] | None:
    wins, tip, say = [], "", ""
    for raw in (text or "").splitlines():
        m = re.match(r"^\s*[-*]?\s*(WIN|TIP|SAY)\s*:\s*(.+)$", raw, re.I)
        if not m:
            continue
        key, val = m.group(1).upper(), _clean(m.group(2), 200)
        if key == "WIN" and val and len(wins) < 2:
            wins.append(val)
        elif key == "TIP" and val and not tip:
            tip = val
        elif key == "SAY" and val and not say:
            say = val
    if len(wins) < 2 or not tip:
        return None
    if any(HARSH.search(x) for x in (*wins, tip, say)):
        return None                       # not in her friendly style: use the kind template instead
    return wins, tip, say or f"{wins[0]} Next time: {tip}"


def template_recap(game: str) -> Recap:
    """Used offline (mock provider), when the model's answer is unusable, or harsh."""
    where = f" in {game}" if game else ""
    return Recap(
        wins=[f"You kept going{where} even when it got tricky.", "You tried different things instead of repeating one plan."],
        tip="Next time, take a breather after a tough bit; fresh eyes spot the trick faster.",
        line=f"That was fun to watch{where}! Want to go again later?", game=game, source="template")


@dataclass
class CoachSettings:
    recap: bool = True
    no_spoilers: bool = False


class Coach:
    """RAM-only session notes + the two saved switches."""

    def __init__(self, path: Path, clock: Callable[[], float] | None = None):
        self.path = path
        self.clock = clock or (lambda: time.monotonic())
        self.ladder = HintLadder(clock=self.clock)
        self._lock = threading.Lock()
        self.notes: deque[str] = deque(maxlen=MAX_NOTES)
        self.game = ""
        self.started: float | None = None
        self.stopped: float | None = None
        self.settings = self._load()

    # switches
    def _load(self) -> CoachSettings:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            return CoachSettings(recap=bool(raw.get("recap", True)), no_spoilers=bool(raw.get("no_spoilers", False)))
        except (OSError, ValueError, AttributeError):
            return CoachSettings()

    def set(self, recap: bool | None = None, no_spoilers: bool | None = None) -> CoachSettings:
        with self._lock:
            if recap is not None:
                self.settings.recap = recap
            if no_spoilers is not None:
                self.settings.no_spoilers = no_spoilers
            if not self.settings.recap:
                self._drop()
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"recap": self.settings.recap, "no_spoilers": self.settings.no_spoilers}),
                           encoding="utf-8")
            tmp.replace(self.path)
            return self.settings

    # session notes (RAM only)
    def begin(self) -> None:
        with self._lock:
            self._drop()
            self.started = self.clock()

    def note(self, seen: str, game: str | None) -> None:
        if self.started is None or self.stopped is not None or not self.settings.recap:
            return
        s = _clean(seen, 240)
        if s and s != "private stuff on screen" and (not self.notes or self.notes[-1] != s):
            self.notes.append(s)
        if game:
            self.game = _clean(game, 60)

    def end(self) -> None:
        if self.started is not None and self.stopped is None:
            self.stopped = self.clock()

    def _drop(self) -> None:
        self.notes.clear()
        self.game = ""
        self.started = self.stopped = None

    def forget(self) -> None:
        with self._lock:
            self._drop()

    def expire(self) -> None:
        if self.stopped is not None and self.clock() - self.stopped > KEEP_AFTER_STOP_S:
            self.forget()

    def ready(self) -> str | None:
        """None when a recap can be made, else the reason why not."""
        self.expire()
        if not self.settings.recap:
            return "off"
        if self.started is None:
            return "no session"
        if self.stopped is None:
            return "still watching"
        if self.stopped - self.started < MIN_SESSION_S or len(self.notes) < MIN_NOTES:
            return "too short"
        return None

    def recap_prompt(self) -> str:
        return RECAP_TASK.format(
            game=f" of {self.game}" if self.game else "",
            notes="\n".join(f"- {n}" for n in self.notes),
            spoilers=f"- {SPOILER_RULE}" if self.settings.no_spoilers else "")

    def build(self, model_text: str | None) -> Recap:
        """Turn the model's answer into a recap (template if unusable); the notes are dropped either way."""
        parsed = parse_recap(model_text) if model_text else None
        game = self.game
        self.forget()
        if parsed is None:
            return template_recap(game)
        wins, tip, line = parsed
        return Recap(wins=wins, tip=tip, line=line, game=game)

    # prompt lines
    def standing_rules(self) -> str:
        """Always-on line for the 'right now' situation (text chat and voice calls)."""
        return STANDING_RULE + (" " + SPOILER_RULE if self.settings.no_spoilers else "")

    def chat_rule(self, session_id: str, text: str) -> str | None:
        step = self.ladder.step(session_id, text)
        if step is None:
            return None
        rule = HINT_RULE if step == "hint" else FULL_RULE
        return rule + (" " + SPOILER_RULE if self.settings.no_spoilers else "")

    def view(self) -> dict:
        return {"recap_on": self.settings.recap, "no_spoilers": self.settings.no_spoilers,
                "collecting": self.started is not None and self.stopped is None, "notes": len(self.notes)}
