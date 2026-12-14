# Privacy

NAMI is local-first: there is no NAMI server. What leaves your computer is
what you send to the AI providers you configure.

## What is sent where

| Data | Where | When |
|---|---|---|
| Your voice (mic audio) | OpenAI Realtime | Only during a call, only while the mic is unmuted. Ending the call stops the stream and releases the mic. |
| Nami's instructions (personality + mood) | OpenAI (voice) / Anthropic or OpenAI (text) | Each session / message |
| Typed messages + recent history (last 16 turns) | Selected text provider | Each text message |
| Camera | **Nowhere.** Not implemented in this build; the button is disabled. | — |
| Screen (window or whole screen you pick) | The vision model: NVIDIA (free mode) or OpenAI | Only while you share (🖥). A small JPEG (max 1024 px wide) when the picture changed, at most every 8 s, plus one per minute; the backend refuses frames when sharing is off and rate-limits to one per 5 s. |

| Licence key + a random install id | Your NAMI website (update check) | Desktop app only, at start and every 6 hours, when a licence key is entered. The install id is random, kept in the app-data folder, and only decides who gets a staged update first. |
| App version, Windows, CPU type | Your NAMI website (update check) | Same request (it's in the address). |

The graphics chip's name (from WebGL) is used only on your PC to pick a graphics tier; it's
stored in the browser storage next to the setting and never sent anywhere.

Provider data handling is governed by their policies (OpenAI and Anthropic
API terms). Ephemeral realtime secrets expire after 120 s; your API keys stay
in `.env` and the backend process.

## What is stored locally

- `data/nami.sqlite3`: conversation log (text transcripts, not audio), with
  provider, model, personality version and avatar expression per turn.
- `data/character_state.runtime.json`: Nami's simulated mood values.

Both are git-ignored. The **memory** drawer lists, deletes (per turn or all)
and exports everything stored. Deleting the `data/` folder resets NAMI.

Minecraft: while Nami is in a world, her chat provider gets the game status (health, position,
inventory, nearby players and mobs) and the in-game chat lines from Tally or lines that name her.
The bot connects only to the server Tally enters. A one-line summary of a session that lasts a
few minutes is saved as an approved game memory (visible and deletable in 🧠 Memory).

Screen watching stores nothing: frames are sent once and dropped (never written to disk),
her reactions aren't saved as chat turns or memories, and her one-line notes of what she saw
live in RAM only while sharing is on (stopping clears them). In a voice call her spoken
reaction is transcribed like any other call line. The game she recognises is kept in RAM the same way; only
your 🎮 menu pick ("auto", "roblox"...) is remembered, in this browser's localStorage. Game
profiles tell her never to read other players' names or chat out loud.

## Indicators and controls

- Top-right pills show mic / camera / screen state at all times; the mic
  pill turns green only when audio is being sent.
- While sharing, the screen pill turns pink ("🖥 watching · stop"); one click on it, on 🖥,
  or on the browser's own "Stop sharing" bar stops capture at once.
- Mute (🎙 / `M`), stop Nami (✋ / `Esc`), and end call (red button) are
  always on the main screen.

## Rules for future features (binding for contributors)

- Camera and screen capture must be opt-in per session, show a persistent
  indicator, be stoppable in one click, and sample frames only when needed
  (on request, on scene change, or at a slow capped interval).
- No audio or images are written to disk unless the user turns that on.
- Memory records must keep provenance (user-said vs inferred vs roleplay),
  be viewable, correctable and deletable, and be exportable.
- No dependency or guilt mechanics; no engagement-maximising notifications.

## Long-term memories and spending (added 2026-12-13)

- Memories are stored in `data/nami.sqlite3` (git-ignored, on this computer only). Each one records
  where it came from and whether you approved it. Only approved memories are put in prompts,
  and only into the prompt for that model call. Retrieval runs locally, with no embeddings
  service, so nothing is sent anywhere just to index it.
- See, edit, pin or forget any memory in the 🧠 Memory panel. "Forget everything…" (with a
  confirmation) deletes them all at once, and can clear the conversation log too; deleting
  `data/nami.sqlite3` does the same by hand. Shared memories from
  `nami_core/shared_memories.json` are edited in that file.
- The spending ledger stores amounts, model names and session ids only, never message text.


## Game view (Play a game)
While Nami plays an emulator game, NAMI captures only the emulator window's picture (never the
rest of the screen) and sends it to the vision model (OpenAI) to choose buttons. The top bar
shows "🕹 game view on" the whole time; Stop ends it. Frames are not saved to disk; the latest
one is kept in memory for the panel's live view.

## Free voice calls (2026-12-13)
Your voice is cut into turns in the app and turned into text by faster-whisper on your own PC. The audio is not saved and never leaves the PC; only the text goes to the chat provider (NVIDIA when NAMI_CHAT_PROVIDER=nvidia). The speech model downloads once from Hugging Face into data/whisper.

