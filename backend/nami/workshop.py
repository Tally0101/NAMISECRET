"""Creator Workshop, first version (idea 10): share outfits, rooms, moves and companions as files.

A pack is one `.namipack` file (a zip) with a `manifest.json` and the files it needs. Everything
stays local: you export a pack, send it however you like, and a friend imports it. There is no
online gallery, upload service or payment here (the gallery / Steam Workshop is a design only,
docs/WORKSHOP.md).

What a pack can hold (manifest "items"):
- outfit       a whole-model outfit .vrm          -> assets/avatars/outfits/
- move         a .vrma animation named after a move -> assets/animations/<move>.vrma
- room_layout  a decorating layout for a room (data only, built-in items) -> data/decor.json
- room_model   a room .fbx plus its textures     -> assets/rooms/<name>/
- companion    a character-creator profile (+ its .vrm only if the licence allows sharing)
Mods (mods.py, idea 10 step 2; need "nami_api" <= mods.NAMI_API):
- game_profile   reactions for a new game (data)            -> data/mods/index.json
- dialogue_pack  extra example lines (data, fenced in the prompt)
- script         one .js file run only in the app's sandbox, only after the player OKs the
                 permissions it lists (install needs allow_scripts)

Safety checks on every pack (import AND export): size, file-count and zip-bomb limits; no
absolute paths, "..", symlinks, encrypted entries or stray files; only .json/.vrm/.vrma/.fbx/
.png/.jpg/.webp, each checked by its first bytes; sha256 of every file must match the manifest;
models may not point at outside files or web links; JSON is validated with the same models the
app uses. Every .vrm is licence-checked (vrm_meta.py): a model goes in a pack only if its own
licence lets everyone use it and allows redistribution, so personal-only models (like most
VRoid/BOOTH downloads) can never be packed or installed from a pack. Nothing in a pack is run
by the backend; a script mod's .js runs only in the frontend sandbox (frontend/src/mods/).
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import re
import secrets
import shutil
import stat
import threading
import time
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field, ValidationError

from .companions import CompanionIn, CompanionStore
from .decor import ROOM_PATTERN, DecorLayout, DecorStore
from .mods import (MAX_DIALOGUE_LINES, NAMI_API, DialogueLine, ModStore, ScriptPerms, check_game_profile,
                   check_script, permission_lines)
from .vrm_meta import VrmError, license_summary, read_glb_json

PACK_FORMAT = 1
PACK_SUFFIX = ".namipack"
MAX_PACK_BYTES = 300 * 1024 * 1024          # the .namipack file itself
MAX_UNPACKED_BYTES = 400 * 1024 * 1024      # all files inside, unpacked
MAX_FILE_BYTES = 150 * 1024 * 1024          # one file inside
MAX_MANIFEST_BYTES = 256 * 1024
MAX_FILES = 64
MAX_ITEMS = 32
MAX_RATIO = 200                             # unpacked/packed size per file (zip bombs)
MAX_DEPTH = 3
INCOMING_TTL_S = 3600

LICENCES = {
    "CC0-1.0": "CC0 (no rights reserved)",
    "CC-BY-4.0": "CC BY 4.0 (credit the creator)",
    "CC-BY-SA-4.0": "CC BY-SA 4.0 (credit, share alike)",
    "CC-BY-NC-4.0": "CC BY-NC 4.0 (credit, no money-making)",
    "NAMI-share": "Free to use in NAMI and share unchanged; no selling",
}

_MAGIC = {
    ".vrm": (b"glTF",), ".vrma": (b"glTF",),
    ".png": (b"\x89PNG\r\n\x1a\n",), ".jpg": (b"\xff\xd8\xff",), ".jpeg": (b"\xff\xd8\xff",),
    ".fbx": (b"Kaydara FBX Binary  \x00", b"; FBX"),
}
ALLOWED_EXT = {*_MAGIC, ".webp", ".json", ".js"}
MOD_TYPES = ("game_profile", "dialogue_pack", "script")
_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.-]{0,59}$")
_MOVE = re.compile(r"^[a-z][a-z0-9_]{1,23}$")
_SHA = re.compile(r"^[0-9a-f]{64}$")


class PackError(ValueError):
    """The whole pack is refused (unsafe or broken)."""


# -- manifest ---------------------------------------------------------------------------

class PackLicence(BaseModel):
    id: Literal["CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0", "NAMI-share"]
    note: str = Field(default="", max_length=300)


class PackItem(BaseModel):
    type: Literal["outfit", "move", "room_layout", "room_model", "companion", "game_profile", "dialogue_pack", "script"]
    name: str = Field(min_length=1, max_length=60)
    file: str | None = Field(default=None, max_length=120)               # outfit/move/room_model/companion avatar
    textures: list[str] = Field(default_factory=list, max_length=24)     # room_model only
    room: str | None = Field(default=None, pattern=ROOM_PATTERN)         # room_layout
    layout: DecorLayout | None = None                                    # room_layout
    profile: CompanionIn | None = None                                   # companion
    game: dict[str, Any] | None = None                                   # game_profile (game_reactions.json shape)
    lines: list[DialogueLine] = Field(default_factory=list, max_length=MAX_DIALOGUE_LINES)  # dialogue_pack
    permissions: ScriptPerms | None = None                               # script


class Manifest(BaseModel):
    nami_pack: Literal[1]
    nami_api: int = Field(default=1, ge=1, le=1000)   # mod API level the pack needs (mods.NAMI_API)
    title: str = Field(min_length=1, max_length=80)
    creator: str = Field(min_length=1, max_length=60)
    description: str = Field(default="", max_length=600)
    licence: PackLicence
    made_by_creator: Literal[True]          # the creator said they made (or own the rights to) everything
    created_at: float = 0
    items: list[PackItem] = Field(min_length=1, max_length=MAX_ITEMS)
    files: dict[str, str] = Field(default_factory=dict)   # path -> sha256


def _clean(s: Any, n: int) -> str:
    return " ".join(str(s or "").replace("\x00", "").split())[:n]


def safe_name(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-").lower()[:40]
    return s or "item"


# -- file checks ------------------------------------------------------------------------

def check_path(name: str) -> str:
    """A path inside the pack: relative, forward slashes, no '..', no drive, shallow, known type."""
    if not name or len(name) > 120 or "\\" in name or "\x00" in name or name.startswith("/") or ":" in name:
        raise PackError(f"unsafe file name in the pack: {name!r}")
    parts = name.split("/")
    if any(p in ("", ".", "..") for p in parts) or len(parts) > MAX_DEPTH:
        raise PackError(f"unsafe file path in the pack: {name!r}")
    if PurePosixPath(name).suffix.lower() not in ALLOWED_EXT:
        raise PackError(f"{name!r}: only .vrm, .vrma, .fbx, .png, .jpg, .webp, .json and .js files may be in a pack")
    return name


def check_magic(name: str, data: bytes) -> None:
    ext = PurePosixPath(name).suffix.lower()
    if ext == ".webp":
        ok = data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    elif ext == ".json":
        ok = True
    elif ext == ".js":
        try:
            check_script(data)
        except ValueError as e:
            raise PackError(f"{name!r}: {e}") from e
        ok = True
    else:
        ok = any(data.startswith(m) for m in _MAGIC[ext])
    if not ok:
        raise PackError(f"{name!r} isn't really a {ext} file")


def _external_refs(gltf: dict) -> list[str]:
    """buffers/images that point outside the file (web links, other files). Only data: URIs are fine."""
    out = []
    for key in ("buffers", "images"):
        for entry in gltf.get(key) or []:
            uri = entry.get("uri") if isinstance(entry, dict) else None
            if isinstance(uri, str) and not uri.startswith("data:"):
                out.append(uri[:80])
    return out


def check_glb(name: str, data: bytes, kind: str) -> dict | None:
    """Model checks. Returns the licence summary for .vrm, None for .vrma. Raises PackError."""
    try:
        gltf = read_glb_json(data)
    except VrmError as e:
        raise PackError(f"{name!r}: {e}") from e
    if _external_refs(gltf):
        raise PackError(f"{name!r} points at outside files or web links; packs must be self-contained")
    if kind == "vrma":
        if "VRMC_vrm_animation" not in (gltf.get("extensionsUsed") or []):
            raise PackError(f"{name!r} isn't a VRM Animation (.vrma) file")
        return None
    try:
        return license_summary(gltf)
    except VrmError as e:
        raise PackError(f"{name!r}: {e}") from e


def shareable(lic: dict) -> str | None:
    """None if the model's own licence lets it be shared in a pack, else the plain reason."""
    if lic.get("avatar_permission") != "everyone":
        return "its licence says only the author (or people they licence) may use it"
    if not lic.get("allows_redistribution"):
        return "its licence doesn't allow sharing the file"
    return None


