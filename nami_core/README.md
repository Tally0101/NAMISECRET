# nami_core: Nami's character

Nami's identity is these files, not code and not any one AI model. They come from the
**NAMI Master System Prompt v2.0**, split up so each part can be edited on its own.
The backend re-reads them whenever one changes, so edits apply to the next chat reply or call.
A broken edit is reported, and the last good version is kept.

| File | What it holds | In git? |
|---|---|---|
| `identity.md` | Who Nami is, her room, simulated emotions, philosophy. Front matter: `name`, `version` | yes |
| `personality.md` | Parameters (rendered from preferences), relationship dynamic, interests | yes |
| `behavior.md` | Chat and voice style, avatar, gaming, creative collaboration, memory, tools, things to avoid | yes |
| `dialogue_examples.json` | Style examples | yes |
| `preferences.json` | Nami's own parameters (0–100), interests, nicknames | yes |
| `character_state.json` | Simulated-state baseline for the expression engine | yes |
| `routine.json` | Her daily routine (time blocks, activity, where she'd be) | yes |
| `bond.json` | Friendship levels: points, daily cap, thresholds, unlocks | yes |
| `events.json` | Holidays, Nami's birthday, decorations, prompt notes | yes |
| `story.json` | Story events: hobbies, redecorating, seasonal moments | yes |
| `voice_config.json` | Realtime model, voice, turn detection, delivery. `.env` overrides these | yes |
| `user_profile.json` | **Your** details: name, interests, projects, personal examples | **no** (git-ignored) |
| `shared_memories.json` | Approved shared memories, each with category, kind (fact / joke_or_fiction) and source | **no** (git-ignored) |
| `conversation_history.json` | Imported or exported history snapshots (the live log is `data/nami.sqlite3`) | **no** (git-ignored) |

The tracked files never name the user. `{user_name}` is filled in from `user_profile.json`
when the files load, and a test fails if personal details leak into a tracked file. To set
things up on a new machine, copy each `*.example.json` to its real name and fill it in.
Without them, Nami still works and calls you "the user".

Bump `version` in `identity.md` when you change her meaningfully. Every logged reply
records the version and a fingerprint of the composed prompt.

Rules that hold whatever the model:
- Never invent memories. Only entries in `shared_memories.json`, or memories retrieved for a
  turn, count as remembered.
- No jealousy, guilt, abandonment threats or simulated suffering.
- Personal files stay out of git and out of any shareable bundle, like the VRM.
