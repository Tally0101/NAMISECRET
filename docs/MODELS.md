# Model check (2026-12-13)

The migration spec asked us to check each model name before using it. Checked against
OpenAI's own model list and pricing pages:

| Spec name | Exact API id | Exists? | Price (per 1M tokens unless noted) | Used for |
|---|---|---|---|---|
| GPT-6.2 Sol | `gpt-6.2-sol` | ✅ listed as "go-to model for everyday work" | $2 in / $0.10 cached / $10 out | **Text chat (new default)**, gaming, memory extraction |
| GPT-6.2 Astra | `gpt-6.2-astra` | ✅ listed under "more models": a reasoning model for coding and computer use. The current flagship is `gpt-6.3-astra` | Official table unclear; launch reports say $8 / $0.40 / $40 | Candidate only. Costs 4x Sol, and companion chat doesn't need it |
| GPT-Live-1.1 | `gpt-live-1.1` | ✅ full-duplex voice model. It uses its own API (`client.live.create`, WebRTC SDP sent through our backend), not the Realtime API | $0.05/min active, $0.02/min standby | Candidate voice engine. Needs its own adapter (next step) |
| GPT-Realtime-2.1 | `gpt-realtime-2.1` (and `gpt-realtime-2.1-mini`) | ✅ | 2.1: audio $32 / $64. Mini: audio $10 / $20 | **Voice calls now** (mini) |

Also on the list: `gpt-6-luna` (cheapest), `gpt-5.4-mini`, `gpt-transcribe`, `gpt-live-transcribe`.

## Rough cost per hour of voice

- **gpt-live-1.1:** $3.00/h active, $1.20/h in standby, plus any backend-model tokens. The bill doesn't grow with conversation length.
- **gpt-realtime-2.1-mini:** depends on how much is spoken and how long the context gets. Our earlier estimate was about $1–3/h. Long calls cost more because the history is re-read each turn, so watch the spend panel.

## How to compare models

`scripts/consistency_eval.py` runs the same scenarios through each configured chat model with
the same `nami_core` prompt. It checks style rules (lowercase, short, no assistant-speak), that
she doesn't invent memories, and that she stays honest about what she can perceive. Run it
once API keys are in `.env`. It costs a few cents per model.

Sources: developers.openai.com/api/docs/models/all, developers.openai.com/api/docs/pricing,
developers.openai.com/api/docs/guides/live-conversations, openai.com/index/introducing-gpt-6-2-astra-sol.

## NVIDIA (text chat only, added 2026-12-13)

Checked on build.nvidia.com: the API is OpenAI-compatible at
`https://integrate.api.nvidia.com/v1` (Chat Completions), and keys start with `nvapi-`.

| Model id | Why |
|---|---|
| `nvidia/nemotron-3.5-super-vl-120b-a12b` | **Default.** Fast mixture-of-experts model that accepts `response_format: json_schema` (so Nami's emotion and gesture tags still work) and `reasoning_effort: none` for snappy replies |
| `nvidia/nemotron-3-ultra` | Bigger and slower (550B). Try it with `NAMI_NVIDIA_CHAT_MODEL` if replies feel shallow |

Turn it on with `NVIDIA_API_KEY=nvapi-...` and `NAMI_CHAT_PROVIDER=nvidia` in `.env`, or pick
"nvidia" in Settings. Nami's personality (nami_core) and approved memories go into the prompt
exactly as for OpenAI and Claude. Voice calls go speech-to-text -> NVIDIA -> reply voice unless
"OpenAI live voice" is picked in Settings.

Limits: the free trial runs on credits (requests stop with "out of NVIDIA credits" when they run
out) and about 40 requests a minute. NVIDIA doesn't publish per-token prices for the trial, so
the spend panel can't estimate NVIDIA costs.

## Voice for text-chat replies (added 2026-12-13)

Voice calls still use OpenAI Realtime. Text-chat replies are read aloud by one of:

| Engine | Cost | Notes |
|---|---|---|
| **Piper** (default) | free, runs on your PC | `piper-tts` 1.9.1 (OHF-Voice/piper1-gpl, **GPL-3.0**, has a Windows wheel). Installed as a dependency, not copied into NAMI. Voices download on demand into `data/voices/` (about 60 MB each) |
| ElevenLabs | $0.04 per 1,000 characters (Starter tier, `eleven_flash_v2_5`) | Set `ELEVENLABS_API_KEY`. Counted in the spend panel and limits |
| Windows voice | free | Fallback whenever the others fail |

Piper voices offered (young female English; licences from each voice's MODEL_CARD):
- `en_US-hfc_female-medium` (default): dataset CC BY-NC-SA 4.0, so personal, non-commercial use only
- `en_US-kristin-medium`: public domain
- `en_US-amy-medium`: see github.com/MycroftAI/mimic3-voices
- `en_GB-jenny_dioco-medium`: see github.com/dioco-group/jenny-tts-dataset

Pick one in Settings → "Nami's voice". Lip sync follows the real audio (WebAudio analyser).

## Claude (Anthropic) as Nami's brain (2026-12-14)

Pick "Claude (Anthropic)" in Settings, or `NAMI_CHAT_PROVIDER=anthropic` with `ANTHROPIC_API_KEY`.
Claude then runs everything the other brains do: chat, game talk, Minecraft, Discord calls, the
coach, duo mode, screen watching and playing emulator games (it reads the picture).

| Model | In / out per 1M tokens | Use |
|---|---|---|
| `claude-opus-5-5` | $4 / $20 (cache reads $0.20) | **Default.** Smartest |
| `claude-sonnet-5-5` | $2 / $10 (cache reads $0.10) | Balanced |
| `claude-haiku-5-5` | $0.10 / $0.50 (prompts up to 100K tokens) | Cheapest and fastest |

Requests use structured outputs (`output_config.format`) for Nami's JSON, `effort: low`
(`NAMI_ANTHROPIC_EFFORT`), no `thinking` field (Opus 5.5 rejects disabled thinking), no forced
tool choice, and server-side refusal fallbacks (`fallbacks: "default"`). Anthropic has no
speech-to-speech API, so a call with Claude goes: your speech -> text on this PC (faster-whisper)
-> Claude -> your reply voice (Piper / ElevenLabs / browser). OpenAI live voice stays available as
a choice in Settings -> Voice call when there's an OpenAI key.
