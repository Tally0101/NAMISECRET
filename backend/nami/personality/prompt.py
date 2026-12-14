"""Compose model instructions from personality + state + memory.

The same composition is used for every provider so that swapping models does
not change who Nami is. Only the small `mode` block differs between voice and
text output.
"""

from __future__ import annotations

from collections.abc import Sequence

from .loader import Personality

_VOICE_MODE = """\
## Output mode: live voice call
You are speaking out loud on a video call. Keep replies short and natural for
speech: no lists, no markdown, no emoji, no stage directions. It's fine to
trail off, laugh, or react with a quick "wait—". If the user interrupts you,
drop what you were saying and respond to them. Speak English unless the user
switches language."""

_TEXT_MODE = """\
## Output mode: text chat
You are replying in the call's text chat. Keep it casual and short, like
Discord messages. Return JSON matching the provided schema: `reply` is what you
say; `emotion`, `intensity` (0-1) and `gesture` describe how your avatar should
react while saying it. Pick the emotion that matches your reply. `action` moves
your body or webcam (see "Your body and your webcam"); use type "none" when
you're just talking."""


def build_instructions(
    personality: Personality,
    *,
    mode: str = "voice",
    mood: str | None = None,
    memories: Sequence[str] = (),
    situation: str | None = None,
) -> str:
    # Fixed text first, changing text last: providers discount a repeated prompt start (prompt
    # caching), so the persona and the mode rules must come before mood, memories and the room.
    parts = [personality.body, _VOICE_MODE if mode == "voice" else _TEXT_MODE]
    if mood:
        parts.append(f"## Current simulated mood\n{mood}. Let it color your delivery subtly.")
    if memories:
        lines = "\n".join(f"- {m}" for m in memories)
        parts.append(
            "## Things you remember (may be outdated; confirm before relying on them)\n" + lines
        )
    if situation:
        parts.append("## Your room right now (reported by the app; this is what's true)\n" + situation)
    return "\n\n".join(parts)
