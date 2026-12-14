"""Nami's Minecraft skill book: she remembers what worked and gets better the more she plays.

Like Voyager's skill library (Wang et al. 2023), but with no code: a skill ("recipe") is a short
list of commands from the closed set in gaming/minecraft.py that the bot itself reported as
working, in order, ending in the goal. Nothing here is model output that gets executed: every
step is re-checked with ``parse_do`` before it is saved, loaded, imported or replayed.

How she learns (all local, data/mc_skills.json):
- A goal is a ``collect``, ``craft``, ``build`` or ``attack`` command.
- When a goal FAILS, an attempt opens. Commands that WORK in the next few minutes are its steps.
  When the same goal then works, the steps plus the goal become a recipe ("verified": the bot
  reported every step as done). The same recipe learned again counts as another win.
- Every goal also keeps plain win/try counts per situation (game mode, best pickaxe), so she
  can be told "collect diamond usually fails with a wooden pickaxe".

How she uses it:
- Her game prompt gets a short "what you've learned" list (``prompt_text``).
- When a goal fails and she has a trusted recipe for it, the agent replays the recipe once
  (``recipe_for``), which is how she fixes "needs a stone pickaxe" by herself next time.

Sharing (after launch, see docs/SKILLS.md): ``export_shareable`` gives only goals, steps,
situation and counts: no player names, no coordinates, no chat, no times. ``import_shared`` is
the only way in for recipes from elsewhere and validates each one the same way. Sharing is off
by default and has no live server yet (``SYNC_LIVE``).
"""

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path

SCHEMA = 1
SYNC_LIVE = False                       # flipped when the recipe server exists (docs/SKILLS.md)
GOALS = ("collect", "craft", "build", "attack")
STEP_TYPES = ("collect", "craft", "build", "attack", "explore")   # no player, no coordinates
PERSONAL = ("player", "x", "y", "z")
ATTEMPT_S = 10 * 60                     # steps must happen within 10 minutes of the failure
MAX_STEPS = 6                           # steps before the goal
MAX_RECIPES = 200
TRUST_RATE = 0.5                        # replay only recipes that work at least about half the time
TIERS = ("none", "wooden", "stone", "iron", "golden", "diamond", "netherite")


def goal_of(action: dict) -> str | None:
    """'collect iron 4' -> 'collect iron'. Counts don't change what the goal is."""
    t = action.get("type")
    if t not in GOALS:
        return None
    arg = {"collect": "block", "craft": "item", "build": "shape", "attack": "target"}[t]
    v = action.get(arg) or ("nearest" if t == "attack" else None)
    return f"{t} {v}" if v else None


def clean_step(action: dict) -> dict | None:
    """Keep a command only if it can be a recipe step: known type, nothing personal, still valid."""
    # imported here because minecraft.py imports this module
    from .minecraft import describe_action, parse_do

    if not isinstance(action, dict) or action.get("type") not in STEP_TYPES:
        return None
    step = {k: v for k, v in action.items() if k not in PERSONAL and v is not None}
    again = parse_do(describe_action(step))
    if again is None:
        return None
    again = {k: v for k, v in again.items() if v is not None}
    return again if again == step else None


def pickaxe_tier(inventory: list[str] | None) -> str:
    best = 0
    for entry in inventory or []:
        name = str(entry).split(" ", 1)[0]
        if name.endswith("_pickaxe"):
            t = name[: -len("_pickaxe")]
            if t in TIERS:
                best = max(best, TIERS.index(t))
    return TIERS[best]


def situation(status: dict | None) -> dict:
    """The parts of the game state that decide whether a recipe works. Nothing about where or who."""
    s = status or {}
    dim = str(s.get("dimension") or "overworld").replace("minecraft:", "")
    return {"mode": str(s.get("gamemode") or "survival"), "dim": dim if dim in ("overworld", "the_nether", "the_end") else "overworld",
            "pick": pickaxe_tier(s.get("inventory"))}


def situation_key(sit: dict) -> str:
    return f"{sit.get('mode')}/{sit.get('pick')}"


def describe_steps(steps: list[dict]) -> str:
    from .minecraft import describe_action
    return " → ".join(describe_action(s) for s in steps)


@dataclass
class Recipe:
    id: str
    goal: str
    steps: list[dict]                    # the last step is the goal itself
    situation: dict
    wins: int = 1
    tries: int = 1
    learned_at: float = 0.0
    last_used: float = 0.0
    source: str = "mine"                 # mine | shared

    @property
    def rate(self) -> float:
        return (self.wins + 1) / (self.tries + 2)       # a recipe that worked once isn't "100%"

    def public(self) -> dict:
        return {**asdict(self), "rate": round(self.rate, 2), "text": describe_steps(self.steps)}


