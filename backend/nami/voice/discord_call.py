"""Nami joins Tally's Discord voice calls with their friends.

Her Discord body is a normal Discord *bot account* (discord/bot.mjs: discord.js 14 +
@discordjs/voice with DAVE end-to-end encryption) that this module starts as a child process,
the same way gaming/minecraft.py runs her Minecraft body. Tally makes the bot in the Discord
Developer Portal and puts its token in .env (DISCORD_BOT_TOKEN); only config.py reads it, and it
reaches the bot through the child process's environment, never through an API response.

One spoken turn goes: Discord (Opus) -> bot decodes and cuts it at a pause -> 16 kHz WAV ->
local speech-to-text (faster-whisper, voice/stt.py) -> if someone talked to her, her chat brain
answers -> Piper speaks it (voice/tts.py) -> 48 kHz PCM -> bot plays it in the call.

Consent and privacy (docs/PRIVACY.md):
- Only Tally (the bot's owner) can bring her into a call. When she joins she posts a notice in the
  channel's chat and says out loud that she's an AI and listening.
- Anyone can make her leave ("Nami, leave" or /nami leave) or stop listening to them (/nami ignore-me).
- Audio is never stored. What people said lives in RAM for this call only (it's the context she
  answers from) and is dropped when she leaves. Nothing goes into chat history; after a call she
  keeps one short memory that she hung out with Tally (no friends' names, nothing they said).
"""

from __future__ import annotations

import asyncio
import base64
import collections
import io
import json
import re
import shutil
import time
import wave
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

from ..intelligence.providers import ChatMessage, ProviderError
from ..safety import AI_REMINDER, CRISIS_SPOKEN, DisclosureClock
from .tts import DEFAULT_PIPER_VOICE, TtsError, speakable

AI_REMINDER_SPOKEN = ("Quick reminder, everyone: I'm an AI, not a real person. "
                      "We've been at this a while, so maybe grab some water.")

DISCORD_RATE = 48_000
MAX_WORDS = 40
FOLLOW_UP_S = 12.0        # right after she answers someone, their next turn counts as talking to her
CHATTY_GAP_S = 25.0       # "chatty" mode: she jumps in on her own at most this often
MAX_WAV_B64 = 2_000_000   # ~25 s of 16 kHz audio, base64

# Whisper often hears "Nami" as one of these
WAKE = re.compile(r"\b(nami|naomi|nammy|nommy|namie|nahmi|nah-mi|nam[iy]e?)\b", re.IGNORECASE)
LEAVE = re.compile(r"\b(leave|go away|get out|hang up|disconnect|log off|bye bye|goodbye)\b", re.IGNORECASE)
HUSH = re.compile(r"\b(stop talking|shush|be quiet|shut up|quiet|hush)\b", re.IGNORECASE)

INTRO = ("Hi everyone, I'm Nami, {owner}'s AI buddy! Heads up, I'm listening to the call so I can "
         "chat with you. Say Nami, leave, anytime and I'll go.")
GOODBYE = "Okay okay, I'm heading out. Bye everyone!"

DISCORD_TASK = """
## You're in a Discord voice call right now
You joined {owner}'s Discord voice call ("{channel}" in {guild}) as yourself, through a bot.
People in the call: {people}. Everything you write is SAID OUT LOUD in the call in your voice,
so talk like a person in a voice chat: one or two short sentences (max 30 words), no emojis,
no lists, no stage directions. Be fun and warm with {owner}'s friends; include everyone.
What people said comes from speech-to-text and may have small mistakes: roll with it.
{owner}'s friends hear everything you say: don't bring up private things about {owner}
(health, family, money, where they live, secrets) unless {owner} brings it up first.
You can't see anyone's screen or the game from here, only hear the call.

What was said in the call recently (oldest first):
{log}
"""


class DiscordError(Exception):
    pass


def addressed(text: str) -> bool:
    return bool(WAKE.search(text or ""))


def wants_leave(text: str) -> bool:
    return addressed(text) and bool(LEAVE.search(text)) and not re.search(r"\b(don'?t|do not|never|not)\s+(leave|go)", text, re.IGNORECASE)


def wants_hush(text: str) -> bool:
    return addressed(text) and bool(HUSH.search(text)) and not LEAVE.search(text)


