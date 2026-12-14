# Play together with Nami (✨ panel)

Open ✨ in the bottom bar. Five tabs:

## 🎲 Games
- **Trivia Night**: pick a topic; you and Nami answer 8 questions (A–D keys work). With an AI key
  her brain writes the questions once per topic and they're cached in `data/trivia_cache.json`, so
  replays cost nothing. Offline, a small built-in set is used.
- **Neon Beat**: press D F J K when notes reach the line. Every song is generated (original tune).
  She plays the same song and you compare scores.
- **Neon Eights**: match the colour or the number; 8s are wild and let you pick the colour.
- **How well do you know me?**: she quizzes you about what she remembers (approved memories only),
  then you can quiz her back. Needs an AI key (NVIDIA is free).
- **Moonpatch Garden**: a little garden you grow together. Pick a seed, tap a plot to plant, tap
  again to water. Crops grow in real time (3 minutes for star-berries up to 36 for glow melons)
  while watered, even with the panel closed. Each stage needs water again; dry crops just wait,
  nothing ever dies. Rainy days (about one in four) water everything. Once a day Nami waters two
  thirsty plots when you drop by. Harvests give 🌸 petals for new seeds and more plots (up to 9);
  1 in 10 crops comes up sparkly for double. Saved in this browser (`nami.garden`).

## 🎬 Clips
Tick "Keep the last 30 seconds ready". Then 🎬 (bottom right), **F9**, or saying/typing
"Nami, clip that!" saves a vertical MP4 to `Videos\NAMI` (open it from the tab). The game is in
the clip only while 🖥 screen watching is on. If ffmpeg isn't installed the clip is saved as WebM
pieces; install ffmpeg (for example `winget install Gyan.FFmpeg`) for MP4.

### ✨ Auto-clips
On by default whenever the clip buffer is on (untick "Auto-clips" in the Clips tab to stop).
Nami adds up "hype": laughing ("hahaha", 😂), hype words ("let's go", "no way", "clutch"),
shouting in caps, game moments (Neon Rally match points and long rallies, Minecraft deaths,
diamonds, creepers, low health) and her own big reactions. When enough happens close together
she waits 4 seconds for the punchline, then saves the last 30 s as `NAMI_<time>_auto.mp4` with a
`.txt` caption and hashtags beside it. The Clips tab lists them with ✨, "copy caption" and
"delete". "How often": only the big ones / normal / lots (1-3 min apart, at most 8 an hour).
No AI calls, nothing is posted for you. Auto-clips don't count toward the clip trophies.

### 🎞 Our week (weekly recap video)
Once a week, if anything happened, a small card offers **Our week**: a 30-60 second vertical
video (540x960, like clips) with a title card, up to three of last week's clips (ones you saved
first, then her auto-clips; the funny one gets its caption on a card), your game stats and new
trophies, a line from her diary, and a goodbye card. Nami narrates each card in her local Piper
voice when it's installed (no voice = the cards still show the words; ElevenLabs is never used
here, so it costs nothing). "No thanks" hides that week's offer for good; nothing nags and there
are no streaks. The Clips tab can make **last week** or **this week so far** any time. The video
is saved next to your clips as `NAMI_recap_<monday>.mp4`; nothing is posted for you.
Needs ffmpeg. Weekly stats are the difference from the start of the week (taken the first time
the app runs that week), so the first week you use it shows clips and diary but no stats.

## 🍿 Watch party
"Start a watch party", pick the browser tab with the video and tick **Share tab audio**. She
reacts now and then and you can ask her to stay quiet during intense scenes. Netflix/Disney+
show black to screen capture.

## 📡 Stream (co-host)
1. In OBS: Sources → + → Browser → URL `http://127.0.0.1:8765/overlay` (add `?chat=1` to show
   chat), width 600, height 800, tick "Control audio via OBS". The background is see-through.
2. In ✨ → Stream: your Twitch channel and/or a YouTube live link (YouTube needs
   `YOUTUBE_API_KEY` in `.env`), how often she may answer, mods-only, blocked words. Save, then
   "start co-hosting". Use the pretend-chat box to test without going live.

