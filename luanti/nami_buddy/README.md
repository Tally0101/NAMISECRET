# nami_buddy

Nami's body in Luanti, part of the NAMI app. NAMI installs it (🕹 > 🌱 Luanti > Install mod);
the player guide is docs/LUANTI.md.

- One buddy entity (`nami_buddy:nami`), never saved with the world.
- Talks only to NAMI on this PC: it polls `http://127.0.0.1:8765/api/luanti/link` with the
  token from `link.conf` (written by NAMI). Needs `secure.http_mods = nami_buddy`.
- Runs only the closed command set of NAMI's Minecraft body (follow, guard, come, look, stop,
  stay, goto, collect, attack, build, craft, emote, eat, give, sleep, explore, hide, seek).
  Respects protection; never damages players.
- Uses the game's own character model when the game has one (player_api / mcl_player); ships
  no art of its own.
- `nami_buddy.test_spawn = (x,y,z)` is for NAMI's automated test only (a server with no players).
