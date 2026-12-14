"""The play loop: look at the game, decide, press, watch, repeat.

Safety rules the loop keeps:
- Keys are only pressed while the emulator window is in front. If Tally clicks
  anywhere else (including the NAMI window) she pauses instead of typing there.
- Only buttons from the emulator's key map are pressed; never Escape or F-keys
  (those are emulator menus and save-state hotkeys).
- Every model call is checked against the spending limits first and recorded after.
- A few failures in a row stop her with the reason shown in the Play panel.
"""

from __future__ import annotations

import logging
import asyncio
import collections
import time
from collections.abc import Callable
from dataclasses import dataclass

from .library import GameLibrary, LibraryError
from .policy import Decision, PolicyError, encode_frame
from .profiles import EMULATORS, GameEntry, hints_for
from .winapi import Desktop

PRESS_GAP_S = 0.07
WINDOW_WAIT_S = 40.0
MAX_FAILS = 3


@dataclass
class GameEvent:
    id: int
    t: float
    kind: str          # say | ask | thought | info | error
    text: str
    scene: str | None = None
    buttons: list[str] | None = None

    def public(self) -> dict:
        return {"id": self.id, "t": self.t, "kind": self.kind, "text": self.text,
                "scene": self.scene, "buttons": self.buttons}


class GamerAgent:
    def __init__(self, library: GameLibrary, desktop: Desktop | None,
                 policy_factory: Callable[[], object | None],
                 budget_check: Callable[[], None],
                 record_cost: Callable[[Decision], float | None],
                 on_playing: Callable[[str], None] = lambda _t: None,
                 talk=None, remember: Callable[[str], None] | None = None):
        self.library = library
        self.desktop = desktop
        self.policy_factory = policy_factory
        self.budget_check = budget_check
        self.record_cost = record_cost
        self.on_playing = on_playing
        self.talk = talk            # GameTalk.react-like: (game, kind, detail, important) -> TalkResult
        self.remember = remember    # saves a short factual note as a memory when a session ends
        self._talk_task: asyncio.Task | None = None
        self._started_at = 0.0
        self.status = "idle"          # idle | launching | running | paused | asking | stopped | error
        self.question: str | None = None
        self.reason = ""
        self.game: GameEntry | None = None
        self.hwnd: int | None = None
        self.goal: str | None = None
        self.moves = 0
        self.spent = 0.0
        self.scene: str | None = None
        self.events: collections.deque[GameEvent] = collections.deque(maxlen=200)
        self._next_id = 1
        self._log: list[str] = []
        self._task: asyncio.Task | None = None
        self._resume = asyncio.Event()
        self._last_frame_url: str | None = None
        self._last_moment = ""

    # -- events ---------------------------------------------------------------
    def _emit(self, kind: str, text: str, **kw) -> None:
        self.events.append(GameEvent(self._next_id, time.time(), kind, text, **kw))
        self._next_id += 1

    def snapshot(self, since: int = 0) -> dict:
        return {
            "status": self.status, "reason": self.reason,
            "game": {"id": self.game.id, "title": self.game.title,
                     "emulator": self.game.emulator} if self.game else None,
            "window": bool(self.hwnd), "goal": self.goal, "moves": self.moves,
            "spent_usd": round(self.spent, 4), "scene": self.scene, "question": self.question,
            "supported": self.desktop is not None,
            "events": [e.public() for e in self.events if e.id > since],
        }

    def playing_label(self) -> str:
        if not self.game or self.status not in ("running", "paused", "launching", "asking"):
            return ""
        return f"{self.game.title} in the emulator (you hold the controller, Tally watches)"[:80]

    # -- controls ---------------------------------------------------------------
    async def start(self, entry: GameEntry, *, launch: bool = True, goal: str | None = None) -> dict:
        if self.desktop is None:
            raise LibraryError("playing emulator games needs NAMI running on Windows")
        if self.policy_factory() is None:
            raise LibraryError("Nami needs NVIDIA_API_KEY (free) or OPENAI_API_KEY in .env to see the game")
        if self._task and not self._task.done():
            if self.game and self.game.id == entry.id:
                await self.resume()
                return self.snapshot()
            await self.stop()
        self.game, self.goal, self.moves, self.spent = entry, goal, 0, 0.0
        self.hwnd, self._log, self.scene = None, [], None
        self._last_moment, self._started_at = "", time.time()
        self.status, self.reason = "launching", ""
        self._resume.set()
        self._emit("info", f"Getting {entry.title} ready")
        self._task = asyncio.create_task(self._run(launch))
        self.on_playing(self.playing_label())
        return self.snapshot()

    async def pause(self, reason: str = "Paused") -> None:
        if self.status in ("running", "launching"):
            self.status, self.reason = "paused", reason
            self._resume.clear()
            self._emit("info", reason)
            self.on_playing(self.playing_label())

    async def resume(self) -> bool:
        if self.status == "asking":
            self.question = None
            self.status = "paused"
        if self.status != "paused":
            return self.status == "running"
        if self.hwnd and self.desktop:
            await asyncio.to_thread(self.desktop.focus, self.hwnd)
        self.status, self.reason = "running", ""
        self._emit("info", "Back to it")
        self._resume.set()
        self.on_playing(self.playing_label())
        return True

    async def stop(self, reason: str = "Stopped") -> None:
        was_playing = self.status in ("running", "paused") and self.moves > 0
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001, S110 - already reported by _run
                pass
        if self.status not in ("idle", "error"):
            self._emit("info", reason)
        if self.status != "error":
            self.status, self.reason = "stopped", reason
        self.on_playing("")
        if was_playing:
            self._remember_session()

    def _remember_session(self) -> None:
        if not (self.remember and self.game and self.moves >= 5):
            return
        mins = max(1, round((time.time() - self._started_at) / 60)) if self._started_at else None
        when = time.strftime("%Y-%m-%d")
        note = (f"On {when} you played {self.game.title} on Tally's PC while Tally watched"
                f"{f' for about {mins} min' if mins else ''} ({self.moves} moves)")
        if self._last_moment:
            note += f"; last notable moment: {self._last_moment}"
        try:
            self.remember(note + ".")
        except Exception:  # noqa: BLE001, S110 - memory is a nice-to-have here
            logging.getLogger("nami").warning("console agent: saving a memory failed", exc_info=True)
            pass

    async def _ask(self, d) -> None:
        """She's stuck: stop pressing, ask Tally (in her own words), wait for the answer."""
        self.question = d.help
        self.status, self.reason = "asking", "waiting for your help"
        self._resume.clear()
        self._log.append(f"[{d.scene}] asked Tally: {d.help}")
        self._log = self._log[-12:]
        line = None
        if self.talk:
            try:
                r = await self.talk("console", "stuck, asking Tally for help",
                                    f"{self.game.title}: {d.thought} Your question: {d.help}", True)
                line = r.line
                self.spent += r.cost or 0.0
            except Exception:  # noqa: BLE001 - ask in the policy's words instead
                logging.getLogger("nami").warning("console agent: asking line failed", exc_info=True)
                line = None
        self._emit("ask", line or d.help, scene=d.scene)
        self.on_playing(self.playing_label())

    async def _say_moment(self, d) -> None:
        """Her real voice for a notable moment; the policy's line only as a fallback."""
        line = None
        if self.talk and d.moment:
            try:
                r = await self.talk("console", "moment", f"{self.game.title}: {d.moment}", False)
                line = r.line
                self.spent += r.cost or 0.0
            except Exception:  # noqa: BLE001 - fall back to the policy's line
                logging.getLogger("nami").warning("console agent: spoken line failed", exc_info=True)
                line = None
        line = line or d.say
        if line:
            self._emit("say", line, scene=d.scene)

    async def answer(self, text: str) -> bool:
        """Tally answered her question (or just told her something) while she plays."""
        text = " ".join((text or "").split())[:300]
        if not text:
            return False
        self._log.append(f"Tally said: {text}")
        self.goal = text[:200]
        self._emit("info", f"Tally: {text}")
        if self.status == "asking":
            self.question = None
            self.status, self.reason = "paused", "answered"
            return await self.resume()
        return True

    def set_goal(self, goal: str | None) -> None:
        self.goal = (goal or "").strip()[:200] or None
        if self.goal:
            self._emit("info", f"Tally asked: {self.goal}")

    async def press_test(self, entry: GameEntry, button: str) -> str:
        """Tally checks the key map: bring the game forward and press one button."""
        if self.desktop is None:
            raise LibraryError("needs NAMI running on Windows")
        if self.status == "running":
            raise LibraryError("pause Nami first")
        prof = EMULATORS[entry.emulator]
        hwnd = await asyncio.to_thread(self.desktop.find, prof.window_title)
        if not hwnd:
            raise LibraryError(f"{prof.label} isn't open")
        if not await asyncio.to_thread(self.desktop.focus, hwnd):
            raise LibraryError("couldn't bring the game to the front")
        key = self.library.keys_for(entry.emulator).get(button)
        if not key:
            raise LibraryError(f"no key for {button}")
        await asyncio.to_thread(self.desktop.press, key, 0.1)
        return key

    # -- the loop -----------------------------------------------------------------
    async def _find_window(self, launch: bool) -> int | None:
        prof = EMULATORS[self.game.emulator]
        hwnd = await asyncio.to_thread(self.desktop.find, prof.window_title)
        if hwnd or not launch:
            return hwnd
        self.library.launch(self.game)
        self._emit("info", f"Opening {prof.label}")
        deadline = time.monotonic() + WINDOW_WAIT_S
        while time.monotonic() < deadline:
            await asyncio.sleep(1.0)
            hwnd = await asyncio.to_thread(self.desktop.find, prof.window_title)
            if hwnd:
                await asyncio.sleep(2.0)  # let the game window settle
                return hwnd
        return None

    async def _fail(self, text: str) -> None:
        self.status, self.reason = "error", text
        self._emit("error", text)
        self.on_playing("")

    async def _run(self, launch: bool) -> None:
        try:
            self.hwnd = await self._find_window(launch)
            if not self.hwnd:
                return await self._fail("I couldn't find the game window")
            if not await asyncio.to_thread(self.desktop.focus, self.hwnd):
                return await self._fail("I couldn't bring the game to the front. Click it once, then Resume")
            self.status = "running"
            self.on_playing(self.playing_label())
            self._emit("info", f"Playing {self.game.title}")
            fails = 0
            while True:
                await self._resume.wait()
                if not await asyncio.to_thread(self.desktop.is_foreground, self.hwnd):
                    await self.pause("You clicked away from the game, so I paused")
                    continue
                try:
                    self.budget_check()
                except Exception as e:  # noqa: BLE001 - BudgetExceeded or HTTP wrapper
                    return await self._fail(f"Spending limit reached: {e}")
                frame = await asyncio.to_thread(self.desktop.capture, self.hwnd)
                if frame is None:
                    await self.pause("The game window is minimised or too small")
                    continue
                url = await asyncio.to_thread(encode_frame, frame)
                self._last_frame_url = url
                policy = self.policy_factory()
                if policy is None:
                    return await self._fail("Nami needs NVIDIA_API_KEY (free) or OPENAI_API_KEY in .env to see the game")
                try:
                    d = await policy.decide(hints=hints_for(self.game), frame_url=url,
                                            log=self._log, goal=self.goal)
                except PolicyError as e:
                    fails += 1
                    self._emit("error", str(e))
                    if not e.retryable or fails >= MAX_FAILS:
                        return await self._fail(str(e))
                    await asyncio.sleep(2.0 * fails)
                    continue
                fails = 0
                cost = self.record_cost(d)
                self.spent += cost or 0.0
                self.scene = d.scene
                # Tally may have paused or clicked away while she was thinking
                if not self._resume.is_set():
                    continue
                if not await asyncio.to_thread(self.desktop.is_foreground, self.hwnd):
                    await self.pause("You clicked away from the game, so I paused")
                    continue
                if d.help:
                    await self._ask(d)
                    continue
                keys = self.library.keys_for(self.game.emulator)
                for p in d.presses:
                    await asyncio.to_thread(self.desktop.press, keys[p.button], p.hold_ms / 1000)
                    await asyncio.sleep(PRESS_GAP_S)
                self.moves += 1
                names = [p.button for p in d.presses]
                self._log.append(f"[{d.scene}] {d.thought} -> {', '.join(names) or 'waited'}")
                self._log = self._log[-12:]
                self._emit("thought", d.thought, scene=d.scene, buttons=names)
                if d.moment:
                    self._last_moment = d.moment
                if (d.moment or d.say) and (self._talk_task is None or self._talk_task.done()):
                    # don't hold the game up while she thinks of what to say
                    self._talk_task = asyncio.create_task(self._say_moment(d))
                await asyncio.sleep(d.wait_ms / 1000)
        except asyncio.CancelledError:
            raise
        except LibraryError as e:
            await self._fail(str(e))
        except Exception as e:  # noqa: BLE001 - keep the app alive, show what broke
            await self._fail(f"Something broke: {type(e).__name__}: {e}")

    def last_frame(self) -> str | None:
        return self._last_frame_url
