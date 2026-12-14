"""Real-engine check of Nami's Luanti body: NAMI backend + a Luanti/Minetest server + the mod.

    python tests/e2e/luanti_e2e.py [path/to/luantiserver]

Starts the backend (offline brain) on 127.0.0.1:8765, installs the mod through the API into a
scratch user folder, makes a flat world with Minetest Game, starts the server and drives her
with the same /api/minecraft/do commands the panel uses. There's no player on this server, so
the mod's test-only setting nami_buddy.test_spawn puts her at a fixed spot (kept loaded).
Prints every step; exits non-zero if a check fails.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]

# a test-only monster (Minetest Game has no mobs): spawns 5 blocks from her when the e2e asks
MOB_MOD = """
local seen = ""
minetest.register_entity("nami_e2e_mob:zombie", {
  initial_properties = {physical = true, collisionbox = {-0.3, 0, -0.3, 0.3, 1.7, 0.3}, visual = "cube",
    textures = {"default_dirt.png"}, hp_max = 12, static_save = false},
  type = "monster",
  on_activate = function(self) self.object:set_armor_groups({fleshy = 100})
    self.object:set_acceleration({x = 0, y = -10, z = 0}) end,
})
local t = 0
minetest.register_globalstep(function(dt)
  t = t + dt
  if t < 1 then return end
  t = 0
  local f = io.open(minetest.get_worldpath() .. "/spawn_mob", "r")
  if not f then return end
  local want = f:read("*a") f:close()
  if want == seen then return end
  seen = want
  for _, o in ipairs(minetest.get_objects_inside_radius({x = 0, y = 9, z = 0}, 60)) do
    local e = o:get_luaentity()
    if e and e.name == "nami_buddy:nami" then
      minetest.add_entity(vector.add(o:get_pos(), {x = 4, y = 0.5, z = 0}), "nami_e2e_mob:zombie")
    end
  end
end)
"""
API = "http://127.0.0.1:8765"


def call(path: str, body: dict | None = None) -> dict:
    req = urllib.request.Request(API + path, data=None if body is None else json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"}, method="GET" if body is None else "POST")
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


def wait(pred, timeout=30.0, what="something"):
    t0 = time.time()
    while time.time() - t0 < timeout:
        s = call("/api/minecraft")
        if pred(s):
            return s
        time.sleep(0.3)
    raise SystemExit(f"FAIL: timed out waiting for {what}; last phase {s['phase']} {s['reason']}")


def main() -> int:
    server = sys.argv[1] if len(sys.argv) > 1 else (shutil.which("luantiserver") or shutil.which("minetestserver")
                                                    or "/usr/lib/minetest/minetestserver")
    tmp = Path(tempfile.mkdtemp(prefix="nami-luanti-"))
    user = tmp / ".minetest"     # HOME is tmp for the server, so this is its user folder
    (user / "worlds" / "nami").mkdir(parents=True)
    (user / "minetest.conf").write_text("max_forceloaded_blocks = 64\nnami_buddy.test_spawn = (0,9,0)\n"
                                        "creative_mode = false\nenable_damage = true\n"
                                        # the same biome everywhere (deciduous forest: grass and trees)
                                        "mg_biome_np_heat = 60, 0, (1000, 1000, 1000), 5349, 3, 0.5, 2.0\n"
                                        "mg_biome_np_humidity = 68, 0, (1000, 1000, 1000), 842, 3, 0.5, 2.0\n")
    env = {**os.environ, "NAMI_DATA_DIR": str(tmp / "data"), "NAMI_CHAT_PROVIDER": "mock",
           "OPENAI_API_KEY": "", "ANTHROPIC_API_KEY": "", "NVIDIA_API_KEY": ""}
    backend = subprocess.Popen(["uv", "run", "python", "-m", "nami"], cwd=REPO / "backend", env=env,
                               stdout=open(tmp / "backend.log", "w"), stderr=subprocess.STDOUT)
    game = None
    ok = True
    try:
        for _ in range(60):
            try:
                call("/api/minecraft")
                break
            except OSError:
                time.sleep(0.5)
        info = call("/api/luanti/install", {"folder": str(user)})
        print("installed:", info["install"])
        mob = user / "mods" / "nami_e2e_mob"
        mob.mkdir(parents=True)
        (mob / "init.lua").write_text(MOB_MOD)
        (mob / "mod.conf").write_text("name = nami_e2e_mob\n")
        (user / "worlds" / "nami" / "world.mt").write_text(
            "gameid = minetest\nbackend = sqlite3\nmg_name = flat\nload_mod_nami_buddy = true\n"
            "load_mod_nami_e2e_mob = true\n")
        (user / "worlds" / "nami" / "map_meta.txt").write_text("mg_name = flat\nmg_flags = caves,dungeons,light,decorations\n[end_of_params]\n")
        game = subprocess.Popen([server, "--world", str(user / "worlds" / "nami"), "--config", str(user / "minetest.conf"),
                                 "--port", "30123"], cwd=user, env={**os.environ, "HOME": str(tmp), "MINETEST_USER_PATH": str(user)},
                                stdout=open(tmp / "server.log", "w"), stderr=subprocess.STDOUT)
        wait(lambda s: s["luanti"]["linked"], 60, "the mod to poll NAMI")
        print("mod linked")
        call("/api/minecraft/connect", {"game": "luanti", "owner": "Tally", "username": "Nami"})
        s = wait(lambda s: s["phase"] == "playing" and s["status"].get("pos"), 30, "her to appear")
        print("playing at", s["status"]["pos"], s["status"].get("version"))

        def do(cmd: str, timeout=90.0):
            before = max([e["id"] for e in call("/api/minecraft")["events"]] or [0])
            call("/api/minecraft/do", {"command": cmd})
            s = wait(lambda s: any(e["id"] > before and e["kind"] == "action" and e["text"][:1] in "✓✗"
                                   for e in s["events"]), timeout, cmd)
            res = [e["text"] for e in s["events"] if e["id"] > before and e["kind"] == "action" and e["text"][:1] in "✓✗"][-1]
            print(f"  {cmd:24s} -> {res}   bag: {s['status'].get('inventory')}")
            return res.startswith("✓")

        checks = [
            ("emote dance", True),
            ("collect wood 4", True),
            ("craft planks 2", None),
            ("craft wooden_pickaxe", None),
            ("collect dirt 6", True),
            ("build pillar", True),
            ("explore", True),
            ("goto 3 9 3", None),
            ("eat", False),
            ("sleep", False),
            ("attack nearest", False),
            ("spawn a monster", None),
            ("attack nearest", True),
            ("hide Tally", True),
            ("stop", True),
        ]
        for cmd, want in checks:
            if cmd == "spawn a monster":
                (user / "worlds" / "nami" / "spawn_mob").write_text(str(time.time()))
                time.sleep(2.5)
                print("  (a test monster appears next to her)")
                continue
            got = do(cmd)
            if want is not None and got != want:
                ok = False
                print(f"FAIL: {cmd} expected {'success' if want else 'a clean failure'}")
        call("/api/minecraft/disconnect", {})
        time.sleep(1)
        print("left; phase", call("/api/minecraft")["phase"])
    finally:
        if game:
            game.terminate()
            game.wait(10)
        backend.terminate()
        backend.wait(10)
        errs = [ln for ln in (tmp / "server.log").read_text(errors="replace").splitlines()
                if "ERROR" in ln or "nami_buddy" in ln] if (tmp / "server.log").exists() else []
        print("server log (errors / nami_buddy lines):", *errs[-20:], sep="\n  ")
        if any("ERROR" in e for e in errs):
            ok = False
    print("OK" if ok else "FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
