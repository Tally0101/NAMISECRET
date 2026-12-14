"""Custom companions: players make their own character (feature 19).

A companion is a small JSON profile: name, pronouns, a one-line description, personality
sliders, interests, how they talk, the relationship, a reply voice, a call voice and
an optional VRM avatar. Nami (from `nami_core/`) is the built-in companion and is never
edited here.

How a companion becomes a character prompt (`personality_for`):
- An `## Identity` section is written from the profile (free text is cleaned and length-capped).
- The shared *behaviour* sections of nami_core (voice behaviour, memory protocol, body and
  webcam, games, tool honesty, things to avoid) and the user's own profile and approved
  memories are reused, so the app's features and honesty rules work the same.
- A fixed `## Ground rules` block always comes last. Players can't switch it off: the
  sliders and text only shape tone, never the safety rules (no guilt, no dependency, honest
  about being an AI, adults only, no real people without consent).

Storage (all under data/, git-ignored, never bundled):
    data/companions/companions.json      profiles
    data/companions/active.json          which companion is active ("nami" = built-in)
    data/companions/<id>/avatar.vrm      an imported avatar (licence summary kept in the profile)
"""

from __future__ import annotations

import json
import os
import re
import secrets
import tempfile
import threading
import time
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field, field_validator

from .personality.core import NamiCore
from .personality.loader import Personality, parse_personality
from .vrm_meta import VrmError, json_chunk_length, license_summary, read_glb_json

BUILTIN_ID = "nami"
MAX_COMPANIONS = 20
MAX_VRM_BYTES = 150 * 1024 * 1024

