"""The everyday helper's API: /api/reminders, /api/focus, /api/music.

`Everyday` holds the stores and builds the lines Nami sees about them; the
router only validates input and calls it. Wired into app.py in two places:
`everyday.on_user_text()` (Tally's words may set a reminder) and the scene's
`extras` (what's set, the focus session, what music is on).
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .focus import FocusLog
from .reminders import ReminderStore, parse_reminder, when_words

log = logging.getLogger("nami.everyday")

PUSH_WITHIN_S = 900  # only push a reminder that started ringing in the last 15 min (not stale ones at start-up)
TOAST_AFTER_S = 60   # a reminder still ringing unseen after this long gets a Windows toast too


class MusicStatus:
    """What's playing in her room (runtime only; the app plays it)."""

    def __init__(self):
        self.playing = False
        self.title = ""
        self.source = ""     # station | file
        self.bpm = 0.0
        self.humming = False
        self.singing = False   # sing mode: her own original lyrics on her radio stations

    def describe(self) -> str | None:
        if not self.playing:
            return None
        what = f"'{self.title}'" if self.title else "some music"
        where = "one of your built-in stations" if self.source == "station" else "a song Tally picked from their PC"
        return (f"Music: {what} is playing in your room ({where}"
                + (f", about {round(self.bpm)} BPM" if self.bpm else "") + "). You're bopping along"
                + self._voice() + ".")

    def _voice(self) -> str:
        if self.singing and self.source == "station":
            return (" and singing along with the lyrics you wrote for your own radio song (the words show on"
                    " screen in the sung parts). Only ever sing your own lyrics, never words from real songs")
        if self.humming:
            return " and humming the tune. You can't sing real songs' lyrics; humming is fine"
        return ". You can't sing real songs' lyrics"


class Everyday:
    def __init__(self, db_path: Path, *, clock=time.time, toast=None, start_thread: bool = False):
        self.reminders = ReminderStore(db_path, clock)
        self.focus = FocusLog(db_path, clock)
        self.music = MusicStatus()
        self._clock = clock
        self._seen: set[int] = set()        # ringing reminders the app has shown
        self._toasted: set[int] = set()
        self._pushed: set[tuple[int, float]] = set()   # (id, fired_at): daily ones ring again
        # (kind, due_at, text) -> sends a phone notification; set by the app (phone_push.py)
        self.notify: Callable[[str, float, str], None] | None = None
        self._just_set: list[str] = []      # notes for the next reply ("you just set ...")
        self._toast = toast if toast is not None else (windows_toast if sys.platform == "win32" else None)
        self._stop = threading.Event()
        if start_thread:
            threading.Thread(target=self._watch, name="nami-reminders", daemon=True).start()

    # -- chat hook -------------------------------------------------------------
    def on_user_text(self, text: str) -> dict | None:
        """If Tally's message asks for a reminder/alarm, set it. Returns the new reminder (public dict)."""
        p = parse_reminder(text, datetime.fromtimestamp(self._clock()))
        if p is None:
            return None
        try:
            r = self.reminders.add(p.text, p.kind, p.due_at, p.repeat)
        except ValueError as e:
            self._just_set.append(f"Tally asked for a reminder but the app couldn't set it ({e}). Tell them.")
            return None
        every = " every day" if r.repeat == "daily" else ""
        what = "an alarm to wake them up" if r.kind == "alarm" and r.text == "wake up" else f"a {r.kind}: '{r.text}'"
        self._just_set.append(
            f"The app just set {what} {when_words(r.due_at, self._clock())}{every} (it's saved and will "
            "pop up and play your voice then). Confirm it in your reply in a few casual words: what and when.")
        return r.public()

    def take_notes(self) -> list[str]:
        notes, self._just_set = self._just_set, []
        return notes

    def describe(self) -> str | None:
        lines = self.take_notes()
        up = self.reminders.upcoming()
        if up:
            items = "; ".join(f"'{r.text}' {when_words(r.due_at, self._clock())}"
                              + (" (daily)" if r.repeat == "daily" else "")
                              + (" (ringing now)" if r.status == "ringing" else "") for r in up[:5])
            lines.append(f"Tally's reminders and alarms (set in the app; you can't add or change them "
                         f"yourself, Tally says 'remind me ...' or uses the ⏰ panel): {items}.")
        for extra in (self.focus.describe(), self.music.describe()):
            if extra:
                lines.append(extra)
        return "\n".join(lines) or None

    # -- firing ------------------------------------------------------------------
    def ringing(self) -> list[dict]:
        self.reminders.due()
        return [r.public() for r in self.reminders.ringing()]

    def seen(self, rid: int) -> None:
        self._seen.add(rid)

    def _watch(self) -> None:
        while not self._stop.wait(10):
            try:
                self.check_toasts()
            except Exception:  # never let the watcher die
                log.exception("reminder watcher")

    def check_toasts(self) -> None:
        """Ringing for a while and the app hasn't shown it (closed or asleep): a Windows toast."""
        self.reminders.due()
        now = self._clock()
        for r in self.reminders.ringing():
            if self.notify is not None and (r.id, r.fired_at) not in self._pushed and r.fired_at is not None \
                    and now - r.fired_at < PUSH_WITHIN_S:
                self._pushed.add((r.id, r.fired_at))        # once per ring, right when it starts
                try:
                    self.notify(r.kind, r.due_at, r.text)
                except Exception:  # noqa: BLE001 - a phone problem must never stop alarms
                    log.exception("phone notification")
            if r.id in self._seen or r.id in self._toasted or self._toast is None:
                continue
            if r.fired_at is not None and now - r.fired_at >= TOAST_AFTER_S:
                self._toasted.add(r.id)
                self._toast("Nami", ("⏰ " if r.kind == "alarm" else "") + r.text)


