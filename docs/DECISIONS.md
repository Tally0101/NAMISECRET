# Architecture decision records

Each record: context → decision → alternatives → consequences. Dates are
when the decision was made; revisit when the context changes.

## ADR-001 Modular monolith, local-first (2026-12-13)
**Decision:** one local FastAPI process + one web UI. No hosted backend.
**Alternatives:** microservices (premature), Node-only backend (weaker AI/ML
ecosystem for later memory/perception work), Python-only desktop UI (poor
3D/WebRTC story).
**Consequences:** simple to run on one Windows PC; the user's data stays on
their machine. Packaging needs a Python runtime (sidecar planned, Sprint 7).

## ADR-002 Native speech-to-speech for voice: OpenAI Realtime over WebRTC (2026-12-13)
**Context:** target < 2 s response latency, natural interruptions, modest
hardware, minimal model calls.
**Decision:** browser/WebView connects to OpenAI Realtime via WebRTC using a
backend-minted ephemeral client secret. Default model `gpt-realtime-2.1-mini`
(cheaper, lower latency; `gpt-realtime-2.1` selectable). Semantic VAD with
`interrupt_response` handles barge-in.
**Alternatives considered:**
- *STT → LLM → TTS pipeline* (e.g. Whisper/whisper.cpp → Claude → ElevenLabs):
  three hops, each adding latency; harder interruption handling; more
  moving parts. Better voice choice and model choice. Kept as a future
  pipeline adapter (backlog V-8), likely via Pipecat.
- *LiveKit Agents / Pipecat as transport* today: both are excellent and
  actively maintained, but add a server (LiveKit) or a Python media pipeline
  for a single local user. Direct WebRTC is the least infrastructure.
  Revisit when we need the cascaded pipeline or multi-device.
- *Local models (whisper.cpp + local LLM + local TTS):* privacy and cost
  wins, but modest Windows laptops can't hit the latency target with good
  quality. Revisit as an offline mode.
**Consequences:** best latency with least code; tied to one vendor for voice
(isolated behind `voice/realtime.py` and `realtimeCall.ts`). Audio is billed
per token and context grows per turn: we track cost per session.

## ADR-003 Claude as the default text brain, provider adapters for all (2026-12-13)
**Decision:** text chat uses a `ChatProvider` adapter. Default
`claude-opus-5-5` at `effort: low` (low latency) with JSON-schema structured
output and server-side refusal fallbacks (`fallbacks: "default"`). OpenAI
Responses API and an offline mock adapter implement the same interface.
**Consequences:** swapping models is a config change. Personality is
provider-independent. Cheaper models (`claude-haiku-5-5`,
`claude-sonnet-5-5`) are one env var away if cost matters more than depth.

## ADR-004 Personality as an editable Markdown file (2026-12-13)
**Decision:** `config/nami_personality.md` with front matter (name, version)
and named sections. Fingerprint + version logged with every assistant turn.
**Consequences:** human-editable, diffable, model-independent. Sprint 3 adds
a small editor UI and validation of required sections.

## ADR-005 Validated expression events, not model-generated animation (2026-12-13)
**Decision:** models can only influence the avatar through `ExpressionEvent`
(closed enums + bounded intensity), validated server- and client-side.
Text chat gets events from structured output; voice calls get them from a
local transcript classifier (first sentence early, full reply at the end).
**Alternatives:** realtime function-calling for expressions (adds response
round-trips in the voice path, more latency and cost); model-written
animation code (unsafe, rejected outright).
**Consequences:** safe and cheap; heuristic accuracy is limited. Backlog
A-3 evaluates out-of-band expression tagging.

## ADR-006 Amplitude-based lip sync for Sprint 1 (2026-12-13)
**Decision:** WebAudio analyser on the remote audio: RMS → envelope (fast
attack, slower release) → mouth open; low/high band ratio picks aa/oh/ee.
**Alternatives:** phoneme/viseme lip sync (e.g. wLipSync-style MFCC
matching, Rhubarb offline): better shapes, more CPU and complexity.
**Consequences:** robust, near-zero cost, slightly generic mouth shapes.
Upgrade in Sprint 4.

## ADR-007 Placeholder avatar built in code; VRM optional (2026-12-13)
**Decision:** ship a procedural, cel-shaded placeholder Nami; load VRM from
`assets/avatars/` or a file picker. `.vrm` files are git-ignored.
**Why:** no licensing risk, always renders, tiny. A CC0 VRM can be fetched
with `scripts/fetch_avatar.py`. The real Nami should be a custom VRM (VRoid
Studio or commissioned), Sprint 4.

## ADR-008 Tauri 2 desktop shell, browser also supported (2026-12-13)
**Decision:** the UI is a normal web app served by the backend at
`http://127.0.0.1:8765`; Tauri 2 wraps it in a native window (WebView2 on
Windows, already present on Windows 10/11).
**Why:** Tauri's footprint is far smaller than Electron's, important on
modest PCs. Browser mode makes development and debugging easy.
**Open item:** WebView2 microphone permission flow inside Tauri must be
verified on Windows (backlog D-2).

## ADR-009 SQLite for the conversation log; memory design deferred (2026-12-13)
**Decision:** Sprint 1 stores turns (with provider, model, personality
version and expression) in local SQLite with list/delete/export.
**Next:** Sprint 3 adds typed memory records (category, provenance
user-said / inferred / roleplay, confidence, timestamps, source turn ids)
and relevance retrieval. Start with SQLite + a small embedding index
(sqlite-vec or in-process) before considering pgvector/Letta; Letta
(Apache-2.0) remains an option if self-editing memory proves valuable.

## ADR-010: nami_core/ replaces config/nami_personality.md

**Context:** Tally supplied the NAMI Master System Prompt v2.0 as Nami's canonical
character, and the ChatGPT-migration spec asks for separate identity, personality, behavior,
examples, preferences, profile, memory, state and voice files, loaded dynamically.

**Decision:** `nami_core/` holds those files. The backend composes them into one prompt,
checks them with pydantic, and reloads them when they change. The tracked files use a
`{user_name}` placeholder. The user's profile, shared memories and history are git-ignored
and left out of the tarball. Shared memories carry provenance (source, kind, confirmed) and
become the seed for the SQLite memory layer in the migration sprint.

**Consequences:** Swapping models doesn't change who Nami is. The repo stays shareable.
A test fails if personal markers appear in tracked core files.


## ADR-011: Procedural room with two quality levels; user rooms stay local (2026-12-13)
- The built-in bedroom stays procedural, built from three.js primitives and canvas textures.
  The asset hosts we looked at (Poly Haven, Kenney) were blocked from the build environment,
  and procedural art needs no licences and keeps the download small.
- "High" means MeshStandardMaterial, one 1024² directional shadow map, and UnrealBloomPass at
  threshold 1.0. Only neon parts get colours above 1.0, so only they bloom. "Low" means
  Lambert materials, no shadows and no post-processing. The app auto-falls back to Low.
- User-supplied rooms (FBX plus baked textures) load at runtime with FBXLoader and are drawn
  unlit. They live in `assets/rooms/` and are git-ignored, like VRMs, because they belong to
  their makers.


