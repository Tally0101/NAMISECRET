# What the paid app may ship (licences)

Checked 2026-12-13. `packaging/check_release.py` and `packaging/notices.py` enforce the rules
below on every build; the build fails if one is broken.

## Kept out of every public build

| Item | Why | How it's kept out |
|---|---|---|
| Avatar "ryoko 2" (`assets/avatars/nami.vrm`) | VRM meta: only the author may use it, personal non-profit, no redistribution, no modification | git-ignored; never in the PyInstaller data list; `*.vrm` blocked by check_release |
| Any `.vrm` / `.vrma` / `.fbx` (outfits, moves, rooms such as the friend's world) | Licences forbid redistribution or are unchecked | git-ignored; blocked by check_release. Players load their own in the packaged app (they live in the player's app-data folder) |
| Personal core files (`user_profile.json`, `shared_memories.json`, `conversation_history.json`) | Personal | git-ignored; the spec copies an explicit list of shared core files; blocked by check_release |
| Piper TTS (`piper-tts`, GPL-3.0) | Bundling GPL code into a closed paid app would force the whole app under GPL | Now an opt-in extra (`uv sync --extra piper`), used by the source checkout only. The packaged app's reply voice is the Windows voice or ElevenLabs. Blocked by check_release |
| PyAV (`av`) | Its wheels bundle FFmpeg built with x264/x265 (GPL) | faster-whisper only needs it for audio *files*; NAMI passes raw samples, so the build uninstalls PyAV and `packaging/stubs/av` stands in. Blocked by check_release |

So the public build's default avatar is the procedural (code-drawn, ours) Nami until a
properly licensed VRM exists. **To ship a real default avatar:** make or commission one whose
VRM meta allows commercial use and redistribution (in VRoid Studio: Export → set "Commercial
use: allow", "Redistribution: allow"), and use only VRoid parts/textures that allow it. Add it
to docs/ASSETS.md with its licence before it goes in the build.

## Shipped

- Our code; procedural avatar, rooms, props, moves and music stations (ours).
- `frontend/public/models/nami_mouth.glb`: made for Nami and provided by the owner (owner's asset).
- Open-source packages: every one is listed with its licence in `THIRD_PARTY_NOTICES.txt`
  (generated per build, installed next to the app). All are MIT / BSD / Apache-2.0 / MPL-2.0 /
  PSF / similar permissive licences; notices.py fails the build if a GPL package appears.
- The speech-to-text model (Whisper `base.en`, MIT) isn't shipped: it downloads on first use.

## Things to keep in mind (not code)

- **Piper voices**: the old default `en_US-hfc_female-medium` is trained on a CC BY-NC-SA dataset
  (non-commercial). Irrelevant to the packaged app (no Piper), but never use it in ads or videos.
- **NVIDIA free mode**: build.nvidia.com's free API is meant for trying models. Each player uses
  their own key under NVIDIA's terms; the paid plans never use NVIDIA's free endpoint.
- **Trademarks**: the website and store pages don't name games, consoles or other companies'
  characters. Screenshots must come from the public build (procedural avatar), not "ryoko 2".
- **AI provider terms** (OpenAI etc.): reselling access through the Plus/Gamer proxy is normal
  API use, but the provider's usage policies apply to NAMI's replies. Check the business terms
  of whichever provider holds `AI_API_KEY`.
