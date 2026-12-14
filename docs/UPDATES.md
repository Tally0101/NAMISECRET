# Auto-updates

Installed copies of NAMI update themselves: the desktop shell checks the website at start (after
20 s) and every 6 hours, downloads a newer installer in the background, checks its signature, and
the app shows **"Update ready: NAMI x.y.z — Restart now / Later"**. "Restart now" is greyed out
during a voice call, a game session, a Minecraft run or a Discord call. On restart the shell
stops the backend, the installer runs in passive mode (a small progress window, no clicks),
and NAMI opens again. "Later" hides the banner until the next start (or the next 6-hour check).

Player files (settings, memories, licence, avatars) live in `%APPDATA%\app.nami.companion`,
outside the install folder, so an update never touches them.

The updater is **off** until the owner steps below are done. Without them the installer builds
exactly as before (no `.sig`, no update checks).

## How it fits together

| Piece | Where |
|---|---|
| Check, download, signature, install | `frontend/src-tauri/src/updater.rs` (tauri-plugin-updater 2.14) |
| "Update ready" relay + busy check | `backend/nami/app_update.py`, `/api/app-update*` |
| Banner | `frontend/src/ui/UpdateBanner.tsx` |
| "Anything newer for me?" | website `GET /api/updates/<target>/<arch>/<version>` (buyers only) |
| Installer download | website `GET /api/updates/file/<name>` (buyers only) |
| Release manifest | R2 bucket `nami-installers`, `updates/latest.json` + `updates/<installer>` |
| Build switch | `packaging/updater-config.mjs` (adds the updater config only when everything is set) |
| Publish | `packaging/release-update.mjs`, run by the "Windows installer" workflow on `v*` tags |

Requests carry two headers: `X-NAMI-Key` (the licence key entered in Settings → NAMI plan:
updates are for buyers, like the installer download) and `X-NAMI-Install` (a random id stored in
the app-data folder, used only to pick who gets a staged rollout). A player who never entered a
licence key gets no update checks; they can still download the new installer from the account page.

## Owner setup (once)

1. **Make the signing keys** on your own PC (not in the cloud):
   `cd frontend && npx tauri signer generate -w %USERPROFILE%\.tauri\nami.key`
   Pick a password. This makes `nami.key` (private) and `nami.key.pub` (public).
2. **Back up the private key and password in two offline places** (e.g. a USB stick and a
   password manager). If they're lost, installed copies can never update again: every player
   would have to reinstall by hand.
3. **Commit the public key**: copy the contents of `nami.key.pub` into `packaging/updater.pub`.
   The public key is safe to share.
4. **GitHub → repository → Settings → Secrets and variables → Actions**:
   - Secrets: `TAURI_SIGNING_PRIVATE_KEY` (the contents of `nami.key`),
     `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `CLOUDFLARE_API_TOKEN` (a token with
     "Workers R2 Storage: Edit"), `CLOUDFLARE_ACCOUNT_ID`.
   - Variables: `NAMI_UPDATE_URL` = `https://<your domain>/api/updates`, and optionally
     `NAMI_ROLLOUT` (percent of installs that get a new version first; default 10).
5. The website needs nothing new: it uses the same R2 bucket (`INSTALLERS`) and `SITE_URL`.

## Releasing an update

1. `node packaging/bump-version.mjs 0.2.0`, then `cargo check` in `frontend/src-tauri` and
   `uv lock` in `backend` to refresh lock files. Add the release to CHANGELOG.md. Commit.
2. Tag and push: `git tag v0.2.0 && git push origin v0.2.0`.
3. The workflow checks the tag matches the version, builds and signs the installer, uploads it to
   R2 and publishes `updates/latest.json` to `NAMI_ROLLOUT`% of installs.
4. Watch for problems for a day or two, then widen the rollout: re-run
   `node packaging/release-update.mjs <installer.exe> --rollout 100` (with the `.sig` next to it
   and the Cloudflare variables set), or set `NAMI_ROLLOUT=100` before tagging next time.

**Rollback**: Tauri never installs an older version. Old installers stay in R2; to stop a bad
release, publish the manifest with `--rollout 0` at once, then ship a fixed **higher** version.

## Steam build

Steam updates the game itself, so the Steam build must not self-update: build it with
`NAMI_STEAM=1` and the updater config is left out.

## Code signing is separate

The updater key proves an update came from you; it doesn't stop Windows SmartScreen warning
about an unsigned installer. That needs a code-signing certificate (packaging/README.md).

## Tested

- Linux debug build of the shell against a local fake update server (2026-12-14): check with
  both headers, download, signature check, report to the backend, banner, "Restart now" →
  install attempt (fails on Linux by design: not an AppImage) → banner hidden, backend kept.
  A tampered installer was refused ("signature verification failed").
- Not yet tested: a real Windows install of v0.1.0 updating to v0.1.1 (needs the owner's keys,
  the website live and a Windows PC). Do this before the first public release.
