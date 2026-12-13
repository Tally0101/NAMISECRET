# NAMI roadmap and backlog

Status key: ✅ done · 🟡 partly / needs verification · ⬜ not started.
Priority: P0 blocks the MVP acceptance criteria, P1 next, P2 later.

## Sprint 0 — Research and architecture ✅
✅ Environment inspected · ✅ OSS + API research (docs/RESEARCH.md) ·
✅ architecture + ADRs · ✅ cost estimate · ✅ repo structure · ✅ backlog.
⬜ R-1 Pick a licence for NAMI's own code before publishing (P2).

## Sprint 1 — Minimum viable companion 🟡

| ID | Item | Status |
|---|---|---|
| S1-1 | Call-style UI (viewport, mic, camera/screen placeholders, end call, chat, settings, memory, status, device selectors, debug panel) | ✅ |
| S1-2 | Personality file + provider-independent prompt composition | ✅ |
| S1-3 | Mic input + verbal responses via OpenAI Realtime (WebRTC, ephemeral keys) | 🟡 built, not run against the live API |
| S1-4 | Placeholder avatar (procedural) + VRM loader | ✅ / 🟡 VRM untested with a real model |
| S1-5 | Amplitude lip sync | 🟡 unit-tested, not heard on real audio |
| S1-6 | Configurable credentials (.env) + provider switcher | ✅ |
| S1-7 | Interrupt (voice barge-in + button) and safe end-call | 🟡 needs live test |
| S1-8 | Tauri desktop shell | 🟡 compiles on Linux; Windows build untested |

### MVP acceptance — open items (P0)
- **D-1** Run `scripts\run.ps1` on the target Windows PC; walk the manual
  checklist in docs/TESTING.md; record latency and cost in CHANGELOG.
- **D-2** Tauri on Windows: `npm run tauri dev`; confirm WebView2 mic
  permission prompt and WebRTC to OpenAI work inside the window. If WebView2
  blocks permission, add a permission handler in `src-tauri/src/lib.rs`.
- **D-3** Load a real VRM (`scripts/fetch_avatar.py` or own model); tune arm
  pose / camera framing / expression mapping.
- **D-4** Measure fps on the integrated GPU; adjust pixel-ratio bounds.

## Sprint 2 — Natural conversation
- V-1 (P1) Barge-in polish: track playback position and send
  `conversation.item.truncate` so the transcript matches what was heard.
- V-2 (P1) Reconnect on drop (new secret, resume with recent turns as context).
- V-3 (P1) Latency budget dashboard: p50/p90 per session; log to SQLite.
- V-4 (P1) Session context control: retention ratio / truncation settings to
  cap cost growth on long calls.
- V-5 (P1) Push-to-talk mode + VAD eagerness setting.
- V-6 (P1) Prompt caching for Claude text chat (stable personality prefix).
- V-7 (P2) Listening/thinking micro-animations driven by VAD energy.
- V-8 (P2) Cascaded pipeline adapter (Pipecat: Silero VAD → STT → Claude →
  ElevenLabs streaming TTS) behind the same voice interface; compare latency
  and cost with Realtime.
- V-9 (P2) Error recovery UX: retry button, provider failover for text.

## Sprint 3 — Personality and memory
- M-1 (P1) Memory records table: category (8 categories from the spec),
  content, provenance (user-said / inferred / roleplay / character),
  confidence, timestamps, source turn ids, user-edited flag.
- M-2 (P1) Extraction after each session (cheap model, structured output),
  shown to the user as "things Nami learned" for approval.
- M-3 (P1) Relevance retrieval (embeddings + recency + importance), top-k
  injected into instructions; debug panel shows what was retrieved.
- M-4 (P1) Memory UI: browse by category, edit, correct, delete, export.
- M-5 (P2) Personality editor UI with validation + version bump.
- M-6 (P2) Evaluate Letta vs in-house design (ADR-009).
- M-7 (P2) Character state UI + "reset mood"; state influences voice style.

## Sprint 4 — Character expression
- A-1 (P1) Custom Nami VRM (VRoid Studio / commission): Y2K gamer-girl look.
- A-2 (P1) Viseme lip sync (MFCC/phoneme), tuned per model.
- A-3 (P1) Better expression timing: classify per sentence as transcript
  streams; evaluate out-of-band tagging without slowing voice.
- A-4 (P2) Idle/gesture animation clips (VRMA) with AnimationMixer blending.
- A-5 (P2) Spring bones (hair/hoodie strings) tuned for iGPU.
- A-6 (P2) Room customisation (furniture/lighting presets, outfits).

## Sprint 5 — Visual awareness
- P-2 (P1) Opt-in webcam + screen share with persistent indicators.
- P-3 (P1) Adaptive frame sampling (on request / scene change / slow cap),
  frames sent as images to the realtime session; cost meter.
- P-4 (P2) Local face presence (no upload) to drive eye contact.

## Sprint 6 — Gaming companion
- G-1 Game-window capture, game detection, spoiler-safe advice toggle,
  contextual reactions with rate limits.

## Sprint 7 — Production release
- R-2 Bundle backend as a Tauri sidecar (PyInstaller/uv), start/stop with
  the window. R-3 Store keys in Windows Credential Manager instead of .env.
  R-4 NSIS installer + updater. R-5 CI (pytest, vitest, build, cargo check,
  smoke). R-6 Security review. R-7 Module docs.

## Performance backlog
- P-1 (P0, with D-4) Measure on target hardware; budget: 30+ fps, < 15% CPU
  idle in a call, < 600 MB RAM total.
- P-5 (P2) Code-split three-vrm so the placeholder path loads faster.
