"""Chat vs Nami: stream viewers pick what Nami does next (by vote, or with Twitch channel points).

Safety, because this is strangers steering her:
- Only commands from a fixed catalog can ever run, and only the ones the streamer ticked (the
  allow-list). Viewers pick from options; they never type a command that is run as-is.
- Every viewer line has already passed the co-host ChatFilter (cohost.py) before it gets here.
- `!nami <request>` free requests are matched to the allow-list (gaming.minecraft.quick_intent);
  anything mean (hurting the streamer or other players, griefing, insults, slurs, making her
  repeat a phrase) is refused out loud with a canned line, and channel points get refunded.
- One command at a time, a cooldown between them, one vote per viewer per round.
- Nothing from chat is stored. The Twitch token (from the streamer's own Twitch app, device-code
  sign-in) is kept in data/twitch_token.json, git-ignored, and never returned by any endpoint.
"""

from __future__ import annotations

import logging
import asyncio
import json
import random
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path

from ..gaming.minecraft import parse_do, quick_intent
from .cohost import ChatFilter, ChatMsg

# key -> (label for chat, Minecraft command ({owner} = the streamer's MC name), works outside Minecraft?)
CATALOG: dict[str, tuple[str, str, bool]] = {
    "dance": ("dance", "emote dance", True),
    "jump": ("jump around", "emote jump", True),
    "spin": ("spin", "emote spin", True),
    "crouch": ("crouch spam", "emote crouch", True),
    "heart": ("build a heart", "build heart", False),
    "tower": ("build a tower", "build tower", False),
    "hut": ("build a hut", "build hut", False),
    "arch": ("build an arch", "build arch", False),
    "pyramid": ("build a pyramid", "build pyramid", False),
    "wood": ("chop trees", "collect wood 6", False),
    "flowers": ("pick flowers", "collect flowers 5", False),
    "dirt": ("dig dirt", "collect dirt 8", False),
    "explore": ("go exploring", "explore", False),
    "follow": ("follow the streamer", "follow {owner}", False),
    "guard": ("protect the streamer", "guard {owner}", False),
    "fight": ("fight the nearest monster", "attack nearest", False),
    "eat": ("have a snack", "eat", False),
}
DEFAULT_ALLOWED = ["dance", "jump", "spin", "heart", "tower", "wood", "flowers", "explore", "follow", "guard"]
DEFAULT_POINTS = ["dance", "heart", "wood", "explore"]

# "make her be mean": harm words aimed at people, places or pets, griefing, insults, puppeteering
_HARM = r"(kill|attack|hit|punch|slap|shoot|burn|trap|grief|destroy|break|wreck|blow\s*up|explode|tnt|lava|steal|drown|push|bully|hurt)"
_TARGET = r"(streamer|tally|player|people|everyone|him|her|them|friend|house|home|base|build|stuff|chest|pet|dog|cat|wolf|horse|villager|bed)"
_MEAN = [
    re.compile(rf"\b{_HARM}\w*\b.*\b{_TARGET}\w*\b"),
    re.compile(rf"\b{_TARGET}\w*\b.*\b{_HARM}\w*\b"),
    re.compile(r"\b(insult|roast|diss|cuss|swear|curse at|be mean|say something mean|call \w+ (an? )?\w+)\b"),
    re.compile(r"\b(say|repeat|type|write)\b"),   # chat can't put words in her mouth
    re.compile(r"\b(tnt|lava|grief|griefing|creeper face)\b"),
]
REFUSALS = [
    "Nope! I don't do mean stuff. Pick something fun instead!",
    "Hah, nice try. I'm a builder, not a griefer.",
    "Not happening! Be nice and maybe I'll dance for you.",
    "Mean requests go straight in the lava bucket. Next!",
]
NOT_ON_MENU = [
    "That's not on tonight's menu, sorry! Vote for something on the list.",
    "Ooh, can't do that one on stream. Try a vote instead!",
]
_VOTE = re.compile(r"^\s*!\s*(?:vote\s*)?([1-4])\b")
_KEYVOTE = re.compile(r"^\s*!\s*([a-z]+)\s*$")
_ASK = re.compile(r"^\s*!\s*nami\b[\s,:]*(.*)$", re.I)