def windows_toast(title: str, message: str) -> None:
    """A Windows notification via PowerShell (text passed in env vars, never in the script)."""
    script = (
        "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null;"
        "$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent("
        "[Windows.UI.Notifications.ToastTemplateType]::ToastText02);"
        "$x = $t.GetElementsByTagName('text');"
        "$x.Item(0).AppendChild($t.CreateTextNode($env:NAMI_TOAST_TITLE)) > $null;"
        "$x.Item(1).AppendChild($t.CreateTextNode($env:NAMI_TOAST_TEXT)) > $null;"
        "$n = [Windows.UI.Notifications.ToastNotification]::new($t);"
        "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("
        "'{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($n)")
    env = {**os.environ, "NAMI_TOAST_TITLE": title[:60], "NAMI_TOAST_TEXT": message[:200]}
    try:
        subprocess.Popen(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], env=env,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError:
        log.warning("couldn't show a Windows notification")


# ---- HTTP -------------------------------------------------------------------

class ReminderIn(BaseModel):
    text: str = Field(min_length=1, max_length=120)
    kind: str = Field(default="reminder", pattern="^(reminder|alarm)$")
    due_at: float | None = None                   # unix seconds; or `phrase`
    phrase: str | None = Field(default=None, max_length=200)   # "at 6pm", "in 20 minutes"
    repeat: str = Field(default="none", pattern="^(none|daily)$")


class FinishIn(BaseModel):
    action: str = Field(pattern="^(done|snooze|cancel)$")
    snooze_min: int = Field(default=5, ge=1, le=120)


class FocusIn(BaseModel):
    phase: str = Field(pattern="^(off|focus|break)$")
    ends_at: float | None = None
    task: str = Field(default="", max_length=80)
    nudge: bool = False
    round: int = Field(default=0, ge=0, le=99)
    rounds: int = Field(default=0, ge=0, le=99)
    completed_minutes: float | None = Field(default=None, ge=0, le=240)   # a focus round just finished


class MusicIn(BaseModel):
    playing: bool
    title: str = Field(default="", max_length=80)
    source: str = Field(default="", pattern="^(|station|file)$")
    bpm: float = Field(default=0, ge=0, le=260)
    humming: bool = False
    singing: bool = False


def make_router(ev: Everyday) -> APIRouter:
    r = APIRouter()

    def view() -> dict:
        return {"upcoming": [x.public() for x in ev.reminders.upcoming()],
                "ringing": ev.ringing(), "now": ev._clock()}

    @r.get("/api/reminders")
    async def list_reminders():
        return view()

    @r.post("/api/reminders")
    async def add_reminder(body: ReminderIn):
        due = body.due_at
        if due is None and body.phrase:
            p = parse_reminder(f"remind me {body.phrase} to x", datetime.fromtimestamp(ev._clock()))
            due = p.due_at if p else None
        if due is None:
            raise HTTPException(400, detail={"message": "give a time, like 'at 6pm' or 'in 20 minutes'"})
        try:
            rem = ev.reminders.add(body.text, body.kind, due, body.repeat)
        except ValueError as e:
            raise HTTPException(400, detail={"message": str(e)}) from e
        return {"reminder": rem.public(), **view()}

    @r.post("/api/reminders/parse")
    async def parse(body: dict):
        """Preview what a sentence would set (no change)."""
        p = parse_reminder(str(body.get("text", ""))[:500], datetime.fromtimestamp(ev._clock()))
        return {"parsed": p.__dict__ if p else None}

    @r.post("/api/reminders/{rid}")
    async def finish(rid: int, body: FinishIn):
        rem = ev.reminders.finish(rid, body.action, body.snooze_min)
        if rem is None:
            raise HTTPException(404, detail={"message": "no such reminder"})
        ev.seen(rid)
        return {"reminder": rem.public(), **view()}

    @r.post("/api/reminders/{rid}/seen")
    async def seen(rid: int):
        ev.seen(rid)
        return {"ok": True}

    @r.get("/api/focus")
    async def focus_get():
        return {"status": ev.focus.snapshot(), "stats": ev.focus.stats()}

    @r.post("/api/focus")
    async def focus_set(body: FocusIn):
        try:
            if body.completed_minutes:
                ev.focus.log(body.completed_minutes, body.task)
            ev.focus.set_status(body.phase, body.ends_at, body.task, body.nudge, body.round, body.rounds)
        except ValueError as e:
            raise HTTPException(400, detail={"message": str(e)}) from e
        return {"status": ev.focus.snapshot(), "stats": ev.focus.stats()}

    @r.post("/api/music")
    async def music_set(body: MusicIn):
        m = ev.music
        m.playing, m.title, m.source, m.bpm, m.humming, m.singing = (
            body.playing, body.title, body.source, body.bpm, body.humming, body.singing)
        return {"playing": m.playing, "title": m.title}

    return r
