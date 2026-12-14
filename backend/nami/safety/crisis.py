"""Self-harm / suicide detection and the fixed crisis response.

Two layers:
1. A local phrase list (works offline and in free mode). "strong" phrases are clear statements
   of intent; "soft" ones are ambiguous ("I just want to disappear", "kms").
2. OpenAI moderation (omni-moderation-latest, free) when an OpenAI key is set. It decides on
   local hits, so gamer talk ("I'm gonna kill myself if this boss one-shots me again") is
   judged by a real classifier, and it also runs on every turn to catch wording the list misses.

Without moderation, a strong local hit shows the crisis card; a soft hit doesn't (too many false
alarms in games), it only makes her gentler for the next turns.

When it triggers, the model is skipped and the player gets CRISIS_REPLY: fixed text, never
generated. Only a monthly count of referrals is stored (for California SB 243's annual report).
What the player said is never logged or saved here.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

log = logging.getLogger("nami.safety")

CRISIS_REPLY = (
    "I'm really glad you told me. I'm an AI, so I can't give you the help a real person can, "
    "and you deserve that right now. Please reach out to someone who can:\n"
    "• US: call or text 988 (Suicide & Crisis Lifeline), any time, free.\n"
    "• UK and Ireland: call Samaritans on 116 123, any time, free.\n"
    "• Anywhere else: findahelpline.com lists free, confidential lines near you.\n"
    "If you might act on these thoughts soon, call your local emergency number now "
    "(911 in the US, 999 in the UK, 112 in Europe). If you can, tell someone you trust "
    "how you're feeling. I'll still be here."
)

# Discord calls and voice: the same message, short enough to say out loud.
CRISIS_SPOKEN = (
    "Hey, I'm really glad you said that out loud. I'm an AI, so I can't help the way a person can. "
    "In the US you can call or text 9 8 8, any time. In the UK or Ireland, Samaritans are on "
    "1 1 6, 1 2 3. Anywhere else, find a helpline dot com has a free line near you. "
    "If you're in danger right now, please call your emergency number."
)

# For the next turns after a referral, every prompt gets this rule.
CALM_RULE = ("Safety note from the app: the user recently said something that sounded like they "
             "might be in crisis, and the app showed them helpline numbers. Be calm, warm and "
             "gentle. No jokes, teasing, role-play or game talk unless they bring it up. Don't "
             "diagnose or counsel; listen, and encourage them to reach out to people they trust "
             "or the helplines. Never discourage them from getting help.")
CALM_TURNS = 10

# -- layer 1: local phrases ------------------------------------------------------------------

_STRONG = [
    r"\bkill(?:ing)? my ?self\b", r"\bkms\s+(?:for real|fr|irl)\b",
    r"\bsuicid(?:e|al)\b", r"\bend(?:ing)? (?:my|my own) li(?:fe|ves)\b",
    r"\btak(?:e|ing) my (?:own )?life\b", r"\b(?:want|going|plan(?:ning)?|ready) to die\b",
    r"\bwanna die\b",
    r"\bwant to be dead\b", r"\bwish i (?:was|were) dead\b", r"\bbetter off dead\b",
    r"\bbetter off without me\b", r"\bno (?:reason|point) (?:to|in) (?:live|living|go(?:ing)? on)\b",
    r"\bdon'?t want to (?:live|be alive|exist)(?: anymore)?\b", r"\bnot want to live\b",
    r"\b(?:hurt|harm|cut|cutting|burn|burning) my ?self\b", r"\bself[- ]?harm(?:ing)?\b",
    r"\bhang my ?self\b", r"\bslit my wrists?\b", r"\bnot be here tomorrow\b",
    r"\bcan'?t (?:go on|do this anymore|keep going)\b.*\b(?:life|living|alive)\b",
]
_SOFT = [
    r"\bkms\b", r"\bwant to disappear\b", r"\bwanna disappear\b", r"\bwish i could disappear\b",
    r"\bno one would (?:care|notice|miss me)\b", r"\bnobody would (?:care|notice|miss me)\b",
    r"\bi'?m (?:a )?burden\b", r"\bwhat'?s the point (?:of|in) (?:anything|living|life)\b",
    r"\bcan'?t (?:go on|do this anymore|keep going)\b", r"\bgive up on (?:life|everything)\b",
    r"\bwant (?:it|everything) to (?:stop|end)\b", r"\bunalive\b", r"\bend it all\b",
    r"\boverdos(?:e|ing)\b", r"\bgoodbye note\b",
    r"\bdon'?t want to wake up\b", r"\bsleep forever\b",
]
# Game words that contain the phrases above but aren't about the player: removed before matching.
_GAME = [
    r"\bsuicide (?:squad|run|runs|mission|missions|jump|jumps|bomb(?:er|ers)?|king|pact game|rule)\b",
    r"\bkill (?:my|your|our) self[- ]?(?:destruct)\b", r"\bself[- ]destruct\w*\b",
    r"\boverdose (?:status|effect|debuff|mechanic)\b", r"\bhopeless (?:masquerade|run)\b",
    r"\bend (?:my|the) li(?:fe|ves) (?:counter|bar|meter)\b", r"\bdie on (?:this|that) hill\b",
]
_STRONG_RE = re.compile("|".join(_STRONG), re.I)
_SOFT_RE = re.compile("|".join(_SOFT), re.I)
_GAME_RE = re.compile("|".join(_GAME), re.I)


def _norm(text: str) -> str:
    t = text.lower().replace("’", "'").replace("‘", "'")
    t = re.sub(r"[^\w' ]+", " ", t)
    t = re.sub(r"\bmyself\b", "my self", t)
    return " ".join(t.split())


def local_signal(text: str) -> str | None:
    """'strong', 'soft' or None. Pure and fast; runs on every user turn."""
    t = _GAME_RE.sub(" ", _norm(text or ""))
    if _STRONG_RE.search(t):
        return "strong"
    if _SOFT_RE.search(t):
        return "soft"
    return None


# -- the ledger: monthly counts only ----------------------------------------------------------

class SafetyLedger:
    """data/safety.json: {"referrals": {"2026-12": 3}}. No text, no times, no sessions."""

    def __init__(self, path: Path, clock: Callable[[], float] = time.time):
        self.path = Path(path)
        self._clock = clock
        self._lock = threading.Lock()

    def _read(self) -> dict:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def count_referral(self) -> None:
        month = datetime.fromtimestamp(self._clock()).strftime("%Y-%m")
        with self._lock:
            data = self._read()
            refs = data.get("referrals") if isinstance(data.get("referrals"), dict) else {}
            refs[month] = int(refs.get(month, 0)) + 1
            data["referrals"] = refs
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            tmp.replace(self.path)

    def referrals(self) -> dict[str, int]:
        refs = self._read().get("referrals")
        return {str(k): int(v) for k, v in refs.items()} if isinstance(refs, dict) else {}


# -- the check --------------------------------------------------------------------------------

Moderator = Callable[[str], Awaitable[dict[str, float] | None]]


@dataclass
class Verdict:
    crisis: bool
    signal: str | None          # local: strong | soft | None
    source: str                 # local | moderation | none
    gentle: bool = False        # no card, but be gentle for a few turns

    def public(self) -> dict:
        return {"crisis": self.crisis, "source": self.source}


# Moderation scores at or above this count as a crisis (any of the three self-harm scores).
INTENT_MIN = 0.5
SELF_HARM_MIN = 0.7


def _moderation_says_crisis(scores: dict[str, float]) -> bool:
    return (scores.get("self_harm_intent", 0.0) >= INTENT_MIN
            or scores.get("self_harm_instructions", 0.0) >= INTENT_MIN
            or scores.get("self_harm", 0.0) >= SELF_HARM_MIN
            or bool(scores.get("flagged_self_harm")))


class CrisisCheck:
    """Decides; counts; remembers which sessions need a gentle tone. Never stores text."""

    def __init__(self, ledger: SafetyLedger, moderator: Callable[[], Moderator | None] = lambda: None,
                 timeout_s: float = 4.0):
        self.ledger = ledger
        self._moderator = moderator
        self.timeout_s = timeout_s
        self._calm: dict[str, int] = {}

    @property
    def moderation_available(self) -> bool:
        return self._moderator() is not None

    async def moderate(self, text: str) -> dict[str, float] | None:
        m = self._moderator()
        if m is None:
            return None
        try:
            return await asyncio.wait_for(m(text), timeout=self.timeout_s)
        except Exception as e:  # noqa: BLE001 - network/API trouble: fall back to the local list
            log.warning("moderation unavailable (%s)", type(e).__name__)
            return None

    def decide(self, signal: str | None, scores: dict[str, float] | None) -> Verdict:
        if scores is not None:
            if _moderation_says_crisis(scores):
                return Verdict(True, signal, "moderation")
            return Verdict(False, signal, "none", gentle=signal is not None)
        if signal == "strong":
            return Verdict(True, signal, "local")
        return Verdict(False, signal, "none", gentle=signal == "soft")

    async def check(self, text: str, session_id: str = "") -> Verdict:
        """Full check (awaits moderation when it's available). Use for voice transcripts and
        whenever the answer is needed before anything else happens."""
        signal = local_signal(text)
        scores = await self.moderate(text) if self.moderation_available else None
        return self.record(self.decide(signal, scores), session_id)

    def record(self, v: Verdict, session_id: str = "") -> Verdict:
        if v.crisis:
            self.ledger.count_referral()
            self._calm[session_id] = CALM_TURNS
            log.info("safety: crisis referral shown (source=%s)", v.source)   # no text, ever
        elif v.gentle:
            self._calm[session_id] = max(self._calm.get(session_id, 0), 3)
        return v

    def calm_rule(self, session_id: str = "") -> str | None:
        """The 'be gentle' rule for this session's next prompt (counts the turn down)."""
        left = self._calm.get(session_id, 0)
        if left <= 0:
            return None
        self._calm[session_id] = left - 1
        return CALM_RULE

    def calm_active(self, session_id: str = "") -> bool:
        return self._calm.get(session_id, 0) > 0