## ADR-012: Nami plays emulator games through a separate vision policy (2026-12-13)
- Context: Tally wants to watch Nami play FF7 (PS1, ePSXe) on their PC.
- Decision: a game loop in `backend/nami/gaming/` (not the chat model): capture the emulator's
  client area only, ask a vision model for a few validated PS buttons
  (`intelligence/providers/openai_vision.py`, strict JSON schema), press them via SendInput
  scan codes. Emulator + game paths live in `data/games.json` (git-ignored). Turn-based play
  first; each move takes seconds, so real-time games are out of scope.
- Safety: keys only while the emulator window is in front (else pause), no Escape or F-keys
  (emulator menus / save states), spending limits checked before every call, visible
  "game view on" indicator while capturing.
- Rejected: reading emulator memory (per-game, brittle); a virtual gamepad driver (needs an
  install with admin rights); letting the chat model drive buttons (mixes persona and policy).

## ADR-013: Game talk is model-written on key moments only; actions are room-checked (2026-12-13)
- Reactions come from the chat provider on a few key events, never every point, at most one
  per 6 s unless important, with canned lines as fallback (offline, mock, errors, budget).
- Results become approved memories with origin `game`: they are things that happened, not
  inferences, so they don't need review.
- Each room reports the places it has; the backend refuses actions outside them before she
  can claim them. Reason: chat text is generated with the action, before it runs.

## ADR-014: Free mode on NVIDIA + local speech-to-text (2026-12-13)
- Tally wants no paid keys. NVIDIA's free endpoint serves Nemotron 3.5 Super VL, which reads
  images, so one model covers chat, reactions and game vision.
- Voice without OpenAI Realtime: in-app energy voice detector -> 16 kHz WAV -> faster-whisper
  (CPU, int8) -> chat provider -> Piper. Slower than Realtime (a turn waits for the pause,
  then transcription and the reply) but free and local. Barge-in needs a louder, longer voice
  while she talks, because her own voice can leak into the mic.
- json_schema output together with images isn't documented for NVIDIA, so the policy asks
  for it and drops it after one refusal; answers are validated either way.

## ADR-015: Sitting is procedural, per room (2026-12-13)
- No animation files (none we may ship): sitting.ts computes the seated pose from the VRM's
  measured hip height, thigh and shin, so any model's feet land on the floor and hips on the seat.
- Seats are data per room (stand point, hip point, facing, height, optional swivel object),
  measured from the room geometry (raycast map for Lonely Starlight). Same validation path as
  walking: the room reports seats, the backend allows only those, the app reports the result.

## ADR-016: Screen watching is browser capture + one-shot vision looks (2026-12-13)
- Capture with getDisplayMedia, so the browser's own picker and "Stop sharing" bar apply and
  no native capture code is needed. Sampling and change detection run in the page; the backend
  only accepts small inline JPEG/PNG/WebP data URLs, only while sharing is on, max 1 per 5 s.
- Same vision provider choice as game play (NVIDIA when chat runs on NVIDIA, else OpenAI).
  The model answers {seen, speak, line}; repeats are dropped. The last few `seen` notes are
  RAM-only context (scene describe) and are cleared on stop. Nothing is persisted.

## ADR-017: Game overlay is a Document Picture-in-Picture window (2026-12-13)
- Tally runs NAMI in an Edge/Chrome app window (run.ps1 -App), not the Tauri shell. The only
  always-on-top window a web page can open there is Document Picture-in-Picture (Chromium 116+);
  it can't be transparent or click-through, and only the user can move it (the browser
  remembers where). Fallback: a normal popup, not on top.
- The app's one Stage moves its canvas into the overlay (Stage.attach/detach) and takes frames
  from the overlay window, capped at 30 fps, instead of running a second renderer. The app
  window draws nothing meanwhile. Same JS realm, so voice, lip sync, captions and screen
  watching need no new plumbing; their timers move to the overlay window because Chromium
  throttles timers in a window hidden behind a game.
- A transparent, click-through overlay needs a native window (Tauri: transparent,
  alwaysOnTop, setIgnoreCursorEvents). Possible later if Tally switches to the desktop build.

## ADR-018: Minecraft = Mineflayer body + chat-provider brain with command tags (2026-12-13)
- Mineflayer (MIT, 1.8.8-26.1) runs as a Node child process of the backend, JSON lines over
  stdio, so no ports are opened and the bot dies with NAMI. No screenshots or vision: the bot
  reads the world state directly, which is cheaper and works on any text provider.
- Her brain is the normal ChatProvider.respond (works on NVIDIA/OpenAI/Anthropic/mock without new
  structured-output code): one line plus at most one `[[do: ...]]` tag, parsed against a closed
  grammar in Python and executed only from a fixed switch in bot.mjs. A keyword parser covers
  offline mode and plain requests the model forgets to tag.
- Loop guards: at most 2 reactions to results in a row, and a failed job isn't retried on her own
  for 60 s.
- Joining: Open to LAN requires Microsoft auth, so the recommended path is a private offline-mode
  server bound to 127.0.0.1 (scripts/minecraft-server.ps1) or the OfflineLAN Fabric mod.

## ADR-019: Her life is a backend service fed by app events; the model never sets it (2026-12-13)
Moods, routine, diary, friendship and events live in `backend/nami/life/`. The model can't
change any of them: moods come from the bounded state (`CharacterState.nudge`, capped per
step, fades to baseline) and app-reported events (game results, turns, the clock); friendship
points only go up with a daily cap; diary doodles come from a closed emoji set; decorations
are a closed set of kinds. Everything reaches the prompt through `SceneStatus.life` (one
hook), and the frontend only reads `/api/life`. Data stays local: `data/life.json` and two
tables in `nami.sqlite3` (`journal`, `bond_log`). Rejected: letting the model rate the
relationship or pick moods (manipulable, and against the fairness rules in the plan doc).

## ADR-020: Everyday helper (reminders, study buddy, music) (2026-12-13)
- Reminders are parsed from Tally's own words by a deterministic parser (backend/nami/everyday),
  not requested by the model: no schema change, works offline, and the AI can't invent one.
  The reply prompt gets "the app just set ..." so she confirms what really happened.
- Firing: the app polls every 5 s, rings (card, chime, notification, her Piper voice). A
  backend thread shows a Windows toast (PowerShell, text via env vars) if a reminder rang
  unseen for 60 s. No Tauri notification plugin yet.
- Music is generated, not recorded: stations.ts composes bars from a seed, music.ts plays
  them on a handful of WebAudio oscillators. Zero licensing for a paid app and cheap on CPU.
  User files stay local; a small onset/tempo tracker (beat.ts) finds their beat for dancing.
- Dancing is additive and procedural (avatar/dance.ts), separate from hand-made clips.
- Focus timer runs in the page (localStorage), the backend keeps status for the prompt and a
  minutes-per-session log; totals only, no streaks (fairness rules).

