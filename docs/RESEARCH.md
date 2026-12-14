# Research notes (Sprint 0, checked 2026-12-13)

Maintenance data from the GitHub API on 2026-12-13 (stars, last push,
licence). Package versions from npm / PyPI the same day. Re-check before
depending on anything new.

## Open-source projects

| Project | Licence | Activity | What it is | Verdict for NAMI |
|---|---|---|---|---|
| **Open-LLM-VTuber** | Backend MIT (v1.2); frontend moved to the *Open-LLM-VTuber License 1.0* (non-commercial free, commercial use needs a licence); backend expected to follow | ~15k★, last push May 2026 | Full voice-companion stack: Live2D avatar, many ASR/TTS/LLM backends, Letta memory, MCP tools | **Reference, don't fork.** Live2D-only (we want 3D/VRM), licence is moving to restrictive terms, Python WebSocket pipeline duplicates what Realtime gives us. Useful ideas: interruption handling, Letta integration, MCP tool wiring. |
| **LiveKit Agents** | Apache-2.0 | ~15.6k★, active (Dec 2026) | Framework for realtime voice agents over LiveKit WebRTC, plugins for STT/LLM/TTS and Realtime models, turn detection | **Later.** Strong choice if we need a cascaded pipeline, multi-device, or phone. Requires a LiveKit server (self-host or cloud) — extra infra for one local user today. |
| **Pipecat** | BSD-2-Clause | ~17.8k★, active | Python pipeline framework for voice/multimodal agents; many transports and services | **Most likely path for the cascaded (STT→LLM→TTS) adapter** (ElevenLabs voice + Claude brain), backlog V-8. |
| **Letta** | Apache-2.0 | ~25.7k★, active (Oct 2026) | Stateful agents with self-editing memory blocks | **Evaluate in Sprint 3** against a simple SQLite + embeddings design. Adds a server and an agent loop; may conflict with our "personality file is the source of truth" rule. |
| **three.js** | MIT | ~121k★, active; v0.187 | 3D engine | **Use.** |
| **three-vrm** (pixiv) | MIT | ~2.3k★, active; v3.6.1 | VRM 0.x/1.0 loader, expressions, look-at, spring bones, MToon | **Use.** Core of the avatar engine. |
| **Silero VAD** | MIT | ~10.9k★, active | Small neural VAD (ONNX) | **Not needed now** — Realtime's semantic VAD runs server-side. Needed for the cascaded pipeline or local wake/barge-in; `@ricky0123/vad-web` (v0.0.31) runs it in the browser. |
| **whisper.cpp** | MIT | ~56k★, active | Local Whisper inference (CPU/GPU) | **Later**, for an offline/privacy mode. On modest laptops, small/base models are near-realtime but quality and latency trail cloud STT. |
| **Tauri** | Apache-2.0/MIT | ~114k★, active; CLI 2.13 | Native shell using the OS WebView | **Use** for the desktop app (WebView2 on Windows). |

Lip sync options looked at: amplitude/band-energy (chosen for Sprint 1),
MFCC-based viseme matching (wLipSync-style, browser-capable), Rhubarb
(offline, needs full audio — unsuitable for streaming). Viseme upgrade is
Sprint 4.

## AI APIs (verified against current docs / SDK types)

- **OpenAI Realtime** — `POST /v1/realtime/client_secrets` mints `ek_…`
  secrets (10–7200 s, session config embedded); WebRTC SDP exchange at
  `POST /v1/realtime/calls` with `Content-Type: application/sdp`; events on
  data channel `oai-events`. Models listed: `gpt-realtime-2.1`,
  `gpt-realtime-2.1-mini` (also `gpt-realtime-2`, deprecated, shutdown
  2027-06-01). Voices: alloy, ash, ballad, coral, echo, sage, shimmer, verse,
  marin, cedar (docs recommend marin/cedar). Turn detection `server_vad` /
  `semantic_vad` with `create_response` and `interrupt_response`. Event names
  checked against `openai` npm 7.74 type definitions.
- **Anthropic Messages API** — `anthropic` Python SDK 2.20. Default
  `claude-opus-5-5` (thinking always on; depth via `output_config.effort`,
  default `medium`; we use `low` for chat latency). Structured output via
  `output_config.format` (JSON schema). Refusal fallback via beta
  `server-side-fallback-2026-07-01` + `fallbacks: "default"`.
- **OpenAI Responses API** — `openai` Python SDK 3.68, `text.format` JSON
  schema with `strict`. Default chat model id `gpt-5.4-mini` taken from the
  models overview; **not verified against a live account** — confirm in your
  account and override with `NAMI_OPENAI_CHAT_MODEL`.
- **ElevenLabs** — SDK 2.82 on PyPI. Not integrated yet (cascaded pipeline).

