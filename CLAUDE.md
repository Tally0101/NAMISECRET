# CLAUDE.md — working on NAMI

## Commands
- Backend: `cd backend && uv run python -m nami` (127.0.0.1:8765); tests `uv run pytest`.
- Frontend: `cd frontend && npm run dev` (5173, proxies /api and /avatars); `npm test`; `npm run build` (tsc + vite).
- Desktop shell: `cd frontend && npx tauri dev`; compile check `cd frontend/src-tauri && cargo check`.
- Nami on the game (see-through window): `cd desk-overlay && npm install && npm start` (Electron; shows /desk, mirrors the app via /api/desk/*); `npm test` for its layout.
- Minecraft body: `cd minecraft && npm install && npm test` (Mineflayer bot driven by backend/nami/gaming/minecraft.py).
- Packaging: `bash packaging/build-backend.sh` (Linux check of the frozen backend); Windows installer via `packaging/build-windows.ps1` or the "Windows installer" workflow. Licence rules: docs/LICENSING.md.
- Website: `cd website && npm test && npm run e2e` (local Cloudflare runtime, fake Stripe/AI). Owner's account steps: docs/LAUNCH.md.
- Luanti body: Lua mod `luanti/nami_buddy` (installed by the backend, link in backend/nami/gaming/luanti.py); real-engine check `python3 tests/e2e/luanti_e2e.py` (needs minetestserver/luantiserver + Minetest Game).
- Discord body: `cd discord && npm install && npm test` (discord.js bot driven by backend/nami/voice/discord_call.py).
- Browser smoke: backend running + `node tests/e2e/smoke.mjs http://127.0.0.1:8765 <outdir>` (needs Playwright).
- CI: `.github/workflows/ci.yml` runs all of the above on every PR (no secrets, mock brain). Keep it green; add new test suites there.

## Rules
- Never commit secrets. Keys live in `.env` (git-ignored); only `backend/nami/config.py` reads them. No endpoint may return a key — there is a test for this.
- Nami's identity lives in `nami_core/` (see its README), not in code or provider adapters. Bump `version` in `nami_core/identity.md` on meaningful edits. `user_profile.json`, `shared_memories.json` and `conversation_history.json` are personal: git-ignored, never bundled, and never sent anywhere except the model prompt.
- Vendor SDKs are imported only inside `intelligence/providers/*` and `voice/realtime.py`. Add providers via `make_provider()`.
- Model output reaches the avatar only as a validated `ExpressionEvent` (closed enums). Never execute or eval model output.
- Emotional state must stay gradual and bounded; no punishment, abandonment, guilt or dependency mechanics.
- Every new way to talk to her must pass the player's words through `backend/nami/safety` (crisis check) and say she's an AI (docs/SAFETY_PROTOCOL.md). Crash reports/usage counts stay opt-in and go through `backend/nami/telemetry` (scrubbed).
- Verify model names / API shapes against current docs or installed SDK types before using them; record what you checked in docs/RESEARCH.md.
- Keep it light for integrated GPUs: no shadows or post-processing without a toggle, measure fps in the debug panel.
- Camera/screen features must be opt-in with visible indicators (docs/PRIVACY.md).
- Don't claim latency or performance numbers you haven't measured.

## Where things are
- Voice pipeline: `frontend/src/voice/` (WebRTC client + pure event tracker) and `backend/nami/voice/realtime.py` (ephemeral secrets).
- Avatar: `frontend/src/avatar/` — `director.ts` (behaviour, pure, tested), `stage.ts`, `proceduralAvatar.ts`, `vrmAvatar.ts`, `room.ts`.
- Nami's own voice: `backend/nami/voice/own_voice.py` + `nami_core/voice_config.json` → `own_voice` (docs/VOICE.md).
- Phone notifications: `backend/nami/phone_push.py`, `phone_tls.py`, `frontend/src/phone/sw.ts` (docs/PHONE.md).
- Character state: `backend/nami/expression/state.py` + `nami_core/character_state.json`.
- Update ROADMAP.md, CHANGELOG.md and docs/DECISIONS.md when behaviour or architecture changes.
