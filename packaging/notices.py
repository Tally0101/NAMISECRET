"""Write THIRD_PARTY_NOTICES.txt for the installer: every bundled Python and npm package with its
licence. Run inside the build venv (after `uv pip uninstall av`) so it lists exactly what ships.

    uv run --no-sync python ../packaging/notices.py ../build/THIRD_PARTY_NOTICES.txt
"""

from __future__ import annotations

import importlib.metadata as md
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP = {"nami-backend", "pip", "setuptools", "wheel", "pyinstaller", "pyinstaller-hooks-contrib", "altgraph"}


def python_rows() -> list[tuple[str, str, str]]:
    rows = []
    for d in md.distributions():
        name = d.metadata["Name"]
        if name.lower() in SKIP:
            continue
        lic = d.metadata.get("License-Expression") or ""
        if not lic:
            classifiers = [c.split("::")[-1].strip() for c in (d.metadata.get_all("Classifier") or [])
                           if c.startswith("License ::")]
            lic = "; ".join(classifiers) or (d.metadata.get("License") or "see package").splitlines()[0][:60]
        rows.append((name, d.version, lic))
    return sorted(rows, key=lambda r: r[0].lower())


def npm_rows() -> list[tuple[str, str, str]]:
    lock = json.loads((ROOT / "frontend" / "package-lock.json").read_text(encoding="utf-8"))
    rows = []
    for path, info in lock.get("packages", {}).items():
        if not path or info.get("dev") or info.get("devOptional"):
            continue
        rows.append((path.split("node_modules/")[-1], info.get("version", "?"), info.get("license", "see package")))
    return sorted(set(rows))


def main(out: Path) -> None:
    lines = ["NAMI includes the open-source software listed below. Each package keeps its own licence;",
             "full texts are in each project's repository and package metadata.", "",
             "== Python (local backend) =="]
    lines += [f"{n} {v} — {lic}" for n, v, lic in python_rows()]
    lines += ["", "== JavaScript (app screen) =="]
    lines += [f"{n} {v} — {lic}" for n, v, lic in npm_rows()]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    gpl = [l for l in lines if "GPL" in l and "LGPL" not in l]
    if gpl:
        print("GPL licences in the bundle:\n  " + "\n  ".join(gpl), file=sys.stderr)
        sys.exit(1)
    print(f"wrote {out} ({len(lines)} lines)")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "THIRD_PARTY_NOTICES.txt")