## Hardware considerations (modest Windows PC, integrated graphics)

- Rendering: cel-shaded low-poly scene, no shadows/post-processing, ~60 draw
  calls, adaptive pixel ratio (1.5× → 0.6×). In a software-rendered
  (SwiftShader, CPU-only) headless Chrome in CI the scene held ~33 fps at
  0.75× — real iGPUs should do better, but this is **not yet measured on
  Windows hardware** (backlog P-1).
- Audio/AI: all heavy inference is in the cloud for the MVP; local CPU work
  is WebRTC + a 1024-point FFT per frame.
- Memory: Chromium/WebView2 + three.js typically a few hundred MB; Python
  backend ~100 MB.

## Licensing notes

- Our code: choose a licence before publishing (not decided; backlog R-1).
- VRM models carry per-model licences in their metadata (VRM Public License
  or custom). `.vrm` files are git-ignored; `scripts/fetch_avatar.py` only
  pulls collections the registry marks CC0 (Polygonal Mind 100Avatars).
- Placeholder art (room posters, CRT screen, icon) is generated in code —
  original, no third-party IP.
- API terms: OpenAI and Anthropic usage policies apply to companion/romance
  content; the personality file keeps romance PG-13 and includes wellbeing
  rules.


## Game play (2026-12-13)
- OpenAI image input on the Responses API: `input_image` with a base64 data URL and `detail`
  (low/high/original/auto); developers.openai.com/api/docs/guides/images-vision (read 2026-12-13).
- gpt-6.2-sol accepts text + image input, supports structured outputs on v1/responses,
  rejects reasoning effort `none` (we send `low`); $2 / $10 per 1M tokens
  (developers.openai.com/api/docs/models/gpt-6.2-sol, read 2026-12-13).
- ePSXe default keyboard: arrows, Cross Z, Circle X, Square S, Triangle D, L1 W, R1 E, L2 Q,
  R2 R, Start V, Select C (gamestone.co.uk ePSXe guide; the guide notes it may be dated, so
  the Play panel has a button check). DuckStation/PCSX2 defaults are best-known values and
  editable in the panel; not verified on Tally's PC.

## 2026-12-13: NVIDIA free tier for vision, local speech-to-text
- build.nvidia.com page for nvidia/nemotron-3.5-super-vl-120b-a12b: OpenAI-compatible at
  integrate.api.nvidia.com/v1, `image_url` content parts, thinking via
  `chat_template_kwargs.enable_thinking`, free endpoint available, no rate figures given.
- docs.nvidia.com NIM "Get started with Nemotron 3.5 Super VL": base64 data URLs for local images;
  reasoning off example with max_tokens 1024; json_schema+images not covered.
- PyPI faster-whisper 1.2.1 (MIT): ctranslate2 4.9.3 / onnxruntime 1.32.0 have cp313 win_amd64
  wheels; av and tokenizers abi3 wheels. Models download from Hugging Face on first use
  (blocked in the cloud container, so not run here).

## 2026-12-13: screen watching
- MDN getDisplayMedia (read 2026-12-13): needs transient user activation (else InvalidStateError),
  so the picker opens straight from the 🖥 click before any fetch; `audio` defaults to false.
  The page doesn't cover stopping: we rely on the standard MediaStreamTrack `ended` event
  (checked in headless Chromium only).
- Vision calls reuse the shapes checked above (NVIDIA image_url data URLs with thinking off;
  OpenAI Responses input_image with detail "low" + json_schema). Not live-tested here (NVIDIA
  host blocked from the cloud container); verified with a fake looker in headless Chromium.

## 2026-12-13: Minecraft
- npm registry: mineflayer 4.39.1 (MIT, node >=22; lib/version.js testedVersions 1.8.8-26.1),
  mineflayer-pathfinder 2.4.5, mineflayer-collectblock 1.6.0, prismarine-item, vec3 (MIT).
- Modrinth "OfflineLAN": Open to LAN has online mode on (players must authenticate); the mod adds
  a toggle (Fabric, 1.14-26.4). So an offline bot can't join a vanilla LAN world.
- minecraft.wiki Version_manifest.json + Client.json: piston-meta.mojang.com/mc/game/version_manifest_v2.json,
  versions[].url -> downloads.server.{sha1,url}, javaVersion.majorVersion. Mojang hosts are blocked
  from the cloud container, so the server script wasn't run here.
- Tested with flying-squid 1.12.0 (Node test server, 1.20.4): join, chat both ways, emotes,
  failure handling. flying-squid doesn't send other players' entities or valid dig sounds, so
  following, mining, fighting and building are NOT verified in a real world yet.