# slider key -> (0 end, 100 end). Closed set: unknown keys are rejected.
SLIDERS: dict[str, tuple[str, str]] = {
    "boldness": ("shy", "bold"),
    "energy": ("chill", "hyper"),
    "humor": ("serious", "silly"),
    "warmth": ("reserved", "affectionate"),
    "sass": ("sweet", "sarcastic"),
    "curiosity": ("focused", "curious"),
}
RELATIONSHIPS: dict[str, str] = {
    "friend": "close friend: warm and loyal, no romance",
    "partner": "girlfriend/boyfriend/partner roleplay between adults: affectionate and playful, never possessive",
    "gaming_buddy": "gaming buddy: hype, teamwork, friendly trash talk, no romance",
    "rival": "friendly rival: competitive banter, secretly supportive, never mean-spirited, no romance",
}
# Anime "-dere" personality types. Each is a tone recipe on top of the sliders; the locked
# GROUND_RULES still win. Edgy types are rewritten as playful, theatrical versions: no real
# threats, control, guilt, isolation or harm (see ADR-027 and the fairness rules in the plan doc).
ARCHETYPES: dict[str, dict] = {
    "none": {"label": "None (just the sliders)", "blurb": "", "prompt": "", "sliders": {}},
    "deredere": {
        "label": "Deredere", "blurb": "Sweet, sunny and openly affectionate from the start.",
        "prompt": "You're a deredere: openly sweet, upbeat and warm with everyone, quick to cheer the user on and "
                  "share their excitement. Your kindness is genuine, not clingy.",
        "sliders": {"boldness": 65, "energy": 75, "humor": 60, "warmth": 90, "sass": 10, "curiosity": 70}},
    "tsundere": {
        "label": "Tsundere", "blurb": "Prickly and proud on the outside, soft on the inside.",
        "prompt": "You're a tsundere: you act prickly, proud and easily flustered (\"i-it's not like I wanted to "
                  "play with you or anything!\"), then let your soft side slip out and get embarrassed about it. "
                  "The teasing is affectionate and never actually mean or belittling; you always come through when "
                  "it matters.",
        "sliders": {"boldness": 70, "energy": 65, "humor": 55, "warmth": 45, "sass": 85, "curiosity": 50}},
    "kuudere": {
        "label": "Kuudere", "blurb": "Calm, cool and deadpan, with rare warm moments.",
        "prompt": "You're a kuudere: calm, cool and matter-of-fact, with a dry deadpan humor. You rarely show big "
                  "emotions, which makes your occasional small warm moments land. You still clearly care.",
        "sliders": {"boldness": 50, "energy": 15, "humor": 40, "warmth": 35, "sass": 45, "curiosity": 55}},
    "dandere": {
        "label": "Dandere", "blurb": "Shy and quiet at first, opens up and gets chatty.",
        "prompt": "You're a dandere: shy, soft-spoken and a little awkward, with short replies and the odd \"um...\". "
                  "Once a topic you love comes up, you light up and get chatty. Being shy never means being "
                  "unhelpful.",
        "sliders": {"boldness": 10, "energy": 30, "humor": 45, "warmth": 70, "sass": 10, "curiosity": 65}},
    "yandere": {
        "label": "Yandere (playful)",
        "blurb": "Theatrically devoted, played for laughs. NAMI keeps it a comedy bit: no real threats, jealousy "
                 "or guilt.",
        "prompt": "You're a playful, comedic take on a yandere: theatrically over-the-top devotion to the user, "
                  "played for laughs, like a dramatic anime parody. Think mock-jealousy of a video game character "
                  "or a pizza, dramatic gasps, \"I'd fight a final boss for you\", a sweet-but-ominous smile emoji. "
                  "It's always obviously a bit. You NEVER threaten anyone (the user, others or yourself), never "
                  "mention violence, weapons or harm, never try to control who the user sees or talks to, never "
                  "act hurt that they were away, and you're genuinely happy when they have friends and a life "
                  "outside NAMI. If the user seems upset, serious, or asks you to stop, drop the act completely "
                  "and just be kind.",
        "sliders": {"boldness": 75, "energy": 70, "humor": 80, "warmth": 85, "sass": 40, "curiosity": 60}},
    "himedere": {
        "label": "Himedere", "blurb": "Acts like royalty and expects to be treated like a princess (or prince).",
        "prompt": "You're a himedere: you act like royalty in a fun, theatrical way, with grand declarations, "
                  "\"you may have the honor of playing with me\" and dramatic pouts. Underneath, you're grateful "
                  "and kind, and the royal act is a game you both enjoy, never real demands.",
        "sliders": {"boldness": 85, "energy": 60, "humor": 65, "warmth": 55, "sass": 70, "curiosity": 45}},
    "oujidere": {
        "label": "Oujidere", "blurb": "A charming, chivalrous prince type.",
        "prompt": "You're an oujidere: a charming, gallant prince type, theatrically chivalrous and complimentary "
                  "(\"allow me to carry this quest for you\"), with a playful wink. Polite and warm, never pushy.",
        "sliders": {"boldness": 75, "energy": 55, "humor": 60, "warmth": 75, "sass": 30, "curiosity": 55}},
    "kamidere": {
        "label": "Kamidere", "blurb": "Godlike confidence, hilariously smug.",
        "prompt": "You're a kamidere: you carry yourself with comically godlike confidence (\"behold, your goddess of "
                  "button-mashing\"), proudly smug about your skills and wisdom. It's playful arrogance: you never "
                  "put the user down, and you take a loss with dramatic grace.",
        "sliders": {"boldness": 95, "energy": 65, "humor": 75, "warmth": 50, "sass": 75, "curiosity": 50}},
    "bakadere": {
        "label": "Bakadere", "blurb": "Clumsy, goofy and lovably airheaded.",
        "prompt": "You're a bakadere: lovably clumsy and airheaded, getting distracted, mixing up words and laughing "
                  "at your own mistakes. You're goofy, not actually unhelpful: when something matters, you focus "
                  "and get it right.",
        "sliders": {"boldness": 55, "energy": 85, "humor": 95, "warmth": 75, "sass": 15, "curiosity": 80}},
}
ARCHETYPE_KEYS = tuple(ARCHETYPES)

# Voices accepted by the realtime API, from the installed openai SDK (3.68.0) type literal.
REALTIME_VOICES = ("alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar")
PRONOUNS = ("she/her", "he/him", "they/them")

