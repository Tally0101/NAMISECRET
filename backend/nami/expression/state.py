"""Simulated character-state engine.

Values are bounded expression parameters (0..1). They change gradually: each
turn can move a value by at most `max_step`, and values drift back toward a
baseline with a half-life. There are deliberately no mechanics that punish the
user, react to absence, or build dependency: time away only returns Nami to
her baseline mood.
"""

from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass, field
from pathlib import Path

from .events import Emotion, ExpressionEvent

DIMENSIONS = (
    "happiness",
    "energy",
    "curiosity",
    "affection",
    "playfulness",
    "excitement",
    "focus",
    "embarrassment",
    "frustration",
)

# How each perceived emotion nudges state (direction, scaled by intensity).
_NUDGES: dict[Emotion, dict[str, float]] = {
    Emotion.neutral: {},
    Emotion.happy: {"happiness": 0.6, "energy": 0.2, "frustration": -0.3},
    Emotion.laughing: {"happiness": 0.7, "playfulness": 0.6, "energy": 0.3, "frustration": -0.4},
    Emotion.excited: {"excitement": 0.8, "energy": 0.5, "happiness": 0.3},
    Emotion.affectionate: {"affection": 0.6, "happiness": 0.3},
    Emotion.curious: {"curiosity": 0.6, "focus": 0.3},
    Emotion.thinking: {"focus": 0.6, "excitement": -0.2},
    Emotion.confused: {"curiosity": 0.3, "focus": 0.3},
    Emotion.surprised: {"excitement": 0.5, "curiosity": 0.4},
    Emotion.embarrassed: {"embarrassment": 0.7, "playfulness": 0.2},
    Emotion.frustrated: {"frustration": 0.5, "playfulness": -0.2},
    Emotion.sad: {"happiness": -0.4, "energy": -0.2, "affection": 0.3},
}


@dataclass
class StateConfig:
    baseline: dict[str, float]
    caps: dict[str, float] = field(default_factory=dict)
    max_step: float = 0.12
    half_life_minutes: float = 20.0

    @classmethod
    def load(cls, path: Path) -> StateConfig:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
        baseline = {d: float(raw["baseline"].get(d, 0.5)) for d in DIMENSIONS}
        return cls(
            baseline=baseline,
            caps={k: float(v) for k, v in raw.get("caps", {}).items()},
            max_step=float(raw.get("max_step", 0.12)),
            half_life_minutes=float(raw.get("half_life_minutes", 20.0)),
        )


def _clamp(x: float, hi: float = 1.0) -> float:
    return max(0.0, min(hi, x))


class CharacterState:
    def __init__(self, config: StateConfig, values: dict[str, float] | None = None,
                 updated_at: float | None = None):
        self.config = config
        self.values = dict(config.baseline)
        if values:
            for k, v in values.items():
                if k in DIMENSIONS:
                    self.values[k] = _clamp(float(v), config.caps.get(k, 1.0))
        self.updated_at = updated_at if updated_at is not None else time.time()

    # -- dynamics ---------------------------------------------------------
    def decay(self, now: float | None = None) -> None:
        now = time.time() if now is None else now
        dt_min = max(0.0, (now - self.updated_at) / 60.0)
        if dt_min <= 0:
            return
        keep = math.pow(0.5, dt_min / self.config.half_life_minutes)
        for k in DIMENSIONS:
            base = self.config.baseline[k]
            self.values[k] = base + (self.values[k] - base) * keep
        self.updated_at = now

    def apply(self, event: ExpressionEvent, now: float | None = None) -> dict[str, float]:
        """Nudge state toward an observed emotion. Returns the applied deltas."""
        self.decay(now)
        deltas: dict[str, float] = {}
        step = self.config.max_step
        for dim, weight in _NUDGES.get(event.emotion, {}).items():
            delta = max(-step, min(step, weight * event.intensity * step * 1.5))
            cap = self.config.caps.get(dim, 1.0)
            new = _clamp(self.values[dim] + delta, cap)
            deltas[dim] = round(new - self.values[dim], 4)
            self.values[dim] = new
        self.updated_at = time.time() if now is None else now
        return deltas

    def nudge(self, deltas: dict[str, float], now: float | None = None) -> dict[str, float]:
        """Apply a life event (backend/nami/life/mood.py): each value moves at most
        `max_step` and stays inside its cap, then drifts back like any other change."""
        self.decay(now)
        applied: dict[str, float] = {}
        step = self.config.max_step
        for dim, d in deltas.items():
            if dim not in DIMENSIONS:
                continue
            d = max(-step, min(step, float(d)))
            new = _clamp(self.values[dim] + d, self.config.caps.get(dim, 1.0))
            applied[dim] = round(new - self.values[dim], 4)
            self.values[dim] = new
        self.updated_at = time.time() if now is None else now
        return applied

    # -- views ------------------------------------------------------------
    def snapshot(self) -> dict[str, float]:
        return {k: round(v, 3) for k, v in self.values.items()}

    def mood_summary(self) -> str:
        """Short natural-language hint for the prompt."""
        v = self.values
        parts = []
        if v["energy"] > 0.7:
            parts.append("high energy")
        elif v["energy"] < 0.35:
            parts.append("low-key and a bit sleepy")
        if v["playfulness"] > 0.7:
            parts.append("extra playful")
        if v["excitement"] > 0.6:
            parts.append("hyped")
        if v["affection"] > 0.7:
            parts.append("feeling affectionate")
        if v["focus"] > 0.7:
            parts.append("focused")
        if v["embarrassment"] > 0.35:
            parts.append("a little flustered")
        if v["frustration"] > 0.25:
            parts.append("mildly annoyed at the topic (never at the user)")
        if v["happiness"] < 0.4:
            parts.append("a bit subdued")
        return ", ".join(parts) or "relaxed, good mood"

    # -- persistence ------------------------------------------------------
    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"values": self.values, "updated_at": self.updated_at}),
                       encoding="utf-8")
        tmp.replace(path)

    @classmethod
    def load(cls, config: StateConfig, path: Path) -> CharacterState:
        if path.is_file():
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
                return cls(config, raw.get("values"), raw.get("updated_at"))
            except (ValueError, OSError):
                pass  # Corrupt runtime state: start from baseline.
        return cls(config)