## Play together (2026-12-13)
- **Clips:** off until you tick the clip buffer. It records Nami's 3D view, the shared screen only
  while 🖥 watching is on, captions of chat lines and her voice. Never your microphone. Pieces stay
  in memory (about the last 40 s) and are written only when you save, to Videos\NAMI.
  Auto-clips (on while the buffer is on, can be unticked) save the same picture by themselves on
  hype moments, judged on this PC from chat lines, game events and her expressions; each auto-clip
  shows a toast with "delete it", and nothing is uploaded or posted.
- **Watch party:** same opt-in picker and pill as screen watching. The tab's sound is turned into
  text locally (Whisper) and only the text (last 6 lines) is kept in RAM for her prompt; cleared on stop.
- **Stream co-host:** chat is read only while co-hosting is on and isn't saved (only the settings
  are, in data/cohost.json). Her stream prompt carries no memories and a rule not to share private
  things about you; chat is filtered before she or the overlay sees it.
- **"How well do you know me?":** questions are made from approved memories in the prompt only and
  are never cached or written to disk (trivia batches are cached; they hold nothing personal).

## Discord voice calls (2026-12-13)
- Off until you add your own bot token to `.env`, bring her online and bring her into a call.
  Only the bot's owner can bring her in. She announces herself in the channel's chat and out loud
  as an AI that is listening; anyone can make her leave ("Nami, leave", `/nami leave`) or stop
  hearing them (`/nami ignore-me`).
- Audio is never written to disk. Speech is turned into text locally (Whisper); the last ~16 lines
  of text are kept in RAM for that call only and dropped when she leaves. Nothing is added to chat
  history. After a call of 2+ minutes she keeps one memory without names or anything anyone said.
- The text goes to your chat provider so she can answer. Her prompt tells her not to share private
  things about you in front of friends. The bot token is read only by config.py and passed to the
  bot process's environment; no endpoint returns it.

## Phone notifications and her own voice (2026-12-14)
- Notifications are off until you turn them on, on the phone, and you pick which kinds in 📱.
  They go through your phone browser's push service (Google, Apple, Mozilla or Microsoft),
  end-to-end encrypted to the browser, so the push service can't read them. By default the text
  is generic ("Your 6:00 PM reminder"). Discord DMs instead go through Discord as normal messages
  to you only. Data kept on the PC: data/phone/vapid.json (key pair, never sent), push.json
  (subscriptions), notify.json (settings and today's send times). Removing a phone deletes its
  subscriptions.
- HTTPS through Tailscale puts the PC's Tailscale name in the public Certificate Transparency log.
- Her own recorded voice (when set up) is an OpenAI custom voice and an ElevenLabs voice in the
  account owner's accounts; what she says goes to them the same way as with stock voices. OpenAI
  voice creation isn't compatible with Zero Data Retention.

## Custom companions and the phone page (2026-12-13)
- Custom companions (👤) are stored in `data/companions/` (git-ignored). An imported VRM is
  copied there and never uploaded; exporting a companion to share it includes only the
  personality profile, never the model file. NAMI reads the VRM's licence and shows what it
  allows; models that only their author may use need a "this is mine" confirmation.
- Companions run under fixed ground rules that the player can't switch off (honest about being
  an AI, adults only, no guilt or dependency, no real people without consent).
- The phone page (📱) is off by default. When on, a separate server on the home network serves
  only the phone page and chat; the main API stays on 127.0.0.1. Paired phones are listed in 📱
  and can be removed at once. Phone texts are stored with your other chats in
  `data/nami.sqlite3` and can be deleted in 🧠. Plain HTTP on the LAN: see docs/PHONE.md.

## NAMI plans and the packaged app (2026-12-13)
- With a Plus/Gamer licence key, text chat goes to the NAMI website's `/api/ai/v1` (instead of
  straight to an AI provider), which forwards it to the plan's AI provider. The site stores only
  the licence, plan status and a monthly message count and cost per key; it doesn't log message
  content. The app sends the key only to `NAMI_CLOUD_URL`; no API endpoint returns it (Settings
  shows the last four characters).
- Since 2026-12-14 the plan also carries live voice, screen looks, game play and Minecraft. Screen
  pictures (only while you share a window, with the 🖥 indicator on) go to the site and on to the
  plan's AI provider, like text; the site doesn't keep them. Voice audio still flows directly
  between the app and the provider over WebRTC; only the call setup passes through the site.
  For fair use the site also keeps, per key: cost per day and per feature, requests per minute,
  voice call start/end times and the provider's call id, and salted SHA-256 hashes of the
  networks (IP addresses) a key was used from that day. Chargebacks and refunds are logged.
