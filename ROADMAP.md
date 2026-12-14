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
| v4-6 | Timed visemes for Piper/ElevenLabs replies, 5 mouth shapes, formant analysis for calls, gaze habits + micro-saccades (ADR-044) | 🟡 unit-tested, Piper alignments checked on a real voice; ⬜ watched on Tally's VRM; ⬜ ElevenLabs timings live |
| v4-5 | "Hey Nami" wake word in the backend, opt-in, 👂 dot (ADR-045, docs/WAKE_WORD.md) | 🟡 logic + API tested with a fake model/mic; ⬜ train hey_nami.onnx; ⬜ clip accuracy + false wake-ups; ⬜ real mic on Windows; ⬜ push-to-talk hotkey |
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

## NAMI v3.0 — Lifestyle & Immersion (spec 2026-12-13)

Inventory: docs/V3_INVENTORY.md · assets and licences: docs/ASSETS.md.

| Sprint | Scope | Status |
|---|---|---|
| v3-1 Character expression | Central character-state manager, layered body language (posture, idle, gestures), more emotions and gestures, 3D mouth, debug tools | ✅ (VRM tested headless; needs a look on Windows) |
| v3-2 Wardrobe | Outfit catalogue (user's VRoid outfits as separate VRMs or texture sets), change-outfit action and animation, saved outfit | ✅ first version (colour looks + outfit files; no outfit shop yet) |
| v3-3 Interactive bedroom | Furniture (CC0), locations (desk, bed, beanbag, window), sit/lie postures with Quaternius clips, walking between spots, camera framing per spot | ⬜ |
| v3-4 Activities + Chill Mode | Activity scheduler (gaming, drawing, reading, stretching…), Silent/Quiet/Casual/Interactive modes controlling how often she talks first. No guilt, no required engagement | ⬜ |
| v3-4b Music player | Built-in generated stations + your own files, now-playing in her prompt, dances and hums ✅ 2026-12-13; sing mode with her own lyrics ✅ 2026-12-13; still open: a tracks folder, CC-BY attribution, beat-accurate dance clips | 🟡 |
| Everyday helper | Reminders and alarms in her voice ✅, study buddy timer ✅ (2026-12-13); open: Tauri notification plugin, phone reminders (needs the phone app) | 🟡 |
| v3-5 Virtual pet | Fat chaotic black cat: wander/sleep/play/desk-sit states, reacts to Nami. No hunger meters, no death, no punishment | ⬜ |
| v3-6 Scrapbook | Approved memories and moments as a browsable book, linked to the memory system | ⬜ |
| v3-7 Voice + gaming mode | Voice picker and delivery presets; gaming mode (screen share ✅ 2026-12-13, game overlay ✅ 2026-12-13 (see-through on the game ✅), Minecraft co-op ✅ 2026-12-13, commentary, later a controller) | 🟡 |
| v3-8 Integration | OpenAI tool calls mapped to store actions (validated, confirmed when they matter), perf pass on the iGPU, end-to-end tests | ⬜ |

Plan doc features 19-20 (2026-12-13): **character creator** ✅ (👤, ADR-023) and **phone
companion v1** ✅ (📱 home-network page with pairing, ADR-024, docs/PHONE.md). Next for the
phone: push notifications and reminders, voice notes, a native Tauri mobile build and a relay
for use away from home. Next for the creator: Steam Workshop sharing, preset characters,
per-companion memories (today all companions share the same memories of you).

Next after v3-1: the **ChatGPT personality migration** (shared SQLite memory, export importer
with approval, model-id check, spending limits), then v3-2.

Sprint 1 follow-ups (P2): crossed-arms and chin-rest idles (need a desk to lean on);
finger curls for fists and pointing; better palms-up shrug; VRMA clip loader.

## Play together (features 1-5 of the 20-feature plan, 2026-12-13) 🟡

| # | Feature | Status |
|---|---|---|
| 1 | Clip button (buffer, F9 / 🎬 / "clip that", 9:16 MP4 with captions) | ✅ headless-tested; ⬜ fps cost on the iGPU not measured; ⬜ caption styles/frames, tag removal for paid plans (no paywalls yet) |
| 2 | Stream co-host (OBS overlay, Twitch + YouTube chat, filter, rate limit, thanks) | 🟡 filter/parser/rate limit unit-tested, overlay checked headless; ⬜ not run against live Twitch/YouTube (hosts blocked from the cloud); ⬜ follower alerts (EventSub + OAuth); ⬜ overlay lip sync for lines spoken by the main app; ⬜ framing tune in the overlay |
| 3 | Mini-games: Trivia Night, Neon Beat, Neon Eights, "How well do you know me?" | ✅ logic tested, played headless; ⬜ trivia/quiz with a live model |
| 4 | Watch party (tab sound -> local Whisper, scene-change looks, 20-40 s reactions, quiet mode, black-screen warning) | 🟡 needs a live run with NVIDIA/OpenAI vision and real tab audio |
| 1b | Auto-clips (hype meter from chat lines, game moments, her face; post-ready caption .txt; delete) | ✅ unit-tested, auto-clip saved headless; ⬜ tuned on real play sessions; ⬜ loudness from her voice / game audio as a signal; ⬜ AI-picked captions |

| 3b | More games (item 4 of the 7-item list): game reaction profiles for screen watching (8 genres/games, auto-detect + 🎮 pick) and Moonpatch Garden farming mini-game | ✅ unit-tested, menu + garden checked headless; ⬜ live run with NVIDIA/OpenAI vision on real Roblox/Stardew footage; ⬜ garden visible in the 3D room |
| 5 | Achievements + stats + trophy shelf (panel) | ✅; ⬜ Steamworks mirror (Steam build), ⬜ 3D trophy shelf in the room, ⬜ rewards granted by the wardrobe |

## Sharing and coming back (ideas 6-7 of the 10-ideas doc, 2026-12-14) 🟡
- ✅ Room codes (offline long code, visit mode, "get this look" boxes, keep layout) — tested, checked headless (docs/ROOMS.md, ADR-037)
- 🟡 Friend invites + best friends poster: app side done; ⬜ website endpoints (PR 9 site), ⬜ invite field in the welcome screen, ⬜ `nami://` deep links
- ✅ "Our week" recap video (offer card, clips + stats + trophies + diary + Piper narration, 30-60 s) — rendered end to end headless; ⬜ heard with a real Piper voice on the PC; ⬜ music / caption templates; ⬜ longer recaps or tag removal for paid plans (no paywalls yet)

## Sharing: photo mode + "Playing with Nami" status (ideas 3 and 5 of the 10-ideas doc, 2026-12-14) 🟡
- ✅ 📸 Photo mode: pause, poses, faces, orbit camera, filters, frames, 4 sizes, Pictures/NAMI, copy picture, PC wallpaper (Windows), tag (docs/PLAY.md, ADR-040) — checked headless with the placeholder avatar
- ⬜ Check the held poses on the real VRM (the placeholder has no arm bones), and on Windows/WebView2 (copy picture, set wallpaper)
- ⬜ Sticker packs, more frames; tag removal for paid plans (labels only now, no paywall)
- ✅ Discord status ("Playing X with Nami", timer, Get NAMI button, off switch + hide game name) — protocol unit-tested against a fake Discord
- ⬜ Live test with the Discord app on the PC; upload a "nami" Rich Presence art asset; set NAMI_SITE_URL when the site is live

## Luanti, the free Minecraft-like game (2026-12-14) 🟡
- ✅ nami_buddy mod (entity body, HTTP link with token), game switch in the 🕹 panel, one-click mod
  install, same commands/brain/challenges as Minecraft (docs/LUANTI.md, ADR-051)
- ✅ Checked against a real Minetest 5.6.1 server + Minetest Game: join, dance, chop, craft planks
  and a pickaxe, dig, build, walk, fight a test monster, hide (tests/e2e/luanti_e2e.py)
- ⬜ Live test on tally's Windows PC with Luanti 5.15 (VoxeLibre/Mineclonia and Mobs Redo untested)
- ⬜ Her own look in Luanti (uses the game's default character for now)

## Chat vs Nami + Minecraft challenges (ideas 1-2 of the 10-ideas doc, 2026-12-14) 🟡
- ✅ Challenges: build-off from a blueprint set, hide and seek (both ways), protect Nami for a night,
  speedrun buddy with splits, Nami hardcore (game logic unit-tested; API tested with a fake bot)
- ✅ Chat vs Nami votes, `!nami` requests, mean-request refusals, allow-list, cooldowns (unit + API tested);
  overlay vote box checked headless
- ✅ Twitch channel points via the streamer's own public Twitch app (device code sign-in, rewards,
  EventSub WebSocket, refunds), tested against a fake Twitch only
- ⬜ Live run on a real Twitch channel (Affiliate/Partner needed for points; twitch hosts blocked from the cloud)
- ⬜ Challenges in a real Minecraft world (tally's version still unknown)
- ⬜ Chat vs Nami outside Minecraft beyond emotes (room moves, outfits)

## Nami gets better the more people play (skill book, 2026-12-14) 🟡
- ✅ Phase 1: local recipes learned from fail-then-succeed, replayed once on the next failure,
  listed in her prompt; 📘 panel with forget (unit + API tested with a fake bot)
- ⬜ Try phase 1 in a real Minecraft world
- ⬜ Phase 2: opt-in sharing through the sales site (D1 tables, quorum, caps; docs/SKILLS.md); needs tally's OK to deploy
- ⬜ Sandbox replay of shared recipes on a headless test server before publishing

## Discord voice calls (feature 5 of the follow-up list, 2026-12-13) 🟡
- ✅ Own bot account, 🎧 panel, /nami join|leave|ignore-me|listen-to-me, consent notice, wake word + follow-up, hush/leave by voice, RAM-only call text (docs/DISCORD.md, ADR-031)
- ⬜ Live test in a real Discord call on the PC (latency, Whisper accuracy on Discord audio, DAVE)
- ⬜ ElevenLabs voice in Discord (request PCM output), interrupting her when someone talks over her
- ⬜ Mirror her Discord lines on the 3D avatar in NAMI (lip sync)

## 10 ideas doc: post-game coach + Creator Workshop (2026-12-14) 🟡
- [x] Post-game coach: recap card (2 wins + 1 tip), hint-first help, no-spoilers switch (docs/COACH.md)
- [x] Creator Workshop v1: local `.namipack` import/export with file safety + VRM licence checks
- [ ] Live test with a real vision model and game on Windows
- [ ] Online gallery with Report button, then Steam Workshop (design: docs/WORKSHOP.md); paid creator items later

## Offline mode + duo mode (ideas 9 and 4 of the 10-ideas doc, 2026-12-14) 🟡
- [x] Offline brain on the PC (Ollama / llama.cpp), download + speed test in Settings
- [ ] Measure speed on Tally's PC (Settings → Offline mode → Test speed) and pick the default model
- [ ] Offline vision (qwen3.5 reads images) for screen watching without a key
- [x] Duo mode: second companion beside her, turn-taking, own voices, two-person framing
- [ ] Measure duo fps on the PC with two VRMs; partner path-finding and sitting together

## Nami's own voice + phone notifications (improvements 7-8 of the plan doc, 2026-12-14) 🟡
- [x] `own_voice` in voice_config.json: OpenAI custom voice for calls, ElevenLabs clone for replies,
      free local match; licence gate; Settings says which engine speaks (docs/VOICE.md)
- [x] Kokoro as an optional free local voice (download + checksum)
- [ ] Hire the voice actor, sign the contract, record; OpenAI custom-voice access via sales
- [ ] Decide the paid build's free voice (Kokoro/Piper are GPL through espeak-ng)
- [x] Phone notifications: Web Push over Tailscale HTTPS, Discord DM fallback, quiet hours, 6/day
- [ ] Test notifications on a real Android phone and iPhone, Wi-Fi and mobile data

## More languages + mods (ideas 9-10 of the improvements plan, 2026-12-14) 🟡
- [x] Language setting (en/es/pt/ja): reply rule in every prompt, multilingual Whisper, Realtime transcription language
- [x] UI translation system (src/i18n) with key/placeholder tests and a pseudo-language
- [x] Translated: top bar, toolbar, welcome, chat, Settings headings, Mods, pack permissions
- [ ] Translate the other panels (Play, Life, Memory, Everyday, Companions, Phone, Discord, Style tabs, Minecraft, desk/phone pages)
- [ ] Welcome tour headings/texts per language (tour matches English tooltips today; other languages show the tooltip)
- [ ] Native-speaker review of es/pt/ja, including nami_core voice/jokes and config/game_reactions.json
- [ ] Per-language viseme tuning and wake word; test Piper es_ES and Windows pt/ja voices on the PC
- [x] Mods: game_profile, dialogue_pack, sandboxed script mods, permissions screen, safe mode, modkit
- [ ] Mod kinds decor_item, pet, recipe_book (need .glb licence field and the skill book)
- [ ] Active mod list in diagnostics once crash reports exist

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
  DONE 2026-12-13: memory viewer (search, category filter, edit, pin, forget everything; ADR-032).
- M-5 (P2) Personality editor UI with validation + version bump.
- M-6 (P2) Evaluate Letta vs in-house design (ADR-009).
- M-7 (P2) Character state UI + "reset mood"; state influences voice style.
  Done 2026-12-13 (life features 6-10): named moods on her face/body + Life panel. Still open:
  mood -> voice style (Piper speed/ElevenLabs settings), lying-down sleep pose, outfit swaps
  for holidays (needs the wardrobe), illustrated diary entries, a "set_birthday" chat action.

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
- DONE (2026-12-13): Nami plays emulator games while Tally watches (Play a game panel, ADR-012).
  DONE: AI game reactions + game memories, FF7 asks Tally for help, room-checked walking (ADR-013).
  Next: test on Tally's PC with FF7, tune the FF7 hints, an Anthropic vision option.
- G-1 Game-window capture, game detection (✅ 2026-12-13: reaction profiles + auto-detect, ADR-029), spoiler-safe advice toggle,
  contextual reactions with rate limits.

## Sprint 7 — Production release 🟡
- ✅ R-2 Backend frozen with PyInstaller, bundled in the installer, started/stopped by the shell
  (packaging/, ADR-058). ✅ R-4a NSIS installer built by the "Windows installer" workflow.
- ✅ Sales site (website/): Stripe Checkout, licence keys, gated download, account page,
  Plus/Gamer cloud brain with monthly budgets. ✅ Licence gate (docs/LICENSING.md).
- ✅ Plans cover voice, screen looks, game play and Minecraft, with daily/voice shares, rate and
  sharing limits, balance + warnings, free-brain fallback, plan-first welcome (ADR-058 update).
  Phase 2: top-up packs after a month of real usage.
- Open: test the installer on Windows (mic permission, first start); code signing; original
  default avatar; tally's account steps (docs/LAUNCH.md); legal pages filled in.
- R-3 Store keys in Windows Credential Manager instead of .env. R-4b auto-updater.
  R-5 CI on pull requests (pytest, vitest, build, cargo check, smoke). R-6 Security review.
  Lost-key email recovery. Steam build (Steam checkout for plans).
- ✅ First-launch welcome (name, voice, AI brain incl. pasting a key, toolbar tour), skippable,
  reopen from Settings (ADR-033). Next: try it on Tally's PC as a new player.

## Performance mode + auto-updates (improvements 3 and 4 of the build plan, 2026-12-14) 🟡
- ✅ Auto performance tiers (frontend/src/avatar/perfPolicy.ts, tested; Settings → Graphics).
- ⬜ Measure each tier on an Intel integrated-graphics laptop with the debug panel; write the fps
  in docs/RESEARCH.md (nothing measured yet).
- ⬜ "Room lights baked" for the Battery tier (the plan's idea; Battery is Low + 15 fps idle for now).
- ✅ Auto-updater: shell + backend relay + banner + website update service + CI publish (docs/UPDATES.md).
- ⬜ Owner: signing keys, GitHub secrets, `packaging/updater.pub`; then test v0.1.0 → v0.1.1 on Windows.
- ⬜ Install a waiting update when NAMI closes (today "Later" waits for the next start).

## Performance backlog
- P-1 (P0, with D-4) Measure on target hardware; budget: 30+ fps, < 15% CPU
  idle in a call, < 600 MB RAM total.
- P-5 (P2) Code-split three-vrm so the placeholder path loads faster.

## Claude as a brain option (2026-12-14) 🟡
- ✅ Brain picker that sticks (Claude / OpenAI / NVIDIA / offline), Claude model picker, call mode.
- ✅ Claude vision for game play and screen watching; calls with Claude via speech-to-text.
- ⬜ Live test on Tally's PC with their Claude key (cloud container makes no real API calls).
- ⬜ Measure call reply time with Claude (speech-to-text + Claude + Piper); not measured yet.

## Safety must-haves + crash reporting (improvements 1-2 of the build plan, 2026-12-14) 🟡
- ✅ Crisis protocol (phrases + OpenAI moderation, fixed 988 card, monthly count), AI badge and
  3-hourly reminder (app, phone, Discord), 18+ gate, persona rules. docs/SAFETY_PROTOCOL.md.
- ✅ Local log + copy diagnostics; opt-in Sentry crash reports and Aptabase usage counts via the backend.
- ⬜ Lawyer review of the protocol and age gate (checklist §5, [R]).
- ⬜ With PR 9: /moderations route on the plan proxy, website safety.html, "I am 18+" at checkout,
  Tauri shell restarts a crashed backend and reports it.
- ⬜ Create the Sentry + Aptabase projects and put NAMI_SENTRY_DSN / NAMI_APTABASE_KEY in release builds.
- ⬜ Tune moderation thresholds and the phrase list on real (anonymous) false-alarm reports.

