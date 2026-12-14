"""Nami plays Minecraft (Java Edition) or Luanti with Tally as a real player in their world.

Her body is a Mineflayer bot (minecraft/bot.mjs, Node) that this module starts and talks to
over stdin/stdout. Her brain is her normal chat provider (NVIDIA, OpenAI, Anthropic): when
Tally (or anyone) talks in Minecraft chat, talks to her in NAMI, or something happens in the
game (she got hurt, a creeper, night, diamonds, a job finished), she gets the live game status
and answers with a line, plus at most one command tag like ``[[do: collect wood 8]]``.

Safety rules:
- Only the closed set of commands below runs, validated here and again in the bot.
- She only claims something worked once the bot reports it ("done" results go back to her).
- Every model call is budget-checked and recorded (NVIDIA's free tier records nothing).
- The bot only joins the server address Tally gives; it has no AI or internet access itself.

Luanti (free and open source, luanti.org) uses the same agent: her body there is a Lua mod
(luanti/nami_buddy) linked through gaming/luanti.py instead of the Node bot. Same commands,
same brain, same challenges. Settings.game picks the body.
"""

from __future__ import annotations

import asyncio
import collections
import json
import re
import shutil
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path

from ..intelligence.providers import ChatMessage, ProviderError
from . import luanti
from .challenges import BLUEPRINTS, Challenges, Step
from .skills import SkillBook, describe_steps
from .shapes import shape_cells

GAMES = {"minecraft": "Minecraft", "luanti": "Luanti"}

SHAPES = ("pillar", "wall", "tower", "hut", "heart", "bridge", *[b for b in BLUEPRINTS if b not in ("hut", "tower", "heart")])
EMOTES = ("jump", "spin", "crouch", "dance")
ACTIONS = ("follow", "guard", "come", "stop", "goto", "collect", "attack", "build", "look",
           "emote", "eat", "give", "sleep", "explore", "craft", "hide", "seek", "stay")
NAME = re.compile(r"^[A-Za-z0-9_]{1,16}$")
PLAYER = re.compile(r"^[A-Za-z0-9_\-]{1,20}$")     # a player named in a command (Minecraft or Luanti)
WORD = re.compile(r"^[a-z0-9_]{1,32}$")
TAG = re.compile(r"\[\[\s*do\s*:\s*([^\]\n]{1,80})\]\]", re.I)
MIN_GAP_S = 8.0          # game events: at most one model call every few seconds
IDLE_S = 90.0            # say something on her own after this long without anything happening
MAX_LINE = 180
MAX_CHAIN = 2           # she reacts to at most 2 results in a row before waiting for something new
RETRY_S = 60.0          # an action that just failed isn't repeated on her own for a minute


class MinecraftError(Exception):
    pass


def parse_do(text: str) -> dict | None:
    """'collect oak_log 8' -> {'type': 'collect', 'block': 'oak_log', 'count': 8}; None if invalid."""
    words = text.strip().lower().split()
    if not words or words[0] not in ACTIONS:
        return None
    t, rest = words[0], words[1:]

    def player(i: int) -> str | None:
        if len(rest) <= i:
            return None
        raw = text.strip().split()[i + 1]          # keep the player's capitals
        return raw if PLAYER.match(raw) else None

    if t in ("follow", "guard", "come", "look", "hide", "seek"):
        return {"type": t, "player": player(0)}
    if t in ("stop", "eat", "sleep", "explore", "stay"):
        return {"type": t}
    if t == "goto":
        try:
            x, y, z = (int(float(v)) for v in rest[:3])
        except ValueError:
            return None
        if len(rest) < 3 or max(abs(x), abs(z)) > 30_000_000 or not -64 <= y <= 320:
            return None
        return {"type": t, "x": x, "y": y, "z": z}
    if t == "collect":
        if not rest or not WORD.match(rest[0]):
            return None
        count = int(rest[1]) if len(rest) > 1 and rest[1].isdigit() else 4
        return {"type": t, "block": rest[0], "count": max(1, min(count, 32))}
    if t == "attack":
        target = rest[0] if rest and WORD.match(rest[0]) else "nearest"
        return {"type": t, "target": target}
    if t == "build":
        if not rest or rest[0] not in SHAPES:
            return None
        block = rest[1] if len(rest) > 1 and WORD.match(rest[1]) else None
        return {"type": t, "shape": rest[0], "block": block}
    if t == "emote":
        return {"type": t, "kind": rest[0] if rest and rest[0] in EMOTES else "dance"}
    if t == "craft":
        if not rest or not WORD.match(rest[0]):
            return None
        count = int(rest[1]) if len(rest) > 1 and rest[1].isdigit() else 1
        return {"type": t, "item": rest[0], "count": max(1, min(count, 16))}
    if t == "give":
        if not rest or not WORD.match(rest[0]):
            return None
        count = int(rest[1]) if len(rest) > 1 and rest[1].isdigit() else None
        who = rest[2] if len(rest) > 2 else None
        return {"type": t, "item": rest[0], "count": max(1, min(count, 64)) if count else None,
                "player": text.strip().split()[3] if who and PLAYER.match(text.strip().split()[3]) else None}
    return None


