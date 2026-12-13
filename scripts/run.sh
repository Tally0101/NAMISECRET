#!/usr/bin/env bash
# NAMI launcher for macOS/Linux (development). Windows: scripts/run.ps1
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$root/.env" ] || { cp "$root/.env.example" "$root/.env"; echo "Created .env — add API keys there."; }
(cd "$root/frontend" && { [ -d node_modules ] || npm install; } && { [ -f dist/index.html ] || npm run build; })
cd "$root/backend" && uv sync --quiet --extra piper && exec uv run --extra piper python -m nami
