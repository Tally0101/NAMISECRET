"""Per-game reaction profiles for screen watching.

When Tally shares their screen while playing (Roblox, a cozy farming game, a battle royale...),
Nami gets a short profile for that game in her screen-watching prompt: what's worth noticing,
how to react, what never to do, and how often to talk. The profiles are data
(config/game_reactions.json) so new games need no code. The game is either picked by Tally or
detected from what she sees (the vision model names the game; keywords are a fallback).

This only shapes how she watches and talks. She never controls these games.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

AUTO = "auto"
MIN_GAP_S, MAX_GAP_S = 5, 120
MAX_ITEMS = 12
_ID = re.compile(r"^[a-z0-9_]{2,30}$")


class ProfileError(ValueError):
    pass


@dataclass(frozen=True)
class ReactionProfile:
    id: str
    title: str
    keywords: tuple[str, ...]
    notice: tuple[str, ...]
    react: str
    avoid: tuple[str, ...] = ()
    gap_s: float = 15.0

    def prompt(self) -> str:
        notice = "\n".join(f"  - {n}" for n in self.notice)
        avoid = "\n".join(f"  - {a}" for a in self.avoid) or "  - (nothing extra)"
        return (f"\n## The game: {self.title}\n"
                f"Moments worth a line:\n{notice}\n"
                f"How to react: {self.react}\n"
                f"Never:\n{avoid}\n")

    def view(self) -> dict:
        return {"id": self.id, "title": self.title}


def _strs(raw: object, what: str, limit: int = 200) -> tuple[str, ...]:
    if not isinstance(raw, list) or len(raw) > MAX_ITEMS:
        raise ProfileError(f"{what} must be a list of at most {MAX_ITEMS} strings")
    out = tuple(" ".join(str(x).split())[:limit] for x in raw if str(x).strip())
    return out


def parse_profiles(raw: dict) -> dict[str, ReactionProfile]:
    profiles: dict[str, ReactionProfile] = {}
    for p in raw.get("profiles", []):
        pid = str(p.get("id", ""))
        if not _ID.match(pid) or pid == AUTO or pid in profiles:
            raise ProfileError(f"bad or repeated profile id {pid!r}")
        notice = _strs(p.get("notice", []), f"{pid}.notice")
        if not notice:
            raise ProfileError(f"{pid} needs at least one 'notice' moment")
        gap = float(p.get("gap_s", 15))
        profiles[pid] = ReactionProfile(
            id=pid, title=" ".join(str(p.get("title") or pid).split())[:60],
            keywords=tuple(k.lower() for k in _strs(p.get("keywords", []), f"{pid}.keywords", 40)),
            notice=notice, react=" ".join(str(p.get("react", "")).split())[:500],
            avoid=_strs(p.get("avoid", []), f"{pid}.avoid"),
            gap_s=min(MAX_GAP_S, max(MIN_GAP_S, gap)),
        )
    return profiles


def load_profiles(path: Path) -> dict[str, ReactionProfile]:
    """Missing file = no profiles (screen watching still works, just generic)."""
    if not path.is_file():
        return {}
    return parse_profiles(json.loads(path.read_text(encoding="utf-8")))


def _has_word(hay: str, word: str) -> bool:
    return re.search(rf"(?<![a-z0-9]){re.escape(word)}(?![a-z0-9])", hay) is not None


def detect(profiles: dict[str, ReactionProfile], *texts: str) -> str | None:
    """Which profile fits what she saw. Earlier texts win (the model's own game name first),
    then the earliest profile in the file."""
    for text in texts:
        hay = " ".join((text or "").lower().replace("-", " ").split())
        if not hay:
            continue
        for p in profiles.values():
            if _has_word(hay, p.title.lower()) or any(_has_word(hay, k.replace("-", " ")) for k in p.keywords):
                return p.id
    return None
