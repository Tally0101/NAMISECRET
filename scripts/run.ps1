# NAMI — one-command launcher for Windows (PowerShell).
#   .\scripts\run.ps1            build the UI if needed, start the backend, open the app
#   .\scripts\run.ps1 -Desktop   open in the Tauri desktop window instead of the browser
#   .\scripts\run.ps1 -Rebuild   force a fresh UI build
param([switch]$Desktop, [switch]$Rebuild)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

function Need($cmd, $hint) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Write-Host "Missing '$cmd'. $hint" -ForegroundColor Red; exit 1 }
}
Need "uv"   "Install: powershell -ExecutionPolicy ByPass -c `"irm https://astral.sh/uv/install.ps1 | iex`""
Need "node" "Install Node.js 22 LTS or newer from https://nodejs.org"

if (-not (Test-Path "$root\.env")) {
  Copy-Item "$root\.env.example" "$root\.env"
  Write-Host "Created .env from .env.example. Add your API keys there (offline mode until you do)." -ForegroundColor Yellow
}

Push-Location "$root\frontend"
if (-not (Test-Path "node_modules")) { npm install }
if ($Rebuild -or -not (Test-Path "dist\index.html")) { npm run build }
Pop-Location

Push-Location "$root\backend"
uv sync --quiet
$backend = Start-Process -PassThru -NoNewWindow uv -ArgumentList "run", "python", "-m", "nami"
Pop-Location

# wait for the backend
for ($i = 0; $i -lt 40; $i++) {
  try { Invoke-RestMethod "http://127.0.0.1:8765/api/health" | Out-Null; break } catch { Start-Sleep -Milliseconds 250 }
}

try {
  if ($Desktop) {
    Push-Location "$root\frontend"; npx tauri dev; Pop-Location
  } else {
    Start-Process "http://127.0.0.1:8765"
    Write-Host "NAMI is running at http://127.0.0.1:8765  (Ctrl+C to stop)" -ForegroundColor Magenta
    Wait-Process -Id $backend.Id
  }
} finally {
  if (-not $backend.HasExited) { Stop-Process -Id $backend.Id -Force }
}
