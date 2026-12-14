"""Weekly "Our week" recap video (idea 7).

Once a week the app offers a 30-60 second vertical video: a title card, up to three of the
week's clips (ones Tally saved first, then Nami's auto-clips), a card with the week's game
stats and new trophies, a line from her diary, and a goodbye card, with Nami narrating each
card in her local Piper voice. Everything is made on this PC with Pillow + ffmpeg and saved
next to the clips (Videos/NAMI). Nothing is uploaded or posted: sharing is up to Tally.

Wellbeing rules (CLAUDE.md): the offer is a gentle card that can be dismissed, there are no
streaks or "you missed a week" lines, a quiet week gets a kind line, and the script is a
template (the model writes none of it, so nothing guilt-shaped can slip in).

Weekly stats are differences between snapshots of the all-time counters (play_stats): the
first time the app runs in a week it stores that week's starting values.
"""

from __future__ import annotations

import datetime as dt
import logging
import json
import re
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from .. import clock as clk, datastore

W, H = 540, 960                  # same 9:16 size as clips (light on integrated GPUs)
FPS = 30
MIN_SECONDS, MAX_SECONDS = 30.0, 60.0
MAX_CLIPS = 3
CLIP_TAKE = 10.0                 # seconds from the end of each clip (clips end on the moment)
CARD_MIN = 4.0

SCHEMA = """
CREATE TABLE IF NOT EXISTS recap_weeks (
    week TEXT PRIMARY KEY,       -- Monday of the week, YYYY-MM-DD (local)
    baseline TEXT NOT NULL,      -- JSON of play_stats values when first seen that week
    seen_at REAL NOT NULL,
    made TEXT,                   -- file name of the recap video, once made
    dismissed INTEGER NOT NULL DEFAULT 0
);
"""

# Numbered schema steps (see nami/datastore.py): add new steps at the end, never edit shipped ones.
MIGRATIONS = [SCHEMA]


class RecapError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


week_of = clk.week_start   # Monday of the week (nami/clock.py)
_ts = clk.day_start


@dataclass
class Segment:
    kind: str                    # "card" or "clip"
    title: str = ""
    lines: list[str] = field(default_factory=list)
    say: str = ""                # narration for a card
    file: str = ""               # clip file name
    seconds: float = CARD_MIN

    def to_dict(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if v not in ("", [])}


@dataclass
class WeekData:
    week: str
    label: str
    clips: list[dict]
    stats: dict[str, float] | None      # None = no snapshot for this week (first week)
    trophies: list[str]
    diary: str | None
    days_talked: int

    @property
    def empty(self) -> bool:
        busy = any(v > 0 for v in (self.stats or {}).values())
        return not (self.clips or busy or self.trophies or self.diary or self.days_talked)


# ---- choosing what goes in ----------------------------------------------------------------

def pick_clips(clips: list[dict], start: float, end: float) -> list[dict]:
    """Up to three clips from the week: ones Tally saved first, then hers; newest first."""
    week = [c for c in clips if start <= c["at"] < end and "recap" not in c["file"] and c["file"].endswith(".mp4")]
    week.sort(key=lambda c: (c.get("auto", False), -c["at"]))
    return week[:MAX_CLIPS]


def diary_line(entries: list[dict]) -> str | None:
    """One sentence from the newest diary entry of the week (no emoji: the card font can't draw them)."""
    for e in sorted(entries, key=lambda e: e["day"], reverse=True):
        text = re.sub(r"[^\w\s.,!?'\"():;-]", "", e.get("text", "")).strip()
        text = re.sub(r"^Dear diary[^.!?]*[.!?]\s*", "", text, flags=re.IGNORECASE)
        for sent in re.split(r"(?<=[.!?])\s+", text):
            if 20 <= len(sent) <= 160:
                return sent
    return None


def _n(v: float) -> int:
    return round(v)