def recipe_id(goal: str, steps: list[dict]) -> str:
    raw = json.dumps([goal, steps], sort_keys=True)
    return hashlib.sha256(raw.encode()).hexdigest()[:12]


@dataclass
class _Attempt:
    goal: str
    opened: float
    steps: list[dict] = field(default_factory=list)


class SkillBook:
    def __init__(self, path: Path | None = None, clock: Callable[[], float] = time.time):
        self.path = path
        self.clock = clock
        self.recipes: dict[str, Recipe] = {}
        self.stats: dict[str, dict[str, list[int]]] = {}    # goal -> situation key -> [wins, tries]
        self.sharing = False                                 # Tally opted in to share (not live yet)
        self._open: dict[str, _Attempt] = {}
        self._replaying: str | None = None
        self._load()

    # -- storage ---------------------------------------------------------------------
    def _load(self) -> None:
        if not self.path or not self.path.exists():
            return
        try:
            d = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(d, dict) or d.get("schema") != SCHEMA:
            return
        self.sharing = bool(d.get("sharing"))
        self.stats = {g: {k: [int(v[0]), int(v[1])] for k, v in by.items()}
                      for g, by in (d.get("stats") or {}).items() if isinstance(by, dict)}
        for raw in d.get("recipes") or []:
            r = self._validate(raw)
            if r:
                self.recipes[r.id] = r

    def _save(self) -> None:
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"schema": SCHEMA, "sharing": self.sharing, "stats": self.stats,
                                   "recipes": [asdict(r) for r in self.recipes.values()]}, indent=1),
                       encoding="utf-8")
        tmp.replace(self.path)

    @staticmethod
    def _validate(raw: object, source: str | None = None) -> Recipe | None:
        """The one gate for every recipe that is loaded, imported or (later) downloaded."""
        if not isinstance(raw, dict):
            return None
        steps_raw = raw.get("steps")
        if not isinstance(steps_raw, list) or not 2 <= len(steps_raw) <= MAX_STEPS + 1:
            return None
        steps = [clean_step(s) for s in steps_raw]
        if any(s is None for s in steps):
            return None
        goal = goal_of(steps[-1])
        if not goal or goal != raw.get("goal") or any(goal_of(s) == goal for s in steps[:-1]):
            return None
        sit = raw.get("situation") if isinstance(raw.get("situation"), dict) else {}
        sit = {"mode": str(sit.get("mode", "survival"))[:12], "dim": str(sit.get("dim", "overworld"))[:12],
               "pick": sit.get("pick") if sit.get("pick") in TIERS else "none"}
        try:
            wins, tries = max(0, int(raw.get("wins", 1))), max(1, int(raw.get("tries", 1)))
            learned, used = float(raw.get("learned_at", 0)), float(raw.get("last_used", 0))
        except (TypeError, ValueError):
            return None
        return Recipe(id=recipe_id(goal, steps), goal=goal, steps=steps, situation=sit,
                      wins=min(wins, tries), tries=tries, learned_at=learned, last_used=used,
                      source=source or ("shared" if raw.get("source") == "shared" else "mine"))

    # -- learning --------------------------------------------------------------------
    def record(self, action: dict, ok: bool, status: dict | None = None) -> str | None:
        """One finished command from the bot. Returns a short note when she learned something."""
        now = self.clock()
        for g in [g for g, a in self._open.items() if now - a.opened > ATTEMPT_S]:
            del self._open[g]
        goal = goal_of(action)
        if goal:
            by = self.stats.setdefault(goal, {})
            w_t = by.setdefault(situation_key(situation(status)), [0, 0])
            w_t[0] += 1 if ok else 0
            w_t[1] += 1
        note = None
        if not ok:
            if goal and goal not in self._open:
                self._open[goal] = _Attempt(goal, now)
        else:
            step = clean_step(action)
            attempt = self._open.pop(goal, None) if goal else None
            if attempt and attempt.steps and step:
                note = self._learn(goal, [*attempt.steps, step], status)
            if step:
                for a in self._open.values():
                    if len(a.steps) < MAX_STEPS and goal_of(step) != a.goal:
                        a.steps.append(step)
        if goal and self._replaying and self.recipes.get(self._replaying, None) and \
                self.recipes[self._replaying].goal == goal:
            self._replaying = None
        self._save()
        return note

    def _learn(self, goal: str, steps: list[dict], status: dict | None) -> str:
        rid = recipe_id(goal, steps)
        r = self.recipes.get(rid)
        now = self.clock()
        if r:
            r.wins += 1
            if rid != self._replaying:          # a replay already counted its try
                r.tries += 1
            r.wins = min(r.wins, r.tries)
            r.last_used = now
            return f"that recipe worked again ({r.wins}/{r.tries}): {describe_steps(steps)}"
        if len(self.recipes) >= MAX_RECIPES:     # forget the weakest, oldest one
            worst = min(self.recipes.values(), key=lambda x: (x.rate, x.last_used or x.learned_at))
            del self.recipes[worst.id]
        self.recipes[rid] = Recipe(rid, goal, steps, situation(status), learned_at=now, last_used=now)
        return f"learned how to {goal}: {describe_steps(steps)}"

    # -- using -----------------------------------------------------------------------
    def recipe_for(self, action: dict, status: dict | None = None) -> Recipe | None:
        """The best trusted recipe for this goal, preferring ones learned in the same situation."""
        goal = goal_of(action)
        if not goal:
            return None
        sit = situation(status)
        options = [r for r in self.recipes.values() if r.goal == goal and r.wins >= 1 and r.rate >= TRUST_RATE
                   and r.situation.get("mode") == sit["mode"]]
        if not options:
            return None
        return max(options, key=lambda r: (r.situation.get("pick") == sit["pick"], r.rate, r.wins, r.last_used))

    def start_replay(self, recipe: Recipe) -> None:
        recipe.tries += 1
        recipe.last_used = self.clock()
        self._replaying = recipe.id
        self._save()

    def replay_failed(self) -> None:
        self._replaying = None

    def prompt_text(self, status: dict | None = None, limit: int = 6) -> str:
        best: dict[str, Recipe] = {}
        for r in sorted(self.recipes.values(), key=lambda r: (r.rate, r.wins), reverse=True):
            best.setdefault(r.goal, r)
        lines = [f"- {g}: {describe_steps(r.steps)} (worked {r.wins}/{r.tries})" for g, r in list(best.items())[:limit]]
        key = situation_key(situation(status))
        hard = sorted(((g, by[key]) for g, by in self.stats.items() if key in by and by[key][1] >= 3
                       and by[key][0] / by[key][1] < 0.34), key=lambda x: x[1][1], reverse=True)[:3]
        lines += [f"- {g} usually FAILS like this (worked {w}/{t}); try getting a better tool first" for g, (w, t) in hard]
        if not lines:
            return ""
        return "What you've learned from playing before (use it, it's verified):\n" + "\n".join(lines) + "\n"

    # -- panel + sharing ----------------------------------------------------------------
    def public(self) -> dict:
        rs = sorted(self.recipes.values(), key=lambda r: (r.last_used or r.learned_at), reverse=True)
        return {"recipes": [r.public() for r in rs], "sharing": self.sharing, "sync_live": SYNC_LIVE,
                "goals_tracked": len(self.stats)}

    def forget(self, rid: str) -> bool:
        gone = self.recipes.pop(rid, None) is not None
        self._save()
        return gone

    def forget_all(self) -> None:
        self.recipes.clear()
        self.stats.clear()
        self._open.clear()
        self._save()

    def set_sharing(self, on: bool) -> None:
        self.sharing = bool(on)
        self._save()

    def export_shareable(self) -> list[dict]:
        """What an upload would contain. Only her own verified recipes; no ids, names, places or times."""
        return [{"schema": SCHEMA, "goal": r.goal, "steps": r.steps, "situation": r.situation,
                 "wins": r.wins, "tries": r.tries}
                for r in self.recipes.values() if r.source == "mine" and r.wins >= 2 and r.rate >= TRUST_RATE]

    def import_shared(self, items: list) -> int:
        """Recipes from the shared library. Each one passes the same checks; her own stats win."""
        added = 0
        for raw in items if isinstance(items, list) else []:
            r = self._validate(raw, source="shared")
            if r and r.id not in self.recipes:
                r.learned_at = self.clock()
                r.wins, r.tries = 1, 1          # she still has to see it work in her own world
                self.recipes[r.id] = r
                added += 1
        if added:
            self._save()
        return added


class SyncNotLive(Exception):
    pass


async def sync(book: SkillBook) -> dict:   # pragma: no cover - placeholder until the server exists
    """Upload/download with the recipe server (docs/SKILLS.md). Not built yet: nothing leaves the PC."""
    raise SyncNotLive("sharing recipes starts after launch; nothing has been sent")