def to_discord_pcm(wav_bytes: bytes) -> bytes:
    """Any 16-bit PCM WAV (Piper: 22.05 kHz mono) -> 48 kHz stereo s16le for Discord."""
    import numpy as np

    with wave.open(io.BytesIO(wav_bytes)) as w:
        if w.getsampwidth() != 2:
            raise DiscordError("voice audio must be 16-bit WAV")
        ch, rate = w.getnchannels(), w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32)
    if ch > 1:
        a = a.reshape(-1, ch).mean(axis=1)
    if len(a) == 0:
        return b""
    n = round(len(a) * DISCORD_RATE / rate)
    x = np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a)
    s = np.clip(np.round(x), -32768, 32767).astype("<i2")
    return np.repeat(s, 2).tobytes()


def short_line(text: str) -> str:
    t = speakable(text or "").strip().strip('"')
    words = t.split()
    if len(words) > MAX_WORDS:
        t = " ".join(words[:MAX_WORDS])
        cut = max(t.rfind(". "), t.rfind("! "), t.rfind("? "))
        t = t[: cut + 1] if cut > 20 else t + "…"
    return t


@dataclass
class DcEvent:
    id: int
    t: float
    kind: str          # heard | say | info | error
    text: str

    def public(self) -> dict:
        return {"id": self.id, "t": self.t, "kind": self.kind, "text": self.text}


def find_node() -> str | None:
    return shutil.which("node")


