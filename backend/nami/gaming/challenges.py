"""Minecraft challenge modes: one-click games Nami and Tally play in Tally's world.

Five challenges, all driven by the same closed command set as normal play (gaming/minecraft.py):
- blueprint  : build-off. Nami builds a blueprint from the set; Tally builds the same thing. First done wins.
- hide_seek  : Nami hides (Tally seeks) or Nami seeks (Tally hides). 5 minutes.
- protect    : protect Nami for one night. She stays put and can't fight; survive until sunrise.
- speedrun   : speedrun buddy. A timer with splits (first wood, stone pickaxe, iron, Nether...)
               and Nami follows Tally and helps.
- hardcore   : Nami has one life. How long can she last? Best time is kept.

This module is pure game logic with an injectable clock (tested without Minecraft). It turns
game events into: commands for her body, short prompts for her brain ("react to this"), and
the public state the panel shows. Losing never punishes anyone: a lost round is just a round.
"""

from __future__ import annotations

import json
import random
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path

BLUEPRINTS = {   # same names as SHAPES in minecraft/lib.mjs (blueprint set)
    "hut": "a 5x5 hut with a doorway and a flat roof (71 blocks)",
    "tower": "a hollow 3x3 tower, 5 tall",
    "heart": "a heart, 7 wide and 6 tall",
    "arch": "an arch: two 3-tall legs 4 apart and a 5-wide top",
    "pyramid": "a 3-step pyramid: 5x5, then 3x3, then 1 on top (35 blocks)",
    "well": "a well: a 3x3 ring 2 tall around a 1-deep middle, four corner posts and a 3x3 roof",
    "lighthouse": "a hollow 3x3 lighthouse, 5 tall with a closed top (6 tall in all)",
}

CHALLENGES = {
    "blueprint": {"title": "Build-off", "icon": "🏗",
                  "blurb": "Pick a blueprint. Nami builds it, you build the same thing. First one done wins."},
    "hide_seek": {"title": "Hide and seek", "icon": "🙈",
                  "blurb": "Nami hides and you find her, or you hide and she looks. 5 minutes."},
    "protect": {"title": "Protect Nami", "icon": "🛡",
                "blurb": "She stays put and can't fight. Keep her alive for one whole night."},
    "speedrun": {"title": "Speedrun buddy", "icon": "⏱",
                 "blurb": "A run timer with splits. Nami follows you, helps and calls out your times."},
    "hardcore": {"title": "Nami hardcore", "icon": "💀",
                 "blurb": "Nami has one life. Play normally; how long can she survive?"},
}

HIDE_SECONDS = 300
COUNT_SECONDS = 30
BUILD_LIMIT_S = 15 * 60

# speedrun splits, in order: (key, label, test on her status / events)
SPLITS = [
    ("wood", "first wood", lambda inv, dim: any("_log" in i for i in inv)),
    ("table", "crafting table", lambda inv, dim: any(i.startswith("crafting_table") for i in inv)),
    ("wood_pick", "wooden pickaxe", lambda inv, dim: any("_pickaxe" in i for i in inv)),
    ("stone_pick", "stone pickaxe", lambda inv, dim: any(i.startswith(("stone_pickaxe", "iron_pickaxe", "diamond_pickaxe")) for i in inv)),
    ("iron", "iron", lambda inv, dim: any(i.startswith(("raw_iron", "iron_ingot")) for i in inv)),
    ("nether", "the Nether", lambda inv, dim: "nether" in dim),
    ("blaze", "blaze rods", lambda inv, dim: any(i.startswith("blaze_rod") for i in inv)),
    ("eyes", "eyes of ender", lambda inv, dim: any(i.startswith("ender_eye") for i in inv)),
    ("end", "the End", lambda inv, dim: dim.endswith("the_end") or dim == "end"),
]


def clock_text(s: float) -> str:
    s = int(max(0, s))
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


@dataclass
class Run:
    kind: str
    started: float                      # clock() at start
    started_at: float                   # wall time, for the panel
    opts: dict = field(default_factory=dict)
    phase: str = "running"              # running | done
    stage: str = ""                     # sub-step: counting / hiding / seeking / waiting_night / night ...
    stage_at: float = 0.0
    outcome: str = ""                   # tally_won | nami_won | survived | failed | finished | ended
    result_text: str = ""
    ended: float | None = None
    splits: list[dict] = field(default_factory=list)
    nami_done: bool = False
    tally_done: bool = False


@dataclass
class Step:
    """What the agent should do after something happened."""
    actions: list[dict] = field(default_factory=list)   # validated commands for her body
    prompt: str | None = None                           # a moment for her brain to react to
    important: bool = True