## 2026-12-13: Play together (clips, co-host, watch party)
- Twitch chat (dev.twitch.tv/docs/chat/irc): TLS IRC at irc.chat.twitch.tv:6697, `CAP REQ
  twitch.tv/tags twitch.tv/commands`, USERNOTICE msg-id sub/resub/subgift/submysterygift/raid,
  msg-param-displayName only on raids. The docs require a user token; anonymous read-only login
  (`NICK justinfan12345`, any PASS) is a long-standing community convention (discuss.dev.twitch.tv
  "Anonymous connection to Twitch chat"), not documented. If it stops working, add an OAuth token.
  Twitch recommends EventSub for new work; follows are only in EventSub (not built).
- YouTube (developers.google.com/youtube/v3/docs/liveChatMessages/list): public live chats can be
  read with an API key; `liveChatId` from videos.list part=liveStreamingDetails ->
  activeLiveChatId; responses carry nextPageToken and pollingIntervalMillis (we wait at least 12 s).
- Neither host is reachable from the cloud container: only the parser/filter/rate limit are tested.
- MediaRecorder WebM (VP8/Opus) pieces + ffmpeg concat demuxer -> libx264/AAC MP4, checked here with
  ffmpeg 6 and headless Chromium (540x960, 29.3 s, h264 + aac). imageio-ffmpeg is an optional source
  of an ffmpeg binary on Windows (not added as a dependency yet).
## 2026-12-13: Outfits, moves, decorating, pets
- @pixiv/three-vrm-animation 3.6.1 (MIT; npm view + installed `types/`): `VRMAnimationLoaderPlugin`
  for GLTFLoader puts `gltf.userData.vrmAnimations`; `createVRMAnimationClip(vrmAnimation, vrm)`
  returns a THREE.AnimationClip on the normalized bones. No .vrma file was available here to play,
  so the file path is untested; the procedural moves are checked by screenshots.
- VRoid material names on the user's model (read in headless Chromium): `N00_010_01_Onepiece_00_CLOTH_01/02`,
  `N00_002_03_Tops_01_CLOTH_01..04`, `N00_008_01_Shoes_01_CLOTH_01/02`; MToon `litFactor` /
  `shadeColorFactor` uniforms are what the looks tint.
- Not measured: fps of the new rooms on an integrated GPU (the cloud browser is software-rendered).

## 2026-12-13: character creator + phone page
- Realtime voices: installed openai 3.68.0 SDK type literal for realtime output voice is
  alloy, ash, ballad, coral, echo, sage, shimmer, verse, marin, cedar (companions pick from these).
- VRM licence fields: installed @pixiv/types-vrmc-vrm-1.0 `Meta.d.ts` (avatarPermission,
  commercialUsage, allowRedistribution, modification, creditNotation, allowExcessively*) and
  @pixiv/types-vrm-0.0 `Meta.d.ts` (allowedUserName, commercialUssageName, licenseName,
  violentUssageName, sexualUssageName). GLB layout: 12-byte header + JSON chunk (type 0x4E4F534A).
- uvicorn 0.56 `Server.serve()` wraps `_serve()` in `capture_signals()`; the phone server
  overrides it so it can run inside the main event loop without taking Ctrl+C.
- Starlette 1.10 here: startup hooks are via `lifespan` (used to restart the phone server).
- npm `qrcode` 1.5.4 (MIT) for the pairing QR, loaded only when the phone panel shows a code.
- Phone page tested in headless Chromium with iPhone 13 emulation against the real backend
  (mock provider): pair from the QR link, send, history after reload. NOT tested on a real
  phone, on Windows Firewall, or over Tailscale.

## 2026-12-13: Discord voice calls
- npm registry: discord.js 14.28.1, @discordjs/voice 0.19.2 (node >=22.12; depends on
  @snazzah/davey for DAVE E2EE, prebuilt for win32-x64), prism-media 1.3.5 (peer opusscript ^0.0.8,
  so opusscript is pinned to 0.0.8, pure JS: no build tools on Windows). generateDependencyReport():
  native aes-256-gcm, davey 0.1.12, opusscript 0.0.8.
- @discordjs/voice README: audio receive works but "is not documented by Discord so stable support is
  not guaranteed". d.ts: daveEncryption defaults to true; receiver.subscribe with EndBehaviorType.AfterSilence.
- Discord requires DAVE for calls since March 1, 2026 (discord.com/blog/bringing-dave-to-all-discord-platforms;
  May 2026 "every voice and video call is end-to-end encrypted").
- Discord Developer Policy: no self-bots; don't collect user data without consent -> she announces
  herself, offers /nami ignore-me and stores no audio.
- Verified here: Opus encode->decode round trip, raw 48 kHz PCM -> Opus resource without ffmpeg,
  bot exits cleanly without a token and reports a network error with a fake one. discord.com is
  blocked from the cloud container, so joining a real call is NOT verified yet.