def script(d: WeekData) -> list[Segment]:
    """The recap, card by card. Template only; kind about quiet weeks; never guilt."""
    segs = [Segment("card", "Our week", [d.label], f"Hey! It's our week recap. {d.label}. Let's see what we got up to.")]
    funny = next((c for c in d.clips if c.get("auto") and c.get("caption")), None)
    for c in d.clips:
        if c is funny:
            segs.append(Segment("card", "Funny moment", [c["caption"][:120]], "Okay, this one still makes me laugh.",
                                seconds=3.5))
        segs.append(Segment("clip", file=c["file"], seconds=CLIP_TAKE))
    s = d.stats or {}
    games, wins = _n(s.get("games_finished", 0)), _n(s.get("wins", 0))
    lines, say = [], []
    if games:
        lines.append(f"{games} game{'s' if games != 1 else ''} played")
        say.append(f"We played {games} game{'s' if games != 1 else ''}" + (f", and you won {wins}." if wins else "."))
        if wins:
            lines.append(f"{wins} win{'s' if wins != 1 else ''} for you")
    if _n(s.get("clips_made", 0)):
        lines.append(f"{_n(s['clips_made'])} clip{'s' if _n(s['clips_made']) != 1 else ''} saved")
    mins = _n((s.get("watch_seconds", 0) + s.get("play_seconds", 0)) / 60)
    if mins >= 5:
        lines.append(f"{mins} minutes of games together")
    if d.days_talked:
        lines.append(f"{d.days_talked} day{'s' if d.days_talked != 1 else ''} of chatting")
    for t in d.trophies[:2]:
        lines.append(f"New trophy: {t}")
    if d.trophies:
        say.append(f"And we got {'a new trophy' if len(d.trophies) == 1 else f'{len(d.trophies)} new trophies'}!")
    if lines:
        segs.append(Segment("card", "Our stats", lines, " ".join(say) or "Look at us go."))
    else:
        segs.append(Segment("card", "A quiet week", ["Quiet weeks are nice too."],
                            "It was a quiet week, and that's totally fine. I liked the bits we had."))
    if d.diary:
        segs.append(Segment("card", "From my diary", [f"\u201c{d.diary}\u201d"], f"From my diary: {d.diary}"))
    segs.append(Segment("card", "See you around!", ["made with NAMI"], "That's our week. Thanks for hanging out with me!",
                        seconds=3.5))
    return fit(segs)


def fit(segs: list[Segment]) -> list[Segment]:
    """Keep the whole thing between 30 and 60 seconds: trim clips, then stretch cards."""
    cards = [s for s in segs if s.kind == "card"]
    clips = [s for s in segs if s.kind == "clip"]
    card_total = sum(s.seconds for s in cards)
    if clips:
        each = max(4.0, min(CLIP_TAKE, (MAX_SECONDS - card_total) / len(clips)))
        for c in clips:
            c.seconds = each
    total = card_total + sum(c.seconds for c in clips)
    if total < MIN_SECONDS:
        extra = (MIN_SECONDS - total) / len(cards)
        for c in cards:
            c.seconds = round(c.seconds + extra, 2)
    return segs


# ---- the store: weekly snapshots, offers ---------------------------------------------------

class RecapStore:
    def __init__(self, db_path: Path, stats_values: Callable[[], dict], unlocked: Callable[[], dict],
                 achievements: Callable[[], dict], clips: Callable[[], list[dict]],
                 diary: Callable[[], list[dict]], clock=time.time):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = datastore.connect(db_path)
        datastore.migrate(self._db, "recap", MIGRATIONS)
        self.stats_values, self.unlocked, self.achievements = stats_values, unlocked, achievements
        self.clips, self.diary, self.clock = clips, diary, clock

    def today(self) -> dt.date:
        return clk.local_date(self.clock())

    def _row(self, week: str):
        with self._lock:
            return self._db.execute("SELECT baseline, made, dismissed FROM recap_weeks WHERE week = ?", (week,)).fetchone()

    def touch(self) -> None:
        """Remember this week's starting stats the first time we see the week."""
        week = week_of(self.today()).isoformat()
        with self._lock:
            self._db.execute("INSERT OR IGNORE INTO recap_weeks(week, baseline, seen_at) VALUES(?, ?, ?)",
                             (week, json.dumps(self.stats_values()), self.clock()))
            self._db.commit()

    def gather(self, which: str) -> WeekData:
        this = week_of(self.today())
        start = this if which == "this" else this - dt.timedelta(days=7)
        end = start + dt.timedelta(days=7)
        row, nxt = self._row(start.isoformat()), self._row(end.isoformat())
        stats = None
        if row:
            after = json.loads(nxt[0]) if nxt else self.stats_values()
            before = json.loads(row[0])
            stats = {k: v - before.get(k, 0) for k, v in after.items() if v - before.get(k, 0) > 0}
        names = self.achievements()
        trophies = [names.get(a, a) for a, at in self.unlocked().items() if _ts(start) <= at < _ts(end)]
        entries = [e for e in self.diary() if start.isoformat() <= e["day"] < end.isoformat()]
        last = min(end - dt.timedelta(days=1), self.today())
        label = f"{start.strftime('%b')} {start.day} to {last.strftime('%b')} {last.day}"
        return WeekData(week=start.isoformat(), label=label,
                        clips=pick_clips(self.clips(), _ts(start), _ts(end)), stats=stats, trophies=trophies,
                        diary=diary_line(entries), days_talked=len(entries))

    def offer(self) -> dict | None:
        """Last week's recap, if there's something in it and it wasn't made or waved away."""
        d = self.gather("last")
        row = self._row(d.week)
        if d.empty or (row and (row[1] or row[2])):
            return None
        return {"week": d.week, "label": d.label, "clips": len(d.clips)}

    def dismiss(self, week: str) -> None:
        with self._lock:
            self._db.execute("INSERT INTO recap_weeks(week, baseline, seen_at, dismissed) VALUES(?, '{}', ?, 1) "
                             "ON CONFLICT(week) DO UPDATE SET dismissed = 1", (week, self.clock()))
            self._db.commit()

    def mark_made(self, week: str, file: str) -> None:
        with self._lock:
            self._db.execute("INSERT INTO recap_weeks(week, baseline, seen_at, made) VALUES(?, '{}', ?, ?) "
                             "ON CONFLICT(week) DO UPDATE SET made = excluded.made", (week, self.clock(), file))
            self._db.commit()


