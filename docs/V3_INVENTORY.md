# NAMI v3.0 — inventory of what exists (2026-12-13)

Baseline before v3 work: git tag `v0.1.0`, archive `backups/NAMI-v0.1.0-before-v3.tar.gz`
in the project files. The v3 spec says "preserve all existing functionality". Everything
below still works after Sprint 1.

| v3 area | Already there | Sprint 1 added | Still missing |
|---|---|---|---|
| Character State Manager | Backend simulated-emotion engine (9 values, decay, caps) | Frontend `CharacterStore`: validated actions, consistency rules (gaming at the desk, no sleeping mid-sentence…), subscribers, action log. `/api/world` saves outfit/location/mode across launches | Tool-call entry point (sprint 8) |
| Body language | Director: blinks, gaze by phase, breathing, sway, head gestures (nod, tilt, shake, laugh, lean-in) | Layered system (posture → idle → gestures) with priorities, cooldowns and no back-to-back repeats. 10 body gestures and 4 idle moves on the VRM. Beat gestures while speaking | Sitting/lying postures (needs bedroom furniture, sprint 3), finger poses, VRMA clips |
| Facial expression | 12 emotions mapped to VRM expressions | 7 more emotions from master prompt v2.0 (playful, amused, sleepy, focused, annoyed, concerned, smug); face channels on gestures | Asymmetric smirk (model has no blend shape for it) |
| Mouth / lip sync | Amplitude lip sync on aa/oh/ee | 3D teeth and tongue from the user's pack, driven by the same lip sync | Viseme-accurate lip sync from Realtime audio timing |
| Personality | `config/nami_personality.md` | `nami_core/` from master prompt v2.0, hot-reloaded, with personal files git-ignored | Personality editor UI |
| Memory | SQLite turn log, export/delete UI | 20 user-provided shared memories (seeded, with provenance) | Retrieval, extraction, approval UI, ChatGPT import (migration sprint) |
| Wardrobe, bedroom interaction, music, pet, scrapbook, Chill Mode, gaming mode | Room is a static 3D scene (neon Y2K bedroom) | State fields and rules for all of them (outfit, location, music_playing, pet_activity, conversation_mode, gaming_mode) | All features themselves (sprints 2–7) |
| Voice customization | Voice/model/VAD via `.env` | `nami_core/voice_config.json` defaults | UI, per-mood delivery |
| Tools | — | Store actions are already validated and side-effect free (dry-runnable), ready to back tool calls | OpenAI tool schemas + confirmation (sprint 8) |
| Performance | Adaptive pixel ratio, paused when hidden | Body layers are allocation-light pure math; no new textures | Measure on the user's iGPU (D-4) |