## Electron for the see-through overlay (checked 2026-12-13)
- npm registry: electron latest 45.7.0, engines node >= 22.12.0. Pinned 45.7.0 in desk-overlay.
- Docs at tag v45.7.0 (docs/api/browser-window.md, structures/base-window-options.md,
  tutorial/custom-window-styles.md): `transparent`, `backgroundColor` "#00000000",
  `setAlwaysOnTop(flag, level)`, `setIgnoreMouseEvents(ignore[, options])`, `focusable: false`
  implies skipTaskbar on Windows, and "transparent windows are not resizable".
- Electron 45's package downloads its binary on first run (index.js -> install.js), not in
  postinstall; the launcher runs install.js itself during "installing".
- Tried here: the window under Xvfb (swiftshader) loads /desk, connects to the mirror stream,
  and capturePage() has alpha 0 around her. Not tried on Windows over a real game yet.
## Creator Workshop formats (checked 2026-12-14)
- Installed @pixiv/types-vrmc-vrm-animation-1.0 3.6.1 (VRMCVRMAnimation.d.ts): the extension holds
  specVersion, humanoid, expressions, lookAt only. VRMA has NO licence/meta fields, so packs need
  the creator's own declaration for moves. VRM licence fields: as already recorded for vrm_meta.py.
- Steamworks docs (partner.steamgames.com/doc/features/workshop/implementation, fetched copy dated
  2026-10-27): ISteamUGC CreateItem -> CreateItemResult_t (m_nPublishedFileId,
  m_bUserNeedsToAcceptWorkshopLegalAgreement); StartItemUpdate + SetItem* + SubmitItemUpdate;
  items hidden until the legal agreement is accepted; SubscribeItem / ItemInstalled_t /
  GetItemInstallInfo for the install path; file type k_EWorkshopFileTypeMicrotransaction is for
  curated items the developer may adopt. Design only: nothing calls Steam.
- FBX magic: binary files start with "Kaydara FBX Binary  \0"; ASCII FBX starts with "; FBX".


## 2026-12-14: Offline mode (Ollama)
- docs.ollama.com/api/chat: POST /api/chat fields model, messages, format, think, stream (default true),
  keep_alive, options {num_predict, temperature, num_ctx, ...}; response message.content, eval_count,
  eval_duration, prompt_eval_count, prompt_eval_duration, load_duration, total_duration (nanoseconds).
- docs.ollama.com/capabilities/structured-outputs: a JSON schema goes in `format`; also works through
  the OpenAI-compatible API via response_format. docs.ollama.com/api/openai-compatibility: local base
  http://localhost:11434/v1, API key ignored.
- github.com/ollama/ollama/issues/14645: `format` ignored for qwen3.5 when think=false on some versions
  (disputed which version fixes it) -> NAMI accepts plain text too.
- ollama.com/library/qwen3.5:4b: ~4.0 GB download (3.3 GB model + 676 MB vision projector), tags
  0.8b/2b/4b/9b/27b/35b/122b, capabilities vision/tools/thinking. popularai.org "Best CPU-only local
  LLMs in 2026" picks qwen3.5:4b as the CPU starting point; it gives no measured speeds.
- NOT measured: ollama.com, registry.ollama.ai and huggingface.co are blocked from the cloud container,
  so no model ran here. Speed on Tally's PC is unknown until "Test speed" is pressed there.

## 2026-12-14: Duo mode
- No external APIs. Checked in a headless browser (swiftshader, mock brain): two avatars framed
  together, the partner moved to her left when her right was blocked, the listener's head turned
  toward the talker (-0.42 rad), chat bubbles named "Kiri:" then "Nami:" when Kiri was addressed.
  Swiftshader fps says nothing about a real GPU: measure duo fps on the PC in the debug panel.


## Discord Rich Presence over local RPC (checked 2026-12-14)
- Source: github.com/discord/discord-api-docs main, developers/topics/rpc.mdx and
  developers/events/gateway-events.mdx (discord.com itself is blocked from the cloud container).
- IPC path: Windows `\\?\pipe\discord-ipc-{n}`; Linux/macOS `$XDG_RUNTIME_DIR`, `$TMPDIR`,
  `$TMP`, `$TEMP`, `/tmp` + `/discord-ipc-{n}`. Frames: little-endian opcode + length, JSON body.
  Opcodes 0 HANDSHAKE `{"v":1,"client_id":...}` (answered by a FRAME with evt READY), 1 FRAME,
  2 CLOSE, 3 PING, 4 PONG.
- `SET_ACTIVITY` args `{pid, activity}`; types Playing/Listening/Watching/Competing only.
  Activity fields used: details, state, timestamps.start (ms), assets.large_image/large_text,
  buttons (max 2, label 1-32 chars, url 1-512), `status_display_type` 2 = member list shows
  "Playing {details}". The header name is the Discord application's name. External image URLs
  are allowed for assets; we use an uploaded asset key "nami" (shows nothing if not uploaded).
