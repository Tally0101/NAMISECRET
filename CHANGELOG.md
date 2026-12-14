# Changelog

## Unreleased

### Changed (cheaper AI bills)
- Nami's prompt now starts with the text that never changes (who she is, voice or text mode) and
  ends with what changes every turn (mood, memories, what's happening). Providers charge much less
  for a repeated prompt start. Claude requests now mark that start for caching (cache reads cost
  about a tenth of normal input). Real savings not measured yet: no live key in testing.
- The spending panel shows this month's cost per feature (chat, voice, game talk, coach...), so
  the expensive feature is easy to spot.

### Added (she doesn't just go quiet when something breaks)
- A brain that fails with a rate limit or network error gets one retry after 1.5 s; if it still
  fails (or the key is bad), another cloud brain you have a key for answers (OpenAI, then Claude,
  then NVIDIA). Chat shows a small line saying which one stepped in, and costs count against the
  model that actually answered. The offline brain is never a silent fallback (it can take minutes
  to load). backend/nami/intelligence/fallback.py.
- /api/health now also reports the brain in use, its last few failures (what failed, never the
  chat), the state of the Minecraft, Discord and phone helpers, and the data schema versions.
- Eleven places that swallowed errors silently (trivia, chat votes, recap voice, console agent,
  diary, game talk, photo trophies, clips) now write a warning to the log.

### Changed (date logic in one place, tested in five time zones)
- backend/nami/clock.py: a fake clock for tests and the shared local-calendar helpers (day bounds,
  month start, week start, same time tomorrow). Focus stats, spend limits, the diary, the weekly
  recap and daily reminders use them.
- tests/backend/test_clock.py runs the date logic at local midnight, on every daylight-saving change
  of 2027, and at month and year ends, in New York, London, Sydney, Kolkata and Auckland. No new bugs
  turned up; the tests are there so the next one can't slip in like the midnight focus bug did.

### Fixed (she calls every player by their own name)
- Prompts, tool descriptions and app notes said "Tally" (the developer) hundreds of times, so a
  buyer's Nami would have called them Tally. Everything sent to a model now goes through
  backend/nami/personalize.py: the chat provider is wrapped (all chat, game, Minecraft, trivia,
  Discord and offline calls), and voice-call instructions and screen watching are personalized too.
  It uses the name from the welcome screen, or "the player" when none was given.
- Notes the page sends straight into a voice call say "the player" (the name stays in the backend).
- On-screen labels that said "Tally" (quiz and Neon Rally scores, clip captions) now say "You".

### Added (protect her data: backups, restore, export)
- Every database store now has a schema version and numbered upgrade steps (backend/nami/datastore.py),
  so an update that changes a table upgrades old data instead of breaking or wiping it. Data from a
  newer NAMI is refused rather than overwritten. The database runs in WAL mode with a busy timeout.
- Backups: once a day while NAMI runs (and on demand), a zip of the databases, settings files and
  the personal nami_core files goes to data/backups/, keeping the newest 7. Tokens, keys, voices,
  speech models, clips, photos and avatar files are left out. Nothing leaves the computer.
- 🧠 memory panel → backups: back up now, download a backup (this is "export my data"), or roll back.
  A restore runs the next time NAMI starts, after first backing up what you have now.
- "Forget everything" also deletes the backups (a tickbox, on by default), so an old copy can't bring
  the memories back.
- API: GET/POST /api/backups, GET /api/backups/file/{name}, POST/DELETE /api/backups/restore.
  The updater should POST {"reason": "before-update"} before installing (wired when PR 40 merges).

### Fixed (see-through overlay)
- Her mouth moves again in the see-through desk window: timed lip sync sends six mouth numbers
  and the backend only accepted four (every mouth update was rejected).

### Added (lip sync and eye contact)
- Her mouth follows the actual words for replies in Piper and ElevenLabs voices: the voice comes
  with timed mouth shapes, played against the audio clock. Lips close on m, b and p, and shapes
  blend into each other instead of snapping. All five mouth shapes are used (aa, ih, ou, ee, oh).
- Live calls: better sound analysis picks the five shapes from the voice's frequencies.
- Same mouth Tally approved: PACK teeth, dark inside, 0.5 cap, rounded "oh"-heavy mix.
- Eyes with habits: steady eye contact and little nods while you talk, glances up while she thinks,
  looks away mid-sentence and back at the end, watches your game and looks back when she reacts,
  tiny eye movements, and her head follows her eyes a bit. In the overlay she looks toward the
  middle of your screen.

### Added ("Hey Nami")
- Settings → "Hey Nami": say her name and she turns to you and starts a call. Off by default; a 👂
  dot shows when it's listening; pauses while she talks, in calls and in Discord calls. Sound is
  checked on your PC only. Needs the trained model file (docs/WAKE_WORD.md), which isn't in yet.

### Fixed (face)
- No more glaring, teeth-bared face: angry and sad are capped (alone and together) and ease off
  while she talks, as does surprise. VRoid's angry/sad morphs also pull the mouth and lids, and
  stacked on a talking mouth they looked disgusted (director.ts `softenFace`).

### Security (local API)
- Websites can no longer reach NAMI's local API by pointing their own domain at your PC
  ("DNS rebinding"). The API now only answers to 127.0.0.1 / localhost, and a request from another
  website is refused on reads as well as writes.

### Added (automatic tests)
- GitHub Actions runs every test on each pull request and push to main: backend (Ubuntu + Windows),
  frontend tests and build, Minecraft/Discord/overlay tests and the browser tests.
- The desk, photo and rooms browser tests now fail on page errors and skip the welcome screen.
- Optional frame cap for slow PCs: set `nami.maxFps` in the app's storage (no Settings switch yet).
  The play browser test uses it, since GPU-less CI runners only draw 2-3 fps.

### Added (Claude as Nami's brain)
- Settings -> "Nami's brain" lists Claude (Anthropic), OpenAI, NVIDIA and offline; your pick is
  remembered after a restart. With Claude you can choose Opus 5.5, Sonnet 5.5 or Haiku 5.5.
- Claude now also looks at your screen and plays emulator games (it reads the picture), so it
  works everywhere the other brains do: chat, game talk, Minecraft, Discord, coach, duo.
- Voice calls with Claude: your speech becomes text on your PC, Claude answers, your reply voice
  speaks. Settings -> Voice call can still pick OpenAI live voice when you have an OpenAI key.
- Nothing was removed: OpenAI, NVIDIA and offline mode work as before.

### Fixed (Claude costs)
- Claude's cached prompt tokens were subtracted twice in the spend estimate; they're counted once now.

### Added (Minecraft skill book, phase 1)
- Nami learns from her own Minecraft play: when something fails and she then gets it working,
  she keeps the steps that worked as a recipe (only steps the game confirmed). The next time it
  fails she follows the recipe once by herself, and her prompt lists what she has learned and
  what usually fails. Local only, in data/mc_skills.json.
- Minecraft panel → 📘 What she learned: see each recipe and its record, forget one or all. A
  sharing switch records the choice but sends nothing yet (docs/SKILLS.md has the shared design).

### Added (Luanti, the free Minecraft-like game)
- Nami can play **Luanti** (free and open source, luanti.org) with you and your friends.
  🕹 > 🌱 Luanti: Install mod puts her `nami_buddy` mod in Luanti's folder and lets it talk to NAMI
  on this PC. Open your world, press Let Nami join, and she appears next to you.
- Same brain, chat, voice and commands as Minecraft: follow, protect, get blocks, craft with the
  game's recipes, build the same shapes, fight monsters, hide and seek, build-off and the other
  challenges. She respects protected areas and can't hurt players. Guide: docs/LUANTI.md.
- The top bar and the Discord status say "Luanti" while she's in a Luanti world.

### Added (Nami's own voice)
- Settings → Nami's voice has **Nami's own voice** (now the default): her recorded voice once a
  voice actor's contract is in place, otherwise the closest free voice on this PC. Under the picker
  it says which engine is really speaking.
- Ready for a licensed voice actor: an OpenAI custom voice for calls and an ElevenLabs clone for
  text replies, set in `nami_core/voice_config.json`. NAMI won't use a recorded voice until the
  contract is recorded there. Steps in docs/VOICE.md.
- **Kokoro** free voices (Heart, Bella, Nicole, Sky, Emma) as an optional install
  (`uv sync --extra kokoro`), downloaded once (about 120 MB) and checked.

### Added (phone notifications)
- 📱 → Notifications: your phone can get a notification when a reminder you set rings, when she
  answers a text after you closed the page, when the weekly recap video is ready, and when she
  finishes a Minecraft build. Never "I miss you"-type messages. At most 6 a day, quiet hours
  22:00-08:00 (reminders still come), a switch for each kind, and a test button.
- Uses HTTPS through Tailscale (one button after enabling HTTPS in Tailscale); iPhone needs
  "Add to Home Screen". Or pick "DM me on Discord" if her Discord bot is set up. docs/PHONE.md.

### Added (safety must-haves)
- **AI badge** next to the NAMI name, a line at the start of every call saying she's an AI, and a
  reminder every 3 hours of use (also on the phone page and in Discord calls).
- **Crisis protocol**: if you mention suicide or self-harm, NAMI doesn't let the AI answer. A
  fixed card shows free helplines (988 in the US, Samaritans 116 123 in the UK, findahelpline.com
  elsewhere), calls and games stop, and she stays calm and gentle afterwards. Works offline with a
  phrase list; with an OpenAI key, OpenAI's free moderation model makes the call so gamer talk
  ("this boss is killing me") doesn't set it off. Only a monthly count is kept. docs/SAFETY_PROTOCOL.md.
- **18+ check** on first launch (month and year; only yes/no is kept).
- Nami's rules: never claims to be human, never guilt-trips you for leaving, never asks you to
  keep secrets, never encourages dependence (identity 2.3.0).

### Added (crash reporting)
- A log file in data/logs/nami.log, and ⚙ Settings → Privacy & help → **copy diagnostics** for
  support (version, graphics, last log lines, personal paths and keys removed).
- **Crash reports** and **anonymous usage counts**, both off unless you tick them (end of the
  welcome, or Settings). Nothing is sent unless the build also has a Sentry/Aptabase address.
- If the app window crashes you get a "reload" screen instead of a blank window.

### Added (more languages)
- NAMI speaks Spanish, Brazilian Portuguese and Japanese. ⚙ Settings → Language (also the first
  step of the welcome, which starts in your Windows language if it's one of these). Nami replies
  in that language, the free voice call listens for it, and live calls are told it.
- Translated so far: top bar, toolbar, welcome, chat, the main Settings headings, Mods and the
  pack-install permissions. Other panels are still English.
- Her reply voice switches to one that speaks the language: a free Spanish Piper voice; the
  Windows voice for Portuguese and Japanese.

### Added (mods)
- Packs can now hold mods: new games Nami knows when watching, extra lines, and small scripts.
  👗 → 🧩 Mods lists them; turn each on or off, remove it, or use safe mode to turn all off.
- Script mods show exactly what they may do before install and need your OK. They run locked
  away: no internet, files, saved data or access to your keys, and they're stopped if they hang.
- For creators: docs/MODDING.md, `python -m nami.modkit <folder>` and examples/mods/.


### Fixed (study sessions)
- A focus session that ends just after midnight now counts on the day it finished, so it shows in
  today's total (it was filed under yesterday, and a test failed after midnight).

### Added (post-game coach)
- After you share a game with 🖥 and stop, Nami gives a recap card: two things you did well and one
  friendly tip, and says a line. Short sessions (under 90 s) get none.
- "How do I beat this?" gets a small hint first; ask again or say "just tell me" for the full answer.
- ✨ → 🎓 coach: switch recaps off, or turn on No spoilers (no story, twists, endings or secret areas).
- Her notes of the session stay in memory only and are deleted once the recap is made.

### Added (Creator Workshop, first version)
- 👗 → 🧰 Share: make a `.namipack` of your outfits, moves, room layouts, room models and
  companions, or open one a friend sent. Every file is safety-checked and every model's licence is
  checked; personal-only models can't be shared. Installed packs show credit and can be removed.
- No online gallery or Steam Workshop yet: the plan is in docs/WORKSHOP.md.

### Added (room codes, friend invites, weekly recap)
- 👗 → Decorate: **room codes**. Share a room's decorations as a code; a friend pastes it to
  visit a copy with their own Nami. Items they don't have show as gift boxes with "get this
  look". Nothing is saved while visiting; "use this layout in my room" copies it. docs/ROOMS.md.
- **Friend invites**: both people get the new best friends poster (decor item, cosmetic only).
  Short codes and invites call the NAMI website, which isn't live yet: they explain that for now.
- ✨ → Clips: **Our week**, a 30-60 s recap video of the week's clips, stats, trophies and a diary
  line, narrated by her Piper voice, made locally with ffmpeg. Offered once a week with a
  dismissable card; never posted, no streaks.

### Added (offline mode)
- Nami can think on your own PC with Ollama: no key, no internet, no cost per message.
  Settings → Offline mode shows whether Ollama is running, downloads a model with a progress bar
  (qwen3.5:2b light, qwen3.5:4b balanced, qwen3.5:9b), and switches her brain to it (saved in `.env`).
- "Test speed" times two real replies with her full prompt on your PC (the first includes loading
  the model) and says plainly whether it's comfortable, usable or too slow, with what to try.
- Works with llama.cpp's `llama-server` or LM Studio too (`NAMI_LOCAL_API=openai`).
- Free voice calls are fully offline with it (local speech-to-text + this model + Piper).
- The old no-AI placeholder is now called "placeholder (no AI)" so it isn't confused with this.

### Added (duo mode)
- 👤 Companions → Duo mode: bring a second companion into the room (Nami or one you made).
  Both answer each message: whoever you name goes first, the other adds a short line.
- The second companion stands beside her (her right, or her left near a wall or furniture),
  follows her when she walks, and the webcam frames both of them. Whoever listens looks at whoever talks.
- Each speaks with their own reply voice; if both use the same voice, the second one is pitched up.
- Chat bubbles show who said what. Only the main companion walks to places or changes the room.
- Two on stage at most, to keep integrated graphics smooth. Voice calls on OpenAI Realtime stay
  one-on-one; free calls get both.

### Added (photo mode + "Playing with Nami" status, ideas 3 and 5)
- 📸 Photo mode (toolbar): pause Nami (Space), pick a held pose (idol pose, cheer, hi!, hands on
  hips, arms crossed, shy, victory) or play a move and pause mid-move, pick a face (smile, laugh,
  playful, smug, sweet, flustered, surprised, pout, sleepy), drag to turn around her, scroll to
  zoom, sliders for angle/aim/tilt, face/half/full presets.
- Filters (soft glow, dreamy, retro, mono, neon pop, night) and frames (instant photo, neon sign,
  sparkles, hearts, film strip, magazine cover), previewed live exactly as saved.
- Save as a picture (window shape, 1920 long side), phone wallpaper (1080 × 2340), PC wallpaper
  (1920 × 1080) or square post (1080 × 1080) into Pictures/NAMI (`NAMI_PHOTOS_DIR`). Rendered at
  full size, not a screenshot. Copy the picture, copy share text, open the folder, and on Windows
  set a PC-wallpaper picture as the desktop background. A small "made with NAMI ✦" tag is always
  drawn. New trophy "Say Cheese!".
- Discord status: friends see "Playing Minecraft with Nami" (or Neon Rally, the game she's
  watching, a watch party, study time, music, a voice chat, photo mode, hanging out) with a timer
  and a "Get NAMI" button when `NAMI_SITE_URL` is set. Settings → Discord status: off switch and
  "include the game's name". Talks to the Discord app on the PC over its local RPC pipe; uses
  `NAMI_DISCORD_APP_ID` or the 🎧 bot's application.
- Share links: "copy share text" on photos and clips adds a link to the NAMI site (`?ref=photo` /
  `?ref=clip`) when `NAMI_SITE_URL` is set.

### Added (Minecraft challenges)
- 🏆 Challenges in the Minecraft panel, one click each: **Build-off** (pick a blueprint from the
  new set: hut, tower, heart, arch, pyramid, well, lighthouse; you build the same, first done
  wins), **Hide and seek** (Nami hides and you find her, or she counts to 30 and looks for you,
  only "finding" you when she can really see you), **Protect Nami** (she stays put and can't
  fight; keep her alive until sunrise), **Speedrun buddy** (timer, automatic splits from her
  inventory and the Nether/End, your own split button, best time kept) and **Nami hardcore**
  (one life for her, longest run kept). She reacts to every start, split and result.
- New bot actions `hide`, `seek`, `stay`; new events `found`, `spotted`, `dimension`.
- New build shapes: arch, pyramid, well, lighthouse (also work as normal build commands).

### Added (Chat vs Nami)
- 🗳 In ✨ → Stream: viewers vote on what Nami does next (`!1` `!2` `!3`, a vote timer, auto
  votes every N minutes or on a button), or ask with `!nami build a heart`. Only the moves you
  tick can ever run; mean asks (hurting you or other players, griefing, insults, making her
  say things) get a playful no. One command at a time with a cooldown, one vote per viewer.
- 💜 Twitch channel points: paste your own Twitch app's Client ID, sign in with a code on
  twitch.tv/activate (no secret anywhere), press "create Nami's rewards". Redemptions run the
  move; refused or failed ones are refunded.
- The OBS overlay shows a live vote box while a vote runs.


### Changed (Minecraft polish)
- Following: resumes after every job, re-targets Tally after respawn/teleport, reports when she
  loses them, keeps following through her own death.
- Mining: crafts what stone/ore needs (logs -> planks -> sticks -> table -> wooden/stone
  pickaxe); `craft ITEM` command; nearest blocks first; 30 s per block and 40 s per walk limits.
- Building: builds at the spot she was asked, tops up with dirt when short, mixes building
  blocks, checks reach from her eyes, walks on the ground (never towers up to reach), steps out of
  the way; heart is 6 tall and tower 5 so she can reach the top; fail reasons in the result.
- Fighting: counts hits, never targets players.

### Added (memory viewer)
- 🧠 Memory now shows everything Nami remembers about you, with where each memory came from
  (you typed it, picked up in chat, a game you played, imported), when, and how often she used it.
- Edit a memory in place (text, category, fact/guess/joke): Enter saves, Esc cancels.
- 📌 Pin up to 10 memories: pinned ones go into every reply and voice call, not only when the
  topic comes up. Pinned memories are listed first.
- Search box and category filter.
- "Forget everything…" asks first, then deletes all her memories of you, optionally keeping pinned
  ones and optionally the conversation log too. Memories from `nami_core/shared_memories.json`
  stay (edit that file); those are shown locked (🔒) under "from your core file".

### Added (first-launch welcome)
- New players get a short welcome the first time NAMI opens: Nami waves and introduces
  herself, asks what to call you, lets you pick and test her voice, and helps you give her a
  brain: Free (NVIDIA key, with the steps to get one), your own OpenAI or Anthropic key, a NAMI
  plan licence key, or "later" (offline replies). Then she points at every toolbar button with a
  glowing ring and says what it does. Buttons added later get a stop automatically (their tooltip).
- "skip" on every step (and Esc). It opens by itself only once, and not for anyone who already
  has a `user_profile.json`. ⚙ Settings → "welcome tour" opens it again.
- Pasted keys are saved to `.env` on this PC (POST /api/keys) and switch Nami's brain right away;
  an OpenAI key turns on live voice calls without a restart. Nothing echoes a key back. Your name
  goes to `nami_core/user_profile.json` (POST /api/profile/name), keeping anything else in it.
- The NAMI plan option needs the plans update (PR #9); until then it says to update NAMI.
### Added (auto-clips)
- ✨ Auto-clips: while the clip buffer is on, Nami saves funny or hype moments herself. A local
  "hype meter" adds up laughing, hype words, shouting, game moments (Neon Rally, Minecraft deaths,
  diamonds, creepers) and her own big reactions; she waits 4 s for the punchline, then saves the
  last 30 s as `NAMI_<time>_auto.mp4` with a caption + hashtags `.txt` ready to post. Clips tab:
  on/off, how often (low/normal/high), copy caption, delete. Cooldown 1-3 min, max 8 an hour.
  `DELETE /api/clips/file/{name}`. Minecraft events and all rally moments now reach the play bus.

### Added (personality types)
- 👤 Companions can have an anime personality type: deredere, tsundere, kuudere, dandere,
  yandere (playful), himedere, oujidere, kamidere or bakadere. Picking one sets the sliders to
  a matching preset (you can still tweak them) and gives the companion that type's style.
  The safety rules still apply: yandere is a comedy bit (mock-jealousy of game characters,
  dramatic gasps) with no real threats, control, guilt or jealousy of real people, and it
  drops the act if you're upset.

### Added (sing mode)
- 🎤 Sing mode for Nami's radio: in the ⏰ drawer's music tab, "on the radio she" now has
  three choices: just dances, hums (as before) or 🎤 sings. In sing mode she sings her own
  original lyrics (two verses per station, written for NAMI, so no licence is needed) in every
  other part of the song. The vocal line is made from the words: one lyric line per two bars,
  pitches from the station's scale with chord tones on strong beats, last word held with
  vibrato. Her voice is a small formant synth (vowels, s/t/m/l consonants, breath, slides
  between notes), so it sounds like a cute vocal synth, not a recorded singer. The line she's
  singing shows at the bottom of the screen, karaoke style, and her mouth shapes each vowel.
  She knows she's singing (prompt line) and is told never to sing real songs' words. Song
  files from your PC stay instrumental. The choice is remembered.

### Added (more games)
- 🎮 Game reaction profiles for screen watching: Roblox, Minecraft, cozy farming games
  (Stardew-style), battle royales, team shooters, horror, souls-likes and racing. She recognises
  the game from the screen (or you pick it in the new 🎮 menu by the watching pill) and reacts the
  way that game deserves: what to notice, how chatty to be, and what never to do (like reading
  strangers' names or chat aloud). Profiles live in config/game_reactions.json.
- 🌱 Moonpatch Garden (✨ → Games): an original little farming game you grow together. Real-time
  crops, rainy days, Nami waters for you once a day, petals unlock seeds and plots, sparkly crops.
  Dry crops wait; nothing dies. New trophy: Green Thumb.

### Added (Discord voice calls)
- 🎧 Discord: Nami joins your Discord voice calls with friends as her own bot. Make a bot in the
  Discord Developer Portal, put its token in `.env` as DISCORD_BOT_TOKEN, then bring her online
  and press "join my call" (or `/nami join`). She answers when someone says her name, speaks with
  your Piper voice, and leaves when asked ("Nami, leave" / `/nami leave`) or when everyone's gone.
  She announces that she's an AI and listening; anyone can use `/nami ignore-me`. No audio is
  saved. Guide: docs/DISCORD.md.

### Fixed
- Holiday decorations (Christmas tree, pumpkins, balloons, cake) no longer stand in Nami's way: they pick a floor spot clear of her standing spots, seats, walk paths, the webcam's view of her and Tally's own furniture. The neon bedroom has no such spot, so the tree becomes a mini tree on the windowsill.

### Added (Nami on the game, see-through)
- 🪟 now opens a menu. "On the game (see-through)" shows just Nami (no room, no window box)
  right on top of your game, in a screen corner, and clicks go straight through her to the
  game. It's a small transparent, always-on-top window (desk-overlay/, Electron) that NAMI
  starts for you; the first time it downloads the overlay app (about 100 MB). She copies what
  Nami does in the app: lip sync while she talks, listening/thinking, moods, gestures and a
  speech bubble with her lines; the app keeps her voice. Ctrl+Alt+N turns move mode on (drag
  her, then Ctrl+Alt+N again), Ctrl+Alt+H hides her. Right-click the NAMI tray icon for corner,
  size (S/M/L), head-and-shoulders or full body, speech bubble on/off, and quit. Draws at most
  30 frames a second. Exclusive-fullscreen games hide it: use borderless or windowed mode.
  "Little window" is the picture-in-picture overlay from before.

### Fixed (after merging all 20 features)
- The bottom toolbar (16 buttons now) no longer runs off both sides of windows narrower than
  about 970 px, which hid 📷/🖥 and ⚙. It shrinks the buttons a little and wraps to a second row.
- Nami's arm no longer glows white when she stands next to the bedside lamp (the window spot).
  Room point lights now dim as she gets close to them (avatar/lightFade.ts), so a lamp 30 cm away
  can light her softly but never blow her out. Works in every room (lamp, CRT, campfire, café).
- The M (mute) hotkey no longer fires while typing in a text box during a call (for example the
  companion's "how they talk" box); before, only one-line inputs were ignored.
- Imported VRM 0.x companions (for example a Miku model) stood with their arms raised over their
  head, because every pose was mirrored for them. Poses now flip X/Z rotations for VRM 0.x models.

### Fixed (study buddy)
- During focus Nami now sits still and leans in over her desk: head turns and tilts are damped,
  the music bop is down to a tiny nod, and no side-to-side sway while seated. Leaning forward
  keeps her hair off the gaming chair's back (it was clipping through it).
### Added (story events)
- Small surprises in Nami's life every few days (`nami_core/story.json`, `backend/nami/life/story.py`):
  new hobbies (guitar, painting, stargazing, origami, knitting, succulents), redecorating
  (a retro poster, paper lanterns) and seasonal moments (first snow, spring clean, summer
  fireworks, autumn leaves). A hobby takes over part of her daily routine while it's new,
  she brings news up once in conversation, and later it's just something she knows.
- Her new things appear in her room (`frontend/src/avatar/storyProps.ts`, low-poly, no lights)
  and can be put away from Life panel → Nami's news. A pink dot on the 😊 button means news.
- Fair by design: only happens while NAMI is open (time away never piles up or "misses"
  anything), nothing expires, no timers or streaks, never bought; telescope and lanterns wait
  for friendship level 2/3 (earned only). `/api/life` has `story`; `/api/life/story/seen`,
  `/api/life/story/prop`.

### Added (character creator)
- 👤 Companions: make your own companion with a name, pronouns, a one-line description,
  personality sliders (shy-bold, chill-hyper, serious-silly, reserved-affectionate,
  sweet-sarcastic, focused-curious), interests, how they talk, a relationship (friend,
  partner, gaming buddy, friendly rival), a reply voice and a call voice. Import their look as
  a .vrm (from VRoid Studio): NAMI reads the model's licence and warns what it allows, and
  models only their author may use need a "this is mine" tick. Switch between Nami and your
  companions any time; the look, voice and name follow. Share a companion as a small JSON
  file (never the model). Same memories of you and the same locked safety rules as Nami.

### Added (phone)
- 📱 Phone: text your companion from your phone on your home Wi-Fi. Off until you tick
  "Let my phone connect"; pair by scanning a QR code (or typing a 6-digit code). The phone
  gets a separate small server; NAMI's main API stays on this PC only. Texts are saved with
  your chats, and your companion remembers today's phone texts back at the PC (and the other
  way round). Guide and security notes: docs/PHONE.md.

### Added (play together: features 1-5 of the 20-feature plan)
- ✨ panel in the bottom bar with five tabs. Guide: docs/PLAY.md.
- 🎬 Clip button: an opt-in clip buffer records a 9:16 picture (Nami; the shared game on top
  only while 🖥 watching is on; captions of what you both said; a small "made with NAMI" tag)
  with her voice, in ~10 s pieces kept in memory. 🎬, F9 or "Nami, clip that!" saves the last
  30 s as an H.264 MP4 in Videos\NAMI (ffmpeg; WebM if ffmpeg is missing). After a big game
  moment she offers "that was clip-worthy!". Your microphone is never recorded.
- 🎲 Mini-games: Trivia Night (you vs Nami; her AI writes question batches in a strict format,
  cached per topic so replays are free; built-in set offline), Neon Beat (4-lane rhythm game,
  generated original tune, she plays the same chart), Neon Eights (card game against her), and
  "How well do you know me?" (she quizzes you from approved memories, never saved; then you
  quiz her back). She reacts with her own lines on big moments.
- 🍿 Watch party: screen watching in watch mode. Shares the tab's sound too; speech becomes
  text on this PC (Whisper) so she knows what was said. Looks less often (scene changes),
  reacts at most every 20-40 s, optional "quiet during intense scenes", and warns when the
  picture is black (Netflix and other protected services block capture). Nothing stored.
- 📡 Stream co-host: OBS Browser Source page at http://127.0.0.1:8765/overlay (see-through,
  Nami without the room, speech bubble, her voice; ?chat=1 shows filtered chat). She reads
  Twitch chat (anonymous read-only, no key) and YouTube live chat (YOUTUBE_API_KEY), answers
  one message every N seconds (you set N), thanks subs/gifts/raids, "mods only" mode, your own
  blocklist plus a built-in one; links, spam and caps are dropped, bad usernames become
  "someone in chat", her replies pass the same filter, and her stream prompt has no memories.
- 🏆 Trophies: stats in SQLite (games together, wins/losses, hours played, clips, watch hours)
  and 18 earned-only achievements in config/achievements.json (some name a free reward and a
  Steam API name for later). Toast when one unlocks.
### Added (everyday helper: reminders, study buddy, music)
- ⏰ Reminders and alarms in Nami's voice. Just say or type it: "remind me at 6 to take the
  bins out", "remind me in 20 minutes to stretch", "wake me up at 7 every day". The app reads
  Tally's own words (never the model's), saves the reminder in SQLite and Nami confirms it.
  When it's due she waves and says it in her reply voice (Piper, free), with a pop-up card and
  a browser notification; alarms keep chiming until "I'm up" (snooze 5/10). If the window is
  asleep or closed, the backend shows a Windows notification after a minute. The ⏰ drawer
  lists, adds and deletes them.
- 📚 Study buddy: pomodoro timer (25/5, 50/10, 15/3 or custom). Nami sits at her desk, keeps
  replies short while you focus, cheers you on at breaks (an AI line when a model is set up,
  canned lines offline) and celebrates at the end. Optional calm music while focusing, and an
  opt-in nudge if your shared screen drifts off task. Focus minutes per day for the week, no
  streaks.
- 🎵 Music: four built-in stations (Starlight Lo-fi, Neon Drift, Pixel Party, Cozy Rain)
  composed live on the PC from chord progressions and a seed, so there's no licensed music
  at all; or play a song file from your PC (stays local). She dances to the beat (moves change
  every 8 beats; head bops when sitting) and hums the melody on the radio with a small round mouth.
### Added (her life: moods, routine, diary, friendship, birthdays)
- **Moods**: cheerful, excited, sleepy, focused, playfully grumpy, named from the bounded
  character state plus the clock (`backend/nami/life/mood.py`). Wins, a 3-loss streak in Neon
  Rally (short dramatic sulk), Tally coming back (happy, never guilt), being woken up and
  birthdays nudge it by small capped steps that fade. Shows on her face, eyelids, head and
  breathing (`director.setMood`) and in her prompt.
- **Daily routine** (`nami_core/routine.json`, local PC time): stretching, drawing, gaming,
  music, reading on the couch/bed, asleep at night. After 2 quiet minutes she walks/sits
  where her routine says (only real moves the room has). Talk to her at night and she's woken
  up: grumbles cutely, then is happy you're there.
- **Diary**: one short entry per day you talked, written by the chat model (cheap, budgeted,
  logged as `journal`) or a local template offline; closed-set emoji doodles; delete any entry
  for good. Life panel → Nami's diary.
- **Friendship levels** (`nami_core/bond.json`): points from chatting and games, daily cap,
  never go down, no streaks, can't be bought. Levels unlock prompt topics and item ids for
  the wardrobe/room features.
- **Birthdays and holidays** (`nami_core/events.json`): Christmas season, New Year, Valentine's,
  Halloween, Nami's birthday (07-07) and Tally's optional birthday (Life panel, stored in
  data/life.json). Low-poly room decorations (tree + lights, pumpkins, balloons + cake,
  banner, hearts) and a prompt note.
- New 😊 button opens the Life panel (mood, routine, friendship, birthdays, diary).
  `/api/life`, `/api/life/birthday`, `/api/life/journal`; `/api/game/result` takes `outcome`.

### Added (outfits, decorating, new rooms, moves, pets: plan features 11-15)
- 👗 panel with four tabs. **Outfits**: seven colour looks (Original, Midnight, Sakura, Mint,
  Gothic, Arcade neon, Holiday) that recolour her clothes in memory (the .vrm file is never
  changed), plus whole-model outfits from `assets/avatars/outfits/*.vrm`. She twirls into the
  new outfit and says what she thinks; the choice is remembered.
- **Moves**: hand-made full-body moves: idol dance, groove, victory jump, playful sulk, twirl,
  bow and crouch-to-pet. The AI can ask for them (gestures `dance/victory/sulk/spin/bow`,
  action `move`, voice tool `move`). She does the victory jump when she wins Neon Rally and a
  short sulk when she loses. A `.vrma` file with the same name in `assets/animations/` replaces
  a built-in move (loaded with @pixiv/three-vrm-animation).
- **Decorate**: edit mode with an overhead view; 12 low-poly items (beanbag, floor cushion,
  plant, floor lamp, star rug, plush bear, side table, bookshelf, wardrobe, pet bed, mini arcade,
  holiday tree). Click to place, move, turn or remove; walls, furniture and every path she
  walks are kept clear. Layouts are saved per room in `data/decor.json`. She comments on new
  things, can sit on beanbags and floor cushions, and her pet naps in a pet bed.
- **Pet**: a cat (4 colours) or a little robot (3 colours) with a name. It wanders, naps on
  the bed (or pet bed), follows her when she walks and comes over to be petted (action `pet`,
  voice tool `pet_pet`). No hunger, sickness or sadness, ever.
- **New rooms** in Settings: beach at sunset, café on a rainy evening, retro arcade (one cabinet
  plays a Neon Rally demo). Each has its own walk spots (shore, bonfire, counter, table,
  cabinets, prizes) and seats. All procedural original art.
- Her prompt now says what she's wearing, her pet and what it's doing, the decorations in the
  room and the moves she can do.

### Added (Minecraft)
- Nami plays Minecraft Java with Tally as a real player (Mineflayer bot in `minecraft/`, run by
  the backend). Her chat brain (NVIDIA free tier, OpenAI, Anthropic) gets the live game status
  and answers with a line (typed in game chat and spoken in NAMI) plus at most one validated
  command: follow, guard, come, collect, attack, build (pillar/wall/tower/hut/heart/bridge),
  emote, eat, give, sleep, explore, goto, stop. She reacts to big moments on her own, owns
  failures without retry loops, and works offline for plain requests. 🕹 panel gets a
  ⛏ Minecraft tab; "let's play Minecraft" in chat or on a call opens/joins; voice calls get a
  `minecraft` tool. `scripts/minecraft-server.ps1` sets up a private offline-mode server on
  127.0.0.1 (official jar, SHA-1 checked, EULA asked). Guide: docs/MINECRAFT.md.
### Added (game overlay)
- 🪟 puts Nami in a small always-on-top window while you play: her face, a speech bubble
  with what she's saying (live captions in a call, her last line otherwise), and a
  listening / thinking tag. Hover it for controls: call, mute, stop talking, size S/M/L, and
  ⤢ to bring her back to her room. It opens in a screen corner; drag it to any corner and it
  reopens there. Uses Edge/Chrome's Document Picture-in-Picture (other browsers get a plain
  popup that isn't on top). Draws at most 30 frames a second and the app window stops drawing,
  so the GPU is left to the game. Screen watching and the game poll run on the overlay's
  timers, so they keep going while the app window sits behind the game. Exclusive fullscreen
  games hide it; use borderless or windowed mode.

### Added (screen watching)
- 🖥 now works: pick a window, a tab or your whole screen in the browser's picker and Nami
  watches along. She comments in chat and out loud (or in her own voice during a call) when
  something new or fun happens, and stays quiet otherwise. The vision model is NVIDIA
  Nemotron VL in free mode (OpenAI if that's your setup). Adaptive sampling: a tiny thumbnail
  is compared every 1.5 s; a frame goes out only when the picture changed (at most every 8 s)
  or once a minute. A pink "watching · stop" pill shows while it's on and stops it in one click.
  Nothing is stored; chat replies know what's on screen while sharing is on.

### Added (sitting)
- Nami can sit down and stand up: "sit on the bed", "sit in your chair" (text chat `sit`/`stand`
  actions, voice `sit`/`stand_up` tools). Neon bedroom: the gaming chair (it swivels round to
  face the webcam) and the foot of the bed. Lonely Starlight: the edge of the big bed and the
  couch. She walks there, turns, lowers onto the seat and puts her hands on her lap; her
  leg angles come from her own model's leg lengths so her feet reach the floor. The room
  reports its seats, the backend refuses seats the room doesn't have, and she's told she's
  sitting only once it's done. Walking anywhere stands her up first.

### Fixed (room visuals, Play panel)
- The white glow that swallowed Nami near the CRT (High quality): glow sprites behind her were
  added on top of her see-through VRoid clothes, and the CRT's point light sat where she
  stands. Glows now draw first and fade when she's close, the CRT light moved to the screen,
  and lit surfaces (her MToon materials and the room's PBR materials) are capped below the
  bloom threshold so only the neon blooms.
- The second desk monitor poked into the left wall; it's angled in on the desk now. A script
  checks every room prop against the walls.
- Play panel: picking a game with Browse… adds and selects it right away, and a line under
  "Let Nami play" says what's still missing when it can't be pressed.

### Added (NVIDIA free tier)
- Everything can run on NVIDIA's free endpoint: with NAMI_CHAT_PROVIDER=nvidia, chat, game
  reactions and FF7 vision play (Nemotron 3.5 Super VL reads the frame) use NVIDIA. Thinking is
  off for speed (`chat_template_kwargs.enable_thinking=false`).
- Free voice calls when there's no OpenAI key: the app cuts your speech into turns, the
  backend turns it into text on the CPU (faster-whisper 1.2.1, `base.en`, downloaded once
  into data/whisper; audio isn't stored), the chat provider answers, Piper speaks. Talk over
  her to interrupt. Settings shows which keys were found (never the keys).

### Added
- Her game reactions are now written by the chat model from her personality and her game
  memories (Neon Rally key moments: start, long rallies, ties, match point, streaks, the end;
  FF7 notable moments). Rate-limited, budget-checked (`game_talk`), with the old canned lines
  as the fallback. Match results and FF7 sessions are saved as approved `game` memories.
- FF7: when she's stuck she pauses, asks Tally in her own words ("needs your help" in the
  panel), and continues with Tally's answer typed in chat, said by voice or in the panel.
- Lonely Starlight has walk spots: center, the big bed, the hex-light window, the couch.
  The lamp corner isn't reachable on the floor map, so it's left out.

### Fixed
- She no longer claims a walk that didn't happen: the prompt lists the places in the current
  room, the backend drops actions the room can't do (`refused_action`), and if a move fails
  she owns it in her own words.
- A clear "restart NAMI" message when the backend is older than the app (was "Method Not
  Allowed").

### Added (earlier)
- Nami plays console games on your PC while you watch (🕹, the "Play a game" panel). Pick the
  emulator (ePSXe, DuckStation or PCSX2) and the game once; NAMI remembers them in
  `data/games.json` (local only). The panel shows the game's one-time setup list (for FF7:
  Battle mode Wait), lets you check each button, and has Start / Pause / Stop, a "tell her
  what to do" box and a live view of what she sees. She opens the game if it isn't open.
  Each move: capture only the emulator window, ask the vision model (router route `gaming`,
  gpt-6.2-sol) for 1-6 buttons, validate them, press them as scan codes. Keys are only sent
  while the emulator is in front; click anywhere else and she pauses. Every call is
  checked against the spending limits and recorded as `game`. Her short comments go to chat
  and her reply voice. "play ff7" in chat or voice starts it (`play` target `console`).
  Personality version 2.2.0. Windows only; it needs OPENAI_API_KEY.
- Neon Rally, an original paddle-and-ball versus game: Tally vs Nami, first to 7, easy, normal
  or hard. Nami's side is a local, deterministic policy (`games/rally.ts`, NamiAI) with a
  reaction delay, aim spread and top speed, so she can really win or lose. It never calls
  the chat model. She reacts with expressions, gestures and short lines spoken in her reply
  voice (`games/banter.ts`). The live score and the final result go to `/api/scene`, so her
  chat and voice replies know them. She can start a game herself (the `play` action, or the
  `play_game` tool in voice calls), or you can press 🎮. Personality version 2.1.0.
- Room art pass, laid out like the reference image: the desk, gaming chair, game shelves and
  neon cat are on the left; a wooden cubby with the CRT is in the middle; the bed comes out
  from under the window; posters cover the right wall; and there's a low table with a neon
  pixel sign. Furniture is now proper (rounded) geometry with fabric, wood and floorboard
  textures, sitting plushies, curtains, a plant, fairy lights and polaroids. The art is all
  original and procedural, so there are no third-party assets.
- Room graphics setting (Settings → Room graphics). "High" adds PBR materials, one shadow
  map and bloom on the neon. "Low" has none of these. The app drops to Low for the session
  if High is too slow even at the lowest resolution.
- Extra rooms: a model in `assets/rooms/<name>/room.fbx` with baked textures shows up under
  Settings → Room. It is drawn unlit and git-ignored. Nami stays on her mark there, and only
  the face, full body, room and follow webcam shots work.

### Fixed
- A stray game case was rendered at the room origin, sticking up out of the rug's eye.
  Skipped shelf slots now get a zero-scale matrix.
- ChatGPT-migration groundwork. Checked the model ids against OpenAI's docs (docs/MODELS.md):
  `gpt-6.2-sol` is now the default text-chat model, and voice stays on `gpt-realtime-2.1-mini`,
  both chosen in `config/router.json`. Added a long-term memory store: approved-only,
  provenance on every record, local keyword retrieval before each reply, and approve, reject
  and forget in the Memory panel. Added a spending monitor with daily and monthly limits that
  refuses paid calls once a limit is reached. Added `scripts/consistency_eval.py` for
  side-by-side model checks.
- v3 Sprint 1, character expression. Added a central character-state manager (validated
  actions and consistency rules; outfit, location and modes are saved via `/api/world`).
  Added layered body language: 10 gestures (wave, shrug, facepalm, think, cheer, explain,
  sheepish, recoil, eye roll, smirk), 4 idle moves, and beat gestures while she talks.
  Added 7 more emotions from the master prompt. The reply schema now comes from the
  backend enums, and a test keeps the frontend list in sync. The debug panel shows the
  world state, with buttons to test each gesture.
- `nami_core/`: Nami's canonical character from the Master System Prompt v2.0, split into
  identity, personality, behavior, examples, preferences, state and voice files. Your profile,
  shared memories and history are personal files: git-ignored and never bundled. The files
  reload when they change. Replaces `config/nami_personality.md` (personality 2.0.0).
- 3D teeth and tongue from Nami's mouth pack, fitted at runtime to the avatar's
  own lip shapes. Lower teeth and tongue move with lip sync; the VRM file is
  untouched. See `assets/mouth/README.md`.

### Changed
- Softer mouth: VRoid's bright pink mouth interior is tinted dark wine red at load (in memory;
  the VRM file is untouched), speech opens less and rounder (MAX_MOUTH 0.5, more "oh"), and the
  pack's lower teeth are hidden by default.
- Default avatar: the user's own VRoid model ("ryoko 2", VRM 1.0) loads from
  `assets/avatars/nami.vrm` (git-ignored; its licence forbids redistribution
  and modification). Camera sits closer for real-scale VRM heads.
- Nami's room restyled after the user's reference image: neon purple/magenta
  lighting, neon cat sign, game shelves with hanging vines, dual-monitor desk
  with lava lamp, mic arm and gaming chair, night-city window with blinds and
  star string lights, bed with leopard throw and plushies, CRT shelf unit,
  posters, cat rug. All art is original (no third-party logos/characters);
  repeated items are instanced and neon glow is faked with additive sprites
  to stay light on integrated GPUs.

### Changed (room TV)
- The CRT in the neon room no longer shows the blocky pixel face. It now loops three original
  animated channels (retro sunset drive, aquarium, space with a ringed planet), flipping every
  24 s with a short burst of static (`frontend/src/avatar/tvShows.ts`, drawn at 10 fps on a
  128x96 canvas as before).

### Added (the rest of her room)
- The neon bedroom now has a fourth wall, so photo mode and close shots look finished from every
  side: a door (GAME ON sign, door hanger, hoodie and headphones on hooks, sneakers), a wardrobe
  with stickers and boxes on top, a leaning mirror, a calendar and light switch, a laundry
  basket, a low bookcase with manga, a record player and a plush cat, and a cork board. The side
  walls got a framed landscape with a plushie shelf (left) and a moon tapestry (right); the
  ceiling got a round light and glow-in-the-dark stars. All original procedural art, no new lights.
- That front side hides itself while the camera stands near or behind the wall (the usual room
  shot sits there), so the normal view is unchanged.
- Photo mode's free camera stays inside the room's walls (`Room.interior`, `keepInside` in
  photo.ts): it slides toward her instead of going behind a wall, which showed the back of the
  monitors and vines hanging in the air.

## 0.1.0 — 2026-12-13 (Sprint 0 + Sprint 1)

### Added
- Research, architecture, ADRs, privacy and testing docs; backlog in ROADMAP.md.
- FastAPI backend (modular monolith): personality loader and prompt
  composition; provider adapters (Anthropic `claude-opus-5-5`, OpenAI
  Responses, offline mock); OpenAI Realtime ephemeral session minting;
  validated `ExpressionEvent`s with a transcript classifier; simulated
  character-state engine (bounded, gradual, decays to baseline); SQLite
  conversation log with list/delete/export; cost estimation from usage;
  origin guard; serves the built UI and `assets/avatars`.
- React + Three.js UI: call screen, chat/settings/memory drawers, debug panel,
  privacy indicators, hotkeys (M mute, Esc stop, Ctrl+Shift+D debug).
- WebRTC voice client for OpenAI Realtime with latency measurement,
  interruption tracking, in-call text messages, device selection.
- Procedural cel-shaded placeholder Nami + VRM loader (three-vrm), cosy
  bedroom scene, Animation Director, amplitude lip sync, OS-voice TTS for
  text mode, adaptive render resolution.
- Tauri 2 desktop shell, Windows launcher (`scripts/run.ps1`), CC0 avatar
  fetcher.
- Tests: 28 backend, 15 frontend, headless browser smoke test.

### Not yet verified
- Windows run, live OpenAI Realtime call, live Claude/OpenAI chat, real VRM,
  measured latency and cost. See docs/TESTING.md.
