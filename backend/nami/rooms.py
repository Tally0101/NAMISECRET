"""Room codes and friend invites (idea 6).

Room codes
    A decorated room packs into a code a friend can paste, e.g. ``NAMI-4C8G-0R1Q-...``.
    The long code carries the whole layout (no server needed): version byte, room name,
    then 4 bytes an item (kind, x, z, turn), and a CRC-16 so a typo is caught instead of
    showing a scrambled room. Kinds are numbered by KIND_CODES, which only ever grows, so
    a code from a newer NAMI still opens: items this copy doesn't know (or hasn't got)
    come back under ``missing`` and the app shows a "get this look" placeholder there.

    Short codes (``NAMI-7KQ2XM``) need the NAMI website to remember the long code. That
    server isn't live yet (sales site, PR 9), so ``CloudClient`` raises CloudUnavailable
    with a friendly message until NAMI_CLOUD_URL points at it. Contract: docs/ROOMS.md.

Friend invites
    An invite gives both people a cosmetic (REWARDS: room items only). Never moods,
    affection, levels or currency. The server decides who earned what; this file only
    accepts reward ids from REWARDS, so a server bug can't grant anything else.
"""

from __future__ import annotations

import binascii
import json
import math
import re
import threading
from pathlib import Path

import httpx

from .decor import MAX_ITEMS, ROOM_PATTERN
from .scene import DecorKind

# Append-only: a kind's number is part of every code ever shared. Never reorder or remove.
KIND_CODES: list[str] = [
    "", "beanbag", "cushion", "plant", "floor_lamp", "rug", "plush_bear", "side_table",
    "bookshelf", "wardrobe", "pet_bed", "mini_arcade", "holiday_tree", "friend_poster",
]
VERSION = 1
PREFIX = "NAMI-"
SHORT_LEN = 6
_B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"          # Crockford: no I, L, O, U
_B32_IN = {c: i for i, c in enumerate(_B32)} | {"I": 1, "L": 1, "O": 0}
POS_RANGE = 6.0                                     # decor.py allows -6..6 m
POS_STEPS = 240                                     # 5 cm steps, 0 lands exactly

# Cosmetic rewards for invites. Only these ids are ever accepted from the server.
REWARDS: dict[str, str] = {"friend_poster": "Best friends poster"}
# Items you only have once you've earned them (everything else in the catalogue is free).
REWARD_ITEMS = set(REWARDS)


class RoomCodeError(ValueError):
    pass


class CloudUnavailable(RuntimeError):
    pass


# ---- long codes -----------------------------------------------------------------------

def _q(v: float, steps: int, lo: float, hi: float) -> int:
    return max(0, min(steps, round((min(max(v, lo), hi) - lo) / (hi - lo) * steps)))


def _dq(i: int, steps: int, lo: float, hi: float) -> float:
    return round(lo + i / steps * (hi - lo), 2)


def _b32encode(data: bytes) -> str:
    bits = int.from_bytes(data, "big")
    n = math.ceil(len(data) * 8 / 5)
    bits <<= n * 5 - len(data) * 8
    return "".join(_B32[(bits >> (5 * (n - 1 - i))) & 31] for i in range(n))


def _b32decode(text: str) -> bytes:
    nbytes = len(text) * 5 // 8
    bits = 0
    for ch in text:
        if ch not in _B32_IN:
            raise RoomCodeError(f"'{ch}' can't be in a room code")
        bits = (bits << 5) | _B32_IN[ch]
    bits >>= len(text) * 5 - nbytes * 8
    return bits.to_bytes(nbytes, "big")


def normalise(code: str) -> str:
    """Upper case, no spaces or dashes, without the NAMI prefix."""
    t = re.sub(r"[\s\-_]", "", (code or "").upper())
    t = t.removeprefix("NAMI")
    return t


def is_short(code: str) -> bool:
    return len(normalise(code)) == SHORT_LEN