- Not run against a real Discord client (none in the container); tested with a fake pipe that
  speaks the same framing.


## 2026-12-14: Twitch channel points for Chat vs Nami
- dev.twitch.tv/docs/authentication/getting-tokens-oauth: Device Code Grant Flow. POST
  id.twitch.tv/oauth2/device (client_id, scopes) -> device_code, user_code, verification_uri,
  interval, expires_in; poll POST id.twitch.tv/oauth2/token with grant_type
  urn:ietf:params:oauth:grant-type:device_code; 400 "authorization_pending" until approved. Public
  clients: no client secret; refresh tokens are one-time use, 30-day inactive expiry.
- dev.twitch.tv/docs/eventsub/reference/channel-points: channel.channel_points_custom_reward_redemption.add
  v1, condition broadcaster_user_id (+ optional reward_id), scope channel:read:redemptions or
  channel:manage:redemptions; event has id, user_login, user_name, user_input, status, reward{id,title,cost,prompt}.
- dev.twitch.tv/docs/eventsub/websocket-reference: session_welcome with payload.session.id and
  keepalive_timeout_seconds; must subscribe within 10 s; session_reconnect gives reconnect_url (use as is).
- dev.twitch.tv/docs/api/reference/eventsub: POST helix/eventsub/subscriptions with transport
  {method: websocket, session_id}, user token required; 202 accepted, 409 already exists.
- dev.twitch.tv/docs/api/reference/channel-points: POST helix/channel_points/custom_rewards
  (title, cost, prompt, is_user_input_required, global cooldown fields; 403 if not affiliate/partner;
  50 rewards max); PATCH .../custom_rewards/redemptions?id&broadcaster_id&reward_id {status:
  FULFILLED|CANCELED}; only the app that created the reward may update its redemptions.
- websockets 17.4 on PyPI (BSD-3). Twitch hosts are blocked from the cloud container: tested
  only against a fake Twitch in tests/backend/test_challenges_chatvote.py.


## 2026-12-13: packaging and the sales site
- Stripe webhooks (docs.stripe.com/webhooks, read 2026-12-13): `Stripe-Signature` has `t` and one
  or more `v1` entries plus unsigned debug entries (`v0`, `secret`, `destination`, `payload`) in any
  order; signed payload = `<t>.<raw body>`, HMAC-SHA256 with the `whsec_` secret, constant-time
  compare, libraries default to 5 minutes tolerance. Duplicate deliveries: track event ids.
- Stripe Checkout Sessions create (docs.stripe.com/api/checkout/sessions/create, 2026-12-13): form
  encoded, `mode` payment|subscription, `line_items[i][price|quantity]`, `success_url`,
  `cancel_url`, `client_reference_id`, `customer`, `customer_creation` (payment mode only),
  `subscription_data`, `metadata`, `allow_promotion_codes`, `automatic_tax`. Example header
  `Stripe-Version: 2026-11-18.endive` (pinned in wrangler.toml). Subscription period end read from
  the subscription or, on newer versions, its first item.
- Tauri 2 resources (v2.tauri.app/develop/resources): object form maps source → target;
  `"dir/"` copies recursively; resolve with `app.path().resolve(.., BaseDirectory::Resource)`.
  Sidecar page (v2.tauri.app/develop/sidecar) read; not used (one-folder backend instead).
- Cloudflare Pages Functions config (developers.cloudflare.com/pages/functions/wrangler-configuration):
  `pages_build_output_dir`, `[[d1_databases]]` binding, `[vars]`; local `wrangler pages dev`
  with local D1. wrangler 4.x installed from npm; e2e run locally 2026-12-13 (10 checks).
- Python licences of the frozen backend listed from package metadata: all permissive except
  piper-tts (GPL-3.0, excluded) and PyAV's bundled FFmpeg (libx264/libx265 in `av.libs`, GPL;
  replaced by a stub, faster-whisper only uses it for files).

## 2026-12-14: plan voice relay and caps
- OpenAI Realtime client secrets (developers.openai.com API reference, read 2026-12-14):
  `POST /v1/realtime/client_secrets` body `{expires_after: {anchor: "created_at", seconds 10–7200},
  session}`, answers `{value, expires_at, session}`; realtime sessions accept `max_output_tokens`
  (1–4096 or "inf"). The website mints these and keeps `value` server-side.
- `POST /v1/realtime/calls/{call_id}/hangup` (API reference, 2026-12-14) ends a SIP or WebRTC call;
  for WebRTC the call id comes from the `Location` header of `POST /v1/realtime/calls`. That's why
  the site relays the SDP offer: it learns the id without trusting the app.
