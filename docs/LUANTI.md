# Luanti with Nami (free)

[Luanti](https://www.luanti.org) (it used to be called Minetest) is a free, open-source block
game a lot like Minecraft. Nami can play it with you: she appears next to you in your world,
follows you, chops trees, digs, crafts, builds, fights monsters, plays hide and seek and talks
in chat and out loud in NAMI, with the same brain, commands and challenges as in Minecraft.
Your friends can join too, and it costs nobody anything.

## One-time setup (Windows)
1. **Get Luanti** from luanti.org > Download (the Windows installer, 5.15 or newer). Open it.
2. **Pick a game.** In Luanti: Content > Browse online content, and install one:
   - **VoxeLibre** or **Mineclonia**: the closest to Minecraft (monsters, hunger, villages).
   - **Minetest Game**: simpler, no monsters unless you add the "Mobs Redo" + "Mobs Monster" mods.
3. **Install Nami's mod from NAMI.** 🕹 > 🌱 Luanti (free) > **Install mod**. NAMI finds Luanti's
   folder by itself; if it can't, in Luanti open About > **Open User Data Directory**, copy that
   folder's path into the box and press Install mod again. This:
   - copies `nami_buddy` into Luanti's `mods` folder, with a private link key just for your PC;
   - adds `secure.http_mods = nami_buddy` to `minetest.conf`, which lets the mod talk to NAMI
     (only to NAMI on this PC, at 127.0.0.1). If Luanti was open, close and reopen it once.
4. **Turn the mod on in your world.** In Luanti: Start Game > pick or make a world > **Select
   Mods** > tick **nami_buddy** > Save.

## Playing
1. Start NAMI, then open your world in Luanti (singleplayer is fine). The panel shows
   "🟢 your game is talking to NAMI".
2. Type your Luanti name in the panel and press **Let Nami join**. She pops in next to you and
   says hi. Or just tell her "let's play Luanti" once that's set up.
3. Talk to her in Luanti chat (T key), in NAMI chat, or on a call. The quick buttons in the
   panel (follow, protect, get wood, build...) work even without an AI key.
4. **Leave the world** in the panel takes her out. Closing NAMI or the game does too.
5. Type `/nami` in Luanti chat to check the link.

**Friends:** tick "Host Server" when you start the world and give friends your address (port
30000 by default; outside your home network you'd need port forwarding). Only your PC needs
NAMI and the mod; friends just join with normal Luanti. She listens to you, and to anyone who
says her name.

## What she can do
The same commands as in Minecraft: follow, protect (guard), come, look, stop, get/collect
blocks (wood, stone, dirt, sand, coal, iron, flowers, or a block name), attack monsters, craft
(planks, sticks, pickaxes, torches... with the game's own recipes from what she carries), build
(pillar, wall, tower, hut, heart, bridge, arch, pyramid, well, lighthouse), give you items, eat,
explore, emotes, and the challenges: build-off, hide and seek both ways, protect Nami for a
night, Nami hardcore. (The speedrun buddy splits are Minecraft items, so that one is hidden.)

## How it's different from Minecraft
- She's a **buddy character**, not a second player account: she doesn't take a server slot or
  need a login, and she isn't in the player list.
- She carries her own bag (shown in the panel). In creative mode she can build without blocks.
- She **never** digs or builds in protected areas, never places blocks inside anyone, and
  **can't hurt players** (players can't hurt her either; a tap says hi).
- No hunger, and she can't sleep in beds yet. If she gets knocked out she comes back next to you.
- She looks like the game's default character for now.

## If something's wrong
- **"I can't reach the NAMI app" in Luanti chat:** the `secure.http_mods` line is missing.
  Press Install mod again (or in Luanti: Settings > All settings, search `http_mods`, type
  `nami_buddy`), then restart Luanti.
- **"Luanti didn't answer"** in NAMI: the world isn't open, or nami_buddy isn't ticked in Select
  Mods for that world.
- **"wrong or missing link token"**: press Reinstall mod (it rewrites the key), then restart the world.
- **She lost you:** say "come here"; if you're more than 40 blocks away she hops over to you.