def split_reply(text: str) -> tuple[str, dict | None]:
    """Her reply -> (the line to say, the validated action or None). Only the first tag counts."""
    m = TAG.search(text or "")
    action = parse_do(m.group(1)) if m else None
    line = TAG.sub("", text or "")
    line = " ".join(line.replace("**", "").split()).strip().strip('"')
    if len(line) > MAX_LINE:
        cut = max(line.rfind(". ", 0, MAX_LINE), line.rfind("! ", 0, MAX_LINE), line.rfind("? ", 0, MAX_LINE))
        line = line[: cut + 1] if cut > 20 else line[:MAX_LINE].rsplit(" ", 1)[0] + "…"
    return line, action


_QUICK = [
    (re.compile(r"\b(stop|wait|stay|hold on|freeze)\b"), "stop"),
    (re.compile(r"\b(protect|guard|defend)\b"), "guard"),
    (re.compile(r"\b(follow|come with)\b"), "follow"),
    (re.compile(r"\b(come here|over here|come to me|where are you)\b"), "come"),
    (re.compile(r"\b(get|chop|collect|mine|gather|find)\b.*\b(wood|logs?|trees?)\b"), "collect wood 6"),
    (re.compile(r"\b(get|mine|collect|find)\b.*\b(stone|cobble|cobblestone)\b"), "collect stone 8"),
    (re.compile(r"\b(get|mine|collect|find)\b.*\b(dirt)\b"), "collect dirt 8"),
    (re.compile(r"\b(get|mine|collect|find)\b.*\b(diamonds?)\b"), "collect diamond 3"),
    (re.compile(r"\b(make|craft|need)\b.*\bstone pick(axe)?\b"), "craft stone_pickaxe"),
    (re.compile(r"\b(make|craft|need)\b.*\bpick(axe)?\b"), "craft wooden_pickaxe"),
    (re.compile(r"\b(make|craft)\b.*\b(crafting table|workbench)\b"), "craft crafting_table"),
    (re.compile(r"\b(get|mine|collect|find)\b.*\b(iron)\b"), "collect iron 4"),
    (re.compile(r"\b(get|mine|collect|find)\b.*\b(coal)\b"), "collect coal 6"),
    (re.compile(r"\b(kill|attack|fight|hit)\b"), "attack nearest"),
    (re.compile(r"\bbuild\b.*\b(house|hut|base|shelter)\b"), "build hut"),
    (re.compile(r"\bbuild\b.*\b(tower)\b"), "build tower"),
    (re.compile(r"\bbuild\b.*\b(wall)\b"), "build wall"),
    (re.compile(r"\bbuild\b.*\b(bridge)\b"), "build bridge"),
    (re.compile(r"\bbuild\b.*\b(heart)\b"), "build heart"),
    (re.compile(r"\b(pillar)\b"), "build pillar"),
    (re.compile(r"\b(dance|party)\b"), "emote dance"),
    (re.compile(r"\b(jump)\b"), "emote jump"),
    (re.compile(r"\b(spin)\b"), "emote spin"),
    (re.compile(r"\b(eat)\b"), "eat"),
    (re.compile(r"\b(sleep|bed)\b"), "sleep"),
    (re.compile(r"\b(explore|look around|wander)\b"), "explore"),
]


def quick_intent(text: str, owner: str | None = None) -> dict | None:
    """Plain requests understood without any AI (offline mode, and a safety net)."""
    t = " " + (text or "").lower() + " "
    for rx, cmd in _QUICK:
        if rx.search(t):
            a = parse_do(cmd)
            if a and a.get("type") in ("follow", "guard", "come") and owner:
                a["player"] = owner
            return a
    return None


CANNED = {"craft": "Crafting time!", "stop": "Okay okay, stopping!", "follow": "Right behind you!", "guard": "I got your back!",
          "come": "Coming!", "collect": "On it!", "attack": "Hiyaaa!", "build": "Ooh, building time!",
          "emote": "Watch this!", "eat": "Snack break!", "sleep": "Bedtime!", "explore": "Adventure!"}


