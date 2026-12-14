# Nami's own voice

Today she sounds like stock voices: live calls use an OpenAI preset ("marin"), text replies use
a Piper voice whose dataset is non-commercial. To sell NAMI she needs one voice of her own that we
have the right to use. The code for that is in place; what's missing is the person behind it.

## How it fits together

One voice actor, one contract, three engines:

| Where she talks | Engine | What makes it her voice |
|---|---|---|
| Live calls (✆, OpenAI Realtime) | OpenAI custom voice | `openai_voice_id` (`voice_...`), sent as `audio.output.voice = {"id": ...}` |
| Text replies, recap video narration | ElevenLabs | `elevenlabs_voice_id`: a clone of the same actor |
| No key / offline / Discord calls | Kokoro (or Piper) on the PC | `offline_voice`: the closest free stock voice, pace matched with `offline_speed` |

All of it is set in `nami_core/voice_config.json` under `own_voice`. The ids aren't secrets
(they only work with the account's API keys), so they're committed. The contract itself is not:
only a reference to where it's kept.

The reply voice "Nami's own voice" (`NAMI_TTS_VOICE=nami`, the default) picks, in order: her
ElevenLabs clone when it's set up, licensed and there's an `ELEVENLABS_API_KEY`; else the
`offline_voice` if it's downloaded; else any downloaded Kokoro or Piper voice; else the
Windows voice. Settings shows which one is speaking ("Speaking now: Kokoro (free, on this PC),
closest free match to her voice"). Calls use her custom voice when `openai_voice_id` is set and
licensed, unless `NAMI_REALTIME_VOICE` in `.env` says otherwise.

### The licence gate

`own_voice.licence` is filled from the signed contract. NAMI won't use a recorded voice until it
has `contract_ref`, `actor_is_adult: true` and `ai_synthesis: true`; until then she keeps using
the stock voices and Settings says why. A build that will be sold also needs `commercial_use`
and `character_name` (test: `tests/backend/test_own_voice.py::test_committed_voice_config_is_safe_to_ship`,
and `nami.voice.own_voice.release_problems()` for the release check). This stops anyone dropping in
a cloned voice nobody agreed to.

## What tally needs to do (nothing here was bought or signed up for)

1. **Decide who signs.** Contracts and OpenAI/ElevenLabs business accounts need an adult account
   holder (a parent or guardian if you're under 18).
2. **Find an adult voice actor** for an original character (not an imitation of any real or
   fictional person: OpenAI and ElevenLabs both forbid that). Get two or three quotes; fees
   weren't researched.
3. **Contract.** It must cover: AI voice synthesis of their voice, commercial use in the app and
   its marketing, use as the character "Nami", no sexual content, the term, and whether it's
   exclusive. Keep the signed copy in the business folder, not in git.
4. **Recordings** (the actor, one session):
   - OpenAI consent clip: the actor reads OpenAI's fixed consent phrase for the language, word
     for word.
   - OpenAI sample: 10-60 seconds of the same actor talking naturally, under 10 MiB (wav, mp3,
     ogg, flac, aac, webm or mp4), at least 5 seconds of speech.
   - About 30 minutes of clean lines in Nami's style, for ElevenLabs and later re-use.
5. **OpenAI custom voice.** Recording-based custom voices are only for eligible customers:
   contact OpenAI sales to get access (the Voices tab appears once it's on). Then upload the
   consent clip (`POST /v1/audio/voice_consents`) and the sample (`POST /v1/audio/voices` with
   the consent id). Note: voice creation doesn't work with Zero Data Retention, and an
   organisation can have up to 20 such voices. You get an id like `voice_...`.
6. **ElevenLabs clone.** On a plan that allows commercial use and voice cloning (Starter or
   higher), add the actor's lines as a cloned voice and confirm the actor's consent as
   ElevenLabs asks. Copy its voice id.
7. **Fill `nami_core/voice_config.json`:**

   ```json
   "own_voice": {
     "name": "Nami",
     "openai_voice_id": "voice_...",
     "elevenlabs_voice_id": "...",
     "offline_voice": "kokoro:af_heart",
     "offline_speed": 1.0,
     "licence": {
       "contract_ref": "VA-2027-01, signed 2027-01-12, business folder",
       "actor_is_adult": true, "ai_synthesis": true, "commercial_use": true,
       "character_name": true, "exclusive": true, "term_ends": ""
     }
   }
   ```

8. **Listen.** The same five lines through all three engines; nudge `offline_speed` (0.6-1.5)
   and pick the `offline_voice` that sounds closest. Add a row for the voice to docs/ASSETS.md.

If OpenAI says no to a recording-based voice: keep ElevenLabs for text replies and a preset
OpenAI voice for calls (they won't match), or build the GPT-Live adapter and use a
prompt-made voice (OpenAI only allows those in GPT-Live).

## The free offline voice and the GPL (decision needed)

The plan doc expected Kokoro to remove Piper's GPL problem. It doesn't on its own: Kokoro-82M's
weights are Apache-2.0, but `kokoro-onnx` (MIT) turns text into phonemes with `phonemizer`
(GPL-3.0) and `espeakng-loader`, which bundles the espeak-ng library (GPL-3.0). Piper has the same
espeak-ng dependency. So both are kept as things the player installs, never bundled in the paid
build:

- Kokoro is an optional extra: `cd backend && uv sync --extra kokoro`, then pick a Kokoro voice in
  Settings to download the model (about 120 MB from the kokoro-onnx GitHub release, checked
  against pinned sha256 hashes).
- Piper stays as it is (PR 9's build already treats it as opt-in).

Options for the paid build's free voice, for tally to pick:

1. **Ship no offline voice; offer Kokoro as a free download** the player installs (like now).
   Paid users with a plan get her ElevenLabs voice. Simplest, and the usual way to keep GPL
   parts separate. Recommended.
2. Replace espeak-ng with a permissive phonemiser (misaki's English rules without its espeak
   fallback, or a pronunciation dictionary). Unknown words would be mispronounced; days of work.
3. Accept GPL obligations for that component (ship its source and licence). Ask a lawyer first.

Measured in the cloud container (4 CPU cores, int8 model): loading Kokoro took 0.5 s, and a 3.6 s
line took 0.9 s to make. Not measured on tally's PC yet.