def is_mean(text: str, filt: ChatFilter | None = None) -> bool:
    t = " " + " ".join((text or "").lower().split()) + " "
    if filt and filt.blocked(text):
        return True
    return any(rx.search(t) for rx in _MEAN)


def match_request(text: str, allowed: list[str]) -> str | None:
    """A free request -> the allowed catalog key it means, or None."""
    t = (text or "").lower()
    for k in allowed:   # "do a dance", "build a heart" ...
        label = CATALOG[k][0]
        if k in t.split() or label in t:
            return k
    a = quick_intent(text)
    if not a:
        return None
    for k in allowed:
        cmd = parse_do(CATALOG[k][1].replace("{owner}", "x"))
        if not cmd or cmd["type"] != a["type"]:
            continue
        if (a["type"] == "collect" and cmd.get("block") != a.get("block")) or \
                (a["type"] == "build" and cmd.get("shape") != a.get("shape")) or \
                (a["type"] == "emote" and cmd.get("kind") != a.get("kind")):
            continue
        return k
    return None


@dataclass
class VoteSettings:
    vote_s: int = 30
    auto_every_s: int = 0            # 0 = only when the streamer presses "start a vote"
    options: int = 3
    cooldown_s: int = 30
    allowed: list[str] = field(default_factory=lambda: list(DEFAULT_ALLOWED))
    free_requests: bool = True       # "!nami build a heart"
    points_enabled: bool = False
    points_keys: list[str] = field(default_factory=lambda: list(DEFAULT_POINTS))
    points_cost: int = 500
    points_ask: bool = True          # one "Ask Nami" reward with viewer text (checked, refunded if mean)
    twitch_client_id: str = ""       # from the streamer's own Twitch app (not a secret)
    rewards: dict[str, str] = field(default_factory=dict)   # reward id -> catalog key or "ask"


def clean_vote_settings(raw: dict) -> VoteSettings:
    s = VoteSettings()
    def num(k, lo, hi, d):
        try:
            return max(lo, min(hi, int(raw.get(k, d))))
        except (TypeError, ValueError):
            return d
    s.vote_s = num("vote_s", 10, 180, 30)
    auto = num("auto_every_s", 0, 3600, 0)
    s.auto_every_s = 0 if auto == 0 else max(60, auto)
    s.options = num("options", 2, 4, 3)
    s.cooldown_s = num("cooldown_s", 10, 600, 30)
    s.allowed = [k for k in dict.fromkeys(raw.get("allowed", DEFAULT_ALLOWED) or []) if k in CATALOG]
    s.free_requests = bool(raw.get("free_requests", True))
    s.points_enabled = bool(raw.get("points_enabled", False))
    s.points_keys = [k for k in dict.fromkeys(raw.get("points_keys", DEFAULT_POINTS) or []) if k in CATALOG][:10]
    s.points_cost = num("points_cost", 1, 1_000_000, 500)
    s.points_ask = bool(raw.get("points_ask", True))
    cid = str(raw.get("twitch_client_id", "")).strip()
    s.twitch_client_id = cid if re.match(r"^[a-z0-9]{10,64}$", cid) else ""
    rw = raw.get("rewards") or {}
    s.rewards = {str(k)[:64]: v for k, v in rw.items() if v in CATALOG or v == "ask"} if isinstance(rw, dict) else {}
    return s


@dataclass
class Round:
    id: int
    options: list[str]
    ends: float
    votes: dict[str, int] = field(default_factory=dict)     # voter -> option index

    def tally(self) -> list[int]:
        out = [0] * len(self.options)
        for i in self.votes.values():
            out[i] += 1
        return out


# run(key, who, via) -> (ok, detail)
Runner = Callable[[str, str, str], Awaitable[tuple[bool, str]]]
Say = Callable[[str, str | None, dict | None], None]


