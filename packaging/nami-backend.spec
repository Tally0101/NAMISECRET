# PyInstaller spec for the packaged NAMI backend (one folder, no console window).
# Build with packaging/build-windows.ps1 (or build-backend.sh on Linux for a smoke test).
# What ships is listed in docs/LICENSING.md; packaging/check_release.py fails the build if a
# personal or non-redistributable file sneaks in.
import os
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs, collect_submodules

ROOT = Path(SPECPATH).resolve().parent
# every shipped core file except the player's personal ones (check_release.py double-checks)
PERSONAL = {"user_profile.json", "shared_memories.json", "conversation_history.json"}
SHARED_CORE = sorted(p.name for p in (ROOT / "nami_core").iterdir() if p.is_file() and p.name not in PERSONAL)

datas = [(str(ROOT / "nami_core" / f), "nami_core") for f in SHARED_CORE]
datas += [(str(ROOT / "config"), "config"), (str(ROOT / "frontend" / "dist"), "frontend/dist")]
datas += collect_data_files("faster_whisper")  # Silero VAD model used by free voice calls
binaries = collect_dynamic_libs("ctranslate2") + collect_dynamic_libs("onnxruntime")
hiddenimports = collect_submodules("uvicorn") + collect_submodules("nami")

a = Analysis(
    [str(ROOT / "packaging" / "backend_entry.py")],
    # stubs/ first: its `av` replaces PyAV (GPL FFmpeg inside), which the build script uninstalls
    pathex=[str(ROOT / "packaging" / "stubs"), str(ROOT / "backend")],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    # Piper (GPL-3.0) is never bundled into the paid app: docs/LICENSING.md
    excludes=["piper", "piper_tts", "tkinter", "pytest"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="nami-backend",
          console=os.environ.get("NAMI_DEBUG_CONSOLE") == "1",
          icon=str(ROOT / "frontend" / "src-tauri" / "icons" / "icon.ico"))
coll = COLLECT(exe, a.binaries, a.datas, name="nami-backend")