- Realtime guide ("Realtime conversations", 2026-12-14): "The maximum duration of a Realtime
  session is 60 minutes." The site caps billing per call at 60 minutes.
- Voice cost per minute ($0.03 for gpt-realtime-2.1-mini incl. transcription) is an estimate from
  the AI-usage plan, not measured; LAUNCH.md asks to check it against the first bill.
- website e2e: 16 checks (screen look with a picture, plan voice mint/relay/tick/hang-up, rate
  limit, chargeback revoke) on the local Cloudflare runtime.

## 2026-12-14: auto performance mode + auto-updater
- tauri-plugin-updater 2.14.1 (crate source read, Cargo.lock): `UpdaterBuilder::header()` headers
  are sent on the check and copied into `Update.headers` for the download; HTTP 204 = no update;
  dynamic response = `{version, notes?, pub_date? (RFC 3339), url, signature}`; target string on
  Windows is `windows`; `on_before_exit` runs before the installer exits the app on Windows;
  `restart_after_install` defaults to true; the plugin config needs `pubkey` + `endpoints`, so
  the shell registers the plugin only when that config exists.
- Tauri CLI 2.13.1 `tauri build --help`: `-c/--config` can be given several times and merges in
  order (used for release + updater configs).
- `tauri signer generate/sign` (CLI 2.13.1) made a throwaway key for the local test only.
- three-vrm 3.6 `VRM.update` = `VRMCore.update` + node constraints + spring bones + materials;
  the half-rate hair path calls the same parts with spring bones every other frame.
- Battery Status API (`navigator.getBattery`) and `WEBGL_debug_renderer_info` are used as
  optional: missing → no battery cap / first guess "unknown GPU" (Balanced, warm-up decides).
- Not measured: fps per tier. In the cloud container (SwiftShader software rendering) Auto chose
  Low then Battery after the warm-up; that says nothing about real GPUs.

- Resend send email (resend.com/docs/api-reference/emails/send-email, read 2026-12-14): `POST
  https://api.resend.com/emails`, Bearer key, JSON `from`, `to`, `subject`, `text`/`html`;
  `Idempotency-Key` header (24 h). OpenAI moderation guide (2026-12-14): `POST /v1/moderations`
  `{model: "omni-moderation-latest", input}`, free to use.
## 2026-12-14: wake word, timed lip sync
- livekit-wakeword 2.1.4 on PyPI (Apache-2.0, Python >= 3.11; core deps numpy + onnxruntime;
  `[listener]` adds PyAudio, `[train]` adds torch etc.). Read the installed package:
  `WakeWordModel(models=[path])`, `.predict(int16_or_float_mono) -> {name: score}` (80 ms = 1280
  samples at 16 kHz per step, any length accepted), `.reset()`. Models need a `chunk` input
  (v2 streaming); v1/openWakeWord models are refused. NOTICE: source and model weights Apache-2.0;
  models trained partly on synthetic speech. Training needs LiveKit Cloud (LiveKit Inference TTS)
  and a CUDA GPU or Apple silicon; terms of that speech for commercial models not yet checked.
- sounddevice (MIT) for the microphone instead of PyAudio: Windows/macOS wheels bundle PortAudio,
  so no compiler; imported lazily because Linux CI has no PortAudio.
- piper-tts 1.9.1 (installed): `PiperVoice.load(..., include_alignments=True)` patches the model in
  memory (needs `onnx`, the `[alignment]` extra) and `synthesize(text, include_alignments=True)`
  yields one AudioChunk per sentence with `phonemes` and `phoneme_alignments`
  (phoneme, num_samples). Checked on the en_US-amy-low voice: alignments came back and add up to
  the audio length exactly (4.784 s for a 3-sentence line).
- ElevenLabs `POST /v1/text-to-speech/{voice_id}/with-timestamps` (docs read 2026-12-14): JSON
  `audio_base64` + `alignment` / `normalized_alignment` with `characters`,
  `character_start_times_seconds`, `character_end_times_seconds`. Same price as plain TTS.
  Not called live (no key in the cloud); tested with a fake transport.

## Claude everywhere (2026-12-14)
- claude-api skill reference (model table cached 2026-11-03): ids `claude-opus-5-5` ($4/$20, cache
  read $0.20), `claude-sonnet-5-5` ($2/$10, cache read $0.10), `claude-haiku-5-5` ($0.10/$0.50 up to
  100K-token prompts). Opus 5.5: `thinking` disabled/budget_tokens -> 400, effort default medium,
  forced tool_choice any/tool -> 400, no prefill; `fallbacks: "default"` with beta
  `server-side-fallback-2026-07-01`.