def encode_room(room: str, items: list[dict]) -> str:
    """Pack a room's layout (decor.json items) into a long code."""
    if not re.match(ROOM_PATTERN, room or "") or not room.isascii():
        raise RoomCodeError("bad room name")
    name = room.encode("ascii")
    packed = []
    for it in items[:MAX_ITEMS]:
        kind = it.get("kind")
        if kind not in KIND_CODES[1:]:
            continue
        rot = float(it.get("rot", 0)) % (2 * math.pi)
        packed.append(bytes([KIND_CODES.index(kind),
                             _q(float(it["x"]), POS_STEPS, -POS_RANGE, POS_RANGE),
                             _q(float(it["z"]), POS_STEPS, -POS_RANGE, POS_RANGE),
                             _q(rot, 256, 0, 2 * math.pi) % 256]))
    body = bytes([VERSION, len(name)]) + name + bytes([len(packed)]) + b"".join(packed)
    body += binascii.crc_hqx(body, 0xFFFF).to_bytes(2, "big")
    text = _b32encode(body)
    return PREFIX + "-".join(text[i:i + 4] for i in range(0, len(text), 4))


def decode_room(code: str, owned=lambda kind: True) -> dict:
    """Unpack a long code. Returns {room, items, missing}; `owned(kind)` says which items
    this player has (others go to `missing`, shown as "get this look" placeholders)."""
    data = _b32decode(normalise(code))
    if len(data) < 5:
        raise RoomCodeError("that code is too short; check you copied all of it")
    body, crc = data[:-2], data[-2:]
    if body[0] != VERSION:
        raise RoomCodeError("that code is from a newer NAMI; update the app to open it" if body[0] > VERSION
                            else "that doesn't look like a room code")
    try:
        nlen = body[1]
        name = body[2:2 + nlen].decode("ascii")
        count = body[2 + nlen]
        end = 3 + nlen + count * 4
        body, crc = data[:end], data[end:end + 2]
    except (IndexError, UnicodeDecodeError) as e:
        raise RoomCodeError("that code is damaged; check you copied all of it") from e
    if len(crc) != 2 or binascii.crc_hqx(body, 0xFFFF).to_bytes(2, "big") != crc:
        raise RoomCodeError("that code has a typo or is cut off; check you copied all of it")
    if not re.match(ROOM_PATTERN, name):
        raise RoomCodeError("that code names a room NAMI can't open")
    items, missing = [], []
    for i in range(count):
        k, x, z, r = body[3 + nlen + i * 4: 7 + nlen + i * 4]
        it = {"id": f"v{i + 1}", "x": _dq(x, POS_STEPS, -POS_RANGE, POS_RANGE), "z": _dq(z, POS_STEPS, -POS_RANGE, POS_RANGE),
              "rot": round(r / 256 * 2 * math.pi, 3)}
        kind = KIND_CODES[k] if 0 < k < len(KIND_CODES) else None
        if kind and kind in {d.value for d in DecorKind} and owned(kind):
            items.append({**it, "kind": kind})
        else:
            missing.append({**it, "kind": kind or f"item{k}", "name": REWARDS.get(kind or "", None) or
                            (kind or "an item from a newer NAMI").replace("_", " "),
                            "how": "invite" if kind in REWARD_ITEMS else "update"})
    return {"room": name, "items": items, "missing": missing}


# ---- local rewards (data/rewards.json) --------------------------------------------------

class RewardStore:
    def __init__(self, path: Path):
        self.path = path
        self._lock = threading.Lock()

    def earned(self) -> list[str]:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        return sorted({r for r in (raw.get("earned") or []) if r in REWARDS}) if isinstance(raw, dict) else []

    def add(self, rewards: list[str]) -> list[str]:
        """Remember rewards the server says were earned. Unknown ids are ignored."""
        with self._lock:
            have = set(self.earned()) | {r for r in rewards if r in REWARDS}
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"earned": sorted(have)}), encoding="utf-8")
            tmp.replace(self.path)
            return sorted(have)

    def owns(self, kind: str) -> bool:
        return kind not in REWARD_ITEMS or kind in self.earned()


# ---- the website (stub until it's live) -----------------------------------------------

NOT_LIVE = ("Short codes and invites need the NAMI website, which isn't live yet. "
            "You can still share the long room code: it works without the website.")