### 🗳 Chat vs Nami
In the same tab, under co-hosting (which must be on: it reads the same chat):
- **Turn on**, then **start a vote now** (or set "auto vote every" in seconds). Nami reads out 2-4
  options; viewers type `!1`, `!2`, `!3` (or the move's name, e.g. `!dance`). One vote each, the
  first one counts. The winner runs when the timer ends; ties are a coin flip. The overlay shows
  a live vote box.
- Viewers can also ask: `!nami build a heart`. One ask per viewer every 2 minutes, and a wait
  between moves that you set.
- Only ticked moves can happen. Moves marked ⛏ need her in your Minecraft world; dances and
  jumps show on the overlay otherwise. During a Minecraft challenge only emotes run.
- Mean asks (hurting you or other players, griefing, TNT/lava, insults, "say …") get a playful
  no out loud.
- **Channel points** (Affiliate/Partner channels): at dev.twitch.tv/console → Applications →
  Register your own app: any name, OAuth Redirect URL `http://localhost`, Category Other, Client
  Type **Public**. Paste its Client ID, press "sign in to Twitch" and type the code it shows on
  twitch.tv/activate. Then "create Nami's rewards" (one per ticked move, plus "Ask Nami" where
  viewers type a request) and tick "use channel points". If she refuses or can't do it, the
  points are refunded. No password or secret is ever pasted into NAMI; the sign-in is saved in
  `data/twitch_token.json` and "sign out" deletes it.

## 🏆 Trophies
Games finished together, wins and losses, hours, clips, watch time and 18 trophies. Trophies are
earned only; some name a free reward for the wardrobe/room work to grant later.

## 🎮 Games she watches you play (screen watching)
Press 🖥 and share your game window. A 🎮 menu appears next to the pink "watching" pill:
- **auto-detect** (default): she names the game she sees, and if it matches a profile she reacts
  the way that game deserves. The menu then shows e.g. "auto: Roblox".
- Or pick one: Roblox, Minecraft (you playing), Cozy farming game (Stardew-style), Battle royale
  (Fortnite, Apex...), Team shooter (Valorant, CS, Overwatch), Horror, Hard action (souls-like),
  Racing. Your pick is remembered.

Each profile says what's worth a comment (falling off an obby, crops ready, the storm closing, a
boss at low health...), how to react (cozy and slow for farming, one-word callouts mid-fight,
quiet during shooter rounds and horror tension) and what she never does (read other players'
names or chat out loud, push you to spend Robux, spoil events). Each also sets how often she
may talk (12-25 s between comments). She only watches: she never presses keys in these games.

Add or change games in `config/game_reactions.json` (no code change; restart the backend).

## 📸 Photo mode
Press 📸 in the toolbar. The rest of the app hides and the dashed box shows what will be saved.
- **Pose**: held poses, or play a move (dance, twirl…) and press **⏸ pause** (or Space) at the
  moment you like. Paused, her body and hair hold still but you can still change her face.
- **Face**: smile, laugh, playful, smug, sweet, flustered, surprised, pout, sleepy.
- **Camera**: drag the picture to turn around her, scroll to zoom; presets and sliders for angle,
  aim (higher/lower on her) and tilt.
- **Filter & frame**: previewed live, saved the same way.
- **Size**: picture (window shape), phone wallpaper 1080 × 2340, PC wallpaper 1920 × 1080,
  square post 1080 × 1080.
- **📸 save picture** (or Enter) saves a PNG to Pictures/NAMI (`NAMI_PHOTOS_DIR` changes it). Then:
  copy picture (paste straight into Discord), copy share text, open folder, and for PC wallpapers
  on Windows "set as PC wallpaper". Esc leaves photo mode.

## 🟣 "Playing with Nami" on Discord
With the Discord app open on your PC, your profile shows what you're doing with Nami:
"Playing Minecraft with Nami", "Playing Stardew Valley with Nami" (the game you picked for screen
watching), a watch party, study time, music, a voice chat, photo mode or hanging out, with a
timer. Settings → **Discord status** has the off switch and "include the name of the game".
Setup: it uses your 🎧 Discord bot's app automatically (or put an Application ID in `.env` as
`NAMI_DISCORD_APP_ID`). Discord shows the app's name in the header, so name the app **NAMI** in
the Developer Portal, and upload a picture named `nami` under Rich Presence → Art Assets. When the
website is live, set `NAMI_SITE_URL` to add a "Get NAMI" button and links in share text.
