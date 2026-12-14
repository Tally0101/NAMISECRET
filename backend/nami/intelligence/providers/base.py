"""Provider adapter interface for text conversation.

Every provider takes the same inputs (instructions + message history) and
returns the same `ChatResult`, so the rest of the app never imports a vendor
SDK directly.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal, Protocol

from ...expression.events import Emotion, ExpressionEvent, Gesture
from ...scene import ACTION_SCHEMA, SceneAction

Role = Literal["user", "assistant"]


@dataclass
class ChatMessage:
    role: Role
    content: str


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cached_input_tokens: int = 0


@dataclass
class ChatResult:
    text: str
    expression: ExpressionEvent
    provider: str
    model: str
    usage: Usage = field(default_factory=Usage)
    latency_ms: float = 0.0
    action: SceneAction | None = None
    fallback_from: str | None = None   # set when another brain answered because this one failed


class ProviderError(RuntimeError):
    """A provider failed in a way the user should hear about (key, quota, network)."""

    def __init__(self, provider: str, message: str, *, retryable: bool = False):
        super().__init__(f"{provider}: {message}")
        self.provider = provider
        self.retryable = retryable


class ChatProvider(Protocol):
    name: str
    model: str

    async def respond(self, instructions: str, messages: list[ChatMessage]) -> ChatResult: ...


# JSON schema shared by providers that support structured output.
# Derived from the enums so the schema can't drift from what the app accepts.
REPLY_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "reply": {"type": "string"},
        "emotion": {"type": "string", "enum": [e.value for e in Emotion]},
        "intensity": {"type": "number"},
        "gesture": {"type": "string", "enum": [g.value for g in Gesture]},
        "action": ACTION_SCHEMA,
    },
    "required": ["reply", "emotion", "intensity", "gesture", "action"],
    "additionalProperties": False,
}