- Images: `{"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":...}}` in the
  user content (Python README). `usage.input_tokens` excludes `cache_read_input_tokens`, so NAMI
  adds them back before the spend ledger subtracts cached tokens.
- Installed SDK: anthropic 2.20.0 (backend/uv.lock). No live call made from the cloud container.

## Skill book (2026-12-14)
- Voyager: An Open-Ended Embodied Agent with Large Language Models, Wang et al., arXiv 2305.16291
  (NeurIPS 2023), checked at arxiv.org/abs/2305.16291: an ever-growing skill library of verified
  skills, retrieved for new tasks, is what drives its improvement, with no model retraining. NAMI
  keeps the library idea but stores closed-set commands instead of executable code (ADR-042).
- No new dependencies. The sharing server is design only; nothing was checked against live
  Cloudflare D1 because nothing was built for it.

## 2026-12-14: Luanti (free Minecraft-like game) for Nami
- luanti.org downloads: latest Windows build 5.15.1 (sourceforge mirror lists luanti-5.15.1-win64.zip).
  docs.luanti.org/for-players/migrate-portable-data: since Dec 2025 Windows ships as an installer
  (`luanti-5.XX.X.exe`), user data no longer in the program folder; config is still `minetest.conf`,
  folders mods/, worlds/, games/. Exact Windows user-data path isn't documented: the game's
  About > "Open User Data Directory" shows it. NAMI guesses %APPDATA%\Luanti etc. and asks otherwise.
- docs.luanti.org/for-players/installing-mods: new mods are off per world; enable via world
  Configure/Select Mods (`load_mod_<name>` in world.mt).
- docs.luanti.org/for-creators/api/http-api: `core.request_http_api()` (call from init.lua, keep it
  local), `fetch(req, callback)`, req fields url/method/data/extra_headers/timeout; result
  completed/succeeded/timeout/code/data. Mod must be in `secure.http_mods` (or trusted_mods);
  engine needs cURL (Windows builds have it).
- Options compared for "an AI player in Luanti": (a) a client-protocol bot: no maintained library
  like Mineflayer exists, the protocol changes between versions; (b) Miney (pypi, Python) talks to
  a mod through files and only scripts the world, it adds no character; (c) **a server-side mod
  with an entity body, linked to NAMI over the HTTP API** (what NPC mods do). Picked (c): works in
  singleplayer, same on Windows, no extra install, nothing to sign in.
- Licences: Luanti engine LGPL-2.1, artwork mostly CC BY-SA 3.0 (docs.luanti.org/about/luanti).
  VoxeLibre code GPLv3+, media CC BY-SA 3.0/4.0/CC0 (libregamewiki). Our mod ships no art: it uses
  the running game's own `character.b3d`/`character.png` (player_api / mcl_player) at runtime.
  No Minecraft assets anywhere.
- Tested here against Ubuntu's minetest-server 5.6.1 + Minetest Game (the oldest version the mod
  supports); not yet on Luanti 5.15 or on Windows, and not with VoxeLibre/Mineclonia or a mobs mod
  (a test-only monster entity stood in for one).

## 2026-12-14: Nami's own voice and phone notifications
- developers.openai.com/api/docs/guides/custom-voices: recording-based custom voices are for
  eligible customers (contact sales). Consent recording (fixed phrase) to POST
  /v1/audio/voice_consents → consent id; sample (≤60 s, ≥5 s speech, ≤10 MiB; mpeg/wav/ogg/aac/
  flac/webm/mp4) to POST /v1/audio/voices → `id`. Realtime: `session.audio.output.voice = {"id": ...}`
  with gpt-realtime-2.1-mini, set before the first audio response. Not compatible with Zero Data
  Retention; 20 voices per organisation. Prompt-made voices only work in GPT-Live.
- kokoro-onnx 0.6.1 (MIT, PyPI) depends on phonemizer (GPL-3.0) and espeakng-loader 0.2.4 (MIT
  wrapper that ships libespeak-ng, GPL-3.0; checked the installed wheel). Model files from
  github.com/thewh1teagle/kokoro-onnx release model-files-v1.0: kokoro-v1.0.int8.onnx (92,361,271
  bytes, sha256 6e742170…) and voices-v1.0.bin (28,214,398 bytes, sha256 bca610b8…). API:
  `Kokoro(model, voices).create(text, voice, speed, lang) -> (float32 samples, 24000)`. Measured in
  the container: load 0.5 s; 3.6 s of audio in 0.9 s on 4 cores.
- misaki 0.9.4 (Apache-2.0) also pulls phonemizer-fork + espeakng-loader for its English extra.
- pywebpush 2.5.0 (MPL-2.0; deps py-vapid 1.9.6 MPL-2.0, http-ece, cryptography, requests,
  aiohttp): `webpush(subscription_info, data, vapid_private_key, vapid_claims={"sub"}, ttl, timeout,
  headers)`; raises WebPushException with `.response`; 404/410 mean the subscription is gone.
  Encryption checked in tests/backend/test_phone_push.py by decrypting with http_ece.