## ADR-021: Outfits, decorating, rooms, moves and pets stay procedural and local (2026-12-13)
- **Outfits** are colour looks applied to VRoid `*_CLOTH` materials in memory (originals kept in
  `userData`, so looks never stack) or whole outfit `.vrm` files swapped mid-twirl. Runtime only;
  the model file is never written, which keeps the "no modification" VRM licence intact.
- **Moves** are keyframed clips in the existing body-layer format (`moves.ts`), with a hip
  `drop` channel for knee bends and hops. Leg offsets from walking are now additive. A `.vrma`
  file of the same name overrides a move (AnimationMixer after the procedural pose, slerp
  blend in/out). The AI can only pick from the closed lists (gesture enum, `move` action).
- **Decorating** uses floor maps per room (`floor.ts`: bounds + furniture rectangles) and
  refuses anything within 22 cm of her walk routes, so walking needs no path-finding. Layouts
  are a small JSON file in `data/` (validated server-side) rather than SQLite: simple, local,
  easy to back up. Items are primitives with Lambert materials and no shadows.
- **Pets** reuse the floor maps (straight-line wandering between free points, hop onto the
  bed to nap). There is deliberately no hunger, health or sadness: nothing decays while the app
  is closed (fairness rules in the feature plan and CLAUDE.md).
- **Rooms** (beach, café, arcade) are procedural modules with their own spots, seats, floor
  map, background and fog. Place and Seat enums grew (`shore`, `bonfire`, `counter`, `table`,
  `cabinets`, `prizes`; `beanbag`, `cushion`); a backend test keeps them in step with the frontend.
- Tier badges (free / earned / seasonal) are labels only: no shop, payments or locks yet.

## ADR-022: Play-together features live in nami/play and src/play (2026-12-13)
- **Context:** clips, co-host, mini-games, watch party and achievements were built while four other
  threads edited app.py, App.tsx and useNami.ts.
- **Decision:** backend routes in `backend/nami/play/` registered once via `register_play()`;
  frontend in `src/play/` talking to the app through a tiny event bus (`play/bus.ts`) plus a few
  helpers useNami returns (sayLine, express, screenStream, voiceStream). Clips are recorded in the
  browser (canvas capture -> 2D compositor -> MediaRecorder in 10 s WebM pieces) and joined to MP4
  by ffmpeg in the backend, because restarting recorders gives pieces that each play on their own
  and the backend can trim to the last 30 s. The co-host overlay is a second Vite page with a
  transparent Stage (alpha canvas, room meshes hidden, lights kept, post-processing off); the
  co-host logic (filter, rate limit, replies) runs in the backend so the overlay only shows and
  speaks what was already filtered. Watch party extends ScreenWatch with a "watch" mode instead
  of a second watcher.
- **Consequences:** few lines in shared files; the overlay can't lip-sync lines the main app
  speaks; anonymous Twitch IRC is a community convention, not documented (fallback: OAuth token).

## ADR-023: Custom companions reuse nami_core behaviour with locked ground rules (2026-12-13)
Players make companions in 👤: a JSON profile (name, pronouns, one-line description,
six closed-set sliders, interests, how they talk, relationship, reply voice, call voice, VRM).
The prompt is built from a generated Identity block, the *behaviour* sections of the composed
nami_core (memory protocol, body/webcam, games, tool honesty, things to avoid, the user's own
profile and approved memories) and a fixed Ground rules block appended last. Free text is
cleaned (one line, no braces or headings) and capped. Nami stays the built-in and is never
edited by the creator. VRM licences are read from the GLB JSON chunk; author-only models need
an explicit confirmation; exports never include the model file. Rejected: free-form system
prompts per companion (would let players remove safety rules).

## ADR-024: Phone page = separate opt-in LAN server with pairing tokens (2026-12-13)
The phone gets its own tiny FastAPI app on 0.0.0.0:8766, started inside the backend's event
loop only after the player ticks the box, so the main API never leaves 127.0.0.1. Private-range
allow-list, 6-digit one-use pairing codes, hashed 256-bit device tokens, rate limits, no CORS,
strict CSP. Phone chat calls the same chat function as the PC (session `phone-<device>`) and
both sides get a 12-hour recap of the other conversation. Plain HTTP on the LAN; Tailscale for
encryption/remote. Rejected for v1: a cloud relay (cost, privacy change), self-signed HTTPS
(scary certificate warnings on phones), native store apps (see docs/PHONE.md for what they need).

## ADR-025: Nami on the game = Electron see-through window mirroring the app (2026-12-13)
- Tally wanted Nami drawn right on the game with no box. Browsers can't make a see-through,
  click-through window (ADR-017), and Tally doesn't build the Tauri shell (needs Rust + MSVC).
  Electron needs only Node, which NAMI already requires: `desk-overlay/` is a ~150-line app
  (transparent, frameless, always on top at "screen-saver" level, setIgnoreMouseEvents, tray
  menu, Ctrl+Alt+N move mode, Ctrl+Alt+H hide). Transparent windows can't be resized reliably,
  so sizes are presets. The backend starts it (POST /api/desk/start: npm install and the
  Electron download on first use, then the Electron binary directly so stop really stops it).
- The window shows /desk: a transparent Stage (no room) capped at 30 fps. The NAMI app stays
  the only brain and voice and mirrors Nami to it through the backend: POST /api/desk/mirror,
  GET /api/desk/stream (server-sent events, no extra Python dependency). Mouth samples go at
  20 Hz only while her mouth is open and only while an overlay listens; the overlay smooths
  them and closes the mouth if samples stop. Expressions are re-validated server-side; RAM only.
- The mirror samples the mouth itself when the app window draws no frames (hidden behind the
  game); Chromium doesn't throttle timers while the page plays audio, which is when it matters.
- Exclusive fullscreen still covers every window; borderless/windowed works.

## ADR-026: Auto-clips use a local hype meter, not an AI judge (2026-12-13)
**Context:** Tally wants Nami to save funny/hype moments herself, ready to post.
**Decision:** `frontend/src/play/hype.ts` scores events already on the play bus (chat lines,
game moments, her expressions) with fixed weights that fade (8 s half-life); crossing a
threshold (by sensitivity) saves the clip buffer after a 4 s post-roll. Captions come from
templates per moment kind. Cooldown 60-180 s, max 8 per hour, manual clips reset the meter.
**Why:** no extra model cost or latency, works offline and with any provider, predictable and
testable. **Trade-off:** misses visual-only moments and quiet funny ones; an AI judge or audio
loudness could be added later behind the same `HypeMeter.feed` interface.

## ADR-027: Personality types ("-dere" archetypes) are fixed, safety-rewritten tone recipes (2026-12-13)
The character creator offers a closed list of anime personality types: deredere, tsundere,
kuudere, dandere, yandere (playful), himedere, oujidere, kamidere, bakadere. Each is a
server-side prompt paragraph plus a slider preset the UI applies (sliders stay editable). The
paragraphs are written by us, not players, and sit before the locked Ground rules, which gained
a line that these types are light tropes: no real hostility, possessiveness, jealousy of real
people, threats or talk of harm. Yandere is explicitly a comedy bit (mock-jealousy of game
characters, dramatic gasps) that drops the act if the user is upset. Left out: types whose core
is violence or cruelty (yandere-as-written, bodere, sadodere) or agreeing with everything
(undere, which contradicts "don't blindly agree"). Old profiles default to "none".