# -- reading a pack ---------------------------------------------------------------------

def read_pack(blob: bytes) -> tuple[Manifest, dict[str, bytes]]:
    """Open and fully check a pack. Raises PackError for anything unsafe."""
    if len(blob) > MAX_PACK_BYTES:
        raise PackError("the pack is over 300 MB")
    try:
        zf = zipfile.ZipFile(io.BytesIO(blob))
    except (zipfile.BadZipFile, OSError) as e:
        raise PackError("that isn't a NAMI pack (.namipack files are zip files)") from e
    infos = [i for i in zf.infolist() if not i.is_dir()]
    if not infos or len(infos) > MAX_FILES + 1:
        raise PackError(f"a pack holds 1 to {MAX_FILES} files")
    seen, total, files = set(), 0, {}
    for info in infos:
        mode = (info.external_attr >> 16) & 0o170000
        if mode and mode not in (stat.S_IFREG,):
            raise PackError(f"{info.filename!r} is a link or special file; packs hold plain files only")
        if info.flag_bits & 0x1:
            raise PackError("packs can't be password-protected")
        name = info.filename if info.filename == "manifest.json" else check_path(info.filename)
        if name.lower() in seen:
            raise PackError(f"{name!r} is in the pack twice")
        seen.add(name.lower())
        limit = MAX_MANIFEST_BYTES if name == "manifest.json" else MAX_FILE_BYTES
        if info.file_size > limit:
            raise PackError(f"{name!r} is too big")
        if info.file_size > 1_000_000 and info.file_size > MAX_RATIO * max(info.compress_size, 1):
            raise PackError(f"{name!r} unpacks to a suspicious size (zip bomb?)")
        total += info.file_size
        if total > MAX_UNPACKED_BYTES:
            raise PackError("the pack unpacks to over 400 MB")
        with zf.open(info) as f:
            data = f.read(limit + 1)    # never trust the header's size
        if len(data) > limit or len(data) != info.file_size:
            raise PackError(f"{name!r} isn't the size the pack says")
        files[name] = data
    raw = files.pop("manifest.json", None)
    if raw is None:
        raise PackError("the pack has no manifest.json")
    try:
        manifest = Manifest.model_validate(json.loads(raw.decode("utf-8")))
    except (UnicodeDecodeError, ValueError) as e:
        raise PackError(f"the pack's manifest has a problem: {_short(e)}") from e
    if manifest.nami_api > NAMI_API:
        raise PackError("this pack was made for a newer NAMI; update NAMI to open it")
    listed = {check_path(p): h for p, h in manifest.files.items()}
    if set(listed) != set(files):
        extra = sorted(set(files) - set(listed)) + sorted(set(listed) - set(files))
        raise PackError(f"the files in the pack don't match its manifest ({', '.join(extra[:3])})")
    for p, h in listed.items():
        if not _SHA.match(h) or hashlib.sha256(files[p]).hexdigest() != h:
            raise PackError(f"{p!r} was changed or damaged after the pack was made (checksum mismatch)")
        check_magic(p, files[p])
    used = set()
    for it in manifest.items:
        used.update(_item_files(it))
    if stray := set(files) - used:
        raise PackError(f"files no item uses: {', '.join(sorted(stray)[:3])}")
    return manifest, files


