"""Provider adapters with fake SDK clients (no network)."""

import asyncio
from types import SimpleNamespace as NS

import httpx
import openai
import pytest

from nami.intelligence.providers import ChatMessage, ProviderError
from nami.intelligence.providers.anthropic_provider import AnthropicProvider
from nami.intelligence.providers.openai_provider import OpenAIProvider

MSGS = [ChatMessage("user", "yo what are you playing")]


class FakeAnthropicMessages:
    def __init__(self, resp):
        self.resp, self.kwargs = resp, None

    async def create(self, **kwargs):
        self.kwargs = kwargs
        return self.resp


def anthropic_client(resp):
    msgs = FakeAnthropicMessages(resp)
    return NS(beta=NS(messages=msgs)), msgs


def test_anthropic_structured_reply_and_request_shape():
    resp = NS(stop_reason="end_turn", model="claude-opus-5-5",
              content=[NS(type="thinking", thinking=""),
                       NS(type="text", text='{"reply":"Fatal Frame II, obviously","emotion":'
                                            '"excited","intensity":0.8,"gesture":"nod"}')],
              usage=NS(input_tokens=900, output_tokens=40, cache_read_input_tokens=500))
    client, msgs = anthropic_client(resp)
    p = AnthropicProvider("k", "claude-opus-5-5", "low", client=client)
    r = asyncio.run(p.respond("instr", MSGS))
    assert r.text == "Fatal Frame II, obviously"
    assert r.expression.emotion.value == "excited"
    assert r.usage.cached_input_tokens == 500
    kw = msgs.kwargs
    assert kw["system"] == "instr" and kw["fallbacks"] == "default"
    assert kw["output_config"]["format"]["type"] == "json_schema"
    assert "thinking" not in kw  # Opus 5.5 rejects disabled thinking; effort controls depth


def test_anthropic_refusal_is_handled_in_character():
    resp = NS(stop_reason="refusal", model="claude-opus-5-5", content=[],
              usage=NS(input_tokens=10, output_tokens=0, cache_read_input_tokens=0))
    client, _ = anthropic_client(resp)
    r = asyncio.run(AnthropicProvider("k", "m", client=client).respond("i", MSGS))
    assert r.text and r.expression is not None


class FakeOpenAIResponses:
    def __init__(self, resp=None, exc=None):
        self.resp, self.exc, self.kwargs = resp, exc, None

    async def create(self, **kwargs):
        self.kwargs = kwargs
        if self.exc:
            raise self.exc
        return self.resp


def test_openai_structured_reply():
    resp = NS(model="gpt-x", output_text='{"reply":"hah ok","emotion":"laughing",'
                                         '"intensity":2,"gesture":"laugh"}',
              usage=NS(input_tokens=100, output_tokens=10,
                       input_tokens_details=NS(cached_tokens=20)))
    fake = FakeOpenAIResponses(resp)
    p = OpenAIProvider("k", "gpt-x", client=NS(responses=fake))
    r = asyncio.run(p.respond("instr", MSGS))
    assert r.text == "hah ok" and r.expression.intensity == 1.0
    assert fake.kwargs["text"]["format"]["strict"] is True


def test_openai_auth_error_maps_to_provider_error():
    req = httpx.Request("POST", "https://api.openai.com/v1/responses")
    exc = openai.AuthenticationError("bad key", response=httpx.Response(401, request=req), body=None)
    p = OpenAIProvider("k", "gpt-x", client=NS(responses=FakeOpenAIResponses(exc=exc)))
    with pytest.raises(ProviderError) as ei:
        asyncio.run(p.respond("i", MSGS))
    assert "rejected" in str(ei.value) and not ei.value.retryable