def describe_action(a: dict) -> str:
    keys = ("block", "item", "count", "shape", "target", "player", "kind", "x", "y", "z")
    return " ".join([a["type"], *[str(a[k]) for k in keys if a.get(k) not in (None, "")]])


MC_TASK = """
## You're playing {game} with Tally right now
You're IN Tally's {world} as a real player called {bot}. Tally's {game} name is
{owner}. You both see the same world; whatever you write here is said out loud in your voice
AND typed into {game} chat, so people watching the stream see it.{game_note}
Be the best co-op buddy: lively, playful, funny and a bit dramatic about the game (creepers are
your nemesis, diamonds make you scream), cheer Tally on, tease a little, never mean. Keep it to
ONE or two short lines (max 25 words). No emojis, no stage directions.

To do something in the game, end your reply with exactly one command tag, e.g. [[do: follow {owner}]].
Commands (nothing else exists):
- follow NAME | guard NAME (follow and fight monsters near them) | come NAME | look NAME | stop
- collect BLOCK COUNT (BLOCK: wood, stone, dirt, sand, coal, iron, diamond, flowers, or an exact block id)
- attack MOB (or "attack nearest") | eat | sleep (needs a bed nearby) | explore
- craft ITEM [COUNT] (e.g. wooden_pickaxe, stone_pickaxe, crafting_table, stick, oak_planks, torch;
  pickaxes: you gather the wood/stone yourself. Mining stone/ores makes the pickaxe you need on its own)
- build SHAPE [BLOCK] (SHAPE: pillar, wall, tower, hut, heart, bridge, arch, pyramid, well, lighthouse;
  uses blocks in your inventory)
- emote jump|spin|crouch|dance | give ITEM [COUNT] [NAME] | goto X Y Z
If Tally asks for something you can't do, say so playfully instead of pretending. Only say you
did something once a result below says it worked; if it failed, own it with humor.
No tag when you're just chatting.

Challenge games (hide, seek, stay) are started by Tally from the NAMI panel; don't start them yourself.
{challenge}{skills}
Live game status:
{status}
What happened recently (oldest first):
{log}
"""


LUANTI_NOTE = ("\nLuanti is a free, open-source block game a lot like Minecraft. Differences: logs are 'tree' "
               "and planks are 'wood' in item names, there's no hunger and no crafting table (crafting is by hand), "
               "and you can't sleep in beds. The commands below work the same.")


@dataclass
class McEvent:
    id: int
    t: float
    kind: str          # say | chat | info | action | error
    text: str
    expression: dict | None = None

    def public(self) -> dict:
        return {"id": self.id, "t": self.t, "kind": self.kind, "text": self.text, "expression": self.expression}


@dataclass
class McSettings:
    host: str = "127.0.0.1"
    port: int = 25565
    owner: str = ""          # Tally's Minecraft name
    username: str = "Nami"   # her name in the game
    version: str | None = None
    game: str = "minecraft"  # minecraft (Java, Mineflayer bot) | luanti (nami_buddy mod)

    def public(self) -> dict:
        return {"host": self.host, "port": self.port, "owner": self.owner, "username": self.username,
                "version": self.version, "game": self.game}


@dataclass
class Counters:
    started: float = 0.0
    done: collections.Counter = field(default_factory=collections.Counter)
    deaths: int = 0


def find_node() -> str | None:
    return shutil.which("node")


def bot_dir(repo_root: Path) -> Path:
    return repo_root / "minecraft"


