# Minecraft with Nami

Nami joins your Minecraft **Java Edition** world as a real player. She follows you, guards you,
mines, fights, builds (pillar, wall, tower, hut, heart, bridge), dances, eats and sleeps, and she
talks in Minecraft chat **and** out loud in NAMI with her own personality and memories.

Don't have Minecraft? Nami also plays **Luanti**, a free Minecraft-like game: see docs/LUANTI.md.

## What you need
- Minecraft Java Edition, version **1.8.8 to 26.1** (what Mineflayer 4.39.1 supports).
- Node.js (already installed with NAMI).
- A chat AI for her brain: NVIDIA (free) or OpenAI in `.env`. Without one she still follows
  plain requests ("follow me", "get wood", "stop") with short canned lines.

## Getting her into your world
Normal "Open to LAN" worlds ask every player to sign in with a Microsoft account, and Nami
doesn't have one. Two ways around it:

1. **Private server on your PC (recommended).** In PowerShell, in the NAMI folder:
   `.\scripts\minecraft-server.ps1 -Version 1.21.11` (use your version), or add
   `-World "Your World Name"` to copy one of your singleplayer worlds in (the original stays as
   it is; your inventory doesn't come along). It downloads Mojang's official server, asks you to
   accept Minecraft's EULA, and only listens on this PC (`127.0.0.1`), so nobody else can join.
   In Minecraft: Multiplayer > Direct Connection > `localhost`.
2. **Fabric players:** the OfflineLAN mod adds an "online mode" switch to Open to LAN. Turn it
   off, open to LAN and use the port Minecraft shows.

Then in NAMI: **🕹 > ⛏ minecraft**, press **Install Minecraft parts** once, type the server
(`127.0.0.1`), port and your Minecraft name, and press **Let Nami join**. Or just tell her
"let's play Minecraft" once that's set up.

## Playing
- Talk to her in Minecraft chat (she answers you, and anyone who says her name), in NAMI chat,
  or on a call. The quick buttons in the panel work without any AI.
- She reacts on her own to big moments: getting hurt, low health, creepers, nightfall, diamonds,
  dying, and when her jobs finish or fail. She won't keep retrying a job that just failed.
- The top bar shows "⛏ in Minecraft" while she's in. **Leave the world** takes her out; closing
  NAMI does too.
- When a session lasts a few minutes she remembers a one-line summary (shown in 🧠 Memory).

## Challenges (🏆 in the panel while she's in your world)
- **Build-off:** pick a blueprint (or random). She builds it next to her; you build the same
  thing and press "I finished mine" when you're done. First one wins. 15-minute limit.
- **Hide and seek:** "Nami hides": she runs off 20-35 blocks (behind leaves if she can) and
  crouches; walk up to her (3 blocks) or press "found her". 5 minutes. "Nami seeks": she stays
  put counting to 30, then searches in a widening spiral and only finds you if she can really
  see you (within 12 blocks, nothing solid in between).
- **Protect Nami:** she crouches in place and won't fight, even when hit. If it's day she waits
  for night; survive until the sun comes up. If she dies, it's just a rematch.
- **Speedrun buddy:** timer and splits. Splits happen on their own from what she carries (first
  wood, crafting table, pickaxes, iron, blaze rods, eyes of ender) and when she enters the Nether
  or the End; press "split" for your own and "we beat it" at the end. Best time is kept.
- **Nami hardcore:** she has one life; the panel keeps her longest run.
- Records (best times and counts only) are in `data/mc_challenges.json`.

## What she handles on her own
- **Following:** she keeps up when you run, picks you up again after you respawn or teleport,
  says so if she loses you, and goes back to following/guarding after every job.
- **Mining:** stone and ore need a pickaxe, so she gathers wood, crafts planks, sticks, a
  crafting table and a wooden (or stone) pickaxe first. Diamonds need iron: she'll tell you.
- **Building:** she builds in front of where she was when you asked. With too few blocks she
  digs dirt first (a hut needs 71, so that takes a few minutes), comes back and builds, using
  whatever building blocks she has. She steps out of the way instead of building into you.
- **Fighting:** she never attacks players, only mobs.

## She learns
When something fails and she then gets it working, she remembers the steps that worked and
follows them by herself the next time it fails ("she knows this one"). See what she learned and
forget any of it under 📘 in the Minecraft panel. Details: docs/SKILLS.md.

## Limits
- Pathfinding can still get stuck in tricky terrain; say "stop" and "come here".
- Tested against a small test server (flying-squid 1.16.5): following (18 blocks), digging,
  a heart (27/27), tower (40/40) and wall (15/15) from empty pockets, beating a zombie.
  That server can't craft, so tool crafting is untested, and newer versions (1.20+) of that
  test server are too buggy to test on. Nothing has been tried in a real Minecraft world yet.
