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
    # v2.0 master prompt states
    playful = "playful"
    amused = "amused"
    sleepy = "sleepy"
    focused = "focused"
    annoyed = "annoyed"
    concerned = "concerned"
    smug = "smug"


class Gesture(str, Enum):
    none = "none"
    nod = "nod"
    head_tilt = "head_tilt"
    head_shake = "head_shake"
    laugh = "laugh"
    lean_in = "lean_in"
    shrug = "shrug"
    wave = "wave"
    # v3 body-language gestures (frontend/src/avatar/body.ts)
    facepalm = "facepalm"
    eye_roll = "eye_roll"
    smirk = "smirk"
    explain = "explain"
    sheepish = "sheepish"
    think = "think"
    cheer = "cheer"
    recoil = "recoil"
    # full-body moves (frontend/src/avatar/moves.ts; a .vrma file of the same name replaces one)
    dance = "dance"
    victory = "victory"
    sulk = "sulk"
    spin = "spin"
    bow = "bow"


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
     re.compile(r"\b(ha(ha)+|hah|lmao+|lol|lmfao|hehe+|pff+t?)\b|😂|🤣", re.IGNORECASE)),
    (Emotion.annoyed, Gesture.facepalm, 0.55,
     re.compile(r"\b(bruh|oh my god,? no|why would you|you did not|are you serious)\b|🤦", re.IGNORECASE)),
    (Emotion.smug, Gesture.smirk, 0.5,
     re.compile(r"\b(told you|called it|obviously|as expected|skill issue)\b|😏", re.IGNORECASE)),
    (Emotion.embarrassed, Gesture.sheepish, 0.6,
     re.compile(r"\b(oh no|stop it|you're making me blush|embarrass\w*|shut up|oops|my bad|whoops)\b|😳", re.IGNORECASE)),
    (Emotion.affectionate, Gesture.lean_in, 0.6,
     re.compile(r"\b(love you|miss(ed)? you|proud of you|cute|babe|sweet(ie)?|aww+)\b|❤|♡|💕|🥺", re.IGNORECASE)),
    (Emotion.excited, Gesture.cheer, 0.75,
     re.compile(r"\b(let'?s go+|gg|we won|clutch|clean|hype|w+o+o+)\b", re.IGNORECASE)),
    (Emotion.excited, Gesture.nod, 0.75,
     re.compile(r"\b(oh my god|omg|no way|amazing|so good|incredible|yes+!)|!{2,}", re.IGNORECASE)),
    (Emotion.surprised, Gesture.recoil, 0.6,
     re.compile(r"\b(wait,? what|whoa+|woah+|seriously\?|really\?|jump ?scare)\b|😮|😱", re.IGNORECASE)),
    (Emotion.annoyed, Gesture.eye_roll, 0.45,
     re.compile(r"\b(sure,? (babe|buddy|jan)|of course you did|whatever|ugh,? fine)\b|🙄", re.IGNORECASE)),
    (Emotion.frustrated, Gesture.head_shake, 0.45,
     re.compile(r"\b(ugh+|annoying|hate (it|that)|so mad|frustrat\w*)\b", re.IGNORECASE)),
    (Emotion.concerned, Gesture.lean_in, 0.45,
     re.compile(r"\b(are you ok(ay)?|you good\?|take care|get some rest|that sounds hard)\b", re.IGNORECASE)),
    (Emotion.sad, Gesture.none, 0.45,
     re.compile(r"\b(i'?m sorry|that sucks|that's rough|sad)\b|😢", re.IGNORECASE)),
    (Emotion.sleepy, Gesture.none, 0.5,
     re.compile(r"\b(so tired|sleepy|yawn\w*|gonna sleep|good ?night)\b|🥱|😴", re.IGNORECASE)),
    (Emotion.confused, Gesture.head_tilt, 0.55,
     re.compile(r"\b(huh\??|what do you mean|confus\w*|i don'?t get)\b", re.IGNORECASE)),
    (Emotion.thinking, Gesture.think, 0.45,
     re.compile(r"\b(hmm+|let me think|thinking|i wonder|good question)\b", re.IGNORECASE)),
    (Emotion.playful, Gesture.smirk, 0.5,
     re.compile(r"\b(nerd|dork|loser|nice try|rematch)\b", re.IGNORECASE)),
    (Emotion.curious, Gesture.head_tilt, 0.5, re.compile(r"\?\s*$")),
    (Emotion.happy, Gesture.nod, 0.55,
     re.compile(r"\b(nice|cool|awesome|yay|glad|great|fun|sick)\b|😄|😊", re.IGNORECASE)),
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
