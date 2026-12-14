# Packaging NAMI for Windows

The installer is a Tauri 2 NSIS setup (`NAMI_<version>_x64-setup.exe`) that contains:

- the desktop shell (`frontend/src-tauri`): splash screen, starts the backend, opens the main
  window on `http://127.0.0.1:8765`, stops the backend on exit;
- the backend frozen with PyInstaller (`nami-backend.spec`) as a resource folder, with the built UI
  and the shared `nami_core/` files inside;
- `THIRD_PARTY_NOTICES.txt`.

The player's own files (settings `.env`, `data/`, licence, their avatars, rooms and an editable
copy of `nami_core/`) live in `%APPDATA%\app.nami.companion` (Tauri's app-data folder, passed
as `NAMI_HOME`), so reinstalling or updating never touches them.

## Build

- **GitHub** (recommended): Actions → "Windows installer" → Run workflow. The installer is
  attached to the run as an artifact for 14 days. Pushing a tag `v*` runs it too.
- **On a Windows PC**: `.\packaging\build-windows.ps1` (needs Node 22, uv, Rust + MSVC build tools).
- **Linux smoke test of the backend part**: `bash packaging/build-backend.sh`, then
  `NAMI_HOME=/tmp/nami build/backend/nami-backend/nami-backend`.

Every build runs `check_release.py` (blocks avatars, personal files, Piper, GPL FFmpeg) and
`notices.py` (fails on GPL packages). Rules: docs/LICENSING.md.

## Before selling

- **Code signing**: unsigned installers trigger Windows SmartScreen ("Windows protected your PC").
  Buy a code-signing certificate (or use Azure Trusted Signing) and add it to the workflow
  (Tauri: `bundle.windows.certificateThumbprint` or a `signCommand`). Not set up yet.
- **Version**: `node packaging/bump-version.mjs x.y.z` (tauri.conf.json, Cargo.toml, package.json,
  pyproject.toml together).
- **Updates**: auto-updater built (docs/UPDATES.md); off until the owner makes the signing keys and
  sets the secrets. Until then players download the new installer from the account page.
- **Not in the packaged app yet**: the Minecraft body (needs Node.js on the player's PC), the
  see-through game overlay (`desk-overlay/`, an Electron app; the picture-in-picture window still
  works), Discord voice calls (`discord/`, a Node bot) and the Piper voice (licence).

## Verified so far

- PyInstaller build on Linux: the frozen backend starts, serves the UI, `/api/config`,
  `/api/license`, voices list (Windows voice default, no Piper), and loads faster-whisper with the
  PyAV stub (2026-12-13).
- `cargo check` of the shell on Linux.
- **Not verified**: the Windows build, the installer, WebView2 mic permission on
  `http://127.0.0.1:8765`, first-start time on a real PC.