- Website moderation route (plan players' crisis check): the text goes to the provider's free
  moderation model and back; the site doesn't store or log it. Licence-key emails go to the
  checkout email (via Resend, once set up); "lost your key" requests keep only hashed email and
  hashed network, for rate limiting. Checkout records that the buyer confirmed 18+.
- Packaged app: everything personal (settings, memories, history, licence, the player's avatars
  and rooms) lives in the app-data folder; the installer and updates never include or overwrite it.
- Website: no analytics or ad cookies; the account page remembers the key in the browser's local
  storage. Stripe handles card details on its own pages.

## Welcome screen (2026-12-13)
- A key pasted on the welcome screen is saved only in NAMI's `.env` file on this PC and sent only
  to that AI company when Nami thinks. No screen or endpoint shows it again.
- The name you give is saved in `nami_core/user_profile.json` on this PC and used only in Nami's
  prompt, like the rest of that file. Delete or edit that file to change it.

## Post-game coach and Creator Workshop (2026-12-14)
- Coach: while you share a game, her one-line notes of what she saw are kept in RAM (max 60) only
  for the recap. They are deleted when the recap is made, when recaps are off, on forget, or 15
  minutes after sharing stops; never written to disk or long-term memory. The recap request sends
  those notes (not pictures) to the chat model once. Only the two switches are saved (data/coach.json).
- Workshop: packs are files you make and send yourself; NAMI uploads nothing. A pack never contains
  your chat, memories, profile or keys: only the items you tick. Companions in packs carry their
  character profile (name, tagline, sliders, interests, style), never your memories of them.

## Photo mode and the Discord status (2026-12-14)
- Photos are made and saved on this PC only (Pictures/NAMI). Nothing is uploaded; "copy picture"
  and "copy share text" only put things on your clipboard.
- Discord status: NAMI talks only to the Discord app on this PC, never to Discord's servers
  directly. It sends a line from a fixed list ("Minecraft with Nami", "hanging out with Nami"…),
  a timer, and optionally the name of the game you picked for her to watch. Never chat, voice,
  your screen, memories or your name. Off switch: Settings → Discord status (also hides it
  straight away). Your Discord friends can see the status, as with any game.
- Room short codes and invites (website): the site stores the room code (item layout only), a
  SHA-256 hash of the sender's IP for rate limiting, invite codes, and which licence redeemed
  which invite. Nothing else about the player.

## "Hey Nami" wake word (2026-12-14)
- Off by default; turned on in Settings → "Hey Nami". While on, a 👂 dot sits in the top bar
  (and the desk overlay's tray tooltip says "Listening for Hey Nami"); click the dot to turn it off.
- The backend reads the microphone on this PC and checks each 80 ms of sound with a small local
  model. The sound stays in memory, is never saved and never sent anywhere. Only "heard it" goes
  to the app, which then starts a normal call (with its own 🎙 indicator).
- The microphone is closed while she talks, during calls and while she is in a Discord call.
- `data/wake.json` stores only on/off and the sensitivity.

## Minecraft skill book (2026-12-14)
- She keeps recipes of game moves that worked in `data/mc_skills.json` on this PC. A recipe holds
  only commands like "collect coal 6" and "craft torch 4", the game mode and her best pickaxe:
  no chat, voice, player names, server addresses or coordinates.
- Minecraft panel → 📘 shows every recipe; you can forget one or all.
- Sharing recipes with other players is off by default and not live: the checkbox only records
  your choice and nothing is sent. Before it goes live it must follow docs/SKILLS.md (opt-in,
  only the recipe format, delete-my-uploads).

## Safety checks, crash reports and usage counts (2026-12-14)

- **Crisis check**: every message is checked on this PC by a phrase list; with an OpenAI key, the
  text is also sent to OpenAI's moderation endpoint (free; OpenAI is already the chat processor
  then). Only a monthly count of helpline cards shown is stored (`data/safety.json`); the text is
  never logged or saved by the check, and the triggering message is left out of the chat history.
  See docs/SAFETY_PROTOCOL.md.
- **Age**: `data/age.json` holds only `age_ok` or `refused`, never a birth date.
- **Log file**: `data/logs/nami.log` (5 files of 2 MB) stays on the PC. Settings → Privacy & help
  → "copy diagnostics" copies the version, graphics info and the last 200 log lines to the
  clipboard, with user folders, e-mails and key-shaped strings removed. Nothing is sent.
- **Crash reports (Sentry)**: off by default; asked at the end of the welcome and switchable in
  Settings (`data/telemetry.json`). Only when on AND the build has a `NAMI_SENTRY_DSN`. No user
  identity, no request bodies/headers, no local variables or source lines, no breadcrumbs, no
  AI-library integrations; every string is scrubbed (user folders, e-mails, keys). App-window
  errors go through the backend, so the same scrubber applies.
- **Usage counts (Aptabase)**: off by default, same switch place. Only with `NAMI_APTABASE_KEY`.
  A closed list of events with closed values (app started with quality/fps bucket/brain kind,
  welcome step, panel opened, call kind, crash recovered). No chat text, names, memories, file
  paths, device ids or cookies; a random session id per app run.

- Mods (docs/MODDING.md): a script mod can read chat lines or game moments only if it listed
  that permission and you OKed it on install. It runs with no network, storage or access to the
  app, so what it reads can't leave the PC. Safe mode turns every mod off.
- Language: your language choice is saved in `data/language.json` and only changes what language
  Nami uses. It is never used to guess where you live.
