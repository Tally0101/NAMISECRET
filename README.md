# NAMI

A private video-call app with Nami: a funny, laid-back, very nerdy AI gamer
girl who lives in a cosy Y2K bedroom, talks with you by voice in real time,
and reacts with her face and body.

![Nami placeholder in her room](docs/screenshot-idle.png)

**Status: Sprint 1 (MVP) — built and tested in a Linux container; not yet
run on Windows or against live AI APIs.** See ROADMAP.md for what is
verified and what isn't.

## What works now

- Call-style UI: big character viewport, call/end, mute, stop-talking,
  text chat drawer, settings (provider, mic/speaker, avatar), memory drawer
  (view/delete/export), privacy indicators, developer panel
  (Ctrl+Shift+D: provider, latency, tokens, est. cost, animation state,
  simulated character state, errors).
- Voice calls via OpenAI Realtime (speech-to-speech over WebRTC) with
  server-side turn detection and barge-in. The API key never leaves the backend.
- Text chat via OpenAI, Claude, NVIDIA, or an offline mode, with Windows
  text-to-speech so Nami still talks.
- Placeholder 3D Nami (built in code) or any VRM model; blinking, breathing,
  eye contact, listening/thinking/speaking body language, emotion → face,
  amplitude lip sync.
- Nami's character in `nami_core/` (from the master system prompt v2.0), independent of the model. Your profile and shared memories there are git-ignored.
- Simulated mood values that shift gradually and drift back to baseline
  (no guilt or dependency mechanics).

## Quick start (Windows)

Prerequisites: [uv](https://docs.astral.sh/uv/) (installs Python for you),
Node.js 22+. For the desktop window also: Rust (rustup) — WebView2 ships with
Windows 10/11.

```powershell
git clone <this repo> NAMI; cd NAMI
copy .env.example .env      # then paste your keys into .env
.\scripts\run.ps1           # builds the UI, starts the backend, opens the browser
.\scripts\run.ps1 -Desktop  # same, in the Tauri desktop window
```

**Desktop shortcut:** run `powershell -ExecutionPolicy Bypass -File .\scripts\create-shortcut.ps1`
once. It puts a NAMI icon on your desktop and in the Start menu; double-click
it and Nami opens in her own window (Edge/Chrome app mode, no Rust needed).
A minimized console keeps her running; close it to stop her. `NAMI.bat` in the
project folder does the same thing.

Keys (`.env`):
- `OPENAI_API_KEY` — needed for voice calls.
- `ANTHROPIC_API_KEY` — Claude for text chat (optional; or run `ant auth login`).
- `NVIDIA_API_KEY` — NVIDIA (build.nvidia.com) for text chat; set `NAMI_CHAT_PROVIDER=nvidia`. See docs/MODELS.md.
- No keys → offline mode: the app runs, Nami gives canned replies.

Avatar: put a `.vrm` file at `assets/avatars/nami.vrm`, or run
`python scripts/fetch_avatar.py` to download a CC0 placeholder, or use
Settings → Load .vrm file.

## Development

```bash
cd backend && uv sync --extra piper && uv run python -m nami   # API on 127.0.0.1:8765
cd frontend && npm install && npm run dev           # UI on localhost:5173 (proxies /api)
cd backend && uv run pytest                         # backend tests
cd frontend && npm test && npm run build            # frontend tests + type check
```

Layout: `backend/nami/` (personality, intelligence, voice, expression,
memory, telemetry, perception, tools), `frontend/src/` (ui, avatar, audio,
voice), `config/` (personality, character state, pricing), `docs/`.

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system design and data flow
- [docs/DECISIONS.md](docs/DECISIONS.md) — architecture decision records
- [docs/RESEARCH.md](docs/RESEARCH.md) — open-source and API evaluation
- [docs/API_PROVIDERS.md](docs/API_PROVIDERS.md) — providers, models, costs
- [docs/PRIVACY.md](docs/PRIVACY.md) — what is sent and stored
- [docs/TESTING.md](docs/TESTING.md) — test suites and manual checklist
- [docs/LAUNCH.md](docs/LAUNCH.md) — selling NAMI: accounts to create, test run, go live
- [docs/LICENSING.md](docs/LICENSING.md) — what the paid app may ship
- [packaging/README.md](packaging/README.md) · [website/README.md](website/README.md) — installer and sales site
- [ROADMAP.md](ROADMAP.md) — sprints and backlog · [CHANGELOG.md](CHANGELOG.md)

## Troubleshooting

- *"Can't reach the NAMI backend"* — start it (`scripts\run.ps1`) and keep
  that window open.
- *Call button greyed out* — `OPENAI_API_KEY` missing in `.env`; restart.
- *No mic prompt / permission denied* — Windows Settings → Privacy →
  Microphone → allow desktop apps / your browser.
- *Echo* — use headphones or keep speaker volume moderate; echo
  cancellation is on but laptop speakers can leak into the mic.