class Challenges:
    def __init__(self, owner: Callable[[], str], records_path: Path | None = None,
                 clock: Callable[[], float] = time.monotonic, rng: random.Random | None = None):
        self.owner = owner                       # Tally's Minecraft name (may be "")
        self.path = records_path
        self.clock = clock
        self.rng = rng or random.Random()
        self.run: Run | None = None
        self.records = self._load()

    # -- records (best times; nothing personal) --------------------------------------
    def _load(self) -> dict:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8")) if self.path else {}
            return {"best": dict(data.get("best", {})), "played": dict(data.get("played", {})),
                    "won": dict(data.get("won", {}))}
        except (OSError, ValueError):
            return {"best": {}, "played": {}, "won": {}}

    def _save(self) -> None:
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self.records, indent=1), encoding="utf-8")

    def elapsed(self) -> float:
        if not self.run:
            return 0.0
        return (self.run.ended if self.run.ended is not None else self.clock()) - self.run.started

    def active(self) -> bool:
        return bool(self.run and self.run.phase == "running")

    # -- start / finish ---------------------------------------------------------------
    def start(self, kind: str, opts: dict | None = None, status: dict | None = None) -> Step:
        if kind not in CHALLENGES:
            raise ValueError(f"unknown challenge {kind}")
        opts = dict(opts or {})
        now = self.clock()
        self.run = Run(kind, now, time.time(), opts, stage_at=now)
        self.records["played"][kind] = self.records["played"].get(kind, 0) + 1
        self._save()
        owner = self.owner() or None
        title = CHALLENGES[kind]["title"]
        if kind == "blueprint":
            bp = opts.get("blueprint")
            if bp not in BLUEPRINTS:
                bp = self.rng.choice(list(BLUEPRINTS))
            opts["blueprint"] = bp
            self.run.stage = "building"
            return Step([{"type": "build", "shape": bp, "block": None}],
                        f"[challenge start] Build-off! You and Tally both build {BLUEPRINTS[bp]}. First one done wins. "
                        "Hype it up and say GO!")
        if kind == "hide_seek":
            role = opts.get("role") if opts.get("role") in ("nami_hides", "nami_seeks") else "nami_hides"
            opts["role"] = role
            if role == "nami_hides":
                self.run.stage = "hiding"
                return Step([{"type": "hide", "player": owner}],
                            "[challenge start] Hide and seek: YOU hide, Tally seeks. Tell Tally to close their eyes "
                            "and count to 30. Don't say where you're going!")
            self.run.stage = "counting"
            return Step([{"type": "stay"}],
                        "[challenge start] Hide and seek: Tally hides, YOU seek. Say you're covering your eyes "
                        "and counting to 30, then you'll come looking. You can only find them by really seeing them.")
        if kind == "protect":
            night = status is not None and status.get("day") is False
            self.run.stage = "night" if night else "waiting_night"
            return Step([{"type": "stay"}],
                        "[challenge start] Protect Nami: you stay put and CAN'T fight tonight; Tally has to keep "
                        "you alive until sunrise. Be dramatically nervous and cheer them on."
                        + ("" if night else " It's still day: tell Tally to get ready for the dark."))
        if kind == "speedrun":
            self.run.stage = "running"
            return Step([{"type": "follow", "player": owner}],
                        "[challenge start] Speedrun! The timer is running. You're Tally's speedrun buddy: follow, "
                        "help get wood and stone, and call out splits. Short, fast, hype lines.")
        # hardcore
        self.run.stage = "alive"
        return Step([], f"[challenge start] {title}: you have ONE life now. Play it careful (eat, avoid the dark, "
                        "stay near Tally) and be a little dramatic about it.")

    def _finish(self, outcome: str, text: str) -> None:
        r = self.run
        if not r or r.phase != "running":
            return
        r.phase, r.outcome, r.result_text, r.ended = "done", outcome, text, self.clock()
        secs = r.ended - r.started
        if outcome in ("tally_won", "nami_won", "survived", "finished"):
            self.records["won"][r.kind] = self.records["won"].get(r.kind, 0) + 1
        key = {"speedrun": "speedrun", "hardcore": "hardcore"}.get(r.kind)
        if key == "speedrun" and outcome == "finished":
            best = self.records["best"].get(key)
            if best is None or secs < best:
                self.records["best"][key] = round(secs, 1)
        if key == "hardcore":
            best = self.records["best"].get(key)
            if best is None or secs > best:
                self.records["best"][key] = round(secs, 1)
        self._save()

    def end(self) -> Step:
        """Tally pressed End."""
        r = self.run
        if not r or r.phase != "running":
            return Step()
        secs = self.elapsed()
        if r.kind == "hardcore":
            self._finish("survived", f"Nami survived {clock_text(secs)} in hardcore")
            return Step([], f"[challenge over] Hardcore ended with you still alive after {clock_text(secs)}! Celebrate.")
        if r.kind == "speedrun":
            self._finish("ended", f"run stopped at {clock_text(secs)}")
            return Step([], f"[challenge over] The speedrun was stopped at {clock_text(secs)}. Say GG.", important=False)
        self._finish("ended", "stopped early")
        return Step([{"type": "stop"}], "[challenge over] Tally ended the challenge early. Shrug it off, no big deal.",
                    important=False)

    # -- Tally's buttons ---------------------------------------------------------------
    def mark(self, what: str) -> Step:
        r = self.run
        if not r or r.phase != "running":
            return Step()
        secs = clock_text(self.elapsed())
        if what == "tally_done" and r.kind == "blueprint":
            r.tally_done = True
            if not r.nami_done:
                self._finish("tally_won", f"Tally finished the {r.opts['blueprint']} first ({secs})")
                return Step([{"type": "stop"}], f"[challenge over] Tally finished their {r.opts['blueprint']} first "
                            f"in {secs} and WON the build-off. Be a good sport and congratulate them.")
        if what == "split" and r.kind == "speedrun":
            r.splits.append({"key": f"manual{len(r.splits)}", "label": "split", "t": round(self.elapsed(), 1)})
            return Step([], f"[speedrun split] Tally hit a split at {secs}. Call it out quick.", important=False)
        if what == "finished" and r.kind == "speedrun":
            self._finish("finished", f"run finished in {secs}")
            return Step([], f"[challenge over] The speedrun is DONE in {secs}! Go wild.")
        if what == "found" and r.kind == "hide_seek" and r.opts.get("role") == "nami_hides":
            return self.on_event("found", "Tally says they found you")
        return Step()

    # -- the game talking --------------------------------------------------------------
    def on_event(self, kind: str, detail: str) -> Step:
        r = self.run
        if not r or r.phase != "running":
            return Step()
        secs = clock_text(self.elapsed())
        owner = self.owner() or None
        if kind == "death":
            if r.kind == "protect":
                self._finish("failed", "Nami didn't make it to sunrise")
                return Step([], "[challenge over] You died before sunrise. Protect Nami failed. Laugh it off, no "
                            "blame, ask for a rematch.")
            if r.kind == "hardcore":
                self._finish("failed", f"Nami lasted {secs} in hardcore")
                return Step([{"type": "stop"}], f"[challenge over] You died in hardcore after {secs}. Be dramatic about "
                            "it, but in a funny way. No blaming anyone.")
            return Step()
        if r.kind == "protect":
            if kind == "night" and r.stage == "waiting_night":
                r.stage, r.stage_at = "night", self.clock()
                return Step([], "[challenge] Night has fallen! Monsters are coming. Panic a little and cheer Tally on.")
            if kind == "morning" and r.stage == "night":
                self._finish("survived", f"Nami survived the night ({secs})")
                return Step([{"type": "stop"}, {"type": "emote", "kind": "dance"}],
                            "[challenge over] The sun is up and you're ALIVE! Tally protected you all night. Celebrate them.")
            if kind == "hurt" and r.stage == "night":
                return Step([], f"[challenge] {detail}. Yell for help!", important=False)
            return Step()
        if r.kind == "hide_seek":
            if kind == "found" and r.opts.get("role") == "nami_hides":
                self._finish("tally_won", f"Tally found Nami in {secs}")
                return Step([], f"[challenge over] Tally found you in {secs}! Act caught out, then congratulate them.")
            if kind == "spotted" and r.opts.get("role") == "nami_seeks":
                self._finish("nami_won", f"Nami found Tally in {secs}")
                return Step([], f"[challenge over] You FOUND Tally ({secs})! Gloat a tiny bit, playfully.")
            return Step()
        if r.kind == "speedrun" and kind == "dimension":
            return self._check_splits([], detail)
        return Step()

    def on_done(self, action: dict, ok: bool, detail: str) -> Step:
        r = self.run
        if not r or r.phase != "running":
            return Step()
        if r.kind == "blueprint" and action.get("type") == "build" and action.get("shape") == r.opts.get("blueprint"):
            secs = clock_text(self.elapsed())
            r.nami_done = True
            if ok and not r.tally_done:
                self._finish("nami_won", f"Nami finished the {r.opts['blueprint']} first ({secs})")
                return Step([{"type": "emote", "kind": "jump"}],
                            f"[challenge over] You finished your {r.opts['blueprint']} first ({secs}) and won the "
                            "build-off! Gloat playfully and compliment Tally's build anyway.")
            if not ok:
                self._finish("tally_won", f"Nami's build fell apart ({detail})")
                return Step([], f"[challenge over] Your build didn't work out ({detail}), so Tally wins the build-off. "
                            "Own it with humor.")
        if r.kind == "hide_seek" and r.opts.get("role") == "nami_seeks" and action.get("type") == "seek" and not ok:
            self._finish("tally_won", "Nami couldn't find Tally")
            return Step([{"type": "come", "player": self.owner() or None}],
                        "[challenge over] You searched everywhere and couldn't find Tally. They win! Ask where they were.")
        return Step()

    def on_status(self, status: dict) -> Step:
        if not self.run or self.run.phase != "running" or self.run.kind != "speedrun":
            return Step()
        return self._check_splits(list(status.get("inventory") or []), str(status.get("dimension") or ""))

    def _check_splits(self, inv: list[str], dim: str) -> Step:
        r = self.run
        assert r is not None
        have = {s["key"] for s in r.splits}
        new = [(k, label) for k, label, test in SPLITS if k not in have and test(inv, dim)]
        for k, label in new:
            r.splits.append({"key": k, "label": label, "t": round(self.elapsed(), 1)})
        if not new:
            return Step()
        if any(k == "end" for k, _ in new):
            secs = clock_text(self.elapsed())
            self._finish("finished", f"reached the End in {secs}")
            return Step([], f"[challenge over] You reached the End! Run time {secs}. Go wild.")
        labels = ", ".join(label for _, label in new)
        return Step([], f"[speedrun split] {labels} at {clock_text(self.elapsed())}. Call it out in a few words.",
                    important=False)

    def tick(self) -> Step:
        """Every few seconds: timers."""
        r = self.run
        if not r or r.phase != "running":
            return Step()
        now = self.clock()
        secs = clock_text(self.elapsed())
        if r.kind == "hide_seek":
            if r.stage == "counting" and now - r.stage_at >= COUNT_SECONDS:
                r.stage, r.stage_at = "seeking", now
                return Step([{"type": "seek", "player": self.owner() or None}],
                            "[challenge] 30! Ready or not, here you come! Say it out loud.")
            if now - r.started >= HIDE_SECONDS + (COUNT_SECONDS if r.opts.get("role") == "nami_seeks" else 0):
                if r.opts.get("role") == "nami_hides":
                    self._finish("nami_won", "Tally didn't find Nami in 5 minutes")
                    return Step([{"type": "come", "player": self.owner() or None}],
                                "[challenge over] Time's up, Tally never found you! You win. Tell them where you were "
                                "hiding as you walk back.")
                self._finish("tally_won", "Nami didn't find Tally in 5 minutes")
                return Step([{"type": "stop"}], "[challenge over] Time's up, you never found Tally! They win. "
                            "Ask where they were hiding.")
        if r.kind == "blueprint" and now - r.started >= BUILD_LIMIT_S:
            self._finish("ended", "time ran out (15 minutes)")
            return Step([{"type": "stop"}], f"[challenge over] The build-off ran out of time at {secs}. Call it a draw.")
        return Step()

    # -- views ---------------------------------------------------------------------------
    def prompt_text(self) -> str:
        r = self.run
        if not r or r.phase != "running":
            return ""
        c = CHALLENGES[r.kind]
        extra = {
            "blueprint": f"You're building {r.opts.get('blueprint')}; Tally builds the same.",
            "hide_seek": ("You are HIDING: never reveal where you are, even if asked."
                          if r.opts.get("role") == "nami_hides" else "You are SEEKING Tally."),
            "protect": "You must NOT fight or move; Tally defends you. Don't use attack/follow/guard commands.",
            "speedrun": "Splits so far: " + (", ".join(f"{s['label']} {clock_text(s['t'])}" for s in r.splits) or "none"),
            "hardcore": "One life: be careful, eat early, avoid fights you don't need.",
        }[r.kind]
        return (f"\nCHALLENGE RUNNING: {c['title']} ({clock_text(self.elapsed())} in, stage {r.stage}). {extra}\n")

    def public(self) -> dict:
        r = self.run
        run = None
        if r:
            run = {**asdict(r), "title": CHALLENGES[r.kind]["title"], "elapsed": round(self.elapsed(), 1),
                   "blueprint_text": BLUEPRINTS.get(r.opts.get("blueprint", ""), "")}
        return {"catalog": CHALLENGES, "blueprints": BLUEPRINTS, "run": run, "records": self.records}
