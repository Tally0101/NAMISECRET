"""Release gate: fail if a build folder holds anything that must never ship.

    python packaging/check_release.py build/backend/nami-backend frontend/dist

Blocks: avatar/room/move models (*.vrm, *.vrma, *.fbx; licences forbid redistribution or are
unchecked), the player's personal nami_core files, .env / licence / databases, and Piper (GPL-3.0).
Every rule is explained in docs/LICENSING.md.
"""

from __future__ import annotations

import sys
from pathlib import Path

BLOCKED_SUFFIXES = {".vrm", ".vrma", ".fbx", ".sqlite3", ".onnx.json"}
BLOCKED_NAMES = {"user_profile.json", "shared_memories.json", "conversation_history.json", ".env",
                 "license.json", "limits.json"}
GPL_LIBS = ("libx264", "libx265", "x264", "x265", "libavcodec", "avcodec-", "libavformat", "avformat-")
BLOCKED_DIRS = {"av.libs", "piper", "piper_tts", "rooms", "lonely-starlight", "data"}


def problems(root: Path) -> list[str]:
    out = []
    for p in root.rglob("*"):
        rel = p.relative_to(root)
        name = p.name.lower()
        if p.is_dir():
            if name in BLOCKED_DIRS:
                out.append(f"{rel}/: folder must not ship")
            continue
        if name in BLOCKED_NAMES:
            out.append(f"{rel}: personal or secret file")
        elif any(name.endswith(s) for s in BLOCKED_SUFFIXES):
            out.append(f"{rel}: model/data file whose licence doesn't allow shipping")
        elif name.startswith("piper_tts") or name.startswith("piper_phonemize"):
            out.append(f"{rel}: Piper is GPL-3.0 and stays out of the paid app")
        elif name.startswith(GPL_LIBS):
            out.append(f"{rel}: GPL-built media library (PyAV's FFmpeg) must not ship")
    return out


def main(paths: list[str]) -> int:
    bad = []
    for raw in paths:
        root = Path(raw)
        if not root.exists():
            print(f"check_release: {root} doesn't exist", file=sys.stderr)
            return 2
        bad += [f"{root}: {b}" for b in problems(root)]
    for b in bad:
        print("BLOCKED", b)
    print("check_release:", "FAILED" if bad else "ok", f"({len(bad)} problem(s))")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["build/backend/nami-backend", "frontend/dist"]))
