# Minecraft with Nami

Nami joins your Minecraft **Java Edition** world as a real player. She follows you, guards you,
mines, fights, builds (pillar, wall, tower, hut, heart, bridge), dances, eats and sleeps, and she
talks in Minecraft chat **and** out loud in NAMI with her own personality and memories.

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

## Limits
- Building uses blocks from her inventory (in creative she gets planks).
- She's a bot: pathfinding can get stuck in tricky terrain; say "stop" and "come here".
- Tested here only against a small test server (flying-squid), not yet in a real Minecraft world.
