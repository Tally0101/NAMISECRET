"""Her life between conversations: moods, routine, diary, friendship, birthdays.

One small service the app wires in (see life/api.py). Everything here is local:
runtime bits go to data/life.json (git-ignored), the diary and friendship
points to the SQLite database. Prompt text comes from `describe()`, which the
scene adds to "Your room right now".
"""

from __future__ import annotations

import datetime as dt
import json
import os
from collections import deque
from collections.abc import Callable
from pathlib import Path

from ..config import REPO_ROOT
from ..expression import CharacterState
from . import mood as moods
from .bond import Bond, BondRules
from .calendar import Calendar, valid_mmdd
from .journal import Journal, Writer
from .routine import PLACES, SEATS, Routine
from .story import Story, StoryBook

AWAY_FOR_WELCOME_S = 6 * 3600      # gone this long: she's happy to see Tally again
WELCOME_NOTE_S = 30 * 60
WOKEN_NOTE_S = 10 * 60
AWAKE_AFTER_WAKING_S = 90 * 60
LOSS_STREAK = 3                    # Nami losing this many in a row (within the window) -> dramatic sulk
LOSS_WINDOW_S = 45 * 60
CATCH_UP_DAYS = 7
DECOR_EMOJI = {"birthday": "🎂", "halloween": "🎃", "christmas": "🎄", "new_year": "🎆", "valentine": "💖"}


def _core_file(core_dir: Path, name: str) -> Path:
    """nami_core/<name>, or the shipped default when a custom core folder doesn't have it."""
    p = Path(core_dir) / name
    return p if p.is_file() else REPO_ROOT / "nami_core" / name


def _span(seconds: float) -> str:
    h = seconds / 3600
    if h < 24:
        return f"about {round(h)} hours"
    d = round(h / 24)
    return "a day" if d == 1 else f"{d} days"


