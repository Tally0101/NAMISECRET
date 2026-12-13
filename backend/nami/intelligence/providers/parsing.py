"""Turn untrusted model JSON into (reply text, validated expression)."""

from __future__ import annotations

import json

from ...expression.events import ExpressionEvent, classify_text, validate_expression
from ...scene import SceneAction, validate_action


def parse_action(raw_text: str) -> SceneAction | None:
    """The reply's optional room/webcam action, validated (None if absent or invalid)."""
    try:
        data = json.loads((raw_text or "").strip())
    except (ValueError, TypeError):
        return None
    return validate_action(data.get("action")) if isinstance(data, dict) else None


def parse_structured_reply(raw_text: str) -> tuple[str, ExpressionEvent]:
    """Parse a structured reply. Falls back to plain text + heuristic expression."""
    text = (raw_text or "").strip()
    try:
        data = json.loads(text)
    except (ValueError, TypeError):
        return text, classify_text(text)
    if not isinstance(data, dict) or not isinstance(data.get("reply"), str):
        return text, classify_text(text)
    reply = data["reply"].strip()
    return reply, validate_expression(data, source="model")
