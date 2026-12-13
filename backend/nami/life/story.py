"""Story events: small surprises in her life (redecorating, a new hobby, seasonal moments).

Fairness rules (plan doc + CLAUDE.md): nothing here can be missed, lost or bought.
- A new event happens every few days, but only when NAMI is opened: time away never
  piles up a backlog or makes anything "expire". Coming back after a month gives you
  one fresh surprise, not a list of things you weren't there for.
- No timers, streaks or "last chance". Past news stays readable in the Life panel.
- Props she adds can be put away by Tally at any time.
- The model never picks events: they come from nami_core/story.json, chosen with a seeded
  RNG, filtered by season and friendship level (earned only).
"""

from __future__ import annotations

import datetime as dt
import json
import random
from dataclasses import dataclass
from pathlib import Path

PROPS = ("guitar", "easel", "telescope", "succulents", "cranes", "poster", "yarn", "snow_globe", "lanterns")
KINDS = ("hobby", "redecorate", "seasonal")
NEWS_PROMPT_DAYS = 2   # she brings fresh news up for this many days (then it's just part of her life)


class StoryError(ValueError):
    pass


@dataclass(frozen=True)
class StoryDef:
    id: str
    kind: str
    news: str
    prompt: str
    prop: str | None = None
    season: tuple[int, ...] = ()
    min_level: int = 1
    # hobbies only
    name: str = ""
    days: int = 0
    routine: str = ""
    label: str = ""
    places: tuple[str, ...] | None = None   # where she goes for it (None: the routine block's own)
    seats: tuple[str, ...] | None = None

    def fits(self, month: int, level: int) -> bool:
        return (not self.season or month in self.season) and level >= self.min_level


def _defs(raw: dict) -> list[StoryDef]:
    out: list[StoryDef] = []
    for kind, key in (("hobby", "hobbies"), ("redecorate", "redecorations"), ("seasonal", "seasonal")):
        for e in raw.get(key, []):
            prop = e.get("prop")
            if prop is not None and prop not in PROPS:
                raise StoryError(f"story.json: unknown prop {prop!r} in {e.get('id')}")
            season = tuple(int(m) for m in e.get("season", []))
            if any(not 1 <= m <= 12 for m in season):
                raise StoryError(f"story.json: bad month in {e.get('id')}")
            out.append(StoryDef(
                id=str(e["id"]), kind=kind, news=str(e["news"])[:200], prompt=str(e.get("prompt", ""))[:400],
                prop=prop, season=season, min_level=int(e.get("min_level", 1)),
                name=str(e.get("name", "")), days=max(1, int(e.get("days", 5))) if kind == "hobby" else 0,
                routine=str(e.get("routine", "")), label=str(e.get("label", ""))[:120],
                places=tuple(e["places"]) if "places" in e else None,
                seats=tuple(e["seats"]) if "seats" in e else None))
    ids = [d.id for d in out]
    if len(ids) != len(set(ids)):
        raise StoryError("story.json: ids must be unique")
    return out


class StoryBook:
    def __init__(self, defs: list[StoryDef], gap: tuple[int, int] = (2, 4)):
        self.defs = defs
        self.by_id = {d.id: d for d in defs}
        self.gap = (max(1, gap[0]), max(gap[0], gap[1]))

    @classmethod
    def load(cls, path: Path) -> StoryBook:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
        g = raw.get("gap_days", [2, 4])
        return cls(_defs(raw), (int(g[0]), int(g[1])))


def season_year(day: dt.date) -> int:
    """A 'story year' runs June to May, so a winter that crosses New Year counts once."""
    return day.year if day.month >= 6 else day.year - 1