- tailscale.com/kb/1153/enabling-https: enable MagicDNS + HTTPS in the admin console (publishes
  machine names in the CT log); Let's Encrypt certs last 90 days; files from `tailscale cert` are
  not renewed by tailscaled. github.com/tailscale/tailscale cmd/tailscale/cli/cert.go:
  `tailscale cert [--cert-file f] [--key-file f] <domain>`; valid domains are `CertDomains` in
  `tailscale status --json`.
- Apple web push (iOS/iPadOS 16.4+): only for web apps added to the Home Screen; permission must be
  requested from a user gesture; every push must show a notification.
- Headless Chromium in the container registers the service worker but has no push service
  ("push service not available"), so delivery to a real phone is untested.

## 2026-12-14: safety must-haves and crash reporting
- OpenAI moderation: installed openai 3.68.0 SDK types. `AsyncModerations.create(input, model)`;
  `ModerationModel` = omni-moderation-latest | omni-moderation-2024-09-26 | text-moderation-*;
  `results[0].categories` / `category_scores` have self_harm, self_harm_intent,
  self_harm_instructions (plus harassment, hate, illicit, sexual, violence...). Free per OpenAI's
  moderation guide (developers.openai.com/api/docs/guides/moderation). Thresholds (intent or
  instructions >= 0.5, self_harm >= 0.7, or any self-harm category flagged) are our choice,
  untuned on real data.
- Helplines (search 2026-12-14): US 988 Suicide & Crisis Lifeline (call or text 988); Samaritans
  116 123 free 24/7 UK and Ireland; findahelpline.com for other countries; Childline 0800 1111
  (UK, under 19) on the under-18 screen.
- sentry-sdk 3.1.0 (PyPI, MIT, 2026-12-10). 3.x replaced send_default_pii /
  include_local_variables with `data_collection` (user_info, cookies, http_headers, http_bodies,
  url_query_params, stack_frame_variables, frame_context_lines, ...), checked in the installed
  package (sentry_sdk/_types.py DataCollectionUserOptions). We also pass
  auto_enabling_integrations=False, max_breadcrumbs=0, before_send/before_breadcrumb.
- Aptabase: HTTP API copied from aptabase-js packages/shared.ts (main, 2026-12-14): POST
  https://{us|eu}.aptabase.com/api/v0/event, header App-Key (format A-US-xxxx / A-EU-xxxx), JSON
  {timestamp, sessionId, eventName, systemProps{locale,isDebug,appVersion,sdkVersion}, props}.
  The Aptabase server is AGPL-3.0 (github.com/aptabase/aptabase LICENSE); we only call its hosted
  API and bundle none of its code. Free tier 20,000 events/month, Sentry Developer 5,000
  errors/month (plan doc, not rechecked). Sentry/Aptabase hosts are not reachable from the cloud
  container: tested only with a fake transport / httpx MockTransport.

## 2026-12-14: languages (idea 9)
- Piper voices (huggingface.co/rhasspy/piper-voices tree, read 2026-12-14): es_ES has carlfm,
  davefx, mls_10246, mls_9972, sharvard; es_ES-sharvard-medium MODEL_CARD: 2 speakers (0 male,
  1 female), dataset CC BY 3.0, needs Piper >= 1.5. pt_BR has cadu, edresson, faber, jeff (all
  male voices). ja_JP has only hi_fi_captain (medium). piper-tts 1.9.1 in backend/.venv:
  `PiperVoice.synthesize_wav(text, wav_file, syn_config=SynthesisConfig(speaker_id=…))`.
  The container can't reach huggingface.co, so the Spanish voice is not played here.
- faster-whisper 1.2.1: "base" is the multilingual model; `transcribe(..., language="es")`.
- openai 3.68.0 `types/realtime/audio_transcription_param.py`: `language` (ISO-639-1) on the
  input transcription config.

## 2026-12-14: mod sandbox (idea 10)
- Checked in Playwright Chromium (tests/e2e/mods.mjs): a Worker from a blob URL starts inside an
  `<iframe sandbox="allow-scripts">` whose meta CSP is `default-src 'none'; script-src 'sha256-…'
  blob:; worker-src blob:; connect-src 'none'`; the worker inherits the CSP, so even
  `WorkerGlobalScope.prototype.fetch` is blocked; localStorage, document, fetch are undefined.
- Not checked: WebView2 inside the Tauri build on Windows (Tauri injects its own CSP into HTML it
  serves; tauri.conf.json now allows `worker-src 'self' blob:`).
