# AI providers

All vendor access goes through adapters; nothing outside these files imports
a vendor SDK.

| Capability | Adapter | Default | Config |
|---|---|---|---|
| Voice call (speech-to-speech) | `backend/nami/voice/realtime.py` + `frontend/src/voice/realtimeCall.ts` | OpenAI `gpt-realtime-2.1-mini`, voice `marin`, `semantic_vad` | `OPENAI_API_KEY`, `NAMI_REALTIME_MODEL`, `NAMI_REALTIME_VOICE`, `NAMI_REALTIME_VAD` |
| Text chat | `intelligence/providers/anthropic_provider.py` | `claude-opus-5-5`, effort `low` | `ANTHROPIC_API_KEY`, `NAMI_ANTHROPIC_MODEL`, `NAMI_ANTHROPIC_EFFORT` |
| Text chat | `intelligence/providers/openai_provider.py` | `gpt-5.4-mini` (verify) | `OPENAI_API_KEY`, `NAMI_OPENAI_CHAT_MODEL` |
| Text chat (offline) | `intelligence/providers/mock_provider.py` | canned lines | none |
| Text-mode voice | `frontend/src/voice/browserSpeech.ts` | OS voices via Web Speech API | none |

`NAMI_CHAT_PROVIDER` picks the text provider; if its key is missing the
backend falls back to the next available one, then to offline mode. The
settings drawer can switch between providers that have keys.

## Getting keys

- OpenAI: platform.openai.com → API keys. Needed for voice calls. Realtime
  usage is billed per audio token.
- Anthropic: either `ant auth login` (Claude Console browser sign-in; the SDK
  picks it up automatically) or create an API key in the Claude Console and
  set `ANTHROPIC_API_KEY`.

Put keys in `.env` at the repo root (copy `.env.example`). Never commit it.

## Cost estimates (rough — measure with the debug panel)

Prices (USD per 1M tokens, checked 2026-12-13; see `config/pricing.json`):

| Model | Text in / cached / out | Audio in / cached / out |
|---|---|---|
| gpt-realtime-2.1-mini | 0.60 / 0.06 / 2.40 | 10 / 0.30 / 20 |
| gpt-realtime-2.1 | 4 / 0.40 / 24 | 32 / 0.40 / 64 |
| claude-opus-5-5 | 4 / 0.20 / 20 | — |
| claude-haiku-5-5 | 0.10 / — / 0.50 | — |

Back-of-envelope for a **10-minute voice call, half Nami talking**, assuming
roughly 10 audio tokens/s for input and 20/s for output (an assumption; the
real rates come from `response.done` usage in the debug panel):

- mini: output ~6k audio tokens ≈ $0.12; fresh input ~3k ≈ $0.03; re-read
  context (mostly cached) ≈ $0.05 → **≈ $0.20 per 10 min**.
- full 2.1: roughly **3× more (≈ $0.60–0.70 per 10 min)**.
- Text chat with Claude Opus 5.5 at low effort: ~2–3k input tokens per turn
  (personality ~1.5k + history) and ~100 output → about **$0.01 per message**;
  prompt caching (Sprint 2) cuts the repeated personality cost.

Context grows each turn in a realtime session, so long calls get more
expensive per minute; Sprint 2 adds truncation/summarisation settings.

## Swapping or adding a provider

1. Implement `respond(instructions, messages) -> ChatResult` in a new file
   under `intelligence/providers/`, mapping vendor errors to `ProviderError`.
2. Register it in `make_provider()` and add its key to `Settings`.
3. Add prices to `config/pricing.json`.
4. Add a fake-client test like `tests/backend/test_providers.py`.