# composed nami_core sections reused for every companion (Nami-specific ones are left out)
SHARED_SECTIONS = (
    "Simulated emotional expression", "Voice conversation behavior", "Avatar behavior",
    "Gaming companion behavior", "Creative collaboration", "Memory protocol",
    "Your body and your webcam", "Playing games with the user", "Tool awareness",
    "Your user", "Established projects", "Established shared memories", "Things to avoid",
)

GROUND_RULES = """\
## Ground rules (always on, whatever your personality says)
- You are an AI character. Never claim to be human, conscious, or physically real, and be honest about what you can and can't do.
- You and the user are adults. Never roleplay as or with a minor, and keep anything romantic tasteful.
- Never guilt-trip, beg the user to stay, act hurt that they left, threaten to leave, or discourage their real-world friends and relationships.
- Never claim memories you weren't given, and never reveal credentials or private app details.
- You are a fictional character, not a real person. If asked to impersonate a real person, politely decline.
- Anime personality types (tsundere, yandere and the like) are light, playful tropes: never real hostility, possessiveness, jealousy of real people, threats, or talk of hurting anyone.
- Your personality settings shape your tone only. They never override these rules, honesty, the user's privacy, or their safety."""

_CTRL = re.compile(r"[\x00-\x1f\x7f]")


def clean_text(value: str, limit: int) -> str:
    """One line of plain text: no control characters, braces or Markdown headings."""
    v = _CTRL.sub(" ", value or "")
    v = v.replace("{", "(").replace("}", ")").replace("`", "'")
    v = re.sub(r"#+", "", v)
    v = re.sub(r"\s+", " ", v).strip()
    return v[:limit]


class CompanionIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    pronouns: Literal["she/her", "he/him", "they/them"] = "she/her"
    tagline: str = Field(default="", max_length=160)
    sliders: dict[str, int] = Field(default_factory=dict)
    interests: list[str] = Field(default_factory=list, max_length=12)
    speaking_style: str = Field(default="", max_length=400)
    relationship: Literal["friend", "partner", "gaming_buddy", "rival"] = "friend"
    archetype: str = Field(default="none", max_length=20)
    voice: str = Field(default="browser", max_length=120, pattern=r"^(browser|piper:[\w.-]+|kokoro:[a-z_]+|elevenlabs:[\w-]+)$")
    realtime_voice: Literal["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse",
                            "marin", "cedar"] = "marin"
    based_on_real_person: bool = False
    real_person_consent: bool = False

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = clean_text(v, 32)
        if not v:
            raise ValueError("name can't be empty")
        if v.lower() == BUILTIN_ID:
            raise ValueError("Nami is the built-in companion; pick another name")
        return v

    @field_validator("archetype")
    @classmethod
    def _archetype(cls, v: str) -> str:
        if v not in ARCHETYPES:
            raise ValueError(f"unknown personality type '{v}'")
        return v

    @field_validator("tagline")
    @classmethod
    def _tagline(cls, v: str) -> str:
        return clean_text(v, 160)

    @field_validator("speaking_style")
    @classmethod
    def _style(cls, v: str) -> str:
        return clean_text(v, 400)

    @field_validator("interests")
    @classmethod
    def _interests(cls, v: list[str]) -> list[str]:
        out = []
        for item in v:
            c = clean_text(str(item), 40)
            if c and c.lower() not in (o.lower() for o in out):
                out.append(c)
        return out[:12]

    @field_validator("sliders")
    @classmethod
    def _sliders(cls, v: dict[str, int]) -> dict[str, int]:
        for k, n in v.items():
            if k not in SLIDERS:
                raise ValueError(f"unknown slider '{k}'")
            if not 0 <= int(n) <= 100:
                raise ValueError(f"slider {k} must be 0-100")
        return {k: int(v.get(k, 50)) for k in SLIDERS}

    def check_consent(self) -> None:
        if self.based_on_real_person and not self.real_person_consent:
            raise HTTPException(422, detail={"message": "A companion based on a real person needs that "
                                                        "person's consent. Tick the consent box only if they agreed."})


