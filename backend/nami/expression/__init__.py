"""Simulated emotional state engine and validated expression events."""

from .events import (
    Emotion,
    ExpressionEvent,
    Gesture,
    classify_text,
    validate_expression,
)
from .state import DIMENSIONS, CharacterState, StateConfig

__all__ = [
    "DIMENSIONS",
    "CharacterState",
    "Emotion",
    "ExpressionEvent",
    "Gesture",
    "StateConfig",
    "classify_text",
    "validate_expression",
]
