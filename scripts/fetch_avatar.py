"""Download a CC0 placeholder VRM into assets/avatars/nami.vrm.

Source: the open-source-avatars registry (CC0 metadata) by ToxSam, which lists
Polygonal Mind's 100Avatars collections as CC0. The script re-checks the
collection licence before downloading.

Usage:  python scripts/fetch_avatar.py [AvatarName]   (default: MoonGirl)
        python scripts/fetch_avatar.py --list
Standard library only.
"""

from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

REGISTRY = "https://raw.githubusercontent.com/ToxSam/open-source-avatars/main/data/"
COLLECTIONS = ["100avatars-r1", "100avatars-r2", "100avatars-r3"]
DEST = Path(__file__).resolve().parents[1] / "assets" / "avatars" / "nami.vrm"


def get_json(url: str):
    with urllib.request.urlopen(url, timeout=30) as r:
        return json.load(r)


def main() -> int:
    projects = {p["id"]: p for p in get_json(REGISTRY + "projects.json")}
    avatars = []
    for cid in COLLECTIONS:
        proj = projects.get(cid)
        if not proj or proj.get("license") != "CC0":
            print(f"skipping {cid}: licence is not CC0 in the registry")
            continue
        avatars += get_json(REGISTRY + proj["avatar_data_file"])

    if "--list" in sys.argv:
        print(", ".join(sorted(a["name"] for a in avatars)))
        return 0

    name = next((a for a in sys.argv[1:] if not a.startswith("-")), "MoonGirl")
    match = next((a for a in avatars if a["name"].lower() == name.lower()), None)
    if not match:
        print(f"No CC0 avatar named {name!r}. Try --list.")
        return 1
    if DEST.exists() and "--force" not in sys.argv:
        print(f"{DEST} already exists; pass --force to replace it.")
        return 1
    url = match["model_file_url"]
    print(f"Downloading {match['name']} ({match.get('description', '')}) from {url} ...")
    DEST.parent.mkdir(parents=True, exist_ok=True)
    tmp = DEST.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
        f.write(r.read())
    if tmp.read_bytes()[:4] != b"glTF":
        tmp.unlink()
        print("Downloaded file is not a glTF/VRM binary; aborting.")
        return 1
    tmp.replace(DEST)
    print(f"Saved {DEST} (CC0, Polygonal Mind 100Avatars). Restart or reload NAMI.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
