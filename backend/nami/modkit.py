"""Build a .namipack from a folder: the tool for mod makers (docs/MODDING.md).

    cd backend && uv run python -m nami.modkit ../examples/mods/cozy-cafe-buddy

The folder holds a mod.json (a pack manifest without "files" or "nami_pack") and the files its
items name. The pack is checked with exactly the checks a player's NAMI runs before install, so
a pack this makes is one NAMI will open.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

from .workshop import PACK_FORMAT, PACK_SUFFIX, PackError, inspect, read_pack, safe_name


def build(folder: Path) -> tuple[str, bytes]:
    folder = Path(folder)
    try:
        spec = json.loads((folder / "mod.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise PackError(f"can't read {folder / 'mod.json'}: {e}") from e
    spec.pop("files", None)
    spec.setdefault("nami_api", 1)
    spec.setdefault("made_by_creator", True)
    files: dict[str, bytes] = {}
    for it in spec.get("items", []):
        for rel in ([it["file"]] if it.get("file") else []) + list(it.get("textures", [])):
            p = (folder / rel).resolve()
            if folder.resolve() not in p.parents or not p.is_file():
                raise PackError(f"{rel!r} isn't a file inside {folder}")
            files[rel] = p.read_bytes()
    manifest = {"nami_pack": PACK_FORMAT, **spec,
                "files": {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, indent=1, ensure_ascii=False))
        for k, v in files.items():
            zf.writestr(k, v)
    blob = buf.getvalue()
    read_pack(blob)
    report = inspect(blob)
    bad = [f"{i['name']}: {'; '.join(i['problems'])}" for i in report["items"] if not i["ok"]]
    if bad:
        raise PackError("; ".join(bad))
    return safe_name(str(spec.get("title", "mod"))) + PACK_SUFFIX, blob


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Build a .namipack from a mod folder")
    ap.add_argument("folder", type=Path)
    ap.add_argument("-o", "--out", type=Path, default=None, help="output folder (default: the mod folder)")
    a = ap.parse_args(argv)
    try:
        name, blob = build(a.folder)
    except PackError as e:
        print(f"Not built: {e}", file=sys.stderr)
        return 1
    out = (a.out or a.folder) / name
    out.write_bytes(blob)
    print(f"Built {out} ({len(blob)} bytes). Open it in NAMI: 👗 → 🧰 Share → open a pack.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
