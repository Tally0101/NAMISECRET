# Testing

## Automated

| Suite | Command | Covers |
|---|---|---|
| Backend (pytest) | `cd backend && uv run pytest` | personality parsing/composition, expression validation + classifier, character-state bounds/decay/persistence, API routes, key never leaked, ephemeral session request shape, origin guard, memory controls, cost maths, provider adapters with fake SDK clients (structured output, refusal, error mapping) |
| Frontend (Vitest) | `cd frontend && npm test` | Animation Director (smooth transitions, blink cadence, bounded gestures, gaze per phase, huge-dt safety), lip-sync envelope, Realtime event tracker (phases, latency, interruptions, malformed events), client-side expression validation |
| Type check + build | `cd frontend && npm run build` | TypeScript strict, production bundle |
| Desktop shell | `cd frontend/src-tauri && cargo check` | Tauri 2 shell compiles |
| Browser smoke | backend running, then `node tests/e2e/smoke.mjs http://127.0.0.1:8765 out/` (needs Playwright) | page loads without errors, 3D canvas renders, text chat round-trip in offline mode, debug panel shows state; saves screenshots |

No test calls a paid API. Provider adapters are tested with fake clients.

## Manual checklist (needs real keys + Windows)

Run with `scripts\run.ps1` and the debug panel open (Ctrl+Shift+D):

1. Character renders; blinks; idles without distracting motion.
2. Start call → mic permission prompt → status "live"; mic pill green.
3. Say "hey Nami, what are you playing?" → reply audible; mouth moves with
   audio; phase goes listening → thinking → talking; latency shown.
4. Talk over her mid-sentence → she stops; interruptions counter increments.
5. ✋ / Esc stops her mid-sentence.
6. Mute → mic pill shows muted; she doesn't react to speech.
7. Type in chat during the call → she answers by voice.
8. End call → mic released (Windows mic indicator disappears).
9. Without OPENAI key: call button disabled with tooltip; text chat works
   with Claude and speaks with the Windows voice.
10. Memory drawer shows turns; delete one; export downloads JSON.
11. Record latency (avg, n) and est. cost per 10 minutes in CHANGELOG.

## Verified so far (2026-12-13, Linux cloud container)

- Backend 28 tests pass; frontend 15 tests pass; TypeScript build clean;
  `cargo check` of the Tauri shell passes on Linux.
- Headless Chrome (software WebGL) smoke test passes: scene renders
  (~33 fps at 0.75× pixel ratio, CPU rendering), text chat works offline,
  no console errors.
- **Not verified:** anything on Windows, real microphone, real OpenAI
  Realtime call, real Claude/OpenAI responses, lip sync on real audio,
  latency, VRM loading of a real model (no network access to model hosts
  from the build environment).

## Body language and state manager (v3 Sprint 1)

- Unit: `frontend/src/avatar/body.test.ts` (clips, priorities, cooldowns, no back-to-back idles,
  never touches the mouth), `frontend/src/state/characterStore.test.ts` (validation and
  consistency rules), `tests/backend/test_api.py` (`/api/world`), and
  `tests/backend/test_expression.py` (the frontend and backend enums match).
- Manual: open the debug panel (Ctrl+Shift+D) and press each gesture button. Watch for
  arms clipping through the body or hair. From the browser console:
  `namiStage.debug.gesture("facepalm")`, `namiStage.world.dispatch({type: "move_to", location: "bed"})`.
- Screenshots from the headless run: `docs/screenshot-gestures.png`, `docs/screenshot-debug-world.png`.