def _short(e: Exception) -> str:
    if isinstance(e, ValidationError):
        err = e.errors()[0]
        return f"{'.'.join(str(x) for x in err['loc'])}: {err['msg']}"
    return str(e)[:200]


def _item_files(it: PackItem) -> list[str]:
    return ([it.file] if it.file else []) + list(it.textures)


def inspect_item(it: PackItem, files: dict[str, bytes]) -> dict:
    """What one item is and whether it can be installed (problems block it, warnings don't)."""
    problems: list[str] = []
    info: dict[str, Any] = {"type": it.type, "name": _clean(it.name, 60)}
    want = {"outfit": ".vrm", "move": ".vrma", "room_model": ".fbx", "companion": ".vrm", "script": ".js"}.get(it.type)
    if it.type in ("game_profile", "dialogue_pack") and it.file:
        problems.append("data mods can't bring files")
    if it.file and not want and PurePosixPath(it.file).suffix.lower() == ".js":
        problems.append("only script mods can bring a .js file")
    if it.type in ("outfit", "move", "room_model", "script") and not it.file:
        problems.append("the item has no file")
    if it.file and want and PurePosixPath(it.file).suffix.lower() != want:
        problems.append(f"a {it.type.replace('_', ' ')} needs a {want} file")
    if it.textures and it.type != "room_model":
        problems.append("only room models can bring textures")
    for t in it.textures:
        if PurePosixPath(t).suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
            problems.append(f"{t!r} isn't a picture")
    if it.type == "move" and not _MOVE.match(it.name):
        problems.append("a move's name must be like dance, victory or my_wave (lower case)")
    if it.type in ("outfit", "room_model") and not _NAME.match(it.name):
        problems.append("the name may use letters, numbers, spaces, - and _ only")
    if it.type == "room_layout":
        if not it.room or it.layout is None:
            problems.append("a room layout needs a room and a layout")
        else:
            info.update(room=it.room, pieces=len(it.layout.items))
    if it.type in MOD_TYPES:
        info["mod"] = True
    if it.type == "game_profile":
        if not it.game:
            problems.append("a game profile needs its game details")
        else:
            try:
                gp = check_game_profile(it.game)
                info["game"] = gp.title
            except ValueError as e:
                problems.append(str(e))
    if it.type == "dialogue_pack" and not it.lines:
        problems.append("a dialogue pack needs at least one line")
    if it.type == "dialogue_pack":
        info["lines"] = len(it.lines)
    if it.type == "script":
        perms = it.permissions or ScriptPerms()
        info["runs_code"] = True
        info["permissions"] = perms.model_dump()
        info["permission_text"] = permission_lines(perms)
        if not perms.events and not perms.outputs:
            problems.append("a script mod must list what it wants to do (permissions)")
    if it.type == "companion":
        if it.profile is None:
            problems.append("a companion needs a profile")
        else:
            info["profile"] = {"name": it.profile.name, "tagline": it.profile.tagline,
                               "relationship": it.profile.relationship}
            if it.profile.based_on_real_person:
                problems.append("companions based on real people can't be shared in packs")
    if not problems and it.file and want in (".vrm", ".vrma"):
        try:
            lic = check_glb(it.file, files[it.file], want[1:])
        except PackError as e:
            problems.append(str(e))
        else:
            if lic is not None:
                info["model_licence"] = {k: lic.get(k) for k in ("title", "author", "avatar_permission", "commercial",
                                                                 "allows_redistribution", "license_url")}
                if why := shareable(lic):
                    problems.append(f"This model can't be shared: {why}.")
                info["warnings"] = [w for w in lic.get("warnings", [])
                                    if not w.startswith(("Don't share", "Only "))]
    info["ok"] = not problems
    info["problems"] = problems
    return info


