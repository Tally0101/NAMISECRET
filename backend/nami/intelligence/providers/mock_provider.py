"""Offline provider: lets the app run (and tests pass) without any API key.

It is intentionally simple and clearly labelled as offline in the UI.
"""

from __future__ import annotations

import random
import re

from ...expression.events import Emotion, ExpressionEvent, Gesture
from ...scene import ActionType, Place, SceneAction
from .base import ChatMessage, ChatResult, Usage

_LINES = [
    ("heyyy, you're back! I'm in offline mode though, so I'm kinda running on vibes. "
     "Add an API key in .env and I'll actually be able to talk.", Emotion.happy, Gesture.wave),
    ("okay offline-me can't really think, but I CAN tell you Fatal Frame II is the best "
     "horror game ever made. that's just a fact.", Emotion.excited, Gesture.nod),
    ("hmm, I'd love to answer that properly. hook me up to a provider in settings?",
     Emotion.thinking, Gesture.head_tilt),
    ("hah, no brain cells loaded yet. still cute though, right?", Emotion.laughing, Gesture.laugh),
]


class MockProvider:
    name = "mock"
    model = "offline"

    def __init__(self, seed: int | None = None):
        self._rng = random.Random(seed)

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult:
        last = messages[-1].content if messages else ""
        m = re.search(r"The app just set (.+?) \(it's saved", instructions)
        if m:  # a reminder was set from Tally's words: confirm it even offline
            return ChatResult(text=f"got it! I set {m.group(1)}. I'll come get you.",
                              expression=ExpressionEvent(emotion=Emotion.happy, gesture=Gesture.nod,
                                                         intensity=0.6, source="model"),
                              provider=self.name, model=self.model, usage=Usage(), latency_ms=5.0)
        action = _offline_action(last)
        if action is not None:
            text = (f"ahh yes, sitting down on the {action.target}" if action.type is ActionType.sit
                    else "ok, getting up" if action.type is ActionType.stand
                    else "gimme the controller, let's see what we've got" if action.target == "console"
                    else "MINECRAFT! okay, let me into your world" if action.target == "minecraft"
                    else "ooh yes, Neon Rally, you're going DOWN" if action.type is ActionType.play
                    else "ok ok, come on, I'll show you around!" if action.type is ActionType.tour
                    else f"brb, heading to the {action.target}" if action.type is ActionType.walk_to
                    else "one sec, moving the webcam")
            return ChatResult(text=text, expression=ExpressionEvent(emotion=Emotion.excited, gesture=Gesture.none,
                              intensity=0.6, source="model"), provider=self.name, model=self.model,
                              usage=Usage(), latency_ms=5.0, action=action)
        if re.search(r"\b(hi|hey+|hello|yo)\b", last, re.IGNORECASE) and len(messages) <= 1:
            text, emo, ges = _LINES[0]
        else:
            text, emo, ges = self._rng.choice(_LINES[1:])
        return ChatResult(
            text=text,
            expression=ExpressionEvent(emotion=emo, gesture=ges, intensity=0.6, source="model"),
            provider=self.name,
            model=self.model,
            usage=Usage(),
            latency_ms=5.0,
        )


def _offline_action(text: str) -> SceneAction | None:
    """Offline mode can't think, but it can still show the room when asked."""
    t = text.lower()
    if re.search(r"\b(minecraft|mc|mineflayer)\b", t):
        return SceneAction(type=ActionType.play, target="minecraft")
    if re.search(r"\b(ff7|ffvii|final fantasy|emulator|epsxe|duckstation|pcsx2|ps1|ps2|psx)\b", t):
        return SceneAction(type=ActionType.play, target="console")
    if re.search(r"\b(play|game|rally|pong|1v1)\b", t) and not re.search(r"\b(show|walk|go to)\b", t):
        return SceneAction(type=ActionType.play, target="rally")
    if re.search(r"\b(show me|tour|look around|show (me )?(your|the) room)\b", t):
        return SceneAction(type=ActionType.tour)
    m = re.search(r"\b(sit|seat|chill)\b.*\b(bed|chair|couch|sofa|desk)\b", t)
    if m:
        seat = {"sofa": "couch", "desk": "chair"}.get(m.group(2), m.group(2))
        return SceneAction(type=ActionType.sit, target=seat)
    if re.search(r"\b(stand up|get up)\b", t):
        return SceneAction(type=ActionType.stand)
    m = re.search(r"\b(go|walk|move)\b.*\b(" + "|".join(p.value for p in Place) + r")\b", t)
    if m:
        return SceneAction(type=ActionType.walk_to, target=m.group(2))
    return None
