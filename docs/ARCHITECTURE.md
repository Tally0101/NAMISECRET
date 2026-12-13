# NAMI architecture (v0.1, Sprint 1)

Guiding principle: make Nami expressive, recognisable, responsive and
consistent before making her visually complex.

## Shape of the system

A **modular monolith**: one local Python process (FastAPI) and one web UI
(React + Three.js) that runs in a browser tab today and in a Tauri desktop
window. No microservices, no cloud backend of our own.

```text
┌──────────────────────── UI (frontend/, React + TS) ────────────────────────┐
│  Call UI ─ controls, chat drawer, settings, memory, debug panel            │
│  Voice client (voice/realtimeCall.ts) ── WebRTC ──────────┐                │
│     mic capture, echo cancel, remote audio, data channel  │                │
│  Lip sync (audio/lipsync.ts) ◄── remote audio stream      │                │
│  Animation Director (avatar/director.ts) ◄── phase + ExpressionEvent       │
│  Stage (avatar/stage.ts): room + avatar rig (procedural | VRM)             │
└─────────────┬─────────────────────────────────────────────┼────────────────┘
              │ HTTP JSON (127.0.0.1:8765)                  │ audio + events
┌─────────────▼──────── backend (backend/nami, FastAPI) ────┼────────────────┐
│ personality/   load nami_core/ (hot reload), compose instructions          │
│ expression/    ExpressionEvent schema + validation, character-state engine │
│ intelligence/  provider adapters: anthropic | openai | mock (text chat)    │
│ voice/         mint ephemeral OpenAI Realtime sessions (key stays here)    │
│ memory/        SQLite conversation log (+ export/delete)                   │
│ telemetry/     token → cost estimates                                       │
│ perception/, tools/  placeholders (Sprint 5+)                              │
└─────────────┬───────────────────────────────────────────┼──────────────────┘
              │ HTTPS (server key)                        │
       Anthropic / OpenAI APIs                 OpenAI Realtime (WebRTC)
```

## The two conversation paths

### 1. Voice call (primary): native speech-to-speech

```text
mic ─► WebRTC ─► OpenAI Realtime (semantic VAD, transcription, reasoning, voice)
                    │ audio track ─► <audio> playback ─► AnalyserNode ─► mouth
                    │ data channel events ─► RealtimeEventTracker ─► phase,
                    │      captions, latency, usage, interruptions
transcripts ─► POST /api/turns ─► log + classify ─► ExpressionEvent ─► face
first sentence of reply ─► POST /api/expression ─► early facial reaction
```

1. UI asks `POST /api/realtime/session`. The backend composes Nami's
   instructions (personality file + current simulated mood) and mints a
   120-second client secret via `POST /v1/realtime/client_secrets`.
2. The UI sends its SDP offer to `https://api.openai.com/v1/realtime/calls`
   with that secret and receives the answer. Audio then flows peer-to-peer
   with OpenAI; events arrive on the `oai-events` data channel.
3. Turn-taking and barge-in are done by the model's server-side VAD
   (`interrupt_response: true`): when you start talking over Nami, the server
   stops her output (`output_audio_buffer.cleared`). The ✋ button / Esc sends
   `response.cancel` + `output_audio_buffer.clear` for a manual stop.
4. Response latency is measured client-side as
   `input_audio_buffer.speech_stopped` → `output_audio_buffer.started` (end of
   user speech to first audible output) and shown in the debug panel.
5. `response.done` usage is posted to `/api/usage` for cost estimation.

No text-to-speech or speech-to-text hops are added on top: one model call per
turn (plus the built-in input transcription, used for the log and avatar).

### 2. Text chat (secondary, and the offline fallback)

`POST /api/chat` → provider adapter (Claude by default) with JSON-schema
structured output `{reply, emotion, intensity, gesture}` → validated →
character state updated → reply spoken with the OS voice (Web Speech API)
with synthetic lip sync. During a live call, typed messages go into the
realtime conversation instead, so Nami answers by voice.

## Key contracts

- **Personality** (`nami_core/`, see its README): Markdown + JSON parts composed into one prompt; personal parts git-ignored. Formerly `config/nami_personality.md`.
  Same text for every provider; only a short output-mode block differs.
  Versioned and fingerprinted; every assistant turn logs the version.
- **ExpressionEvent** (backend `expression/events.py`, mirrored in
  `frontend/src/lib/types.ts`): `emotion` (12 values), `intensity` 0–1,
  `gesture` (8 values), `source`. Closed enums, validated on both sides.
  Models never emit code or animation commands.
- **AvatarPose** (`avatar/director.ts`): face weights, mouth shape, blink,
  head/spine rotation, lean, breath, gaze, bounce. Both the procedural
  placeholder and VRM rigs consume the same pose.
- **ChatProvider** protocol (`intelligence/providers/base.py`):
  `respond(instructions, messages) -> ChatResult` with text, expression,
  usage and latency. Vendor SDKs are imported only inside adapters.
- **Character state** (`nami_core/character_state.json`): nine 0–1 values with
  baseline, caps, `max_step` per turn and a half-life drift to baseline.

## Avatar engine

- `Stage`: renderer capped at 1.5× pixel ratio, adapts down to 0.6× if frames
  exceed ~30 ms, no shadows/post-processing, pauses when the window is hidden.
- `ProceduralAvatar`: built from primitives with cel shading, so a character
  is always present without asset licensing.
- `VrmAvatar`: `@pixiv/three-vrm` (VRM 0.x/1.0), expression presets
  (`happy angry sad relaxed surprised blink aa oh ee`), neck/head/spine
  rotation, arms relaxed from T-pose, `lookAt` aimed at the camera plus gaze
  offsets (eye contact). Loaded from `assets/avatars/*.vrm` or a file picker.
- `AnimationDirector`: listening = lean-in + steady eye contact; thinking =
  glance up/aside; speaking = mouth-driven head motion; idle = slow sway and
  look-arounds; blinks every 2–6 s; emotions hold ~4 s then ease back to a
  resting smile; gestures are short additive curves.

## Deviations from the proposed folder structure

| Proposed | Actual | Why |
|---|---|---|
| `backend/intelligence/` etc. at top level | `backend/nami/<module>/` | A proper Python package (`python -m nami`, clean imports, testable). |
| — | `backend/nami/expression/` | The emotional-state engine and validated animation events are their own module (spec sections E and H). |
| — | `backend/nami/telemetry/` | Cost/latency tracking (engineering requirement). |
| `tests/` | `tests/backend/`, `tests/e2e/`, plus `frontend/src/**/*.test.ts` | Frontend unit tests live next to the code they test (Vitest convention). |
| — | `frontend/src-tauri/` | Tauri's required location for the native shell. |
| — | `config/pricing.json`, `scripts/` | Cost table; launch and asset scripts. |

## Security notes

- API keys live only in `.env` (git-ignored) and in the backend process.
  The UI receives short-lived realtime secrets, never the key.
- Backend binds to 127.0.0.1. Requests with a foreign `Origin` header are
  rejected so other websites can't drive it (it can mint paid sessions).
- All model output that affects the avatar is reduced to closed enums.
- Tauri: no custom native commands; CSP limits connections to self, the
  local backend and api.openai.com.