class Life:
    def __init__(self, *, core_dir: Path, data_dir: Path, state: Callable[[], CharacterState],
                 save_state: Callable[[], None], clock: Callable[[], dt.datetime] = dt.datetime.now):
        self.core_dir = Path(core_dir)
        self.path = Path(data_dir) / "life.json"
        db = Path(data_dir) / "nami.sqlite3"
        self.journal = Journal(db)
        self.bond = Bond(db, BondRules.load(_core_file(core_dir, "bond.json")))
        self._state = state
        self._save_state = save_state
        self.clock = clock
        self.rt = self._load()
        self._results: deque[tuple[float, str]] = deque(maxlen=10)
        self._sulk_until = 0.0

    # -- runtime file (data/life.json) ------------------------------------
    def _load(self) -> dict:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            return raw if isinstance(raw, dict) else {}
        except (OSError, ValueError):
            return {}

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.rt, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    def _now(self) -> float:
        return self.clock().timestamp()

    def _note(self, kind: str, text: str, seconds: float) -> None:
        self.rt.setdefault("notes", {})[kind] = {"text": text, "until": self._now() + seconds}

    def _notes(self) -> list[str]:
        now = self._now()
        notes = self.rt.get("notes", {})
        return [n["text"] for n in notes.values() if n.get("until", 0) > now]

    # -- files that Tally can edit (re-read each time, so edits apply at once) --
    def routine(self) -> Routine:
        return Routine.load(_core_file(self.core_dir, "routine.json"))

    def calendar(self) -> Calendar:
        return Calendar.load(_core_file(self.core_dir, "events.json"))

    def story(self) -> Story:
        return Story(StoryBook.load(_core_file(self.core_dir, "story.json")), self.rt.setdefault("story", {}))

    def _block(self, block) -> dict:
        """Her routine block, with a new hobby swapped in while it's fresh."""
        out = block.to_dict()
        h = self.story().routine_hobby(block.activity, self.clock().date())
        if h:
            out["label"] = h.label
            out["hobby"] = h.id
            if h.places is not None:
                out["places"] = [p for p in h.places if p in PLACES]
            if h.seats is not None:
                out["seats"] = [x for x in h.seats if x in SEATS]
        return out

    def story_seen(self) -> None:
        self.story().mark_seen()
        self._save()

    def story_prop(self, prop: str, hidden: bool) -> None:
        self.story().set_hidden(prop, hidden)
        self._save()

    @property
    def user_birthday(self) -> str | None:
        b = self.rt.get("user_birthday")
        return b if isinstance(b, str) and valid_mmdd(b) else None

    def set_birthday(self, mmdd: str | None) -> None:
        if mmdd is not None and not valid_mmdd(mmdd):
            raise ValueError("birthday must be MM-DD, like 04-23")
        if mmdd is None:
            self.rt.pop("user_birthday", None)
        else:
            self.rt["user_birthday"] = mmdd
        self._save()

    # -- what's going on now ------------------------------------------------
    def asleep(self) -> bool:
        now = self.clock()
        block = self.routine().at(now.hour, now.minute)
        return block.activity == "sleeping" and now.timestamp() >= float(self.rt.get("awake_until", 0))

    def current_mood(self) -> moods.Mood:
        now = self.clock()
        st = self._state()
        st.decay(now.timestamp())
        values = dict(st.values)
        values["energy"] = values.get("energy", 0.5) + moods.clock_energy(now.hour)
        if now.timestamp() < self._sulk_until:   # a fresh loss streak shows even before frustration builds
            values["frustration"] = max(values.get("frustration", 0), 0.2)
        return moods.name_mood(values, now.hour, asleep=self.asleep())

    def _nudge(self, event: str) -> None:
        self._state().nudge(moods.EVENT_NUDGES[event], self._now())
        self._save_state()

    def touch(self) -> None:
        """The app is open and looking (polled). Notices Tally coming back and today's events."""
        now = self._now()
        last = float(self.rt.get("last_seen", 0))
        if last and now - last >= AWAY_FOR_WELCOME_S:
            self._nudge("welcome_back")
            self._note("welcome", f"Tally just came back after {_span(now - last)} away. You're happy to see "
                                  "them. Don't guilt them or say you were lonely; just say hi and pick up.",
                       WELCOME_NOTE_S)
        self.rt["last_seen"] = now
        today = self.clock().date().isoformat()
        if self.rt.get("celebrated") != today and any(
                e["decor"] == "birthday" for e in self.calendar().today(self.clock().date(), self.user_birthday)):
            self.rt["celebrated"] = today
            self._nudge("birthday")
        # story events: at most one new surprise, only while the app is open (nothing piles up)
        if self.story().tick(self.clock().date(), self.bond.snapshot()["level"]):
            self._nudge("story")
        self._save()

    def on_user_turn(self, channel: str = "text") -> None:
        now = self._now()
        if self.asleep():
            self._nudge("woken_up")
            self._note("woken", "You were asleep (it's your bedtime) and Tally just woke you up. Grumble cutely "
                                "for a moment (\"mmh... five more minutes...\"), then be genuinely happy they're "
                                "here. Never make them feel bad for it.", WOKEN_NOTE_S)
            self.rt["awake_until"] = now + AWAKE_AFTER_WAKING_S
        elif self.routine().at(self.clock().hour, self.clock().minute).activity == "sleeping":
            # chatting keeps her up a while longer
            self.rt["awake_until"] = max(float(self.rt.get("awake_until", 0)), now + 30 * 60)
        self.rt["last_seen"] = now
        self.bond.earn("voice_turn" if channel == "voice" else "chat_turn", self.clock().date().isoformat())
        self._save()

    def on_game(self, outcome: str) -> None:
        """A finished game. outcome: nami_won | nami_lost | together_won | together_lost | draw."""
        now = self._now()
        day = self.clock().date().isoformat()
        self.bond.earn("game_finished", day)
        if outcome == "together_won":
            self.bond.earn("game_won_together", day)
        self._nudge("game_together")
        if outcome in ("nami_won", "together_won"):
            self._nudge("game_win")
        elif outcome == "nami_lost":
            self._nudge("game_loss")
        self._results.append((now, outcome))
        recent = [o for t, o in self._results if now - t <= LOSS_WINDOW_S]
        if len(recent) >= LOSS_STREAK and all(o == "nami_lost" for o in recent[-LOSS_STREAK:]):
            self._nudge("loss_streak")
            self._sulk_until = now + 5 * 60
            self._note("sulk", "You just lost several games in a row to Tally. Do a short, dramatic, playful "
                               "sulk (\"I demand a rematch!\"), clearly joking, then cheer up and congratulate them.",
                       5 * 60)
            self._results.clear()
        self._save()

    # -- views --------------------------------------------------------------
    def status(self) -> dict:
        now = self.clock()
        block = self.routine().at(now.hour, now.minute)
        cal = self.calendar()
        today = cal.today(now.date(), self.user_birthday)
        m = self.current_mood()
        return {
            "now": now.isoformat(timespec="minutes"),
            "mood": {"id": m.value, "label": moods.MOOD_LABELS[m], "emoji": moods.MOOD_EMOJI[m]},
            "routine": self._block(block),
            "story": self.story().view(now.date()),
            "asleep": self.asleep(),
            "events": [{k: e[k] for k in ("id", "name", "decor", "outfit_hint", "free_item")} for e in today],
            "decor": list(dict.fromkeys(e["decor"] for e in today)),
            "upcoming": cal.upcoming(now.date(), self.user_birthday),
            "bond": self.bond.snapshot(),
            "user_birthday": self.user_birthday,
            "nami_birthday": cal.nami_birthday or None,
        }

    def describe(self) -> str:
        """Prompt lines (added to "Your room right now")."""
        now = self.clock()
        block = self.routine().at(now.hour, now.minute)
        lines = [f"It's {now.strftime('%A %H:%M')} for Tally.", moods.describe(self.current_mood())]
        if self.asleep():
            lines.append("By your daily routine you'd be asleep in bed right now.")
        else:
            lines.append(f"By your daily routine, around now you'd be {self._block(block)["label"]}. You can mention it "
                         "naturally (\"I was just...\") if it fits; you don't have to.")
        for e in self.calendar().today(now.date(), self.user_birthday):
            lines.append(e["note"])
        lines += self.story().describe(now.date())
        lines.append(self.bond.describe())
        lines += self._notes()
        return "\n".join(lines)

    # -- diary ----------------------------------------------------------------
    async def catch_up_journal(self, writer: Writer | None) -> int:
        """Write entries for earlier days that had chats but no entry yet. Returns how many."""
        today = self.clock().date()
        n = 0
        for day in self.journal.days_with_turns(CATCH_UP_DAYS, today):
            if day >= today.isoformat() or self.journal.get(day) or self.journal.is_deleted(day):
                continue
            if await self.journal.write(day, writer, extra_doodles=self._event_doodles(day)):
                n += 1
                if not self.bond.has("journal_day", day):
                    self.bond.earn("journal_day", day)
        return n

    async def write_today(self, writer: Writer | None):
        day = self.clock().date().isoformat()
        return await self.journal.write(day, writer, extra_doodles=self._event_doodles(day), force=True)

    def _event_doodles(self, day: str) -> list[str]:
        d = dt.date.fromisoformat(day)
        return [DECOR_EMOJI[e["decor"]] for e in self.calendar().today(d, self.user_birthday)][:1]

    def close(self) -> None:
        self.journal.close()
        self.bond.close()
