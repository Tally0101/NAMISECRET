# NAMI — one-command launcher for Windows (PowerShell).
#   .\scripts\run.ps1            build the UI if needed, start the backend, open the app
#   .\scripts\run.ps1 -Desktop   open in the Tauri desktop window instead of the browser
#   .\scripts\run.ps1 -Rebuild   force a fresh UI build
#   .\scripts\run.ps1 -App       open in its own app window (Edge/Chrome app mode) instead of a browser tab
param([switch]$Desktop, [switch]$Rebuild, [switch]$App)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$url = "http://127.0.0.1:8765"

function Open-Nami {
  if ($App) {
    $browsers = @(
      "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
    ) | Where-Object { $_ -and (Test-Path $_) }
    if ($browsers) { Start-Process $browsers[0] -ArgumentList "--app=$url", "--window-size=1280,800"; return }
  }
  Start-Process $url
}

# Already running (e.g. shortcut clicked twice)? Just open another window.
try { Invoke-RestMethod "$url/api/health" -TimeoutSec 1 | Out-Null; Open-Nami; exit 0 } catch {}

function Need($cmd, $hint) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Write-Host "Missing '$cmd'. $hint" -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }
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
uv sync --quiet --extra piper   # Piper voice (GPL-3.0) is opt-in; see docs/LICENSING.md
$backend = Start-Process -PassThru -NoNewWindow uv -ArgumentList "run", "--extra", "piper", "python", "-m", "nami"
Pop-Location

# wait for the backend
for ($i = 0; $i -lt 40; $i++) {
  try { Invoke-RestMethod "http://127.0.0.1:8765/api/health" | Out-Null; break } catch { Start-Sleep -Milliseconds 250 }
}

try {
  if ($Desktop) {
    Push-Location "$root\frontend"; npx tauri dev; Pop-Location
  } else {
    Open-Nami
    Write-Host "NAMI is running at $url  (close this window to stop her)" -ForegroundColor Magenta
    Wait-Process -Id $backend.Id
  }
} finally {
  if (-not $backend.HasExited) { Stop-Process -Id $backend.Id -Force }
}
