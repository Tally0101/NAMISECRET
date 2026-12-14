# Build the NAMI Windows installer (NSIS .exe) on a Windows PC or the GitHub release workflow.
#   .\packaging\build-windows.ps1
# Needs: Node 22+, uv, Rust (stable, MSVC) and the Visual Studio C++ build tools.
# Output: frontend\src-tauri\target\release\bundle\nsis\NAMI_<version>_x64-setup.exe
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Push-Location "$root\frontend"
npm ci
npm run build
Pop-Location

Push-Location "$root\backend"
uv sync --no-dev --frozen          # no Piper (GPL-3.0), no test tools
uv pip uninstall av                # PyAV bundles GPL FFmpeg; packaging/stubs/av stands in
uv run --no-sync python "$root\packaging\notices.py" "$root\build\THIRD_PARTY_NOTICES.txt"   # fails on GPL
if ($LASTEXITCODE -ne 0) { throw "A GPL package is in the build" }
uv run --no-sync --with "pyinstaller>=6.17" pyinstaller --noconfirm --clean `
  --distpath "$root\build\backend" --workpath "$root\build\pyinstaller" "$root\packaging\nami-backend.spec"
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }
Pop-Location

python "$root\packaging\check_release.py" "$root\build\backend\nami-backend" "$root\frontend\dist"
if ($LASTEXITCODE -ne 0) { throw "Release check failed: something that must not ship is in the build" }

# Auto-updater: on only when packaging/updater.pub, TAURI_SIGNING_PRIVATE_KEY and NAMI_UPDATE_URL
# are all set (then Tauri also writes the installer's .sig). NAMI_STEAM=1 keeps it off.
$updaterConf = node "$root\packaging\updater-config.mjs"
if ($LASTEXITCODE -ne 0) { throw "updater config failed" }
Write-Host $updaterConf
$configs = @("--config", "src-tauri/tauri.release.conf.json")
if (Test-Path "$root\build\tauri.updater.conf.json") { $configs += @("--config", "$root\build\tauri.updater.conf.json") }

Push-Location "$root\frontend"
npx tauri build @configs
if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
Pop-Location
Get-ChildItem "$root\frontend\src-tauri\target\release\bundle\nsis\*.exe" | ForEach-Object { Write-Host "Installer: $($_.FullName)" -ForegroundColor Green }