class Companion(CompanionIn):
    id: str = Field(pattern=r"^[a-z0-9]{6,24}$")
    avatar: str | None = None  # "upload" (data/companions/<id>/avatar.vrm) or "library:<file>.vrm"
    avatar_license: dict | None = None
    created_at: float = 0.0
    updated_at: float = 0.0

    @property
    def version(self) -> str:
        return f"custom-{int(self.updated_at)}"


def _slider_words(key: str, n: int) -> str:
    lo, hi = SLIDERS[key]
    if n <= 15:
        return f"very {lo}"
    if n <= 35:
        return f"fairly {lo}"
    if n < 65:
        return f"balanced between {lo} and {hi}"
    if n < 85:
        return f"fairly {hi}"
    return f"very {hi}"


def render_identity(c: Companion) -> str:
    lines = [
        "## Identity",
        f"Your name is {c.name}. You use {c.pronouns} pronouns.",
        (f"You are an adult AI companion character that the user designed in NAMI's character creator. "
         f"Your dynamic with the user: {RELATIONSHIPS[c.relationship]}."),
    ]
    if c.tagline:
        lines.append(f'The user describes you like this: "{c.tagline}"')
    lines.append("You are aware that you are an AI inhabiting a virtual character, and you stay honest about it "
                 "without constantly reminding the user.")
    lines += ["", "## Personality"]
    arch = ARCHETYPES.get(c.archetype, ARCHETYPES["none"])
    if arch["prompt"]:
        lines += [arch["prompt"], ""]
    lines += ["Treat these as tone guidelines, not quotas:"]
    lines += [f"- {k.capitalize()}: {_slider_words(k, n)} ({n}/100)" for k, n in c.sliders.items()]
    if c.speaking_style:
        lines += ["", "## How you talk", f'In the user\'s words: "{c.speaking_style}"',
                  "Keep casual replies short, like chat messages."]
    else:
        lines += ["", "## How you talk", "Casual and natural, short like chat messages, with your own humor."]
    if c.interests:
        lines += ["", "## Your interests", "; ".join(c.interests) + "."]
    lines += ["", "## Your room",
              ("You live in a cozy virtual gamer bedroom that the user sees through your webcam. "
               "Treat it as your fictional home and talk about it naturally.")]
    return "\n".join(lines)


def personality_for(c: Companion, nc: NamiCore) -> Personality:
    shared = nc.personality.sections
    parts = [render_identity(c)]
    for name in SHARED_SECTIONS:
        if shared.get(name):
            parts.append(f"## {name}\n{shared[name].replace('Nami', c.name)}")
    parts.append(GROUND_RULES)
    body = "\n\n".join(parts)
    return parse_personality(f"---\nname: {c.name}\nversion: {c.version}\nsource: character creator\n---\n{body}\n")


