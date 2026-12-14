#!/usr/bin/env bash
# Freeze the backend with PyInstaller (Linux smoke test of what build-windows.ps1 does).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/frontend" && npm ci --silent && npm run build
cd "$root/backend"
uv sync --no-dev --frozen --quiet          # no Piper (GPL-3.0), no test tools
uv pip uninstall --quiet av                # PyAV bundles GPL FFmpeg; packaging/stubs/av stands in
uv run --no-sync python "$root/packaging/notices.py" "$root/build/THIRD_PARTY_NOTICES.txt"   # fails on GPL
uv run --no-sync --with "pyinstaller>=6.17" pyinstaller --noconfirm --clean \
  --distpath "$root/build/backend" --workpath "$root/build/pyinstaller" "$root/packaging/nami-backend.spec"
python3 "$root/packaging/check_release.py" "$root/build/backend/nami-backend" "$root/frontend/dist"