class CloudClient:
    """Talks to the NAMI website (docs/ROOMS.md). Until NAMI_CLOUD_URL is set, every call
    raises CloudUnavailable. Sends no personal data: only codes and the licence key."""

    def __init__(self, base_url: str | None, licence_key: str | None = None, client: httpx.Client | None = None):
        self.base = (base_url or "").rstrip("/")
        self.licence = licence_key
        self.client = client or httpx.Client(timeout=10)

    @property
    def live(self) -> bool:
        return self.base.startswith("https://") and "nami.example" not in self.base

    def _call(self, method: str, path: str, body: dict | None = None) -> dict:
        if not self.live:
            raise CloudUnavailable(NOT_LIVE)
        headers = {"Authorization": f"Bearer {self.licence}"} if self.licence else {}
        try:
            r = self.client.request(method, self.base + path, json=body, headers=headers)
        except httpx.HTTPError as e:
            raise CloudUnavailable(f"couldn't reach the NAMI website ({type(e).__name__})") from e
        if r.status_code == 404:
            raise RoomCodeError("no room or invite with that code")
        if r.status_code >= 400:
            raise CloudUnavailable(f"the NAMI website said no ({r.status_code})")
        return r.json()

    def shorten(self, long_code: str) -> str:
        short = str(self._call("POST", "/api/rooms", {"code": long_code}).get("short", ""))
        if not is_short(short):
            raise CloudUnavailable("the NAMI website sent back a bad short code")
        return PREFIX + normalise(short)

    def expand(self, short_code: str) -> str:
        return str(self._call("GET", f"/api/rooms/{normalise(short_code)}").get("code", ""))

    def create_invite(self) -> dict:
        out = self._call("POST", "/api/invites", {})
        return {"code": str(out.get("code", ""))[:20], "link": str(out.get("link", ""))[:200]}

    def redeem_invite(self, code: str) -> list[str]:
        out = self._call("POST", "/api/invites/redeem", {"code": normalise(code)[:20]})
        return [r for r in out.get("rewards", []) if r in REWARDS]

    def my_rewards(self) -> list[str]:
        return [r for r in self._call("GET", "/api/invites/rewards").get("rewards", []) if r in REWARDS]


# ---- HTTP routes ------------------------------------------------------------------------

from pydantic import BaseModel, Field


class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=600)


class RoomIn(BaseModel):
    room: str = Field(max_length=40, pattern=ROOM_PATTERN)


def register_rooms(app, decor_store, data_dir: Path, cloud: CloudClient) -> RewardStore:
    from fastapi import HTTPException
    from fastapi.concurrency import run_in_threadpool

    rewards = RewardStore(data_dir / "rewards.json")



    def bad(e: Exception, status: int) -> HTTPException:
        return HTTPException(status, detail={"message": str(e)})

    def code_for(room: str) -> str:
        return encode_room(room, decor_store.all().get(room, []))

    @app.get("/api/rooms/code/{room}")
    async def room_code(room: str):
        try:
            return {"room": room, "code": code_for(room), "items": len(decor_store.all().get(room, []))}
        except RoomCodeError as e:
            raise bad(e, 400) from e

    @app.post("/api/rooms/short")
    async def room_short(body: RoomIn):
        try:
            return {"room": body.room, "short": await run_in_threadpool(cloud.shorten, code_for(body.room))}
        except RoomCodeError as e:
            raise bad(e, 400) from e
        except CloudUnavailable as e:
            raise bad(e, 503) from e

    @app.post("/api/rooms/visit")
    async def room_visit(body: CodeIn):
        """Open a friend's code. Nothing is saved: the app shows it as a visit."""
        try:
            code = body.code
            if is_short(code):
                code = await run_in_threadpool(cloud.expand, code)
            return decode_room(code, rewards.owns)
        except RoomCodeError as e:
            raise bad(e, 400) from e
        except CloudUnavailable as e:
            raise bad(e, 503) from e

    @app.get("/api/invites")
    async def invites_status():
        return {"earned": rewards.earned(), "rewards": REWARDS, "online": cloud.live,
                "message": None if cloud.live else NOT_LIVE}

    @app.post("/api/invites")
    async def invites_create():
        try:
            return await run_in_threadpool(cloud.create_invite)
        except (CloudUnavailable, RoomCodeError) as e:
            raise bad(e, 503) from e

    @app.post("/api/invites/redeem")
    async def invites_redeem(body: CodeIn):
        try:
            got = await run_in_threadpool(cloud.redeem_invite, body.code)
        except RoomCodeError as e:
            raise bad(e, 404) from e
        except CloudUnavailable as e:
            raise bad(e, 503) from e
        return {"earned": rewards.add(got), "new": got}

    @app.post("/api/invites/sync")
    async def invites_sync():
        """Ask the website which invite gifts are ours (a friend may have joined since)."""
        try:
            got = await run_in_threadpool(cloud.my_rewards)
        except (CloudUnavailable, RoomCodeError) as e:
            raise bad(e, 503) from e
        return {"earned": rewards.add(got)}

    return rewards
