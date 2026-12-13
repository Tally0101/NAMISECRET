"""The game policy: looks at one frame of the game and picks the next buttons.

This is deliberately separate from Nami's chat brain. It gets the game's rules and
controls, a few lines on what it did lately, and the picture; it returns validated
buttons plus an optional short line of commentary that the app speaks in Nami's voice.
"""

from __future__ import annotations

import base64
import io
from dataclasses import dataclass, field

from .profiles import BUTTONS

SCENES = ("battle", "field", "menu", "dialogue", "cutscene", "title", "loading", "other")
MAX_PRESSES = 6

DECISION_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "scene": {"type": "string", "enum": list(SCENES)},
        "thought": {"type": "string", "description": "one short sentence: what you see and plan"},
        "say": {"type": "string",
                "description": "a short spoken comment to Tally in your own voice, or empty"},
        "buttons": {
            "type": "array", "maxItems": MAX_PRESSES,
            "items": {"type": "object", "additionalProperties": False,
                      "properties": {"button": {"type": "string", "enum": list(BUTTONS)},
                                     "hold_ms": {"type": "integer"}},
                      "required": ["button", "hold_ms"]}},
        "wait_ms": {"type": "integer", "description": "how long to wait after pressing"},
    },
    "required": ["scene", "thought", "say", "buttons", "wait_ms"],
}

POLICY_INSTRUCTIONS = """You are Nami, playing a video game in an emulator on Tally's PC while
Tally watches and chats with you. Each turn you get one screenshot of the game and a short log
of your last moves. Pick the next 1-{max} button presses.

How to play well:
- Look carefully at the screenshot first. Work out where the cursor is before moving it.
- Short, careful steps. If the last moves changed nothing, try something different.
- To walk, hold a direction (hold_ms 300-1200). Menu presses use hold_ms 80-120.
- wait_ms is how long to watch after pressing (300-2500); longer for attacks and animations.
- During cutscenes or loading, press nothing and wait.
- Follow Tally's request if there is one, as long as it is safe for the save.

Commentary ("say"): you're a playful gamer friend. About every third move, or when something
big happens (a fight starts, a win, low HP, a funny line), say one short sentence to Tally,
under 15 words. Otherwise leave "say" empty. Never claim something happened that you can't see.

{hints}"""


@dataclass
class Press:
    button: str
    hold_ms: int


@dataclass
class Decision:
    scene: str
    thought: str
    say: str
    presses: list[Press]
    wait_ms: int
    model: str = ""
    input_tokens: int = 0
    cached_input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    problems: list[str] = field(default_factory=list)


class PolicyError(RuntimeError):
    def __init__(self, message: str, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


def validate_decision(raw: dict) -> Decision:
    """Clamp and filter whatever the model returned; nothing unknown gets pressed."""
    problems = []
    scene = raw.get("scene") if raw.get("scene") in SCENES else "other"
    presses = []
    for p in (raw.get("buttons") or [])[:MAX_PRESSES]:
        b = (p or {}).get("button")
        if b not in BUTTONS:
            problems.append(f"dropped unknown button {b!r}")
            continue
        try:
            hold = int(p.get("hold_ms", 100))
        except (TypeError, ValueError):
            hold = 100
        presses.append(Press(b, max(40, min(hold, 1500))))
    try:
        wait = int(raw.get("wait_ms", 800))
    except (TypeError, ValueError):
        wait = 800
    say = " ".join(str(raw.get("say") or "").split())[:160]
    thought = " ".join(str(raw.get("thought") or "").split())[:240]
    return Decision(scene=scene, thought=thought, say=say, presses=presses,
                    wait_ms=max(150, min(wait, 4000)), problems=problems)


def encode_frame(img, max_side: int = 768) -> str:
    """PIL image -> JPEG data URL, scaled down (emulator output is low-res anyway)."""
    img = img.convert("RGB")
    w, h = img.size
    s = min(1.0, max_side / max(w, h))
    if s < 1.0:
        img = img.resize((max(1, int(w * s)), max(1, int(h * s))))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=72)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