# ---- drawing cards (Pillow) ------------------------------------------------------------------

_FONTS = ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/arial.ttf",
          "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/System/Library/Fonts/Helvetica.ttc"]


def _font(size: int):
    from PIL import ImageFont
    for f in _FONTS:
        if Path(f).is_file():
            try:
                return ImageFont.truetype(f, size)
            except OSError:
                continue
    return ImageFont.load_default(size)


def _wrap(draw, text: str, font, width: int) -> list[str]:
    out, line = [], ""
    for word in text.split():
        trial = f"{line} {word}".strip()
        if draw.textlength(trial, font=font) <= width or not line:
            line = trial
        else:
            out.append(line)
            line = word
    return out + ([line] if line else [])


def draw_card(seg: Segment, path: Path, index: int) -> None:
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (W, H))
    top, bottom = [(46, 18, 84), (24, 40, 92), (80, 20, 70)][index % 3], (14, 8, 30)
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=tuple(int(top[i] * (1 - t) + bottom[i] * t) for i in range(3)))
    tf, lf, small = _font(46), _font(28), _font(20)
    rows: list[tuple[str, object, tuple, int]] = [(ln, tf, (255, 255, 255), 58) for ln in _wrap(d, seg.title, tf, W - 100)]
    for text in (t for t in seg.lines if t != "made with NAMI"):
        rows[-1:] = [(*rows[-1][:3], rows[-1][3] + (20 if rows[-1][1] is tf else 8))]
        rows += [(ln, lf, (220, 225, 255), 38) for ln in _wrap(d, text, lf, W - 110)]
    height = sum(r[3] for r in rows)
    y = (H - height) // 2
    d.rounded_rectangle([28, y - 44, W - 28, y + height + 36], radius=28, outline=(255, 110, 199), width=3)
    for text, font, fill, step in rows:
        d.text((W // 2, y), text, font=font, fill=fill, anchor="ma")
        y += step
    d.text((W // 2, H - 60), "made with NAMI", font=small, fill=(170, 150, 210), anchor="ma")
    img.save(path)


# ---- rendering (ffmpeg) ------------------------------------------------------------------------

class Renderer:
    def __init__(self, ffmpeg: str | None, clips_dir: Path, synth: Callable[[str], tuple[bytes, str]] | None,
                 runner=subprocess.run):
        self.ffmpeg, self.clips_dir, self.synth, self.run = ffmpeg, clips_dir, synth, runner

    def _ff(self, args: list[str], timeout: int = 180) -> None:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
        err = ""
        for video in (["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"], ["-c:v", "mpeg4", "-q:v", "4"]):
            cmd = [self.ffmpeg, "-hide_banner", "-loglevel", "error", "-y", *args[:-1], *video,
                   "-pix_fmt", "yuv420p", "-r", str(FPS), "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
                   args[-1]]
            try:
                r = self.run(cmd, capture_output=True, timeout=timeout, creationflags=flags)
            except (OSError, subprocess.TimeoutExpired) as e:
                raise RecapError(f"ffmpeg failed: {e}", 500) from e
            if getattr(r, "returncode", 1) == 0:
                return
            err = (getattr(r, "stderr", b"") or b"").decode("utf-8", "replace")[-300:]
        raise RecapError(f"ffmpeg failed: {err.strip() or 'unknown error'}", 500)

    def _has_audio(self, f: Path) -> bool:
        r = self.run([self.ffmpeg, "-hide_banner", "-i", str(f)], capture_output=True, timeout=30)
        return b"Audio:" in (getattr(r, "stderr", b"") or b"")

    def _voice(self, text: str, tmp: Path, i: int) -> tuple[Path | None, float]:
        """Narration file and its length (0 when there's no local voice)."""
        if not self.synth or not text:
            return None, 0.0
        try:
            audio, mime = self.synth(text)
        except Exception:  # noqa: BLE001 - no voice installed: the cards still show the words
            logging.getLogger("nami").warning("weekly recap: narration voice failed", exc_info=True)
            return None, 0.0
        if "wav" not in mime:
            return None, 0.0
        p = tmp / f"say{i}.wav"
        p.write_bytes(audio)
        import wave
        try:
            with wave.open(str(p), "rb") as w:
                return p, w.getnframes() / float(w.getframerate())
        except (wave.Error, EOFError):
            return None, 0.0

    def render(self, segs: list[Segment], dest: Path) -> float:
        if not self.ffmpeg:
            raise RecapError("making the recap needs ffmpeg (the same one clips use); see docs/PLAY.md", 503)
        tmp = Path(tempfile.mkdtemp(prefix="nami-recap-"))
        parts: list[Path] = []
        total = 0.0
        try:
            vf = (f"scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=0x0e081e,"
                  f"fps={FPS},setsar=1")
            for i, s in enumerate(segs):
                out = tmp / f"part{i:02d}.mp4"
                if s.kind == "card":
                    png = tmp / f"card{i}.png"
                    draw_card(s, png, i)
                    voice, length = self._voice(s.say, tmp, i)
                    dur = round(max(s.seconds, length + 0.8), 2) if voice else s.seconds
                    audio = ["-i", str(voice)] if voice else ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]
                    af = "[1:a]aresample=44100,apad[a]"
                    self._ff(["-loop", "1", "-framerate", str(FPS), "-i", str(png), *audio, "-filter_complex", af,
                              "-map", "0:v", "-map", "[a]", "-t", f"{dur:.2f}", str(out)])
                else:
                    src = self.clips_dir / s.file
                    if not src.is_file():
                        continue
                    dur = s.seconds
                    if self._has_audio(src):
                        self._ff(["-sseof", f"-{dur:.2f}", "-i", str(src), "-vf", vf, "-af", "aresample=44100,apad",
                                  "-t", f"{dur:.2f}", str(out)])
                    else:
                        self._ff(["-sseof", f"-{dur:.2f}", "-i", str(src), "-f", "lavfi", "-i",
                                  "anullsrc=r=44100:cl=stereo", "-vf", vf, "-map", "0:v", "-map", "1:a",
                                  "-t", f"{dur:.2f}", str(out)])
                parts.append(out)
                total += dur
            listing = tmp / "list.txt"
            listing.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
            dest.parent.mkdir(parents=True, exist_ok=True)
            self._ff(["-f", "concat", "-safe", "0", "-i", str(listing), "-movflags", "+faststart", str(dest)], timeout=300)
            return round(total, 1)
        finally:
            for f in tmp.iterdir():
                f.unlink(missing_ok=True)
            tmp.rmdir()


# ---- HTTP routes ----------------------------------------------------------------------------

from pydantic import BaseModel, Field


class WeekIn(BaseModel):
    week: str = Field(default="last", pattern=r"^(last|this)$")


class DismissIn(BaseModel):
    week: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


def register_recap(app, store: RecapStore, renderer: Renderer, notify=None) -> None:
    from fastapi import HTTPException
    from fastapi.concurrency import run_in_threadpool



    @app.get("/api/recap")
    async def recap_status():
        store.touch()
        this = store.gather("this")
        return {"offer": store.offer(), "this_week": {"week": this.week, "label": this.label, "empty": this.empty,
                                                       "clips": len(this.clips)},
                "mp4": bool(renderer.ffmpeg)}

    @app.get("/api/recap/preview")
    async def recap_preview(week: str = "last"):
        d = store.gather("this" if week == "this" else "last")
        return {"week": d.week, "label": d.label, "segments": [s.to_dict() for s in script(d)]}

    @app.post("/api/recap/make")
    async def recap_make(body: WeekIn):
        d = store.gather(body.week)
        segs = script(d)
        name = f"NAMI_recap_{d.week}{'_so-far' if body.week == 'this' else ''}.mp4"
        try:
            seconds = await run_in_threadpool(renderer.render, segs, renderer.clips_dir / name)
        except RecapError as e:
            raise HTTPException(e.status, detail={"message": str(e)}) from e
        if body.week == "last":
            store.mark_made(d.week, name)
        if notify is not None:   # it can take a while: tell the phone if they walked away
            notify("Your weekly recap video is ready")
        return {"file": name, "seconds": seconds, "folder": str(renderer.clips_dir), "label": d.label}

    @app.post("/api/recap/dismiss")
    async def recap_dismiss(body: DismissIn):
        store.dismiss(body.week)
        return {"ok": True}