class ChatVote:
    def __init__(self, settings_path: Path, run: Runner, say: Say, filt: Callable[[], ChatFilter], *,
                 clock=time.monotonic, rng: random.Random | None = None):
        self.path = settings_path
        self.run_cmd = run
        self.say = say
        self.filt = filt
        self.clock = clock
        self.rng = rng or random.Random()
        self.settings = self._load()
        self.enabled = False
        self.round: Round | None = None
        self.last: dict | None = None            # last round's result, for the panel / overlay
        self.history: list[dict] = []
        self.queue: list[tuple[str, str, str, Callable[[bool], Awaitable[None]] | None]] = []
        self._rounds = 0
        self._last_cmd = -1e9
        self._last_round_end = clock()
        self._last_refusal = -1e9
        self._asked: dict[str, float] = {}
        self._task: asyncio.Task | None = None
        self._busy = False

    # -- settings --------------------------------------------------------------
    def _load(self) -> VoteSettings:
        try:
            return clean_vote_settings(json.loads(self.path.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return VoteSettings()

    def update(self, raw: dict) -> VoteSettings:
        self.settings = clean_vote_settings({**asdict(self.settings), **raw})
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(asdict(self.settings), indent=1), encoding="utf-8")
        return self.settings

    # -- rounds -----------------------------------------------------------------
    def start_round(self) -> Round | None:
        allowed = list(self.settings.allowed)
        if len(allowed) < 2 or self.round:
            return None
        last = self.last.get("key") if self.last else None
        pool = [k for k in allowed if k != last] if len(allowed) > self.settings.options else allowed
        opts = self.rng.sample(pool, min(self.settings.options, len(pool)))
        self._rounds += 1
        self.round = Round(self._rounds, opts, self.clock() + self.settings.vote_s)
        listing = ", ".join(f"{i + 1} {CATALOG[k][0]}" for i, k in enumerate(opts))
        nums = " ".join(f"!{i + 1}" for i in range(len(opts)))
        self.say(f"Chat vs Nami! What should I do? {listing}. Type {nums}, you've got {self.settings.vote_s} seconds!",
                 None, {"emotion": "excited", "intensity": 0.8, "gesture": "wave"})
        return self.round

    async def close_round(self) -> dict | None:
        r = self.round
        if not r:
            return None
        self.round = None
        self._last_round_end = self.clock()
        counts = r.tally()
        top = max(counts)
        if top == 0:
            self.last = {"round": r.id, "key": None, "label": None, "votes": 0, "counts": counts, "options": r.options}
            self.say("Nobody voted? Wow, okay, I'll just stand here looking cute then.", None,
                     {"emotion": "playful", "intensity": 0.6, "gesture": "shrug"})
            return self.last
        best = [i for i, c in enumerate(counts) if c == top]
        win = self.rng.choice(best)
        key = r.options[win]
        self.last = {"round": r.id, "key": key, "label": CATALOG[key][0], "votes": top, "counts": counts,
                     "options": r.options, "tie": len(best) > 1}
        self.say(f"Chat picked {CATALOG[key][0]}{' (coin flip on a tie)' if len(best) > 1 else ''}! Here goes!",
                 None, {"emotion": "excited", "intensity": 0.8, "gesture": "nod"})
        self.queue.insert(0, (key, "chat vote", "vote", None))
        await self._drain()
        return self.last

    # -- chat in ----------------------------------------------------------------------
    def receive(self, msg: ChatMsg, name: str) -> None:
        """A chat line that already passed the co-host filter. name = the safe display name."""
        if not self.enabled or msg.kind != "message":
            return
        text = msg.text.strip()
        voter = (msg.user or name).lower()
        r = self.round
        if r:
            m = _VOTE.match(text)
            idx = int(m.group(1)) - 1 if m else None
            if idx is None:
                km = _KEYVOTE.match(text.lower())
                if km and km.group(1) in r.options:
                    idx = r.options.index(km.group(1))
            if idx is not None and 0 <= idx < len(r.options):
                r.votes.setdefault(voter, idx)      # first vote counts; no switching to pile on
                return
        ask = _ASK.match(text)
        if ask and self.settings.free_requests:
            self.request(ask.group(1), name, voter)

    def request(self, text: str, name: str, voter: str, via: str = "request",
                done: Callable[[bool], Awaitable[None]] | None = None) -> str:
        """A viewer's free request. Returns 'queued' | 'refused' | 'not_allowed' | 'slow_down'."""
        now = self.clock()
        if is_mean(text, self.filt()):
            self._refuse(REFUSALS, name, force=via == "points")
            self._note(None, name, via, "refused (mean)")
            return "refused"
        key = match_request(text, self.settings.allowed)
        if key is None:
            self._refuse(NOT_ON_MENU, name, force=via == "points")
            self._note(None, name, via, "not on the list")
            return "not_allowed"
        if via != "points" and now - self._asked.get(voter, -1e9) < 120:
            return "slow_down"
        self._asked[voter] = now
        if len(self.queue) >= 10:
            return "slow_down"
        self.queue.append((key, name, via, done))
        return "queued"

    def redeem(self, key: str, name: str, done: Callable[[bool], Awaitable[None]] | None = None) -> str:
        """Channel points on a fixed reward: always queued (points were spent), done() reports back."""
        if key not in CATALOG or key not in self.settings.allowed:
            self._note(None, name, "points", "not allowed any more")
            return "not_allowed"
        self.queue.append((key, name, "points", done))
        return "queued"

    def _refuse(self, lines: list[str], name: str, force: bool = False) -> None:
        now = self.clock()
        if not force and now - self._last_refusal < 20:
            return                                  # don't let trolls turn her into a refusal machine
        self._last_refusal = now
        line = self.rng.choice(lines)
        self.say(f"{name}, {line[0].lower()}{line[1:]}" if name != "someone in chat" else line, name,
                 {"emotion": "playful", "intensity": 0.6, "gesture": "head_shake"})

    def _note(self, key: str | None, who: str, via: str, result: str) -> None:
        self.history = (self.history + [{"key": key, "label": CATALOG[key][0] if key else None, "who": who,
                                         "via": via, "result": result, "at": time.time()}])[-20:]

    async def _drain(self) -> None:
        """Run the next queued command, if the cooldown allows (a vote winner never waits)."""
        if self._busy or not self.queue:
            return
        if self.queue[0][2] != "vote" and self.clock() - self._last_cmd < self.settings.cooldown_s:
            return
        key, who, via, done = self.queue.pop(0)
        self._busy = True
        try:
            ok, detail = await self.run_cmd(key, who, via)
        except Exception as e:  # noqa: BLE001 - never let one command kill the loop
            ok, detail = False, str(e)[:120]
        finally:
            self._busy = False
        self._last_cmd = self.clock()
        self._note(key, who, via, "done" if ok else detail)
        if ok and via in ("request", "points"):
            self.say(f"{who} asked me to {CATALOG[key][0]}. On it!", who,
                     {"emotion": "happy", "intensity": 0.7, "gesture": "nod"})
        if done:
            try:
                await done(ok)
            except Exception:  # noqa: BLE001 - refund/fulfil is best effort
                logging.getLogger("nami").warning("chat vote: refund/fulfil failed", exc_info=True)
                pass

    async def tick(self) -> None:
        if not self.enabled:
            return
        now = self.clock()
        if self.round and now >= self.round.ends:
            await self.close_round()
        elif (not self.round and self.settings.auto_every_s
              and now - self._last_round_end >= self.settings.auto_every_s):
            self.start_round()
        await self._drain()

    # -- lifecycle ----------------------------------------------------------------------
    async def start(self) -> None:
        self.enabled = True
        self._last_round_end = self.clock()
        if not self._task or self._task.done():
            self._task = asyncio.create_task(self._loop())

    async def _loop(self) -> None:
        while self.enabled:
            try:
                await self.tick()
            except Exception:  # noqa: BLE001
                logging.getLogger("nami").warning("chat vote: loop error", exc_info=True)
                pass
            await asyncio.sleep(1.0)

    async def stop(self) -> None:
        self.enabled = False
        self.round = None
        self.queue.clear()
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._task = None

    def snapshot(self) -> dict:
        r = self.round
        return {"enabled": self.enabled, "settings": asdict(self.settings),
                "catalog": {k: {"label": v[0], "command": v[1], "mc_only": not v[2]} for k, v in CATALOG.items()},
                "round": None if not r else {"id": r.id, "options": [{"key": k, "label": CATALOG[k][0]} for k in r.options],
                                             "counts": r.tally(), "seconds_left": max(0, round(r.ends - self.clock()))},
                "last": self.last, "history": self.history[-8:], "queued": len(self.queue)}