## ADR-028: Sing mode = original lyrics + in-browser formant voice (2026-12-13)

**Context.** Tally asked for Nami to sing along to her radio, beyond humming. Real singing
voices need a singing-synthesis model (large download, GPU, and voice-bank licences that
often forbid commercial use), and real songs' lyrics are copyrighted.

**Decision.** Lyrics are original, written for NAMI, stored in `frontend/src/everyday/lyrics.ts`
(two 4-line verses per station). The vocal line is composed from the words (pure, unit-tested)
and sung by a WebAudio formant synth in `music.ts` (detuned saws through three vowel band-pass
filters, consonant noise/onsets, portamento, delayed vibrato). Only built-in stations get words;
song files stay instrumental. The prompt says she sings only her own lyrics.

**Consequences.** Free, offline, light on CPU, safe to sell. It sounds like a vocal synth, not
a person. A better voice later (e.g. a licensed singing model) can replace `sing()` without
changing lyrics, timing, karaoke line or mouth shapes.

## ADR-029: Games she watches get data-driven reaction profiles; the farming game is ours (2026-12-13)
Context: Tally wants Nami to "play" more games (Roblox reactions, Stardew-style farming). She can
only control the emulator and Minecraft; for everything else she watches the shared screen.
Decision: per-game reaction profiles in config/game_reactions.json (what to notice, how to react,
what to avoid, minimum seconds between comments), loaded by backend/nami/gaming/reactions.py and
added to the screen-watching prompt. The vision answer gains a "game" field; detection uses it
first, then whole-word keywords; Tally's pick in the 🎮 menu overrides detection. Watch-party
mode ignores profiles. The farming mini-game (Moonpatch Garden) is an original design in
src/play/games (no names, art or mechanics lifted from an existing game), runs in the browser,
and follows the no-punishment rule: crops wait when dry, never die.
Consequences: new games are a JSON edit. Detection depends on the vision model naming the game;
loose keywords were left out to avoid false matches. Profiles shape talk only, never input.

## ADR-030: Story events are paced by days the app is open, from a fixed catalogue (2026-12-13)
`life/story.py` picks at most one event per open day once `gap_days` (2-4, seeded) have passed,
from `nami_core/story.json`, filtered by month and friendship level. The model never chooses
events; it only hears about them in the prompt. Pacing counts calendar days but only acts when
NAMI is opened, so being away gives one fresh surprise on return instead of a backlog or a
"you missed it" list (fairness rules: no FOMO, guilt or streaks). Seasonal events count once per
June-to-May "story year" so a winter crossing New Year happens once. Props are a closed set
drawn by the frontend; Tally can hide any of them (`data/life.json` → story.hidden).
Rejected: real-time timed events (pressure), letting the model invent events (unbounded).

## ADR-031: Discord voice calls via Nami's own bot account in Node (2026-12-13)
**Context.** Tally wants Nami in Discord calls with friends. discord.py has no supported voice
receive and Discord now requires DAVE E2EE; @discordjs/voice supports both.
**Decision.** `discord/bot.mjs` (discord.js + @discordjs/voice, opusscript) is a child process of
`backend/nami/voice/discord_call.py`, like the Minecraft body: JSON lines over stdin/stdout, the token
only in the child's environment. The bot cuts each speaker's audio at a 0.9 s pause and sends 16 kHz
WAV; the backend reuses local Whisper, the chat provider and Piper (resampled to 48 kHz stereo, no
ffmpeg). She answers when her name is said (+12 s follow-up window), "chatty" mode optional.
Only the bot owner can summon her; she announces herself; leave/ignore-me for everyone; no audio stored,
call text RAM-only. Bot commands are a closed set validated on both sides.
**Consequences.** Needs Node 22.12+ and a one-time npm install (~30 packages). Receive isn't officially
documented by Discord and may break with Discord changes. Not tested against real Discord yet.
## ADR-032: Memory viewer: edit, pin and forget everything (2026-12-13)
- Players should be able to see and correct what Nami keeps about them before NAMI is sold.
  The 🧠 panel lists every non-rejected memory with its origin, age and use count, with search
  and a category filter (pure helper `frontend/src/ui/memoryView.ts`, tested).
- Pinning = a `pinned` column on `memories` (added in place on old databases). Pinned approved
  memories are put in every prompt ahead of the keyword matches (text chat, game talk, voice
  sessions). Capped at 10 so the prompt stays small; pending pins don't count until approved.
- Core memories (`core_*`, mirrored from `nami_core/shared_memories.json`) are read-only in the
  API (PATCH/DELETE return 409): an edit would be overwritten by the next sync from the file.
- POST /api/memories/forget-all needs the body `confirm: "forget everything"` (the panel sends it
  after its own confirm step), so a stray request can't wipe her memory. Options keep pinned
  memories and also clear the conversation log. Core memories stay. Rejected: an undo buffer
  (a player asking to forget should get a real delete).


## ADR-034: Minecraft challenges and Chat vs Nami (2026-12-14)
- Challenges live in `gaming/challenges.py` as pure logic (clock injected) that turns bot events,
  statuses and job results into commands for her body and short prompts for her brain. They use
  the same closed command set; three actions were added (`hide`, `seek`, `stay`). While a
  challenge moment is being reacted to, the model's own command tag is ignored so it can't
  break the game (e.g. following while hiding).
- Hide and seek is honest: when she seeks, she only "finds" Tally after a line-of-sight raycast
  within 12 blocks, even though the bot knows every player's position.
- Losing is just a round ending: no penalties, no sulking; records are best times and counts in
  `data/mc_challenges.json`.
- Chat vs Nami reads chat through the co-host (so everything already passed ChatFilter) and
  never runs viewer text: viewers pick catalog entries; `!nami` text is only matched to ticked
  entries. A mean-request check (harm words aimed at people/builds/pets, griefing words,
  insults, "say/repeat") refuses before matching. During a running challenge only emotes run.
- Channel points use the streamer's OWN public Twitch app and the Device Code flow, so no client
  secret exists and NAMI ships no Twitch credentials. We create the rewards ourselves because
  only the creating app may update (refund) redemptions. Token in `data/twitch_token.json`,
  never returned. Events over EventSub WebSocket (new dependency: `websockets`, BSD-3).

## ADR-033: First-launch welcome; keys can be pasted in the app (2026-12-13)
- Buyers can't be expected to edit `.env`, so the welcome screen takes the key. It goes
  through POST /api/keys to `config.save_api_key`, which writes `.env` (replacing that line,
  keeping the rest) and updates the running settings; config.py stays the only module that
  reads or writes keys, and the answer is the usual config with booleans only. Keys are checked
  for characters/length only (16-256 of `A-Z a-z 0-9 _ - .`), so a newline can't inject another
  .env line; the provider itself is the real check. The origin guard already blocks other
  websites from POSTing to the local backend. Windows Credential Manager (R-3) is still the
  better home for keys later.