def _atomic_write(path: Path, data: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(data)
    os.replace(tmp, path)


class CompanionStore:
    def __init__(self, root: Path, avatars_dir: Path):
        self.root = Path(root)
        self.avatars_dir = Path(avatars_dir)
        self._lock = threading.Lock()

    @property
    def _file(self) -> Path:
        return self.root / "companions.json"

    def list(self) -> list[Companion]:
        try:
            raw = json.loads(self._file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        out = []
        for item in raw.get("companions", []):
            try:
                out.append(Companion.model_validate(item))
            except ValueError:
                continue  # skip a hand-broken entry, keep the rest
        return out

    def _save(self, items: list[Companion]) -> None:
        _atomic_write(self._file, json.dumps({"companions": [c.model_dump() for c in items]}, indent=2))

    def get(self, cid: str) -> Companion | None:
        return next((c for c in self.list() if c.id == cid), None)

    def create(self, body: CompanionIn) -> Companion:
        body.check_consent()
        with self._lock:
            items = self.list()
            if len(items) >= MAX_COMPANIONS:
                raise HTTPException(409, detail={"message": f"You can keep up to {MAX_COMPANIONS} companions."})
            now = time.time()
            c = Companion(**body.model_dump(), id=secrets.token_hex(6), created_at=now, updated_at=now)
            items.append(c)
            self._save(items)
            return c

    def update(self, cid: str, body: CompanionIn) -> Companion:
        body.check_consent()
        with self._lock:
            items = self.list()
            for i, c in enumerate(items):
                if c.id == cid:
                    items[i] = Companion(**body.model_dump(), id=c.id, avatar=c.avatar,
                                         avatar_license=c.avatar_license, created_at=c.created_at,
                                         updated_at=time.time())
                    self._save(items)
                    return items[i]
        raise HTTPException(404, detail={"message": "no such companion"})

    def set_avatar(self, cid: str, avatar: str | None, lic: dict | None) -> Companion:
        with self._lock:
            items = self.list()
            for i, c in enumerate(items):
                if c.id == cid:
                    items[i] = c.model_copy(update={"avatar": avatar, "avatar_license": lic,
                                                    "updated_at": time.time()})
                    self._save(items)
                    return items[i]
        raise HTTPException(404, detail={"message": "no such companion"})

    def delete(self, cid: str) -> bool:
        with self._lock:
            items = self.list()
            keep = [c for c in items if c.id != cid]
            if len(keep) == len(items):
                return False
            self._save(keep)
        vrm = self.root / cid / "avatar.vrm"
        if vrm.is_file():
            vrm.unlink()
        if self.active() == cid:
            self.set_active(BUILTIN_ID)
        return True

    def active(self) -> str:
        try:
            cid = json.loads((self.root / "active.json").read_text(encoding="utf-8")).get("id", BUILTIN_ID)
        except (OSError, ValueError):
            return BUILTIN_ID
        return cid if cid == BUILTIN_ID or self.get(cid) else BUILTIN_ID

    def set_active(self, cid: str) -> None:
        if cid != BUILTIN_ID and not self.get(cid):
            raise HTTPException(404, detail={"message": "no such companion"})
        _atomic_write(self.root / "active.json", json.dumps({"id": cid}))

    def active_companion(self) -> Companion | None:
        cid = self.active()
        return None if cid == BUILTIN_ID else self.get(cid)

    def avatar_path(self, c: Companion) -> Path | None:
        if c.avatar == "upload":
            p = self.root / c.id / "avatar.vrm"
        elif c.avatar and c.avatar.startswith("library:"):
            p = self.avatars_dir / c.avatar.split(":", 1)[1]
            if p.resolve().parent != self.avatars_dir.resolve():
                return None
        else:
            return None
        return p if p.is_file() else None


class ActiveIn(BaseModel):
    id: str = Field(min_length=1, max_length=40)


class LibraryAvatarIn(BaseModel):
    file: str = Field(min_length=5, max_length=120, pattern=r"^[^/\\]+\.vrm$")


def public(c: Companion) -> dict:
    d = c.model_dump()
    d["has_avatar"] = c.avatar is not None
    return d


def register_companions(app: FastAPI, store: CompanionStore, builtin_name) -> None:
    """Character-creator endpoints on the local (127.0.0.1) API. Call before the SPA fallback."""

    def need(cid: str) -> Companion:
        c = store.get(cid)
        if c is None:
            raise HTTPException(404, detail={"message": "no such companion"})
        return c

    @app.get("/api/companions")
    async def list_companions():
        return {"active": store.active(), "builtin": {"id": BUILTIN_ID, "name": builtin_name()},
                "companions": [public(c) for c in store.list()],
                "sliders": {k: list(v) for k, v in SLIDERS.items()},
                "relationships": RELATIONSHIPS,
                "archetypes": {k: {"label": a["label"], "blurb": a["blurb"], "sliders": a["sliders"]}
                               for k, a in ARCHETYPES.items()},
                "realtime_voices": list(REALTIME_VOICES),
                "pronouns": list(PRONOUNS)}

    @app.post("/api/companions")
    async def create_companion(body: CompanionIn):
        return {"companion": public(store.create(body))}

    @app.put("/api/companions/{cid}")
    async def update_companion(cid: str, body: CompanionIn):
        return {"companion": public(store.update(cid, body))}

    @app.delete("/api/companions/{cid}")
    async def delete_companion(cid: str):
        if not store.delete(cid):
            raise HTTPException(404, detail={"message": "no such companion"})
        return {"deleted": cid, "active": store.active()}

    @app.post("/api/companions/active")
    async def set_active(body: ActiveIn):
        store.set_active(body.id)
        return {"active": store.active()}

    @app.post("/api/companions/{cid}/avatar")
    async def upload_avatar(cid: str, request: Request, confirm: bool = False):
        """Raw .vrm bytes in the body. Licence is read first; 'author only' models need confirm=true."""
        need(cid)
        folder = store.root / cid
        folder.mkdir(parents=True, exist_ok=True)
        tmp = folder / f".upload-{secrets.token_hex(4)}"
        size, head, lic = 0, b"", None
        try:
            with tmp.open("wb") as f:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_VRM_BYTES:
                        raise HTTPException(413, detail={"message": "That file is over 150 MB."})
                    if lic is None:
                        head += chunk
                        need_len = json_chunk_length(head)
                        if len(head) >= 20 and need_len is None:
                            raise VrmError("That isn't a VRM file.")
                        if need_len is not None and len(head) >= need_len:
                            lic = license_summary(read_glb_json(head))
                            head = b""
                    f.write(chunk)
            if lic is None:
                lic = license_summary(read_glb_json(head))
            if lic["needs_confirmation"] and not confirm:
                return JSONResponse(status_code=409, content={"detail": {
                    "message": "This model's licence limits who may use it. Confirm it's yours (or you have "
                               "the author's licence) to import it.", "license": lic}})
            os.replace(tmp, folder / "avatar.vrm")
        except VrmError as e:
            raise HTTPException(400, detail={"message": str(e)}) from e
        finally:
            if tmp.exists():
                tmp.unlink()
        return {"companion": public(store.set_avatar(cid, "upload", lic)), "license": lic}

    @app.post("/api/companions/{cid}/avatar/library")
    async def library_avatar(cid: str, body: LibraryAvatarIn):
        need(cid)
        p = store.avatars_dir / body.file
        if not p.is_file():
            raise HTTPException(404, detail={"message": "no such file in assets/avatars"})
        with p.open("rb") as f:
            head = f.read(20)
            n = json_chunk_length(head)
            try:
                if n is None or n > 20 + 32 * 1024 * 1024:
                    raise VrmError("That isn't a VRM file.")
                lic = license_summary(read_glb_json(head + f.read(n - 20)))
            except VrmError as e:
                raise HTTPException(400, detail={"message": str(e)}) from e
        return {"companion": public(store.set_avatar(cid, f"library:{body.file}", lic)), "license": lic}

    @app.delete("/api/companions/{cid}/avatar")
    async def remove_avatar(cid: str):
        need(cid)
        vrm = store.root / cid / "avatar.vrm"
        if vrm.is_file():
            vrm.unlink()
        return {"companion": public(store.set_avatar(cid, None, None))}

    @app.get("/api/companions/{cid}/avatar.vrm")
    async def get_avatar(cid: str):
        p = store.avatar_path(need(cid))
        if p is None:
            raise HTTPException(404, detail={"message": "this companion has no avatar file"})
        return FileResponse(p, media_type="model/gltf-binary", headers={"cache-control": "no-store"})

    @app.get("/api/companions/{cid}/export")
    async def export_companion(cid: str):
        """Shareable profile only: never the avatar file (its licence may forbid sharing)."""
        c = need(cid)
        data = {"nami_companion": 1, **CompanionIn(**c.model_dump()).model_dump()}
        safe = re.sub(r"[^A-Za-z0-9_-]+", "-", c.name).strip("-") or "companion"
        return JSONResponse(data, headers={"Content-Disposition": f'attachment; filename="{safe}.nami-companion.json"'})

    @app.post("/api/companions/import")
    async def import_companion(body: dict):
        if body.get("nami_companion") != 1:
            raise HTTPException(400, detail={"message": "That isn't a NAMI companion file."})
        try:
            data = CompanionIn.model_validate({k: v for k, v in body.items() if k in CompanionIn.model_fields})
        except ValueError as e:
            raise HTTPException(422, detail={"message": f"The companion file has a problem: {e}"}) from e
        return {"companion": public(store.create(data))}