class MinecraftAgent:
    def __init__(self, repo_root: Path, get_provider: Callable[[], object],
                 instructions: Callable[[str], str],
                 budget_check: Callable[[], None], record_cost: Callable[[object], float | None],
                 on_playing: Callable[[str], None] = lambda _t: None,
                 remember: Callable[[str], None] | None = None,
                 spawn: Callable[..., Awaitable[object]] | None = None,
                 clock: Callable[[], float] = time.monotonic,
                 records_path: Path | None = None, skills_path: Path | None = None, data_dir: Path | None = None,
                 luanti_spawn: Callable[[], object] | None = None):
        self.dir = bot_dir(repo_root)
        self.repo_root = repo_root
        self.data_dir = data_dir or repo_root / "data"
        self._luanti_spawn = luanti_spawn or (lambda: luanti.LuantiLink())
        self.luanti_folder: Path | None = None     # Tally's Luanti user folder (where the mod went)
        self.luanti_seen = -1e9                    # last time the mod polled (any session or none)
        self.get_provider = get_provider
        self.instructions = instructions      # (query) -> system prompt with personality + memories
        self.budget_check = budget_check
        self.record_cost = record_cost
        self.on_playing = on_playing
        self.remember = remember
        self.notify: Callable[[str], None] | None = None   # phone notification (phone_push.py)
        self._spawn = spawn or self._spawn_node
        self.clock = clock
        self.settings = McSettings()
        self.phase = "off"                  # off | starting | connecting | playing | ended | error
        self.reason = ""
        self.status: dict = {}
        self.events: collections.deque[McEvent] = collections.deque(maxlen=300)
        self._next = 1
        self._log: collections.deque[str] = collections.deque(maxlen=14)
        self._history: collections.deque[ChatMessage] = collections.deque(maxlen=12)
        self._proc = None
        self._reader: asyncio.Task | None = None
        self._idle: asyncio.Task | None = None
        self._brain_lock = asyncio.Lock()
        self._last_brain = -1e9
        self._last_activity = 0.0
        self._act_id = 0
        self._pending: dict[int, asyncio.Future] = {}
        self._tasks: set[asyncio.Task] = set()
        self._chain = 0                      # reactions-to-results in a row (stops feedback loops)
        self._failed: dict[str, float] = {}  # action -> when it last failed
        self.counters = Counters()
        self.spent = 0.0
        self.challenges = Challenges(lambda: self.settings.owner, records_path, clock=clock)
        self.skills = SkillBook(skills_path)
        self._replay_task: asyncio.Task | None = None

    # -- small helpers ---------------------------------------------------------------
    def _emit(self, kind: str, text: str, expression: dict | None = None) -> None:
        self.events.append(McEvent(self._next, time.time(), kind, text, expression))
        self._next += 1

    def installed(self) -> bool:
        return (self.dir / "node_modules" / "mineflayer").is_dir()

    @property
    def game_name(self) -> str:
        return GAMES.get(self.settings.game, "Minecraft")

    def luanti_view(self) -> dict:
        folder = self.luanti_folder or luanti.detect_folder()
        return {"folder": str(folder) if folder else None, "mod_installed": luanti.mod_installed(folder),
                "linked": self.clock() - self.luanti_seen < 6.0}

    def snapshot(self, since: int = 0) -> dict:
        return {"phase": self.phase, "reason": self.reason, "settings": self.settings.public(),
                "status": self.status, "installed": self.installed(), "node": find_node() is not None,
                "spent_usd": round(self.spent, 4), "challenge": self.challenges.public(),
                "skills": {"count": len(self.skills.recipes), "sharing": self.skills.sharing},
                "luanti": self.luanti_view(),
                "events": [e.public() for e in self.events if e.id > since]}

    def playing_label(self) -> str:
        if self.phase != "playing":
            return ""
        return f"{self.game_name} with Tally (you're in their world as {self.settings.username})"[:80]

    def status_text(self) -> str:
        s = self.status
        if not s:
            return "(not in the world yet)"
        players = ", ".join(f"{p['name']} ({p['distance']} blocks)" if p.get("distance") is not None
                            else f"{p['name']} (far away)" for p in s.get("players", [])) or "nobody else"
        mobs = ", ".join(f"{m['name']}{' (hostile)' if m.get('hostile') else ''} {m['distance']}m"
                         for m in s.get("mobs", [])) or "none"
        return (f"health {s.get('health')}/20, food {s.get('food')}/20, {('day' if s.get('day') else 'NIGHT')}, "
                f"{s.get('gamemode')} mode, at {s.get('pos')}, holding {s.get('holding') or 'nothing'}\n"
                f"inventory: {', '.join(s.get('inventory') or []) or 'empty'}\n"
                f"players: {players}\nnearby mobs: {mobs}\n"
                f"doing now: {s.get('task') or s.get('mode') or 'nothing'}")

    # -- process -----------------------------------------------------------------
    # -- Luanti: the mod polls us (POST /api/luanti/link) --------------------------------
    def luanti_install(self, folder: str | None, port: int = 8765) -> dict:
        path = Path(folder).expanduser() if folder else luanti.detect_folder()
        if path is None:
            raise MinecraftError("couldn't find Luanti's folder. In Luanti: About tab > Open User Data "
                                 "Directory, then paste that path here.")
        try:
            info = luanti.install_mod(self.repo_root, self.data_dir, path, port)
        except (luanti.LuantiError, OSError) as e:
            raise MinecraftError(str(e)) from e
        self.luanti_folder = path
        self._emit("info", f"Installed Nami's Luanti mod in {info['mod_dir']}")
        return {**self.snapshot(), "install": info}

    def luanti_poll(self, events: list[dict]) -> dict:
        """One request from the mod. Returns the commands for it (and whether a session is on)."""
        self.luanti_seen = self.clock()
        proc = self._proc
        if self.settings.game != "luanti" or not isinstance(proc, luanti.LuantiLink) or proc.closed:
            return {"cmds": [], "session": False}
        return {"cmds": proc.poll(events), "session": True}

    async def _spawn_body(self):
        if self.settings.game == "luanti":
            return self._luanti_spawn()
        return await self._spawn()

    async def _spawn_node(self):
        node = find_node()
        if not node:
            raise MinecraftError("Node.js isn't installed (needed for Nami's Minecraft body)")
        return await asyncio.create_subprocess_exec(
            node, str(self.dir / "bot.mjs"), cwd=str(self.dir),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)

    async def install(self) -> dict:
        """npm install in minecraft/ (one time, ~30 s). Only the pinned packages in package.json."""
        npm = shutil.which("npm") or shutil.which("npm.cmd")
        if not npm:
            raise MinecraftError("npm (Node.js) isn't installed")
        proc = await asyncio.create_subprocess_exec(
            npm, "install", "--omit=dev", "--no-audit", "--no-fund", cwd=str(self.dir),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=300)
        if proc.returncode != 0:
            raise MinecraftError("npm install failed: " + out.decode(errors="replace")[-300:])
        return self.snapshot()

    def _send(self, obj: dict) -> None:
        if self._proc and self._proc.stdin and not self._proc.stdin.is_closing():
            self._proc.stdin.write((json.dumps(obj) + "\n").encode())

    async def connect(self, s: McSettings) -> dict:
        if s.game not in GAMES:
            raise MinecraftError("pick Minecraft or Luanti")
        if s.game == "luanti":
            if not luanti.NAME.match(s.username) or (s.owner and not luanti.NAME.match(s.owner)):
                raise MinecraftError("Luanti names are 1-20 letters, numbers, - or _")
        else:
            if not NAME.match(s.username) or (s.owner and not NAME.match(s.owner)):
                raise MinecraftError("Minecraft names are 1-16 letters, numbers or _")
            if not re.match(r"^[A-Za-z0-9.\-]{1,253}$", s.host) or not 1 <= s.port <= 65535:
                raise MinecraftError("check the server address and port")
            if not self.installed():
                raise MinecraftError("Minecraft parts aren't installed yet: press Install first")
        await self.disconnect(quiet=True)
        self.settings = s
        self.phase, self.reason, self.status = "starting", "", {}
        self.counters = Counters(started=time.time())
        self._log.clear()
        self._history.clear()
        self._proc = await self._spawn_body()
        self._reader = asyncio.create_task(self._read())
        self._send({"cmd": "connect", "host": s.host, "port": s.port, "username": s.username,
                    "version": s.version, "owner": s.owner})
        self.phase = "connecting"
        if s.game == "luanti":
            self._emit("info", f"Waiting for your Luanti world to let {s.username} in…")
        else:
            self._emit("info", f"Joining {s.host}:{s.port} as {s.username}…")
        return self.snapshot()

    async def disconnect(self, quiet: bool = False) -> dict:
        was_playing = self.phase == "playing"
        if self._idle:
            self._idle.cancel()
            self._idle = None
        if self._proc:
            self._send({"cmd": "quit"})
            try:
                await asyncio.wait_for(self._proc.wait(), timeout=3)
            except (asyncio.TimeoutError, ProcessLookupError):
                try:
                    self._proc.kill()
                except ProcessLookupError:
                    pass
            self._proc = None
        if self._reader:
            self._reader.cancel()
            self._reader = None
        for f in self._pending.values():
            if not f.done():
                f.set_result({"ok": False, "detail": "left the game"})
        self._pending.clear()
        if self.challenges.active():
            self.challenges._finish("ended", "she left the game")
        if was_playing:
            self._remember_session()
        if not quiet:
            self.phase, self.reason = "off", ""
            self._emit("info", "Left the game")
        self.on_playing("")
        return self.snapshot()

    def _remember_session(self) -> None:
        mins = (time.time() - self.counters.started) / 60
        if not self.remember or mins < 2:
            return
        did = ", ".join(f"{k} x{v}" for k, v in self.counters.done.most_common(5)) or "mostly hung out"
        deaths = f", died {self.counters.deaths} time(s)" if self.counters.deaths else ""
        self.remember(f"Played {self.game_name} with Tally for {round(mins)} minutes; you did: {did}{deaths}")

    async def _read(self) -> None:
        assert self._proc and self._proc.stdout
        while True:
            raw = await self._proc.stdout.readline()
            if not raw:
                break
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            try:
                await self._on_message(msg)
            except Exception as e:  # noqa: BLE001 - keep reading whatever one message did
                self._emit("error", f"{type(e).__name__}: {e}"[:200])
        if self.phase in ("connecting", "playing", "starting"):
            self.phase = "ended"
            self.reason = self.reason or f"her {self.game_name} body stopped"
            self.on_playing("")

    async def _on_message(self, m: dict) -> None:
        ev = m.get("ev")
        if ev == "status":
            m.pop("ev", None)
            for k in ("inventory", "players", "mobs"):     # Luanti's JSON writes an empty list as null
                if not isinstance(m.get(k), list):
                    m[k] = []
            self.status = m
            self._challenge_step(self.challenges.on_status(m))
        elif ev == "spawn":
            if m.get("first"):
                self.phase = "playing"
                self.on_playing(self.playing_label())
                v = str(m.get("version") or "")
                self._emit("info", f"In the world ({v if v.startswith('Luanti') else 'Minecraft ' + v})")
                self._last_activity = self.clock()
                self._idle = asyncio.create_task(self._idle_loop())
                self._spawn_brain("event", "[game] you just joined Tally's world. Say hi to Tally in a fun way "
                                  f"and offer to follow them. (Their name is {self.settings.owner or 'unknown'}.)",
                                  important=True)
        elif ev == "chat":
            who, text = str(m.get("from", ""))[:16], str(m.get("text", ""))[:256]
            self._log.append(f"{who}: {text}")
            self._emit("chat", f"{who}: {text}")
            self._last_activity = self.clock()
            is_owner = not self.settings.owner or who.lower() == self.settings.owner.lower()
            mentioned = self.settings.username.lower() in text.lower()
            if is_owner or mentioned:
                label = "Tally" if is_owner else who
                self._spawn_brain("chat", f"[{label} in {self.game_name} chat] {text}", important=True,
                                  quick=quick_intent(text, self.settings.owner or None) if is_owner else None)
        elif ev == "event":
            kind, detail = str(m.get("kind")), str(m.get("detail", ""))[:200]
            self._log.append(f"[game] {kind}: {detail}")
            self._emit("info", f"{kind}: {detail}")
            if kind == "death":
                self.counters.deaths += 1
            step = self.challenges.on_event(kind, detail)
            if step.prompt:                 # the challenge has something to say about it: that's her reaction
                self._challenge_step(step)
                return
            if kind in ("joined", "left", "morning", "found", "spotted", "dimension"):
                return
            self._spawn_brain("event", f"[game event, react] {kind}: {detail}", important=bool(m.get("important")))
        elif ev == "done":
            a = m.get("action") or {}
            ok, detail = bool(m.get("ok")), str(m.get("detail", ""))[:200]
            self._log.append(f"[result] {describe_action(a) if a.get('type') else '?'}: "
                             f"{'worked' if ok else 'FAILED'} ({detail})")
            self._emit("action", f"{'✓' if ok else '✗'} {detail}")
            if ok and a.get("type"):
                self.counters.done[a["type"]] += 1
            fut = self._pending.pop(m.get("id"), None) if isinstance(m.get("id"), int) else None
            if fut and not fut.done():
                fut.set_result({"ok": ok, "detail": detail})
            if a.get("type") and m.get("id") != "auto":     # her own reflexes aren't lessons
                note = self.skills.record(a, ok, self.status)
                if note:
                    self._log.append(f"[skill] {note}")
                    self._emit("info", f"📘 {note}"[:200])
            step = self.challenges.on_done(a, ok, detail) if a.get("type") else Step()
            if step.prompt:
                self._challenge_step(step)
                return
            if not ok and m.get("id") != "auto" and self._maybe_replay(a, detail):
                return
            # her own jobs: react when they finish (a fail she should own, or a win worth a cheer)
            if not ok and a.get("type"):
                self._failed[describe_action(a)] = self.clock()
            if ok and a.get("type") == "build" and m.get("id") != "auto" and self.notify is not None:
                self.notify("Nami finished the Minecraft build")
            if (a.get("type") in ("collect", "build", "attack", "sleep", "give", "come") and m.get("id") != "auto"
                    and self._chain < MAX_CHAIN):
                self._chain += 1
                self._spawn_brain("result", f"[game] your '{describe_action(a)}' "
                                  f"{'worked' if ok else 'FAILED'}: {detail}. React briefly.", important=not ok)
        elif ev == "end":
            self.reason = str(m.get("reason", ""))[:300]
            self._emit("error", f"Disconnected: {self.reason}")
            self.phase = "ended"
            self.on_playing("")
        elif ev == "error":
            self._emit("error", str(m.get("message", ""))[:300])

    async def _idle_loop(self) -> None:
        while self.phase == "playing":
            await asyncio.sleep(5)
            self._challenge_step(self.challenges.tick())
            if self.clock() - self._last_activity > IDLE_S and self.clock() - self._last_brain > IDLE_S:
                self._last_activity = self.clock()
                self._spawn_brain("idle", "[game] it's been quiet for a bit. Say something fun about what's "
                                  "around you, or suggest something to do together (maybe with a command).")

    # -- acting ------------------------------------------------------------------
    async def act(self, action: dict, wait: bool = False) -> dict:
        if self.phase != "playing":
            raise MinecraftError(f"Nami isn't in a {self.game_name} world right now")
        if self.settings.game == "luanti" and action.get("type") == "build" and "cells" not in action:
            action = {**action, "cells": shape_cells(action["shape"])}   # the mod gets the plan with the order
        self._act_id += 1
        aid = self._act_id
        fut = asyncio.get_running_loop().create_future()
        self._pending[aid] = fut
        self._send({"cmd": "act", "id": aid, "action": action})
        self._emit("action", f"→ {describe_action(action)}")
        if not wait:
            return {"ok": True, "detail": f"started {describe_action(action)}"}
        try:
            return await asyncio.wait_for(fut, timeout=60)
        except asyncio.TimeoutError:
            return {"ok": True, "detail": f"still doing {describe_action(action)}"}

    def _spawn_brain(self, kind: str, prompt: str, important: bool = False, quick: dict | None = None) -> None:
        if kind != "result":
            self._chain = 0            # someone spoke or something new happened
        t = asyncio.create_task(self.think(kind, prompt, important=important, quick=quick))
        self._tasks.add(t)

        def done(task: asyncio.Task) -> None:
            self._tasks.discard(task)
            if not task.cancelled() and task.exception() is not None:
                self._emit("error", f"brain: {type(task.exception()).__name__}: {task.exception()}"[:200])
        t.add_done_callback(done)

    async def think(self, kind: str, prompt: str, *, important: bool = False,
                    quick: dict | None = None) -> dict:
        """One brain step: her line (typed in game chat + said out loud) and maybe one command."""
        now = self.clock()
        if not important and now - self._last_brain < MIN_GAP_S:
            return {"line": None, "action": None, "skipped": "too soon"}
        if not important and self._brain_lock.locked():
            return {"line": None, "action": None, "skipped": "busy"}
        async with self._brain_lock:
            self._last_brain = self.clock()
            p = self.get_provider()
            line, action, expression = None, None, None
            offline = getattr(p, "name", "mock") == "mock"
            if not offline:
                try:
                    self.budget_check()
                    lt = self.settings.game == "luanti"
                    task = MC_TASK.format(bot=self.settings.username, owner=self.settings.owner or "Tally",
                                          game=self.game_name, world="Luanti world" if lt else "Minecraft Java world",
                                          game_note=LUANTI_NOTE if lt else "",
                                          challenge=self.challenges.prompt_text(),
                                          skills=self.skills.prompt_text(self.status),
                                          status=self.status_text(), log="\n".join(self._log) or "(nothing yet)")
                    result = await p.respond(self.instructions(prompt) + "\n" + task,
                                             [*self._history, ChatMessage("user", prompt)])
                    cost = self.record_cost(result)
                    self.spent += cost or 0.0
                    line, action = split_reply(result.text)
                    if kind in ("challenge", "stream", "skill"):
                        action = None      # the challenge already drives her body at these moments
                    expression = result.expression.model_dump()
                except ProviderError as e:
                    self._emit("error", f"brain: {e}"[:200])
                    offline = True
                except Exception as e:  # noqa: BLE001 - budget limit (HTTPException) and the like
                    self._emit("error", f"brain: {getattr(e, 'detail', e)}"[:200])
                    offline = True
            if action is None and quick is not None:
                action = quick                   # Tally asked plainly; don't let a chatty reply drop it
            if offline and line is None:
                if action is None:
                    return {"line": None, "action": None, "skipped": "offline"}
                line = CANNED.get(action["type"], "Okay!")
            if line:
                self._history.append(ChatMessage("user", prompt[:400]))
                self._history.append(ChatMessage("assistant", line + (f" [[do: {describe_action(action)}]]"
                                                                      if action else "")))
                self._log.append(f"{self.settings.username} (you): {line}")
                self._send({"cmd": "chat", "text": line})
                self._emit("say", line, expression)
            if action is not None and self.clock() - self._failed.get(describe_action(action), -1e9) < RETRY_S \
                    and kind != "talk" and kind != "chat":
                self._emit("info", f"not retrying '{describe_action(action)}' right after it failed")
                action = None          # don't loop on the same failure (Tally can still ask again)
            if action is not None and kind not in ("talk", "chat") and self._replay_task and not self._replay_task.done():
                action = None          # she's working through a recipe; only Tally can interrupt it
            if action is not None and self.phase == "playing":
                await self.act(action)
            return {"line": line, "action": action, "expression": expression}

    # -- skills: replay what worked before -------------------------------------------
    def _maybe_replay(self, action: dict, detail: str) -> bool:
        """A goal failed and she has a trusted recipe for it: run the recipe once, in order."""
        if self.challenges.active() or (self._replay_task and not self._replay_task.done()):
            return False
        recipe = self.skills.recipe_for(action, self.status)
        if recipe is None:
            return False
        self.skills.start_replay(recipe)
        self._emit("info", f"📘 she knows this one: {describe_steps(recipe.steps)}"[:200])
        self._log.append(f"[skill] using what worked before: {describe_steps(recipe.steps)}")
        self._spawn_brain("skill", f"[game] your '{describe_action(action)}' failed ({detail}), but you remember "
                          f"how you did it before: {describe_steps(recipe.steps)}. You're doing that now. "
                          "React in one short line (no command tag needed).", important=False)
        self._replay_task = asyncio.create_task(self._replay(recipe.steps))
        self._tasks.add(self._replay_task)
        self._replay_task.add_done_callback(self._tasks.discard)
        return True

    async def _replay(self, steps: list[dict]) -> None:
        for s in steps:
            if self.phase != "playing":
                break
            res = await self.act(dict(s), wait=True)
            if not res.get("ok") or res.get("detail", "").startswith("still doing"):
                self.skills.replay_failed()
                break

    # -- challenges -----------------------------------------------------------------
    def _challenge_step(self, step: Step) -> None:
        """Run a challenge step: her body's commands now, then her brain reacts (if there's a moment)."""
        if self.phase != "playing":
            return
        for a in step.actions:
            task = asyncio.create_task(self.act(a))
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)
        if step.prompt:
            self._log.append(step.prompt[:200])
            self._emit("info", step.prompt.split("] ", 1)[-1][:160])
            self._spawn_brain("challenge", step.prompt + " (no command tag needed)", important=step.important)

    def stream_pick(self, label: str, who: str, via: str) -> None:
        """Stream chat (a vote or channel points) picked what she's doing: she reacts, the body already moves."""
        how = ("Chat voted for you" if via == "vote" else f"{who} spent channel points to get you"
               if via == "points" else f"{who} in chat asked you")
        self._log.append(f"[stream chat] {how} to {label}")
        self._spawn_brain("stream", f"[stream chat] {how} to {label}. You're doing it now; react in one "
                          "short fun line to the viewers.", important=False)

    def challenge_start(self, kind: str, opts: dict | None = None) -> dict:
        if self.phase != "playing":
            raise MinecraftError(f"Nami isn't in a {self.game_name} world right now")
        if kind == "speedrun" and self.settings.game == "luanti":
            raise MinecraftError("the speedrun splits are Minecraft items; try another challenge in Luanti")
        if self.challenges.active():
            self._challenge_step(self.challenges.end())
        try:
            step = self.challenges.start(kind, opts, self.status)
        except ValueError as e:
            raise MinecraftError(str(e)) from e
        self._challenge_step(step)
        return self.snapshot()

    def challenge_mark(self, what: str) -> dict:
        self._challenge_step(self.challenges.mark(what))
        return self.snapshot()

    def challenge_end(self) -> dict:
        self._challenge_step(self.challenges.end())
        return self.snapshot()

    async def talk(self, text: str) -> dict:
        """Tally talks to her from NAMI (typed or voice) while she's in the game."""
        if self.phase != "playing":
            raise MinecraftError(f"Nami isn't in a {self.game_name} world right now")
        self._last_activity = self.clock()
        self._log.append(f"Tally (in NAMI): {text[:300]}")
        return await self.think("talk", f"[Tally, talking to you in NAMI] {text[:500]}", important=True,
                                quick=quick_intent(text, self.settings.owner or None))


def python_ok() -> bool:   # pragma: no cover - for the setup screen
    return sys.version_info >= (3, 11)