- The player's name is written into `nami_core/user_profile.json` (personal, git-ignored) and
  never echoed; the app only learns `user_profile_loaded`.
- The tour reads the toolbar buttons from the page and matches friendly text on their
  tooltips, so the ~16+ buttons (and ones other features add) need no tour registry. Unknown
  buttons fall back to their tooltip.
- Auto-open: once per ONBOARDING_VERSION (localStorage `nami.onboarded`), and never when a
  user profile already exists (people who set NAMI up by hand).

## ADR-035: Post-game coach: RAM-only notes, hint-first help, kind recaps (2026-12-14)
- Context: idea 8 (post-game coach). Screen watching already keeps the last 4 "seen" notes.
- Decision: a separate `Coach` (backend/nami/coach.py) keeps up to 60 notes of a game-mode share in
  RAM, makes one recap (2 wins + 1 tip) with the chat model when sharing stops, then drops the notes
  (also on off, forget, or 15 min). Line format `WIN/WIN/TIP/SAY` (like trivia) instead of
  JSON-schema output, so every provider works. Harsh wording or grades -> kind template.
  Hint-first is a per-session ladder in text chat plus a standing rule for voice. No-spoilers is a
  saved switch that adds a rule to every prompt, including live screen comments.
- Consequences: no extra vision calls (recap reuses notes); one text call per session. Coach is
  free for everyone (no paywalls built).

