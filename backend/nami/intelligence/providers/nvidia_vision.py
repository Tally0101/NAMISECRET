"""NVIDIA vision provider for the game policy: Nemotron 3.5 Super VL reads the frame.

Free endpoint on build.nvidia.com (integrate.api.nvidia.com/v1, OpenAI-compatible
Chat Completions). Images go in as base64 data URLs in an `image_url` part, thinking
off via chat_template_kwargs (NIM "Get started with Nemotron 3.5 Super VL" and the
build.nvidia.com example, checked 2026-12-13). The docs don't say whether json_schema
output works together with images, so we ask for it and drop it after one refusal;
the answer is validated either way.
"""

from __future__ import annotations

import json
import re
import time

import openai

from ...gaming.policy import (
    DECISION_SCHEMA,
    MAX_PRESSES,
    POLICY_INSTRUCTIONS,
    Decision,
    PolicyError,
    validate_decision,
)
from .nvidia_provider import NVIDIA_BASE_URL, clean_reply

_OBJECT = re.compile(r"\{.*\}", re.DOTALL)
JSON_ONLY = ("\n\nAnswer with ONE JSON object only, no other text, with exactly these keys: "
             + ", ".join(DECISION_SCHEMA["properties"]) + ".")


def parse_json_object(raw: str) -> dict:
    text = clean_reply(raw)
    try:
        return json.loads(text)
    except ValueError:
        m = _OBJECT.search(text)
        if not m:
            raise
        return json.loads(m.group(0))


class NvidiaPolicy:
    name = "nvidia"

    def __init__(self, api_key: str, model: str, client: openai.AsyncOpenAI | None = None):
        self.model = model
        self.schema_ok = True  # flips off if the endpoint refuses json_schema with images
        self._client = client or openai.AsyncOpenAI(api_key=api_key, base_url=NVIDIA_BASE_URL,
                                                    timeout=60.0)

    async def _create(self, messages: list[dict]):
        kwargs = {}
        if self.schema_ok:
            kwargs["response_format"] = {"type": "json_schema", "json_schema": {
                "name": "game_move", "schema": DECISION_SCHEMA, "strict": True}}
        return await self._client.chat.completions.create(
            model=self.model, messages=messages, max_tokens=1024, temperature=0.4, top_p=0.95,
            stream=False, extra_body={"chat_template_kwargs": {"enable_thinking": False}}, **kwargs)

    async def decide(self, *, hints: str, frame_url: str, log: list[str], goal: str | None) -> Decision:
        notes = "Your last moves (oldest first):\n" + ("\n".join(log[-8:]) if log else "(none yet)")
        if goal:
            notes += f"\n\nTally asked: {goal}"
        messages = [
            {"role": "system", "content": POLICY_INSTRUCTIONS.format(max=MAX_PRESSES, hints=hints) + JSON_ONLY},
            {"role": "user", "content": [
                {"type": "text", "text": notes},
                {"type": "image_url", "image_url": {"url": frame_url}},
            ]},
        ]
        t0 = time.perf_counter()
        try:
            try:
                resp = await self._create(messages)
            except openai.BadRequestError:
                if not self.schema_ok:
                    raise
                self.schema_ok = False
                resp = await self._create(messages)
        except openai.AuthenticationError as e:
            raise PolicyError("the NVIDIA key was rejected") from e
        except openai.NotFoundError as e:
            raise PolicyError(f"model '{self.model}' not found on NVIDIA") from e
        except openai.RateLimitError as e:
            raise PolicyError("NVIDIA rate limit (about 40 requests a minute)", retryable=True) from e
        except openai.APIStatusError as e:
            if e.status_code == 402:
                raise PolicyError("out of NVIDIA credits") from e
            raise PolicyError(f"NVIDIA API error {e.status_code}", retryable=e.status_code >= 500) from e
        except openai.APIConnectionError as e:
            raise PolicyError("network error", retryable=True) from e
        if not resp.choices:
            raise PolicyError("empty answer from NVIDIA", retryable=True)
        try:
            raw = parse_json_object(resp.choices[0].message.content or "")
        except ValueError as e:
            raise PolicyError("the model's answer wasn't valid JSON", retryable=True) from e
        d = validate_decision(raw)
        u = resp.usage
        d.model = getattr(resp, "model", None) or self.model
        d.input_tokens = (u.prompt_tokens if u else 0) or 0
        d.output_tokens = (u.completion_tokens if u else 0) or 0
        d.cached_input_tokens = 0
        d.latency_ms = (time.perf_counter() - t0) * 1000
        return d


class NvidiaLook:
    """Nemotron VL looks at one screen picture and answers with Nami's JSON (screen.py)."""
    name = "nvidia"

    def __init__(self, api_key: str, model: str, client: openai.AsyncOpenAI | None = None):
        self.model = model
        self.schema_ok = True
        self._client = client or openai.AsyncOpenAI(api_key=api_key, base_url=NVIDIA_BASE_URL, timeout=60.0)

    async def look(self, system: str, text: str, image_url: str, schema: dict):
        from ...screen import Look, ScreenError

        messages = [{"role": "system", "content": system},
                    {"role": "user", "content": [{"type": "text", "text": text},
                                                 {"type": "image_url", "image_url": {"url": image_url}}]}]

        async def create():
            kw = {"response_format": {"type": "json_schema", "json_schema": {
                "name": "screen_look", "schema": schema, "strict": True}}} if self.schema_ok else {}
            return await self._client.chat.completions.create(
                model=self.model, messages=messages, max_tokens=400, temperature=0.7, top_p=0.95,
                stream=False, extra_body={"chat_template_kwargs": {"enable_thinking": False}}, **kw)
        try:
            try:
                resp = await create()
            except openai.BadRequestError:
                if not self.schema_ok:
                    raise
                self.schema_ok = False
                resp = await create()
        except openai.RateLimitError as e:
            raise ScreenError("NVIDIA rate limit, slowing down") from e
        except openai.APIError as e:
            raise ScreenError(f"NVIDIA couldn't look ({type(e).__name__})") from e
        if not resp.choices:
            raise ScreenError("empty answer")
        try:
            data = parse_json_object(resp.choices[0].message.content or "")
        except ValueError as e:
            raise ScreenError("the answer wasn't JSON") from e
        u = resp.usage
        return Look(seen=str(data.get("seen", "")), game=str(data.get("game", "") or ""), speak=bool(data.get("speak")), line=str(data.get("line", "")),
                    model=getattr(resp, "model", None) or self.model,
                    input_tokens=(u.prompt_tokens if u else 0) or 0, output_tokens=(u.completion_tokens if u else 0) or 0)
