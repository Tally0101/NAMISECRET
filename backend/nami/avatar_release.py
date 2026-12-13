"""Can this VRM ship as the official Nami in the paid build?

    cd backend && uv run python -m nami.avatar_release ../assets/avatars/nami-official.vrm
    cd backend && uv run python -m nami.avatar_release --template ../assets/avatars/nami-official.vrm

Two things must both be true before a model ships inside something we sell:

1. The file's own VRM licence (read by `vrm_meta.license_summary`) lets players use it in a
   product that earns money: avatar permission is not "only the author", commercial use is
   personal-profit or corporation, and a licence URL is set when only licensed people may use it.
2. Every part that went into the model (hair, face, outfit, textures, base body) was allowed for
   commercial use. A VRM can't prove that by itself, so a small parts list sits next to the file:
   `nami-official.parts.json`, tied to this exact export by its sha256.

The checker only reads. It never edits the model. Rules are explained in docs/NAMI_AVATAR.md.
"""

from __future__ import annotations

import hashlib
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .vrm_meta import VrmError, json_chunk_length, license_summary, read_glb_json

OFFICIAL_NAME = "nami-official.vrm"
PARTS_SUFFIX = ".parts.json"

# Where a part came from. Each needs different proof.
SOURCES = {
    "self-made": "made from scratch by the model's author (textures painted, hair drawn)",
    "vroid-preset": "a preset that comes with VRoid Studio (commercial use allowed by the VRoid Studio guidelines)",
    "cc0": "public domain (CC0) download; give its URL",
    "purchased": "bought (BOOTH etc.); give the item URL and the licence page that allows commercial use in an app",
    "commissioned": "made by an artist under a contract that transfers or licenses commercial rights",
}
NEEDS_URL = {"cc0", "purchased", "commissioned"}
COMMERCIAL_OK = {"personal_profit", "corporation"}


@dataclass
class Verdict:
    ok: bool
    problems: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    license: dict[str, Any] | None = None


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def read_license(path: Path) -> dict[str, Any]:
    with path.open("rb") as f:
        head = f.read(20)
        need = json_chunk_length(head)
        if need is None:
            raise VrmError("That isn't a VRM file (VRM files are binary glTF, starting with 'glTF').")
        head += f.read(max(0, need - len(head)))
    return license_summary(read_glb_json(head))


def license_problems(lic: dict[str, Any]) -> list[str]:
    """Problems with the file's own licence block for shipping it inside a paid app."""
    out = []
    if lic["avatar_permission"] == "author_only":
        out.append("Avatar permission is 'only the author': players couldn't legally use her. "
                   "Re-export with 'everyone' or 'only separately licensed people'.")
    if lic["commercial"] not in COMMERCIAL_OK:
        out.append("Commercial use is 'personal non-profit'. Re-export with commercial use allowed "
                   "('personal profit' at least; 'corporation' if a company will sell NAMI).")
    if lic["avatar_permission"] == "licensed_only" and not (lic.get("other_license_url") or lic.get("license_url")):
        out.append("Only separately licensed people may use her, but no licence URL is set. "
                   "Put the NAMI terms page in 'Other license URL' so players have that licence.")
    if not lic.get("author"):
        out.append("No author in the file. Set the creator field when exporting.")
    return out


