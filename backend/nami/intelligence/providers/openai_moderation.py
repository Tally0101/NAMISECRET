"""OpenAI moderation (free) for the crisis check in nami/safety/crisis.py.

Model omni-moderation-latest; response shape checked against the installed openai SDK types
(ModerationCreateResponse.results[0].categories / category_scores, Dec 2026, docs/RESEARCH.md).
Returns only the three self-harm scores plus whether any self-harm category was flagged; the text
itself is not kept. With a NAMI plan and no OpenAI key, `base_url` points at the website's AI
proxy (POST /api/ai/v1/moderations, OpenAI-compatible, licence key as the bearer token, forces
omni-moderation-latest, stores no text: PR 9 commit d05b5a8).
"""

from __future__ import annotations

import openai

MODEL = "omni-moderation-latest"


class OpenAIModeration:
    def __init__(self, api_key: str, base_url: str | None = None, client: openai.AsyncOpenAI | None = None):
        self._client = client or openai.AsyncOpenAI(api_key=api_key, base_url=base_url, timeout=5.0, max_retries=0)

    async def __call__(self, text: str) -> dict[str, float] | None:
        resp = await self._client.moderations.create(model=MODEL, input=text[:4000])
        if not resp.results:
            return None
        r = resp.results[0]
        s, c = r.category_scores, r.categories
        return {
            "self_harm": float(s.self_harm), "self_harm_intent": float(s.self_harm_intent),
            "self_harm_instructions": float(s.self_harm_instructions),
            "flagged_self_harm": float(bool(c.self_harm or c.self_harm_intent or c.self_harm_instructions)),
        }