def inspect(blob: bytes) -> dict:
    manifest, files = read_pack(blob)
    return {"title": _clean(manifest.title, 80), "creator": _clean(manifest.creator, 60),
            "description": _clean(manifest.description, 600),
            "licence": {"id": manifest.licence.id, "label": LICENCES[manifest.licence.id],
                        "note": _clean(manifest.licence.note, 300)},
            "items": [inspect_item(it, files) for it in manifest.items]}


# -- the local workshop -----------------------------------------------------------------

class ExportItem(BaseModel):
    type: Literal["outfit", "move", "room_layout", "room_model", "companion"]
    ref: str = Field(min_length=1, max_length=120)      # file / move / room / room model / companion id
    with_avatar: bool = False                            # companion: include its .vrm (licence permitting)


class ExportIn(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    creator: str = Field(min_length=1, max_length=60)
    description: str = Field(default="", max_length=600)
    licence: PackLicence
    made_by_me: bool = False
    items: list[ExportItem] = Field(min_length=1, max_length=MAX_ITEMS)


class InstallIn(BaseModel):
    token: str = Field(pattern=r"^[0-9a-f]{16}$")
    items: list[int] = Field(min_length=1, max_length=MAX_ITEMS)
    replace: bool = False                                # replace a move / room layout I already have
    allow_scripts: bool = False                          # the player OKed the script permissions shown


class Workshop:
    def __init__(self, data_dir: Path, avatars_dir: Path, animations_dir: Path, rooms_dir: Path,
                 decor: DecorStore, companions: CompanionStore, mods: ModStore | None = None):
        self.root = Path(data_dir) / "workshop"
        self.avatars_dir, self.animations_dir, self.rooms_dir = Path(avatars_dir), Path(animations_dir), Path(rooms_dir)
        self.decor, self.companions, self.mods = decor, companions, mods
        self._lock = threading.Lock()

    @property
    def outfits_dir(self) -> Path:
        return self.avatars_dir / "outfits"

    # what the player has that could be shared
    def _vrm_licence(self, path: Path) -> dict | None:
        try:
            with path.open("rb") as f:
                head = f.read(20)
                if head[:4] != b"glTF" or len(head) < 20:
                    return None
                n = int.from_bytes(head[12:16], "little")
                if n > 32 * 1024 * 1024:
                    return None
                return license_summary(read_glb_json(head + f.read(n)))
        except (OSError, VrmError):
            return None

    def shareable_list(self) -> dict:
        outfits = []
        for p in sorted(self.outfits_dir.glob("*.vrm")) if self.outfits_dir.is_dir() else []:
            lic = self._vrm_licence(p)
            why = "no VRM licence found" if lic is None else shareable(lic)
            outfits.append({"ref": p.name, "ok": why is None, "why": why})
        moves = [{"ref": p.stem, "ok": bool(_MOVE.match(p.stem)), "why": None if _MOVE.match(p.stem) else "rename it"}
                 for p in sorted(self.animations_dir.glob("*.vrma"))] if self.animations_dir.is_dir() else []
        rooms = [{"ref": r, "ok": True, "why": None, "pieces": len(items)} for r, items in self.decor.all().items()]
        models = [{"ref": p.parent.name, "ok": True, "why": None}
                  for p in sorted(self.rooms_dir.glob("*/room.fbx"))] if self.rooms_dir.is_dir() else []
        comps = []
        for c in self.companions.list():
            av = self.companions.avatar_path(c)
            lic = self._vrm_licence(av) if av else None
            comps.append({"ref": c.id, "name": c.name, "ok": not c.based_on_real_person,
                          "why": "based on a real person" if c.based_on_real_person else None,
                          "avatar_ok": bool(lic) and shareable(lic) is None})
        return {"outfit": outfits, "move": moves, "room_layout": rooms, "room_model": models, "companion": comps,
                "licences": LICENCES}

    def export(self, body: ExportIn) -> tuple[str, bytes]:
        if not body.made_by_me:
            raise PackError("Tick \"I made this\" first: only share things you made or have the rights to share.")
        items: list[dict] = []
        files: dict[str, bytes] = {}

        def add(path: Path, arc: str) -> str:
            if arc in files:
                return arc
            if not path.is_file() or path.stat().st_size > MAX_FILE_BYTES:
                raise PackError(f"{path.name} is missing or too big")
            files[arc] = path.read_bytes()
            return arc

        for ex in body.items:
            ref = ex.ref
            if ex.type == "outfit":
                p = self.outfits_dir / ref
                if not ref.endswith(".vrm") or "/" in ref or "\\" in ref or not p.is_file():
                    raise PackError(f"no outfit file {ref!r}")
                lic = self._vrm_licence(p)
                if lic is None or (why := shareable(lic)):
                    raise PackError(f"{ref} can't be shared: {why if lic else 'no VRM licence found'}.")
                name = Path(ref).stem
                items.append({"type": "outfit", "name": name, "file": add(p, f"outfits/{safe_name(name)}.vrm")})
            elif ex.type == "move":
                if not _MOVE.match(ref):
                    raise PackError(f"no move {ref!r}")
                p = self.animations_dir / f"{ref}.vrma"
                items.append({"type": "move", "name": ref, "file": add(p, f"moves/{ref}.vrma")})
            elif ex.type == "room_layout":
                layout = self.decor.all().get(ref)
                if not layout:
                    raise PackError(f"you haven't decorated the room {ref!r}")
                items.append({"type": "room_layout", "name": f"{ref} layout", "room": ref, "layout": {"items": layout}})
            elif ex.type == "room_model":
                folder = self.rooms_dir / ref
                if not _NAME.match(ref) or not (folder / "room.fbx").is_file():
                    raise PackError(f"no room model {ref!r}")
                tag = safe_name(ref)
                tex = [add(t, f"rooms/{tag}/{t.name}") for t in sorted(folder.iterdir())
                       if t.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and _NAME.match(t.name)][:24]
                items.append({"type": "room_model", "name": ref, "file": add(folder / "room.fbx", f"rooms/{tag}/room.fbx"),
                              "textures": tex})
            elif ex.type == "companion":
                c = self.companions.get(ref)
                if c is None:
                    raise PackError("no such companion")
                if c.based_on_real_person:
                    raise PackError(f"{c.name} is based on a real person, so they can't be shared.")
                item = {"type": "companion", "name": c.name,
                        "profile": CompanionIn(**c.model_dump()).model_dump()}
                if ex.with_avatar:
                    av = self.companions.avatar_path(c)
                    lic = self._vrm_licence(av) if av else None
                    if lic is None or (why := shareable(lic)):
                        raise PackError(f"{c.name}'s model can't be shared: "
                                        f"{why if lic else 'no VRM model with a licence'}. Share without the model.")
                    item["file"] = add(av, f"companions/{safe_name(c.name)}-{c.id[:6]}.vrm")
                items.append(item)
        manifest = {"nami_pack": PACK_FORMAT, "title": body.title, "creator": body.creator,
                    "description": body.description, "licence": body.licence.model_dump(),
                    "made_by_creator": True, "created_at": round(time.time()), "items": items,
                    "files": {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}}
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("manifest.json", json.dumps(manifest, indent=1, ensure_ascii=False))
            for k, v in files.items():
                zf.writestr(k, v)
        blob = buf.getvalue()
        read_pack(blob)   # the same checks a friend's NAMI will run, so we never hand out a bad pack
        for i, it in enumerate(Manifest.model_validate(manifest).items):
            info = inspect_item(it, files)
            if not info["ok"]:
                raise PackError(f"item {i + 1} ({it.name}): {'; '.join(info['problems'])}")
        return safe_name(body.title) + PACK_SUFFIX, blob

    # importing
    def _incoming(self) -> Path:
        d = self.root / "incoming"
        d.mkdir(parents=True, exist_ok=True)
        now = time.time()
        for old in d.glob("*.namipack"):
            try:
                if now - old.stat().st_mtime > INCOMING_TTL_S:
                    old.unlink()
            except OSError:
                pass
        return d

    def stage(self, blob: bytes) -> dict:
        report = inspect(blob)
        token = secrets.token_hex(8)
        (self._incoming() / f"{token}.namipack").write_bytes(blob)
        return {"token": token, **report}

    def _installed_file(self) -> Path:
        return self.root / "installed.json"

    def installed(self) -> list[dict]:
        try:
            return json.loads(self._installed_file().read_text(encoding="utf-8")).get("packs", [])
        except (OSError, ValueError, AttributeError):
            return []

    def _save_installed(self, packs: list[dict]) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self._installed_file().with_suffix(".tmp")
        tmp.write_text(json.dumps({"packs": packs}, indent=1, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self._installed_file())

    def _free(self, folder: Path, stem: str, suffix: str) -> Path:
        p = folder / f"{stem}{suffix}"
        n = 2
        while p.exists():
            p = folder / f"{stem}-{n}{suffix}"
            n += 1
        return p

    def install(self, body: InstallIn) -> dict:
        path = self._incoming() / f"{body.token}.namipack"
        if not path.is_file():
            raise PackError("That pack expired. Open it again.")
        blob = path.read_bytes()
        manifest, files = read_pack(blob)     # check again: the file on disk is what gets installed
        done, skipped, paths, companions, mod_ids = [], [], [], [], []
        with self._lock:
            for idx in sorted(set(body.items)):
                if not 0 <= idx < len(manifest.items):
                    skipped.append({"index": idx, "why": "no such item"})
                    continue
                it = manifest.items[idx]
                info = inspect_item(it, files)
                if not info["ok"]:
                    skipped.append({"index": idx, "name": info["name"], "why": "; ".join(info["problems"])})
                    continue
                if it.type == "script" and not body.allow_scripts:
                    skipped.append({"index": idx, "name": info["name"],
                                    "why": "this mod runs a script; tick that you OK its permissions to install it"})
                    continue
                try:
                    made = self._install_one(it, files, body.replace, manifest)
                except PackError as e:
                    skipped.append({"index": idx, "name": info["name"], "why": str(e)})
                    continue
                done.append({"index": idx, "type": it.type, "name": info["name"], **made})
                paths += made.get("paths", [])
                if made.get("companion"):
                    companions.append(made["companion"])
                if made.get("mod"):
                    mod_ids.append(made["mod"])
            if done:
                packs = self.installed()
                pack_id = secrets.token_hex(6)
                if mod_ids and self.mods is not None:
                    self.mods.set_pack(mod_ids, pack_id)
                packs.append({"id": pack_id, "title": _clean(manifest.title, 80),
                              "creator": _clean(manifest.creator, 60), "licence": manifest.licence.id,
                              "installed_at": round(time.time()),
                              "items": [{"type": d["type"], "name": d["name"]} for d in done],
                              "paths": paths, "companions": companions, "mods": mod_ids})
                self._save_installed(packs)
        path.unlink(missing_ok=True)
        return {"installed": [{k: v for k, v in d.items() if k != "paths"} for d in done], "skipped": skipped,
                "credit": f"“{_clean(manifest.title, 80)}” by {_clean(manifest.creator, 60)} "
                          f"({LICENCES[manifest.licence.id]})"}

    def _rel(self, p: Path) -> str:
        for base, tag in ((self.avatars_dir, "avatars"), (self.animations_dir, "animations"), (self.rooms_dir, "rooms")):
            try:
                return f"{tag}/{p.relative_to(base).as_posix()}"
            except ValueError:
                continue
        raise PackError("bad install path")

    def _install_one(self, it: PackItem, files: dict[str, bytes], replace: bool,
                     manifest: Manifest | None = None) -> dict:
        if it.type in MOD_TYPES:
            if self.mods is None:
                raise PackError("mods aren't available in this NAMI")
            title = _clean(manifest.title if manifest else it.name, 80)
            creator = _clean(manifest.creator if manifest else "", 60)
            if it.type == "game_profile":
                payload = {"profile": it.game}
                script = None
            elif it.type == "dialogue_pack":
                payload = {"lines": [ln.model_dump() for ln in it.lines]}
                script = None
            else:
                payload = {"permissions": (it.permissions or ScriptPerms()).model_dump()}
                script = files[it.file]
            mod_id = self.mods.add(kind=it.type, name=it.name, title=title, creator=creator,
                                   payload=payload, script=script)
            return {"mod": mod_id}
        if it.type == "outfit":
            self.outfits_dir.mkdir(parents=True, exist_ok=True)
            dest = self._free(self.outfits_dir, safe_name(it.name), ".vrm")
            _write(dest, files[it.file])
            return {"file": dest.name, "paths": [self._rel(dest)]}
        if it.type == "move":
            self.animations_dir.mkdir(parents=True, exist_ok=True)
            dest = self.animations_dir / f"{it.name}.vrma"
            if dest.exists() and not replace:
                raise PackError(f"you already have a {it.name} move; tick 'replace' to swap it")
            _write(dest, files[it.file])
            return {"file": dest.name, "paths": [self._rel(dest)]}
        if it.type == "room_layout":
            if self.decor.all().get(it.room) and not replace:
                raise PackError(f"you already decorated {it.room}; tick 'replace' to swap the layout")
            self.decor.put(it.room, it.layout)
            return {"room": it.room}
        if it.type == "room_model":
            folder = self._free(self.rooms_dir, safe_name(it.name), "")
            folder.mkdir(parents=True)
            _write(folder / "room.fbx", files[it.file])
            for t in it.textures:
                _write(folder / PurePosixPath(t).name, files[t])
            return {"folder": folder.name, "paths": [self._rel(folder)]}
        if it.type == "companion":
            try:
                c = self.companions.create(it.profile)
            except HTTPException as e:
                d = e.detail
                raise PackError(str(d.get("message", d) if isinstance(d, dict) else d)) from e
            if it.file:
                dest = self.companions.root / c.id / "avatar.vrm"
                _write(dest, files[it.file])
                lic = check_glb(it.file, files[it.file], "vrm")
                self.companions.set_avatar(c.id, "upload", lic)
            return {"companion": c.id}
        raise PackError("unknown item")

    def remove(self, pack_id: str) -> bool:
        """Uninstall a pack: delete exactly the files it added (and companions it made)."""
        with self._lock:
            packs = self.installed()
            pack = next((p for p in packs if p.get("id") == pack_id), None)
            if pack is None:
                return False
            bases = {"avatars": self.avatars_dir, "animations": self.animations_dir, "rooms": self.rooms_dir}
            for rel in pack.get("paths", []):
                tag, _, rest = str(rel).partition("/")
                base = bases.get(tag)
                if base is None or not rest:
                    continue
                target = (base / rest).resolve()
                if base.resolve() not in target.parents:
                    continue           # never delete outside the asset folders
                if target.is_dir():
                    shutil.rmtree(target, ignore_errors=True)
                elif target.is_file():
                    target.unlink()
            for cid in pack.get("companions", []):
                self.companions.delete(cid)
            for mid in pack.get("mods", []):
                if self.mods is not None:
                    self.mods.remove(mid)
            self._save_installed([p for p in packs if p.get("id") != pack_id])
            return True


def _write(dest: Path, data: bytes) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f".tmp-{secrets.token_hex(4)}")
    tmp.write_bytes(data)
    os.replace(tmp, dest)


def register_workshop(app: FastAPI, ws: Workshop) -> None:
    def bad(e: Exception) -> HTTPException:
        return HTTPException(400, detail={"message": str(e)})

    @app.get("/api/workshop")
    async def workshop_status():
        return {"shareable": ws.shareable_list(), "installed": [
            {k: v for k, v in p.items() if k not in ("paths",)} for p in ws.installed()]}

    @app.post("/api/workshop/export")
    async def workshop_export(body: ExportIn):
        try:
            name, blob = ws.export(body)
        except PackError as e:
            raise bad(e) from e
        return Response(blob, media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})

    @app.post("/api/workshop/inspect")
    async def workshop_inspect(request: Request):
        """Raw .namipack bytes in the body. Nothing is installed: this only checks and describes it."""
        buf = bytearray()
        async for chunk in request.stream():
            buf += chunk
            if len(buf) > MAX_PACK_BYTES:
                raise HTTPException(413, detail={"message": "That pack is over 300 MB."})
        try:
            return ws.stage(bytes(buf))
        except PackError as e:
            raise bad(e) from e

    @app.post("/api/workshop/install")
    async def workshop_install(body: InstallIn):
        try:
            return ws.install(body)
        except PackError as e:
            raise bad(e) from e

    @app.delete("/api/workshop/installed/{pack_id}")
    async def workshop_remove(pack_id: str):
        if not re.match(r"^[0-9a-f]{12}$", pack_id) or not ws.remove(pack_id):
            raise HTTPException(404, detail={"message": "no such installed pack"})
        return {"removed": pack_id}