def parts_problems(parts: Any, digest: str, lic_author: str | None) -> tuple[list[str], list[str]]:
    problems: list[str] = []
    notes: list[str] = []
    if not isinstance(parts, dict):
        return ["The parts list must be a JSON object."], notes
    if parts.get("sha256") != digest:
        problems.append("The parts list is for a different export (sha256 doesn't match). "
                        "Re-run with --template after each export and copy your answers over.")
    items = parts.get("parts")
    if not isinstance(items, list) or not items:
        return problems + [("The parts list has no parts. List the base body, face, hair, eyes, "
                            "every outfit piece and any texture you didn't paint yourself.")], notes
    for i, p in enumerate(items, 1):
        if not isinstance(p, dict):
            problems.append(f"Part {i} isn't an object.")
            continue
        name = str(p.get("part") or f"part {i}")[:80]
        src = p.get("source")
        if src not in SOURCES:
            problems.append(f"{name}: source must be one of {', '.join(SOURCES)}.")
            continue
        if src in NEEDS_URL and not str(p.get("url") or "").startswith(("http://", "https://")):
            problems.append(f"{name}: a {src} part needs the URL of its licence or contract.")
        if p.get("commercial_ok") is not True:
            problems.append(f"{name}: not confirmed for commercial use (set commercial_ok to true only "
                            "after reading its licence).")
        if src == "purchased":
            notes.append(f"{name}: bought item. Keep a screenshot of its licence page with the release.")
    if lic_author and parts.get("author") and parts["author"] != lic_author:
        notes.append(f"The parts list names author '{parts['author']}' but the file says '{lic_author}'.")
    return problems, notes


def check(path: Path, parts_path: Path | None = None) -> Verdict:
    if not path.is_file():
        return Verdict(False, [f"{path} doesn't exist."])
    try:
        lic = read_license(path)
    except VrmError as e:
        return Verdict(False, [str(e)])
    problems = license_problems(lic)
    notes: list[str] = []
    if lic["vrm_version"] != "1.0":
        notes.append("VRM 0.x file: export as VRM 1.0 so the licence has the profit/corporation choice.")
    parts_path = parts_path or path.with_name(path.stem + PARTS_SUFFIX)
    if not parts_path.is_file():
        problems.append(f"No parts list at {parts_path.name}. Make one with --template.")
    else:
        try:
            parts = json.loads(parts_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as e:
            problems.append(f"The parts list can't be read: {e}")
        else:
            p, n = parts_problems(parts, sha256_file(path), lic.get("author"))
            problems += p
            notes += n
    return Verdict(not problems, problems, notes, lic)


def template(path: Path) -> dict[str, Any]:
    lic = read_license(path)
    return {
        "model": path.name,
        "sha256": sha256_file(path),
        "author": lic.get("author"),
        "how_to_fill": "One entry per part. source: " + "; ".join(f"{k} = {v}" for k, v in SOURCES.items()),
        "parts": [
            {"part": "base body (VRoid female/male base)", "source": "vroid-preset", "commercial_ok": False},
            {"part": "face and eyes", "source": "vroid-preset", "commercial_ok": False},
            {"part": "hair", "source": "vroid-preset", "commercial_ok": False},
            {"part": "outfit: top", "source": "vroid-preset", "commercial_ok": False},
            {"part": "outfit: bottom", "source": "vroid-preset", "commercial_ok": False},
            {"part": "shoes", "source": "vroid-preset", "commercial_ok": False},
        ],
    }


def main(argv: list[str]) -> int:
    if argv and argv[0] == "--template":
        if len(argv) != 2:
            print("usage: python -m nami.avatar_release --template path/to/nami-official.vrm", file=sys.stderr)
            return 2
        path = Path(argv[1])
        out = path.with_name(path.stem + PARTS_SUFFIX)
        if out.exists():
            print(f"{out} already exists; not overwriting. Update its sha256 to {sha256_file(path)}")
            return 1
        out.write_text(json.dumps(template(path), indent=2) + "\n", encoding="utf-8")
        print(f"wrote {out}: fill in every part, then run the check again")
        return 0
    path = Path(argv[0]) if argv else Path("assets/avatars") / OFFICIAL_NAME
    v = check(path)
    if v.license:
        lic = v.license
        print(f"{path.name}: VRM {lic['vrm_version']}, author {lic.get('author')!r}, "
              f"permission {lic['avatar_permission']}, commercial {lic['commercial']}")
    for p in v.problems:
        print("BLOCKED", p)
    for n in v.notes:
        print("note   ", n)
    print("avatar_release:", "ok, can ship in the paid build" if v.ok else "NOT shippable")
    return 0 if v.ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