## ADR-036: Creator Workshop v1 is local `.namipack` files; gallery/Steam are design only (2026-12-14)
- Context: idea 10. Sharing user content needs file-safety and licence checks before any service.
- Decision: a zip pack with a sha256 manifest, checked identically on export and import
  (backend/nami/workshop.py). VRM models must allow everyone + redistribution (vrm_meta.py, the same
  idea as the PR 12 release checker, which isn't merged yet). VRMA/FBX have no licence fields, so
  the creator declares ownership and picks a pack licence from a short list. Inspect before install;
  removal tracks exact paths. Online gallery and Steam Workshop: docs/WORKSHOP.md only.
- Consequences: no server, accounts or moderation needed yet; packs work offline. Players can't
  re-share personal-only VRoid/BOOTH models through NAMI.

## ADR-037: Room codes carry the whole layout; weekly recap is a local template video (2026-12-14)
- Room codes work with no server: the layout is packed into the code (4 bytes an item, CRC-16,
  Crockford base32). That makes them long (~40-60 chars for a normal room), so short codes are
  a website lookup on top, not a replacement; until the website is live the long code is the
  only kind. Kind numbers are append-only (`KIND_CODES`) so shared codes never change meaning,
  and unknown kinds come back as "get this look" placeholders instead of errors.
- Visiting never writes decor.json; the stage keeps a `visit` state and any room change ends it.
- Invite rewards are decor items only, accepted from the server through an allowlist
  (`REWARDS`). The best friends poster is the first item that is actually gated (everything
  else stays free), because a gift that everyone already has means nothing.
- The recap script is a template, not model output: it's cheap, works offline, and can't say
  anything guilt-shaped. Cards are drawn with Pillow (already a dependency) rather than ffmpeg
  drawtext, which many Windows ffmpeg builds lack fonts for. Narration uses Piper only, so a
  recap never spends ElevenLabs money. Weekly stats are differences between snapshots of the
  all-time counters, taken the first time the app runs in a week (no background job).

## ADR-038: Offline brain via Ollama, measured on the player's PC (2026-12-14)
Context: Nami needs a mode that works with no key and no internet, on modest integrated graphics.
Decision: a `local` provider (`intelligence/providers/local_provider.py`) talks to Ollama's native
`/api/chat` (JSON schema in `format`, `think: false`, `keep_alive` 30 m) or any OpenAI-compatible
local server. It is always listed as a provider (no key); errors say what to do ("start Ollama",
"press Download"). Default model qwen3.5:4b with qwen3.5:2b suggested for slow PCs. Plain-text replies
are accepted because some Ollama versions ignore `format` with thinking off. Speed is never promised:
the app measures two real replies with her full prompt and gives advice from the measured tokens/s.
Consequences: no vision offline yet (game watching still needs NVIDIA/OpenAI); first reply loads the
model and can take a while; every reply re-reads her prompt because it carries the live room state.

## ADR-039: Duo mode: two companions, turn-taking, two at most (2026-12-14)
Context: players want two companions together in the room.
Decision: one partner (stored in `data/companions/duo.json`) beside the active companion. A chat message
gets two model calls: the addressed one first, the other adds one line with a "follow-up" note. Each
call uses its own personality; history is rebuilt per speaker (`duo.duo_history`: other speakers'
lines become labelled user-side lines, merged so roles alternate). Turns now store a `speaker` column.
Only the lead performs room actions and changes the saved character state. On stage the partner has
its own AnimationDirector, mouth and ReplyVoice; framing aims between both heads. Max two avatars,
because each VRM adds skinning and spring-bone time every frame.
Consequences: twice the AI use per message in duo mode; realtime calls stay one-on-one; phone chat
stays one-on-one; the partner follows her in a straight line (no path-finding) and doesn't sit.

## ADR-040: Photo mode renders at full size; Discord status over the local RPC pipe (2026-12-14)
- Photo mode does not screenshot the window. `Stage.capturePhoto()` resizes the renderer to the
  picture's size for one frame and uses `camera.setViewOffset` to render exactly the part inside
  the viewfinder box, then puts the renderer back before the browser paints. So a phone wallpaper
  is a real 1080 × 2340 render on any window size, and the bloom pass still applies. The 2D
  frame/filter/tag drawing (photo/compose.ts) is shared by the live preview and the saved PNG.
- Pause = the body (bones, steps, hair springs) holds still while the face can still change, so
  you can pause mid-dance and then pick a smile. Held poses reuse the moves' bone building blocks.
- Filters are CSS canvas filters (Chromium/WebView2 support `ctx.filter`) plus small colour
  washes; no post-processing pass, so nothing extra runs while not in photo mode.
- The backend only stores the PNG (checks the PNG header and size) in Pictures/NAMI; on Windows it
  can set one as the wallpaper with `SystemParametersInfoW(SPI_SETDESKWALLPAPER)`.
- Discord status: our own ~150-line client for Discord's documented IPC (handshake, SET_ACTIVITY)
  instead of pypresence, so no new dependency and it's testable with a fake pipe. The text comes
  from a closed list of activities; the only free text is a game title Tally picked, cleaned and
  cut to 48 characters, and it can be hidden. On by default with an off switch in Settings
  (data/presence.json), because it only shows what you're doing to your own Discord friends and
  is the cheapest marketing NAMI has. Cleared after 3 minutes without updates from the app.
- Application ID: `NAMI_DISCORD_APP_ID`, else the 🎧 bot's application ID read from the first
  part of DISCORD_BOT_TOKEN (that part is the bot's user ID, which equals the application ID for
  current apps). The token itself is never stored or returned.
- Cosmetic "packs" on filters and frames are labels only; the tag is always drawn.


## ADR-058: Selling NAMI: Tauri installer + Cloudflare/Stripe site + licence-key cloud brain (2026-12-13)

**Context.** tally asked to package NAMI as a sellable app and build the website that sells it,
with higher-priced tiers for stronger AI. Blockers: the default avatar's licence forbids
redistribution, and piper-tts is GPL-3.0.

**Decision.**
- Installer: Tauri NSIS. The backend is frozen with PyInstaller (one folder, bundled as a Tauri
  resource) and started/stopped by the shell; the main window loads `http://127.0.0.1:8765`
  so the packaged app behaves exactly like the browser version. Player files live in the app-data
  folder (`NAMI_HOME`), shipped files in the bundle (`REPO_ROOT` = `sys._MEIPASS`).
- Licences: Piper becomes an opt-in extra (not in the paid build); PyAV is replaced by a stub
  (its FFmpeg is GPL-built); no `.vrm` ships. A release gate and a notices generator fail the
  build otherwise (docs/LICENSING.md).
- Website: static pages + Cloudflare Pages Functions + D1 + R2, Stripe Checkout (hosted) with
  hand-verified webhook signatures, no SDK. Fulfilment is idempotent and runs from both the
  webhook and the success page.
- Accounts: the licence key is the login (no passwords to store). Plans: Plus and Gamer use the
  `nami-cloud` provider, an OpenAI-compatible proxy that picks the plan's model, keeps the AI key
  server-side and stops at a per-player monthly **USD budget** (not a raw message count), so
  margins hold whatever the conversation length. Running out falls back to the player's own
  key / free mode; plans never touch affection or mood (fairness rules).
- No DRM in the app: the download is gated, the app isn't.
- Room short codes and friend invites (ADR-037's contract) live on the same site and D1 database;
  invites are tied to licence keys, reward cosmetic only.

**Alternatives.** Merchant of record (Paddle/Lemon Squeezy) instead of Stripe: simpler tax, higher
fees; kept as an owner decision (docs/LAUNCH.md). Supabase accounts: one more service and
passwords to protect; licence keys cover v1. Sidecar via externalBin: needs a one-file
PyInstaller build that unpacks on every start; a resource folder starts faster.

**Update (2026-12-14): every paid AI feature runs on the plan.** tally chose "buy AI through the
site" as the default, with your own key kept as an Advanced option (AI-usage plan doc).
- One gate (`website/functions/_lib/allowance.ts`) for chat, screen looks, Minecraft and game
  talk (tagged with `X-NAMI-Purpose`) and live voice: licence → plan → requests per minute →
  shared-key pause (more than 4 networks a day) → monthly budget → daily share (25%) → voice share
  (60%). Steam-sold keys (`licenses.channel`) get the smaller `steam_budget_usd`.
- Live voice: the site mints the provider's client secret and never hands it out; the app's
  WebRTC offer is relayed (app → local backend → site → provider), so the site learns the call id
  and can hang up. Minutes are billed by the site's clock, a minute ahead; the app ticks once a
  minute; a minute before the end Nami is asked to say goodbye. Calls that stop ticking are hung
  up when the next voice request arrives (no scheduler). One call per key, 20 call starts a day.
- Screenshots go to the plan as small inline `data:` URLs only (2 per request).
- Running out never blocks or charges: chat switches to the player's own key or the offline
  brain (said once), voice switches to the free call, and the website/Settings show what's left in
  messages and minutes, never dollars. Warnings at 80% and 100%, once per month each.
- A chargeback (`charge.dispute.created`) revokes the key; refunds are logged for the owner.
- The welcome screen offers the plan first, the offline brain as the free option, and pasting
  your own key (NVIDIA free, OpenAI, Anthropic) under Advanced.
- Top-up packs: not now. The plan puts them in phase 2, after real usage numbers.

Safety and store (2026-12-14, for the v1 checklist): `/api/ai/v1/moderations` (omni-moderation-latest,
free, own per-minute counter, text never stored) lets the app's crisis check work for plan players;
checkout requires `adult: true` (MIN_AGE var, default 18) and records it on the Stripe session;
`safety.html` publishes the protocol; key emails and lost-key recovery use Resend's REST API and
stay off without `RESEND_API_KEY`. Recovery always gives the same answer and stores only hashes.

Residual risk: a modified app could keep a call open between sweeps; it's bounded by the 60-minute
provider session limit, one open call per key, the daily call cap and the daily dollar share.
## ADR-050: Local API checks the Host header; CI runs every test on each PR (2026-12-14)
**Context.** The origin guard compared `Origin` with `Host`. A website that points its own domain
at 127.0.0.1 (DNS rebinding) sends matching `Origin` and `Host`, so it could read
`/api/memory/export` or start paid sessions. Nothing ran the tests automatically either.
**Decision.** Every request must name a loopback host (`127.0.0.1`, `localhost`, `::1`, or
`NAMI_HOST`; any port), or it gets 403. A foreign `Origin` is refused on reads too, not only on
writes. The allowed origins (Vite dev, Tauri) are unchanged. GitHub Actions (`.github/workflows/ci.yml`)
runs backend tests on Ubuntu and Windows, frontend tests + build, the Minecraft/Discord/overlay
tests and the six browser scripts against a mock brain, with no secrets.
**Consequences.** Opening the API through a LAN IP or another name no longer works (it never
should have). A per-launch token for local programs is the next step. ADR number 050 skips
041-049, which open PRs already use.

## ADR-044: Lip sync from timed visemes; eye contact as a small set of habits (2026-12-14)
- Replies we synthesise come with their mouth shapes: `/api/tts/timed` returns the audio plus
  visemes (aa ih ou ee oh, mm for m/b/p, rest) from Piper's phoneme alignments, else its phonemes
  spread over each sentence, else ElevenLabs' character timings (backend/nami/voice/visemes.py).
  The app plays them against `AudioContext.currentTime` (minus output latency), not timers, so a
  slow frame can't drift the mouth off the voice. Openness still comes from the audio's loudness;
  the track picks the shape and closes the lips on m/b/p. Neighbouring shapes cross-fade over 70 ms
  (coarticulation). Older backends (404) fall back to the loudness-only path.
- Live calls have no timing data, so the analysis improved instead: three formant-ish bands (F1
  300-900 Hz, F2 900-1600 / 1600-3200 Hz) pick among all five vowels. wLipSync (MFCC, MIT) was
  not used: its profiles need Unity to make.
- Tally's approved mouth stays: PACK teeth, dark mouth interior, MAX_MOUTH 0.5, oh-heavy mix, little
  ee. The new ih is kept small like ee (both flatten the lips); ou is allowed more.
- Eyes: `avatar/gaze.ts`, pure and tested. Listening: steady contact with small nods. Thinking:
  look up/aside 0.5-1.5 s. Talking: at you at the start and at pauses (0.3 s of closed mouth =
  sentence end), short glances away between. Watching the shared screen: on the game, back to you
  when she reacts. Idle: looks around, comes back every few seconds. Micro-saccades every
  0.5-2 s; the head follows 30% of the eye turn and not the saccades. The desk overlay aims at the
  middle of the screen. No webcam face tracking (biometric data; needs legal review first).

## ADR-045: "Hey Nami" runs in the backend with a LiveKit WakeWord model, opt-in (2026-12-14)
- Engine: livekit-wakeword (Apache-2.0 code and weights). openWakeWord's pretrained models are
  CC BY-NC-SA (non-commercial); Porcupine is commercial. sherpa-onnx keyword spotting is the
  fallback if training isn't possible.
- In the backend, not the browser tab: it keeps listening while the window is minimised or a game
  is in front. sounddevice for the mic (bundled PortAudio on Windows). The model file is trained
  once by a developer and loaded from assets/wake/hey_nami.onnx; without it the switch is disabled.
- Opt-in, remembered in data/wake.json; 👂 dot in the header and the desk tray tooltip; microphone
  closed while she talks, in calls and in Discord calls. Events go to the app over SSE.
- Threshold 0.6 at the middle of the slider (library default 0.5) and a 2.5 s refractory period:
  false wake-ups in games are the main risk. Accuracy targets wait for the real model.

## ADR-041: Claude as a full brain option + a picker that sticks (2026-12-14)
- Tally asked to "change it all to Anthropic", then clarified: an option, don't erase the others.
  So nothing was removed; Settings -> "Nami's brain" lists Claude, OpenAI, NVIDIA and offline
  (ones without a key are greyed out) and the pick is saved to .env (`NAMI_CHAT_PROVIDER`,
  `NAMI_ANTHROPIC_MODEL`, `NAMI_CALL_MODE`) so it survives a restart.
- Vision (game play + screen watching) follows the picked brain when it can see, instead of
  "OpenAI first"; offline/mock brains fall back to Claude, OpenAI, NVIDIA in that order.
- Voice calls: Anthropic has no realtime speech API, so `call_mode=auto` uses OpenAI Realtime only
  when the brain is OpenAI; otherwise the free-call pipeline (local speech-to-text -> brain ->
  reply voice). "OpenAI live voice" can still be forced in Settings.
- When the picked provider has no key, startup uses the router default, then Claude, OpenAI,
  NVIDIA (was OpenAI, Claude, NVIDIA).
- Claude model choice in Settings: Opus 5.5 (default), Sonnet 5.5, Haiku 5.5, with prices shown.

## ADR-042: Nami gets better at Minecraft with a recipe notebook, not retraining (2026-12-14)
Context: tally asked for Nami to get better at games the more people play. Retraining or
fine-tuning a model per player is expensive, slow, and would mean collecting play data we don't
want to hold. Voyager (Wang et al. 2023) showed an agent improves a lot just by keeping a library
of skills that were verified to work.
Decision: a skill book (`gaming/skills.py`) of recipes. A recipe is a short list of commands
from the existing closed command set, learned only when a goal failed and then worked, with
every step confirmed by the bot. No code, no model output is stored or executed: each step
passes `parse_do` on save, load, import and replay. Steps can't name players or places. She
replays a trusted recipe once when the same goal fails again, and her prompt lists what she
learned. Phase 1 is local only (`data/mc_skills.json`). Sharing (phase 2, docs/SKILLS.md) goes
through the PR 9 sales-site server with opt-in, a 5-install quorum before publishing, per-install
caps, and the same validation on both ends; downloaded recipes start at 1/1 and must work in the
player's own world before they outrank her own.
Consequences: she stops repeating fixable mistakes and the shared version can help new players
from day one, but she doesn't invent new abilities; longer plans need new bot actions shipped
as normal code. Recipes are only as good as the command set. No server code is written until
tally OKs deploying it.


## ADR-051: Luanti body = a Lua mod with an entity, polled over HTTP; same agent as Minecraft (2026-12-14)
- Nami's Luanti body is `luanti/nami_buddy`, a server-side mod that spawns one buddy entity next to
  Tally and runs the same closed command set as the Mineflayer bot. There is no maintained Luanti
  client library to log in as a player, and a mod works in singleplayer with nothing to install.
- Mods can't listen on sockets, so the mod polls `POST /api/luanti/link` (4/s while playing, every
  2 s otherwise) with its events and gets queued commands back. A token in the mod's `link.conf`
  (written by NAMI's installer, stored in data/luanti_link_token, never returned by any endpoint)
  keeps other local programs and web pages from driving her.
- `LuantiLink` imitates the bot process (stdin/stdout/wait/kill), so `MinecraftAgent` runs both
  games: same brain prompt (with a short Luanti note), chat, reactions, memories, challenges and
  `/api/minecraft/*` endpoints; `settings.game` picks the body. Build plans are sent with the build
  command (gaming/shapes.py, checked against minecraft/lib.mjs) so the Lua stays small.
- Safety in the mod itself: respects `core.is_protected`, never punches players, never places a
  block inside an entity, not saved with the world (`static_save = false`), leaves when NAMI stops
  answering for 15 s.
- The panel's game switch lives in the Minecraft panel (one 🕹 entry for block games); the speedrun
  challenge is hidden for Luanti because its splits are Minecraft item names.

## ADR-052: Nami's own voice is one licensed actor behind a licence gate (2026-12-14)
- One adult voice actor, three engines: an OpenAI custom voice for live calls, an ElevenLabs clone
  for text replies, a free local voice (Kokoro, else Piper) as the closest match. Configured in
  `nami_core/voice_config.json` → `own_voice` (ids are not secrets; the contract stays out of git).
- A recorded voice is only used when `own_voice.licence` records a contract, an adult actor and
  consent to AI synthesis; the paid build also needs commercial use and the character name
  (`release_problems()`). Without that she quietly keeps the stock voices.
- Text replies default to the alias `nami`, resolved on the backend (clone → offline match →
  browser) so the frontend never needs to know which engine is real; `/api/tts` reports it in
  `x-nami-voice-engine` and Settings says which engine is speaking. Billing follows the resolved
  engine. Discord calls and the recap video always use the free local voice.
- Realtime takes a custom voice as `{"id": "voice_..."}`, a preset as a string
  (`own_voice.realtime_voice_field`). `NAMI_REALTIME_VOICE` still overrides.
- Kokoro is an optional extra, not the fix for Piper's GPL: kokoro-onnx phonemises with espeak-ng
  (GPL-3.0, bundled by espeakng-loader). Its model files download from GitHub with pinned sha256.
  The paid build's free-voice choice is open (docs/VOICE.md).

## ADR-053: Phone notifications are Web Push over Tailscale HTTPS, Discord DM as fallback (2026-12-14)
- Standard Web Push (pywebpush, VAPID) instead of APNs/FCM SDKs: no developer accounts, works for
  the existing phone page, end-to-end encrypted to the browser. Browsers need HTTPS, so the phone
  server can load a `tailscale cert` certificate (90 days, renewed by NAMI at < 30 days left).
  One server: with HTTPS on, the plain HTTP address stops.
- Only four kinds, each with a switch: reminders the player set, her late answer to a phone text
  (the page reports hidden/visible; a closed request also counts), the weekly recap video, a
  finished Minecraft build. No re-engagement messages ever (CLAUDE.md). Max 6 a day, quiet
  hours 22:00-08:00 except player-set reminders. Generic lock-screen text by default.
- Subscriptions must point at a known browser push service (FCM, Apple, Mozilla, Microsoft) so a
  paired phone can't make the PC call arbitrary URLs. 404/410 deletes the subscription; unpairing
  deletes all of a phone's subscriptions at once. The VAPID private key stays in
  data/phone/vapid.json and no endpoint returns it.
- "DM me on Discord": the existing bot gets a `dm` command that only ever messages the bot's owner.
- Sending blocks on the network, so callers in the event loop use `notify_soon` (thread pool);
  the Discord DM hops back to the loop with `run_coroutine_threadsafe`.

## ADR-054: Safety must-haves: fixed crisis reply, AI notices, 18+ gate (2026-12-14)
- One module, `backend/nami/safety/`, used by every way to talk to her: text chat and the phone
  (run_chat), live voice transcripts (/api/turns and /api/safety/check), Minecraft chat and
  Discord calls. The crisis reply is a constant, never model output, and the model isn't called.
- Two-layer detection. A local phrase list (strong/soft, with game titles like "Suicide Squad"
  stripped first) works offline. With an OpenAI key, omni-moderation-latest runs on every user
  message (awaited before the model call, a few hundred ms) and decides; if it fails, the local
  list decides. Soft hits never show the card without moderation, to keep gamer talk working.
- Only a monthly counter is stored. The triggering message is not stored in the chat history,
  so it can't resurface as a memory; the fixed reply is, so the next turn has context. The next
  10 prompts carry a "calm and gentle" rule.
- AI disclosure: badge always on, a line at the start of every call, the phone's first message
  of a conversation (30 min gap = new), a reminder every 3 h for everyone (simplest way to meet
  NY + CA), in the app (pure timer, src/safety/aiReminder.ts), phone and Discord.
- 18+ gate as its own screen before the welcome (not a welcome step), because the welcome never
  opens for players who set NAMI up by hand. Month + year; this month 18 years ago doesn't pass
  (day unknown). One answer; under 18 stores only `refused`. `NAMI_AGE_GATE=off` for developers.
- The default "gamer girlfriend" framing in identity.md is unchanged: renaming her role is a
  product decision (business plan proposes "gaming buddy"); the new behaviour rules forbid
  claiming to be human, guilt, secrets and dependency regardless.

## ADR-055: Crash reports and usage counts are opt-in and go through the backend (2026-12-14)
- Local rotating log (data/logs/nami.log) for everyone; "copy diagnostics" for support. Nothing
  leaves the PC unless the player ticks a box AND the build has a destination configured.
- One Sentry client, in the backend. App-window errors (React crash, window errors, WebGL
  context lost) are POSTed to the backend, which reports them, instead of bundling @sentry/react:
  one scrubber (Python, tested), no DSN in the page, no CSP change, no extra JS.
- Aptabase via its documented HTTP API with httpx instead of tauri-plugin-aptabase, so it works
  in the browser dev setup too and the event allow-list lives in one tested place. The Tauri
  shell crash/restart hook waits for PR 9's shell (it starts the backend).
- sentry-sdk is a vendor SDK outside intelligence/providers: allowed because it handles no model
  calls; auto-enabled integrations (incl. OpenAI/Anthropic) are off so prompts can't be attached.

## ADR-056: One language setting drives replies, listening and the UI (2026-12-14)
- Context: idea 9 (more languages). Spanish, Brazilian Portuguese and Japanese first.
- Decision: the backend keeps the language (`data/language.json`, `nami/language.py`). Every
  prompt ends with a fixed "always reply in …" block, so `nami_core/` stays in English and the
  same personality works in every language. Free voice switches Whisper from `base.en` to the
  multilingual `base` and passes the language; live calls pass it to Realtime transcription.
  The UI uses a tiny in-house `t()` (src/i18n, typed keys, tests for missing keys and
  placeholders, a pseudo-language for overflow checks), not a library.
- Voices: Spanish uses Piper `es_ES-sharvard-medium` speaker 1 (female, CC BY 3.0). Piper has no
  female Brazilian Portuguese voice and only one Japanese voice, so those use the Windows voice.
- Language is not country: nothing country-based (crisis lines) may be picked from it.
- Translations are drafts until a native speaker reviews them.

## ADR-057: Mods are pack items; scripts run only in a sandboxed iframe worker (2026-12-14)
- Context: idea 10 (mod support), on top of the Workshop `.namipack` (ADR-036).
- Decision: three new item kinds (`game_profile`, `dialogue_pack`, `script`) with a
  `nami_api` level in the manifest. Data mods are validated with the app's own parsers. Mod
  text reaches the prompt only flattened, fenced and labelled as not instructions, followed by a
  ground-rules block that always comes last. Scripts: one `.js` per item, installed only with
  `allow_scripts` after the player sees the permissions, run in a Worker inside an
  `<iframe sandbox="allow-scripts">` whose CSP has `connect-src 'none'`. Outputs are checked like
  model output (closed enums, length limits, plain text) with cooldowns and a rate limit; a
  watchdog stops stuck workers. Safe mode (switch or `NAMI_SAFE_MODE`) turns all mods off.
- Not done: Python mods (can't be sandboxed in the backend), a public gallery (needs moderation),
  CPU/memory accounting finer than the 3 s watchdog (browsers don't expose it for workers).
- Tauri: the shell's CSP gains `worker-src 'self' blob:` so the sandbox can start its worker.

## ADR-059: Auto performance tiers and a shell-driven auto-updater (2026-12-14)

**Context.** Improvements 3 and 4 of the build plan: NAMI must run on weak laptops without the
player touching settings, and paying players must get fixes without reinstalling by hand.

**Decision (performance).** A pure policy (`avatar/perfPolicy.ts`) with four tiers (High,
Balanced, Low, Battery) replaces the old high/low room switch and its one-way "auto-lowered".
Resolution adapts first inside a tier's range; the tier moves only when resolution can't fix it,
with hysteresis (6 s down, 30 s up, 20 s gap, a failed step up backs off and gives up after two).
Context (game overlay, battery, idle window) caps the tier at once, without hysteresis, and is
never saved; only the measured tier is remembered, per GPU name. Frame caps carry their
remainder so 45 fps on a 60 Hz screen really is 45, not 30.

**Decision (updates).** The desktop shell owns updating (tauri-plugin-updater; Rust only), because
the main window is the backend's page and deliberately has no Tauri access. The backend relays
"update ready" to the UI and "restart now" back to the shell, and refuses during calls and games.
The website answers in Tauri's dynamic format from an R2 manifest, buyers only (licence key
header, same rule as the installer download), with staged rollouts by a random install id. The
updater config is merged into the build only when the public key, private key and update URL are
all set, so unsigned demo builds and the Steam build stay updater-free.

**Alternatives.** Giving the main window the updater's JS API: would hand Tauri commands to a page
served over HTTP. A public update feed: would make the paid installer free to download. Static
`latest.json` on R2 without a function: no buyer check, no staged rollout.
