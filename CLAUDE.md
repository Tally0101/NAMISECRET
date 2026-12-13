# CLAUDE.md — working on NAMI

## Commands
- Backend: `cd backend && uv run python -m nami` (127.0.0.1:8765); tests `uv run pytest`.
- Frontend: `cd frontend && npm run dev` (5173, proxies /api and /avatars); `npm test`; `npm run build` (tsc + vite).
- Desktop shell: `cd frontend && npx tauri dev`; compile check `cd frontend/src-tauri && cargo check`.
- Nami on the game (see-through window): `cd desk-overlay && npm install && npm start` (Electron; shows /desk, mirrors the app via /api/desk/*); `npm test` for its layout.
- Minecraft body: `cd minecraft && npm install && npm test` (Mineflayer bot driven by backend/nami/gaming/minecraft.py).
- Packaging: `bash packaging/build-backend.sh` (Linux check of the frozen backend); Windows installer via `packaging/build-windows.ps1` or the "Windows installer" workflow. Licence rules: docs/LICENSING.md.
- Website: `cd website && npm test && npm run e2e` (local Cloudflare runtime, fake Stripe/AI). Owner's account steps: docs/LAUNCH.md.
- Discord body: `cd discord && npm install && npm test` (discord.js bot driven by backend/nami/voice/discord_call.py).
- Browser smoke: backend running + `node tests/e2e/smoke.mjs http://127.0.0.1:8765 <outdir>` (needs Playwright).

## Rules
- Never commit secrets. Keys live in `.env` (git-ignored); only `backend/nami/config.py` reads them. No endpoint may return a key — there is a test for this.
- Nami's identity lives in `nami_core/` (see its README), not in code or provider adapters. Bump `version` in `nami_core/identity.md` on meaningful edits. `user_profile.json`, `shared_memories.json` and `conversation_history.json` are personal: git-ignored, never bundled, and never sent anywhere except the model prompt.
- Vendor SDKs are imported only inside `intelligence/providers/*` and `voice/realtime.py`. Add providers via `make_provider()`.
- Model output reaches the avatar only as a validated `ExpressionEvent` (closed enums). Never execute or eval model output.
- Emotional state must stay gradual and bounded; no punishment, abandonment, guilt or dependency mechanics.
- Verify model names / API shapes against current docs or installed SDK types before using them; record what you checked in docs/RESEARCH.md.
- Keep it light for integrated GPUs: no shadows or post-processing without a toggle, measure fps in the debug panel.
- Camera/screen features must be opt-in with visible indicators (docs/PRIVACY.md).
- Don't claim latency or performance numbers you haven't measured.

## Where things are
- Voice pipeline: `frontend/src/voice/` (WebRTC client + pure event tracker) and `backend/nami/voice/realtime.py` (ephemeral secrets).
- Avatar: `frontend/src/avatar/` — `director.ts` (behaviour, pure, tested), `stage.ts`, `proceduralAvatar.ts`, `vrmAvatar.ts`, `room.ts`.
- Character state: `backend/nami/expression/state.py` + `nami_core/character_state.json`.
- Update ROADMAP.md, CHANGELOG.md and docs/DECISIONS.md when behaviour or architecture changes.