class Story:
    """Runtime story state, saved by Life in data/life.json under "story"."""

    def __init__(self, book: StoryBook, state: dict):
        self.book = book
        self.s = state
        self.s.setdefault("history", [])
        self.s.setdefault("hidden", [])
        self.s.setdefault("seed", random.randrange(1 << 30))

    # -- what happened ---------------------------------------------------------
    @property
    def history(self) -> list[dict]:
        return self.s["history"]

    def _done(self, d: StoryDef, today: dt.date) -> bool:
        for h in self.history:
            if h["id"] != d.id:
                continue
            if d.kind != "seasonal" or season_year(dt.date.fromisoformat(h["day"])) == season_year(today):
                return True
        return False

    def active_hobby(self, today: dt.date) -> tuple[StoryDef, dict] | None:
        for h in reversed(self.history):
            d = self.book.by_id.get(h["id"])
            if d and d.kind == "hobby":
                start = dt.date.fromisoformat(h["day"])
                if today < start + dt.timedelta(days=d.days):
                    return d, h
                return None
        return None

    # -- moving on -------------------------------------------------------------
    def tick(self, today: dt.date, level: int) -> StoryDef | None:
        """Called when the app is open. Starts at most one new event; returns it (or None)."""
        due = self.s.get("next")
        if due and today < dt.date.fromisoformat(due):
            return None
        rng = random.Random(f"{self.s['seed']}:{today.isoformat()}")
        options = [d for d in self.book.defs if d.fits(today.month, level) and not self._done(d, today)]
        if self.active_hobby(today):
            options = [d for d in options if d.kind != "hobby"]
        # seasonal moments first when there's one for now (they're the rarest)
        seasonal = [d for d in options if d.kind == "seasonal"]
        pick = rng.choice(seasonal) if seasonal and rng.random() < 0.6 else (rng.choice(options) if options else None)
        if pick is None and not self.active_hobby(today):
            # everything's been done: hobbies can come back as "picked it up again"
            again = [d for d in self.book.defs if d.kind == "hobby" and d.fits(today.month, level)]
            pick = rng.choice(again) if again else None
        self.s["next"] = (today + dt.timedelta(days=rng.randint(*self.book.gap))).isoformat()
        if pick is None:
            return None
        again_note = any(h["id"] == pick.id for h in self.history)
        self.history.append({"id": pick.id, "day": today.isoformat(), "seen": False, "again": again_note})
        if pick.prop and pick.prop in self.s["hidden"]:
            self.s["hidden"].remove(pick.prop)   # a new event with that prop brings it back out
        return pick

    def mark_seen(self) -> None:
        for h in self.history:
            h["seen"] = True

    def set_hidden(self, prop: str, hidden: bool) -> None:
        if prop not in PROPS:
            raise StoryError("unknown prop")
        if hidden and prop not in self.s["hidden"]:
            self.s["hidden"].append(prop)
        if not hidden and prop in self.s["hidden"]:
            self.s["hidden"].remove(prop)

    # -- views -------------------------------------------------------------------
    def props(self) -> list[str]:
        have = [self.book.by_id[h["id"]].prop for h in self.history if h["id"] in self.book.by_id]
        return [p for p in dict.fromkeys(p for p in have if p) if p not in self.s["hidden"]]

    def routine_hobby(self, activity: str, today: dt.date) -> StoryDef | None:
        """The fresh hobby that takes over this routine activity, if any."""
        a = self.active_hobby(today)
        return a[0] if a and a[0].routine == activity and a[0].label else None

    def view(self, today: dt.date) -> dict:
        items = []
        for h in reversed(self.history[-30:]):
            d = self.book.by_id.get(h["id"])
            if d:
                items.append({"id": d.id, "kind": d.kind, "day": h["day"], "seen": h["seen"], "prop": d.prop,
                              "news": d.news if not h.get("again") else f"{d.news} (again!)"})
        a = self.active_hobby(today)
        all_props = list(dict.fromkeys(self.book.by_id[h["id"]].prop for h in self.history
                                       if h["id"] in self.book.by_id and self.book.by_id[h["id"]].prop))
        return {"news": [i for i in items if not i["seen"]], "history": items,
                "hobby": ({"id": a[0].id, "name": a[0].name, "since": a[1]["day"]} if a else None),
                "props": self.props(), "all_props": all_props, "hidden": list(self.s["hidden"])}

    def describe(self, today: dt.date) -> list[str]:
        lines = []
        for h in self.history:
            d = self.book.by_id.get(h["id"])
            if not d:
                continue
            age = (today - dt.date.fromisoformat(h["day"])).days
            if age < NEWS_PROMPT_DAYS and d.prompt:
                lines.append(f"Something new in your life: {d.prompt} Bring it up naturally once if it "
                             "fits; don't push, and never make Tally feel they missed out.")
        a = self.active_hobby(today)
        if a and (today - dt.date.fromisoformat(a[1]["day"])).days >= NEWS_PROMPT_DAYS:
            lines.append(f"You're still into your new hobby, {a[0].name}, and getting a little better.")
        known = [self.book.by_id[h["id"]].name for h in self.history
                 if h["id"] in self.book.by_id and self.book.by_id[h["id"]].kind == "hobby"
                 and (not a or h is not a[1])]
        if known:
            lines.append("Hobbies you've picked up before: " + ", ".join(dict.fromkeys(known)) + ".")
        return lines