class DiscordCall:
    def __init__(self, repo_root: Path, token: str | None, *, get_provider: Callable[[], object],
                 instructions: Callable[[str], str], transcriber, tts,
                 budget_check: Callable[[], None], record_cost: Callable[[object], float | None],
                 voice: str | None = None, owner_name: str = "Tally",
                 on_call: Callable[[str], None] = lambda _t: None,
                 remember: Callable[[str], None] | None = None,
                 spawn: Callable[..., Awaitable[object]] | None = None,
                 clock: Callable[[], float] = time.monotonic, safety=None):
        self.dir = repo_root / "discord"
        self._token = token
        self.get_provider = get_provider
        self.instructions = instructions
        self.stt = transcriber
        self.tts = tts
        self.budget_check = budget_check
        self.record_cost = record_cost
        # free local voices only (WAV, never billed): Kokoro or Piper
        self.voice = voice if voice and voice.startswith(("piper:", "kokoro:")) else f"piper:{DEFAULT_PIPER_VOICE}"
        self.owner_name = owner_name
        self.on_call = on_call
        self.remember = remember
        self._spawn = spawn or self._spawn_node
        self.clock = clock
        # crisis check (nami/safety): a hit gets the fixed spoken helpline line, never a generated one
        self.safety = safety
        # "I'm an AI": said in the intro, then again after 3 hours in the same call
        self.disclosure = DisclosureClock(clock=clock, idle_reset_s=float("inf"))
        self.mode = "name"                 # name | chatty
        self.phase = "off"                 # off | starting | online | in_call | ended
        self.reason = ""
        self.bot: dict = {}                # tag, invite, guilds, owner_channel (no secrets)
        self.call: dict = {}               # guild, channel, members
        self.events: collections.deque[DcEvent] = collections.deque(maxlen=200)
        self._next = 1
        self._log: collections.deque[str] = collections.deque(maxlen=16)
        self._history: collections.deque[ChatMessage] = collections.deque(maxlen=10)
        self._proc = None
        self._reader: asyncio.Task | None = None
        self._lock = asyncio.Lock()
        self._tasks: set[asyncio.Task] = set()
        self._followup: dict[str, float] = {}
        self._last_said = -1e9
        self._played: asyncio.Event = asyncio.Event()
        self._call_started = 0.0
        self._peak_people = 0
        self.spent = 0.0

    # -- state -------------------------------------------------------------------
    def _emit(self, kind: str, text: str) -> None:
        self.events.append(DcEvent(self._next, time.time(), kind, text[:300]))
        self._next += 1

    def installed(self) -> bool:
        return (self.dir / "node_modules" / "discord.js").is_dir() and \
               (self.dir / "node_modules" / "@discordjs" / "voice").is_dir()

    def snapshot(self, since: int = 0) -> dict:
        return {"phase": self.phase, "reason": self.reason, "token_set": bool(self._token),
                "installed": self.installed(), "node": find_node() is not None, "mode": self.mode,
                "bot": self.bot, "call": self.call, "spent_usd": round(self.spent, 4),
                "events": [e.public() for e in self.events if e.id > since]}

    def call_label(self) -> str:
        if self.phase != "in_call":
            return ""
        n = len([m for m in self.call.get("members", []) if not m.get("bot")])
        return f"a Discord voice call with {self.owner_name} ({n} people)"[:80]

    def set_mode(self, mode: str) -> dict:
        if mode not in ("name", "chatty"):
            raise DiscordError("mode is 'name' or 'chatty'")
        self.mode = mode
        return self.snapshot()

    # -- process -----------------------------------------------------------------
    async def _spawn_node(self):
        node = find_node()
        if not node:
            raise DiscordError("Node.js isn't installed (needed for Nami's Discord bot)")
        import os

        env = {**os.environ, "DISCORD_BOT_TOKEN": self._token or ""}
        return await asyncio.create_subprocess_exec(
            node, str(self.dir / "bot.mjs"), cwd=str(self.dir), env=env,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
            limit=4 * 1024 * 1024)

    async def install(self) -> dict:
        npm = shutil.which("npm") or shutil.which("npm.cmd")
        if not npm:
            raise DiscordError("npm (Node.js) isn't installed")
        proc = await asyncio.create_subprocess_exec(
            npm, "install", "--omit=dev", "--no-audit", "--no-fund", cwd=str(self.dir),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=300)
        if proc.returncode != 0:
            raise DiscordError("npm install failed: " + out.decode(errors="replace")[-300:])
        return self.snapshot()

    def _send(self, obj: dict) -> None:
        if self._proc and self._proc.stdin and not self._proc.stdin.is_closing():
            self._proc.stdin.write((json.dumps(obj) + "\n").encode())

    async def start(self) -> dict:
        """Log her bot in (she shows as online in Tally's servers; not in any call yet)."""
        if not self._token:
            raise DiscordError("Put your bot's token in .env as DISCORD_BOT_TOKEN, then restart NAMI")
        if not self.installed():
            raise DiscordError("Discord parts aren't installed yet: press Install first")
        if self._proc and self.phase in ("starting", "online", "in_call"):
            return self.snapshot()
        self.phase, self.reason, self.bot, self.call = "starting", "", {}, {}
        self._proc = await self._spawn()
        self._reader = asyncio.create_task(self._read())
        self._emit("info", "Logging in to Discord…")
        return self.snapshot()

    async def stop(self) -> dict:
        if self.phase == "in_call":
            self._call_ended()
        if self._proc:
            self._send({"cmd": "quit"})
            try:
                await asyncio.wait_for(self._proc.wait(), timeout=4)
            except (TimeoutError, ProcessLookupError):
                try:
                    self._proc.kill()
                except ProcessLookupError:
                    pass
            self._proc = None
        if self._reader:
            self._reader.cancel()
            self._reader = None
        self.phase, self.reason, self.call = "off", "", {}
        self.on_call("")
        self._emit("info", "Logged out of Discord")
        return self.snapshot()

    async def join(self, channel_id: str | None = None) -> dict:
        if self.phase not in ("online", "in_call"):
            raise DiscordError("Start her Discord bot first")
        if channel_id is not None and not re.fullmatch(r"[0-9]{5,25}", channel_id):
            raise DiscordError("bad channel id")
        self._send({"cmd": "join", "channel_id": channel_id})
        self._emit("info", "Joining your voice channel…")
        return self.snapshot()

    async def leave(self) -> dict:
        self._send({"cmd": "leave"})
        return self.snapshot()

    async def dm(self, text: str) -> bool:
        """A notification by DM to the bot's owner only (phone_push.py, 'DM me on Discord').
        Only while her bot is logged in; nobody else can be messaged."""
        if self.phase not in ("online", "in_call") or not self.bot.get("owner_known"):
            return False
        self._send({"cmd": "dm", "text": short_line(text) if len(text) > 300 else text})
        return True

    def ignore(self, user_id: str, on: bool = True) -> dict:
        if not re.fullmatch(r"[0-9]{5,25}", user_id or ""):
            raise DiscordError("bad user id")
        self._send({"cmd": "ignore", "user_id": user_id, "on": on})
        return self.snapshot()

    # -- events from the bot -----------------------------------------------------
    async def _read(self) -> None:
        assert self._proc and self._proc.stdout
        while True:
            try:
                raw = await self._proc.stdout.readline()
            except ValueError:          # a line over the limit: skip it
                continue
            if not raw:
                break
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            try:
                await self._on_message(msg)
            except Exception as e:  # noqa: BLE001 - keep reading whatever one message did
                self._emit("error", f"{type(e).__name__}: {e}")
        if self.phase in ("starting", "online", "in_call"):
            if self.phase == "in_call":
                self._call_ended()
            self.phase = "ended"
            self.reason = self.reason or "her Discord bot stopped"
            self.on_call("")

    async def _on_message(self, m: dict) -> None:
        ev = m.get("ev")
        if ev == "ready":
            self.phase = "online"
            self.owner_name = str(m.get("owner_name") or self.owner_name)[:40]
            self.bot = {"tag": str(m.get("tag", ""))[:64], "invite": str(m.get("invite", ""))[:300],
                        "owner_known": bool(m.get("owner_id")),
                        "guilds": [str(g.get("name", ""))[:100] for g in m.get("guilds", [])][:50],
                        "owner_channel": m.get("owner_channel")}
            self._emit("info", f"Online as {self.bot['tag']}"
                       + ("" if self.bot["guilds"] else " (not in any server yet: use the invite link)"))
        elif ev == "guilds":
            self.bot["guilds"] = [str(g.get("name", ""))[:100] for g in m.get("guilds", [])][:50]
        elif ev == "owner_channel":
            self.bot["owner_channel"] = m.get("channel")
        elif ev == "joined":
            self.phase = "in_call"
            self.call = {"guild": str(m.get("guild", ""))[:100], "channel": str(m.get("channel", ""))[:100],
                         "members": self._members(m.get("members"))}
            self._log.clear()
            self._history.clear()
            self._followup.clear()
            self._call_started = time.time()
            self._peak_people = len(self.call["members"])
            self.on_call(self.call_label())
            self._emit("info", f"Joined {self.call['channel']} in {self.call['guild']}")
            self.disclosure = DisclosureClock(clock=self.clock, idle_reset_s=float("inf"))
            self.disclosure.told("call")      # the intro says she's an AI
            self._spawn_task(self.say(INTRO.format(owner=self.owner_name)))
        elif ev == "members":
            if self.call:
                self.call["members"] = self._members(m.get("members"))
                self._peak_people = max(self._peak_people, len(self.call["members"]))
                self.on_call(self.call_label())
            for k in ("joined", "left"):
                if m.get(k):
                    self._emit("info", f"{str(m[k])[:40]} {k} the call")
        elif ev == "left":
            if self.phase == "in_call":
                self._call_ended()
            self.phase = "online" if self._proc else "off"
            self.call = {}
            self.on_call("")
            self._emit("info", f"Left the call ({str(m.get('reason', ''))[:100]})")
        elif ev == "heard":
            wav = m.get("wav")
            if isinstance(wav, str) and len(wav) <= MAX_WAV_B64 and self.phase == "in_call":
                self._spawn_task(self.on_heard(str(m.get("user_id", "")), str(m.get("name", "someone"))[:40],
                                               base64.b64decode(wav), owner=bool(m.get("owner"))))
        elif ev == "played":
            self._played.set()
        elif ev == "command":
            self._emit("info", f"{str(m.get('user', ''))[:40]} used /nami {str(m.get('name', ''))[:20]}")
        elif ev == "end":
            self.reason = str(m.get("reason", ""))[:300]
            self._emit("error", self.reason)
            self.phase = "ended"
        elif ev == "error":
            self._emit("error", str(m.get("message", ""))[:300])

    @staticmethod
    def _members(raw) -> list[dict]:
        out = []
        for x in (raw or [])[:50]:
            out.append({"id": str(x.get("id", ""))[:25], "name": str(x.get("name", ""))[:40],
                        "bot": bool(x.get("bot")), "owner": bool(x.get("owner")), "ignored": bool(x.get("ignored"))})
        return out

    def _call_ended(self) -> None:
        mins = (time.time() - self._call_started) / 60 if self._call_started else 0
        if self.remember and mins >= 2:
            others = max(0, self._peak_people - 1)
            self.remember(f"Hung out with {self.owner_name} in a Discord voice call for {round(mins)} minutes"
                          + (f" with {others} of their friends" if others else ""))
        self._call_started = 0.0
        self._log.clear()             # what people said is for this call only
        self._history.clear()

    def _spawn_task(self, coro) -> None:
        t = asyncio.create_task(coro)
        self._tasks.add(t)

        def done(task: asyncio.Task) -> None:
            self._tasks.discard(task)
            if not task.cancelled() and task.exception() is not None:
                self._emit("error", f"{type(task.exception()).__name__}: {task.exception()}")
        t.add_done_callback(done)

    # -- hearing and answering ---------------------------------------------------
    async def on_heard(self, user_id: str, name: str, wav: bytes, owner: bool = False) -> dict:
        text = await self.stt.transcribe(wav)
        if not text:
            return {"heard": "", "reply": None}
        who = f"{name} ({self.owner_name})" if owner and name.lower() != self.owner_name.lower() else name
        self._log.append(f"{who}: {text[:300]}")
        self._emit("heard", f"{name}: {text[:300]}")
        now = self.clock()
        if wants_leave(text):
            await self.say(GOODBYE, wait=True)
            self._send({"cmd": "leave"})
            return {"heard": text, "reply": GOODBYE, "left": True}
        if self.safety is not None:
            verdict = await self.safety.check(text, "discord")
            if verdict.crisis:
                self._emit("info", "Safety: she shared helpline numbers (nothing was saved)")
                await self.say(CRISIS_SPOKEN, wait=True)
                self._followup[user_id] = self.clock()
                return {"heard": text, "reply": CRISIS_SPOKEN, "crisis": True}
        if wants_hush(text):
            self._send({"cmd": "hush"})
            self._emit("info", f"{name} asked her to stop talking")
            return {"heard": text, "reply": None}
        talking_to_her = addressed(text) or now - self._followup.get(user_id, -1e9) < FOLLOW_UP_S
        jump_in = self.mode == "chatty" and now - self._last_said > CHATTY_GAP_S and len(text.split()) >= 4
        if not (talking_to_her or jump_in):
            return {"heard": text, "reply": None}
        if not talking_to_her and self._lock.locked():
            return {"heard": text, "reply": None}
        if self.disclosure.due("call") == AI_REMINDER:
            await self.say(AI_REMINDER_SPOKEN, wait=True)
        line = await self.think(f"[{who} in the call] {text[:400]}")
        if line:
            self._followup[user_id] = self.clock()
        return {"heard": text, "reply": line}

    async def think(self, prompt: str) -> str | None:
        async with self._lock:
            p = self.get_provider()
            try:
                self.budget_check()
                people = ", ".join(m["name"] + (" (that's " + self.owner_name + ")" if m.get("owner") else "")
                                   for m in self.call.get("members", []) if not m.get("bot")) or "just you"
                task = DISCORD_TASK.format(owner=self.owner_name, channel=self.call.get("channel", "?"),
                                           guild=self.call.get("guild", "?"), people=people,
                                           log="\n".join(self._log) or "(nothing yet)")
                calm = self.safety.calm_rule("discord") if self.safety is not None else None
                if calm:
                    task += "\n\n" + calm
                result = await p.respond(self.instructions(prompt) + "\n" + task,
                                         [*self._history, ChatMessage("user", prompt)])
            except ProviderError as e:
                self._emit("error", f"brain: {e}")
                return None
            except Exception as e:  # noqa: BLE001 - budget limit (HTTPException) and the like
                self._emit("error", f"brain: {getattr(e, 'detail', e)}")
                return None
            self.spent += self.record_cost(result) or 0.0
            line = short_line(result.text)
            if not line:
                return None
            self._history.append(ChatMessage("user", prompt[:400]))
            self._history.append(ChatMessage("assistant", line))
            self._log.append(f"Nami (you): {line}")
            await self.say(line)
            return line

    async def say(self, line: str, wait: bool = False) -> None:
        """Speak one line in the call with her Piper voice."""
        self._emit("say", line)
        self._last_said = self.clock()
        engine, voice = self.tts.engine(self.voice)
        try:
            audio, _mime = await asyncio.to_thread(engine.synthesize, voice, speakable(line))
            pcm = await asyncio.to_thread(to_discord_pcm, audio)
        except (TtsError, DiscordError) as e:
            self._emit("error", f"voice: {e}")
            return
        self._played.clear()
        self._send({"cmd": "play", "pcm": base64.b64encode(pcm).decode()})
        if wait:
            seconds = len(pcm) / (DISCORD_RATE * 4)
            try:
                await asyncio.wait_for(self._played.wait(), timeout=seconds + 3)
            except TimeoutError:
                pass
