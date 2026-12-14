# Nami's skill book: getting better at games the more people play

Status: **phase 1 is built** (local learning, this PC only). Phases 2 and 3 (sharing between
players) are a design; nothing is sent anywhere yet. Decision record: ADR-042 in DECISIONS.md.

## The idea in one paragraph

Nami doesn't get smarter by retraining an AI model. She gets better the way a person keeps a
notebook: when she fails at something in Minecraft and then works out how to do it, she writes
down the steps that worked. Next time the same thing fails, she follows her notes. Once players
opt in, those notes (game moves only) can be pooled: the recipes that work for many different
players get sent back to everyone, so a brand-new Nami already knows what thousands of others
learned. This is the "skill library" idea from Voyager (Wang et al., 2023), changed so that a
skill is a list of Nami's existing safe commands instead of code, because NAMI never runs code
a model wrote.

## What a recipe is

```json
{"goal": "craft torch",
 "steps": [{"type": "collect", "block": "coal", "count": 6},
           {"type": "craft", "item": "stick", "count": 4},
           {"type": "craft", "item": "torch", "count": 4}],
 "situation": {"mode": "survival", "dim": "overworld", "pick": "wooden"},
 "wins": 3, "tries": 4}
```

- A **goal** is a `collect`, `craft`, `build` or `attack` command (the count doesn't matter).
- **Steps** come only from `collect`, `craft`, `build`, `attack` and `explore`. Commands that
  name a player (`follow`, `give`, `come`...) or a place (`goto`) can never be steps, so a recipe
  can't carry a name or coordinates.
- Every step is re-checked with `parse_do` (the same gate that model replies go through) when a
  recipe is saved, loaded, imported or replayed. The bot checks it again on its side.
- **Situation** is what decides whether a recipe works: game mode, dimension and best pickaxe.
- **wins / tries** count how often following the recipe actually ended with the goal done.
  Rating uses (wins + 1) / (tries + 2), so one lucky win doesn't look like 100%.

## Phase 1: she learns on your PC (built)

Code: `backend/nami/gaming/skills.py` (pure, clock injected, tested in
`tests/backend/test_skills.py`), wired into `gaming/minecraft.py`. Stored in
`data/mc_skills.json` (git-ignored, like all of `data/`).

1. **Learning.** When a goal fails ("missing materials for torch"), an attempt opens. Commands
   that work in the next 10 minutes become its steps (at most 6). When the same goal then works,
   steps + goal are saved as a recipe. "Verified" means the bot reported every step as done; we
   never take the model's word for it. Learning the same recipe again counts as another win.
   Automatic reflexes (fighting back when hit) are not lessons and aren't recorded.
2. **Remembering.** Every goal also keeps win/try counts per situation, so she can be told
   "collect diamond usually fails with a wooden pickaxe".
3. **Using it.**
   - Her game prompt gets a short "what you've learned" list (best recipe per goal, plus goals
     that keep failing). That makes her suggestions and commands better straight away.
   - When a goal fails and she has a trusted recipe for it (rating at least 0.5, same game
     mode), she replays it once, in order, and says so ("she knows this one"). While she
     follows a recipe her own reactions can't interrupt it; Tally always can. A recipe that
     stops working loses rating and stops being used.
   - Challenge games are left alone: no replays while a challenge is running.
4. **Control.** Minecraft panel → 📘 *What she learned*: every recipe with its record, forget
   one, forget all. The sharing checkbox is there but says "coming after launch", and the
   backend has no code path that sends anything (`SYNC_LIVE = False`, `sync()` raises).

What phase 1 does *not* do: invent new strategies, plan long chains (mining diamonds still needs
iron tools she can't smelt yet), or learn from other games. It makes her stop repeating the same
mistakes in your world.

## Phase 2: opted-in players share recipes (design)

### What gets uploaded
Only `SkillBook.export_shareable()`: her own recipes with at least 2 wins and rating ≥ 0.5,
shaped exactly like the JSON above. No recipe ids, times, player names, server addresses,
coordinates, chat, voice or screenshots exist in that format at all, so they can't leak by
accident. Uploads are tied to the licence key (PR 9's plans) only to rate-limit and to let a
player delete their uploads; the key is hashed server-side and never stored next to recipes in
the public table.

### Server (on the sales site from PR 9: Cloudflare Pages Functions + D1)

```sql
CREATE TABLE skill_recipes (
  id TEXT PRIMARY KEY,            -- sha256(goal + steps), same as the client
  goal TEXT NOT NULL, steps TEXT NOT NULL, situation TEXT NOT NULL,
  mc_major TEXT NOT NULL,         -- e.g. "1.21": recipes can differ between versions
  installs INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | published | blocked
  first_seen INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE skill_reports (      -- one row per (install, recipe); lets a player delete theirs
  install_hash TEXT NOT NULL, recipe_id TEXT NOT NULL, wins INTEGER, tries INTEGER, updated INTEGER,
  PRIMARY KEY (install_hash, recipe_id)
);
```

Endpoints: `POST /api/skills/report` (batch of up to 50 recipes), `GET /api/skills/pack?mc=1.21`
(the published set, cached at the edge), `DELETE /api/skills/mine`.

### Validation and anti-griefing
- **Same gate on the server.** The server runs the same checks as `SkillBook._validate`
  (closed command list, word-only arguments, no player/place fields, goal = last step, at most
  7 steps). Anything else is dropped, not stored.
- **Quorum.** A recipe is only published after **5 different installs** reported it working.
  One person (or one script) can't push a recipe to everyone.
- **Per-install caps.** One install counts at most once per recipe (the reports table key), at
  most 50 new recipes a day, and its own win/try numbers are capped at 20 per recipe, so a
  spammer can't inflate a rating.
- **Harmless by construction.** The worst a bad recipe can contain is a pointless but legal
  command, such as collecting dirt. Recipes can't chat, can't target players, can't move her to
  coordinates, can't use commands outside the bot's list, and the bot still refuses anything
  else. A bad recipe wastes a minute of her time; it can't grief anyone's world.
- **Sandbox replay (later).** Before publishing, a worker can replay the recipe on a throwaway
  test server and require it to work. The flying-squid test server can't craft, so this needs a
  real headless Minecraft server and is not part of the first release.
- **Block list.** A `blocked` status lets us pull a recipe from the pack within one refresh.

### Ranking
For each goal + situation + Minecraft version, rank by the Wilson lower bound of
`wins / tries` across installs (95%), then by installs. The pack holds the top 3 per goal.

### What comes back
`GET /api/skills/pack` returns at most ~500 recipes (a few tens of KB). The app downloads it at
most once a day and passes it through `SkillBook.import_shared()`, which validates every recipe
again and adds it as "shared" with a fresh 1/1 record, so it still has to work in *your* world
before she trusts it more than her own. Her own recipes always win ties.

## Phase 3: beyond recipes (ideas, not decided)
- Share the "usually fails" stats too, so she warns you before a doomed plan.
- New bot abilities (smelting, iron tools) make longer recipes possible; those come as normal
  code updates, never as downloaded code.
- Other games with a command interface could use the same notebook format.

## Privacy and consent (binding)
- Off by default. Turning sharing on is a visible checkbox in the Minecraft panel that says
  exactly what is sent ("game moves only"). Turning it off stops uploads at once.
- Only the recipe format above is ever sent. Chat, voice, memories, profile, names, server
  addresses and coordinates are not part of it.
- A player can delete everything they uploaded (`DELETE /api/skills/mine`) and see the local
  file at any time; "Forget all" wipes the local book.
- docs/PRIVACY.md lists this under "Minecraft skill book".

## Before phase 2 ships
- Tally's OK to build and deploy the endpoints on the sales site (nothing deployed yet).
- A real Minecraft test of phase 1 in Tally's world (version still unknown).
- Privacy policy text on the site that covers recipe sharing.
