"""Validated structured events passed from conversation to the avatar.

The language model never sends code or arbitrary animation commands. Whatever
it produces is reduced to an `ExpressionEvent` whose fields are closed enums
and bounded numbers; anything else is rejected or coerced to neutral.
"""

from __future__ import annotations

import re
from enum import Enum

from pydantic import BaseModel, Field, ValidationError


class Emotion(str, Enum):
    neutral = "neutral"
    happy = "happy"
    laughing = "laughing"
    excited = "excited"
    affectionate = "affectionate"
    curious = "curious"
    thinking = "thinking"
    confused = "confused"
    surprised = "surprised"
    embarrassed = "embarrassed"
    frustrated = "frustrated"
    sad = "sad"


class Gesture(str, Enum):
    none = "none"
    nod = "nod"
    head_tilt = "head_tilt"
    head_shake = "head_shake"
    laugh = "laugh"
    lean_in = "lean_in"
    shrug = "shrug"
    wave = "wave"


class ExpressionEvent(BaseModel):
    emotion: Emotion = Emotion.neutral
    intensity: float = Field(default=0.5, ge=0.0, le=1.0)
    gesture: Gesture = Gesture.none
    source: str = Field(default="heuristic", pattern=r"^(model|heuristic|user)$")


NEUTRAL = ExpressionEvent()


def validate_expression(raw: object, source: str = "model") -> ExpressionEvent:
    """Coerce untrusted model output into a safe ExpressionEvent."""
    if isinstance(raw, ExpressionEvent):
        return raw
    if not isinstance(raw, dict):
        return NEUTRAL.model_copy(update={"source": source})
    data = {k: raw[k] for k in ("emotion", "intensity", "gesture") if k in raw}
    if isinstance(data.get("intensity"), (int, float)):
        data["intensity"] = max(0.0, min(1.0, float(data["intensity"])))
    try:
        return ExpressionEvent(**data, source=source)
    except ValidationError:
        # Keep whatever fields are individually valid.
        out = NEUTRAL.model_copy(update={"source": source})
        try:
            out.emotion = Emotion(data.get("emotion", "neutral"))
        except ValueError:
            pass
        try:
            out.gesture = Gesture(data.get("gesture", "none"))
        except ValueError:
            pass
        return out


# --- Heuristic classifier -------------------------------------------------
# Used for the realtime speech-to-speech path, where the model streams audio
# and we only get a transcript. Cheap, local, deterministic. Sprint 4 can
# replace it with model-emitted events.

_RULES: list[tuple[Emotion, Gesture, float, re.Pattern[str]]] = [
    (Emotion.laughing, Gesture.laugh, 0.8,
     re.compile(r"\b(ha(ha)+|hah|lmao|lol|lmfao|hehe+|pff+t?)\b|😂|🤣", re.I)),
    (Emotion.embarrassed, Gesture.none, 0.6,
     re.compile(r"\b(oh no|stop it|you're making me blush|embarrass\w*|shut up)\b|😳", re.I)),
    (Emotion.affectionate, Gesture.lean_in, 0.6,
     re.compile(r"\b(love you|miss(ed)? you|proud of you|cute|babe|sweet(ie)?|aww+)\b|❤|💕|🥺", re.I)),
    (Emotion.excited, Gesture.nod, 0.75,
     re.compile(r"\b(oh my god|omg|no way|let'?s go+|hype|amazing|so good|incredible|yes+!)|!{2,}", re.I)),
    (Emotion.surprised, Gesture.none, 0.6,
     re.compile(r"\b(wait,? what|whoa+|woah+|seriously\?|really\?)\b|😮", re.I)),
    (Emotion.frustrated, Gesture.head_shake, 0.45,
     re.compile(r"\b(ugh+|annoying|hate (it|that)|so mad|frustrat\w*)\b", re.I)),
    (Emotion.sad, Gesture.none, 0.45,
     re.compile(r"\b(i'?m sorry|that sucks|that's rough|oh no+|sad)\b|😢", re.I)),
    (Emotion.confused, Gesture.head_tilt, 0.55,
     re.compile(r"\b(huh\??|what do you mean|confus\w*|i don'?t get)\b", re.I)),
    (Emotion.thinking, Gesture.none, 0.45,
     re.compile(r"\b(hmm+|let me think|thinking|i wonder)\b", re.I)),
    (Emotion.curious, Gesture.head_tilt, 0.5, re.compile(r"\?\s*$")),
    (Emotion.happy, Gesture.nod, 0.55,
     re.compile(r"\b(nice|cool|awesome|yay|glad|great|fun|sick)\b|😄|😊", re.I)),
]


def classify_text(text: str) -> ExpressionEvent:
    t = (text or "").strip()
    if not t:
        return NEUTRAL
    for emotion, gesture, intensity, pattern in _RULES:
        if pattern.search(t):
            return ExpressionEvent(
                emotion=emotion, gesture=gesture, intensity=intensity, source="heuristic"
            )
    return ExpressionEvent(emotion=Emotion.neutral, intensity=0.3, source="heuristic")
