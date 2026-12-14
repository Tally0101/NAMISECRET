"""OpenAI Realtime (speech-to-speech) session minting.

The browser/WebView connects to OpenAI directly over WebRTC for lowest
latency, but it never sees the real API key: the backend mints a short-lived
client secret (`ek_...`) with Nami's instructions baked into the session
config. Verified against the client_secrets API reference (Dec 2026).
"""

from __future__ import annotations

from ..scene import REALTIME_TOOLS
from .own_voice import realtime_voice_field

from dataclasses import dataclass
from typing import Any, Protocol

SECRET_TTL_SECONDS = 120  # only needs to live long enough to open the call


@dataclass
class RealtimeSession:
    client_secret: str
    expires_at: int
    model: str
    voice: str
    calls_url: str = "https://api.openai.com/v1/realtime/calls"


class SecretMinter(Protocol):
    async def create(self, **kwargs: Any) -> Any: ...


def build_session_config(*, model: str, voice: str, instructions: str, vad: str,
                         language: str | None = None) -> dict:
    turn_detection: dict[str, Any]
    if vad == "server_vad":
        turn_detection = {"type": "server_vad", "silence_duration_ms": 450,
                          "create_response": True, "interrupt_response": True}
    else:
        turn_detection = {"type": "semantic_vad", "eagerness": "auto",
                          "create_response": True, "interrupt_response": True}
    return {
        "type": "realtime",
        "model": model,
        "instructions": instructions,
        "output_modalities": ["audio"],
        "audio": {
            "input": {
                "turn_detection": turn_detection,
                # Transcribe the user so we can log turns and drive expressions.
                # language = ISO-639-1 (openai 3.68 AudioTranscriptionParam.language)
                "transcription": {"model": "gpt-transcribe", **({"language": language} if language else {})},
                "noise_reduction": {"type": "far_field"},
            },
            # a preset is a plain string ("marin"); her own custom voice is {"id": "voice_..."}
            "output": {"voice": realtime_voice_field(voice)},
        },
        # Walk around the room / aim the webcam (validated, performed by the app).
        "tools": REALTIME_TOOLS,
        "tool_choice": "auto",
    }


class RealtimeSessionFactory:
    def __init__(self, api_key: str | None, model: str, voice: str, vad: str,
                 minter: SecretMinter | None = None):
        self.model = model
        self.voice = voice
        self.vad = vad
        self._api_key = api_key
        self._minter = minter
        self._injected = minter is not None  # tests pass a fake minter; keep it

    def set_api_key(self, api_key: str) -> None:
        """A key pasted in the app (welcome screen): the next call uses it, no restart."""
        self._api_key = api_key
        if not self._injected:
            self._minter = None

    def _get_minter(self) -> SecretMinter:
        if self._minter is None:
            if not self._api_key:
                from ..intelligence.providers.base import ProviderError

                raise ProviderError("openai-realtime", "OPENAI_API_KEY is not set")
            import openai

            self._minter = openai.AsyncOpenAI(api_key=self._api_key,
                                              timeout=15.0).realtime.client_secrets
        return self._minter

    async def create(self, instructions: str, voice: str | None = None,
                     language: str | None = None) -> RealtimeSession:
        import openai

        from ..intelligence.providers.base import ProviderError

        voice = voice or self.voice
        session = build_session_config(model=self.model, voice=voice,
                                       instructions=instructions, vad=self.vad, language=language)
        try:
            resp = await self._get_minter().create(
                expires_after={"anchor": "created_at", "seconds": SECRET_TTL_SECONDS},
                session=session,
            )
        except openai.AuthenticationError as e:
            raise ProviderError("openai-realtime", "API key was rejected") from e
        except openai.APIStatusError as e:
            raise ProviderError("openai-realtime", f"API error {e.status_code}: {e.message}",
                                retryable=e.status_code >= 500) from e
        except openai.APIConnectionError as e:
            raise ProviderError("openai-realtime", "network error", retryable=True) from e
        return RealtimeSession(client_secret=resp.value, expires_at=int(resp.expires_at),
                               model=self.model, voice=voice)
