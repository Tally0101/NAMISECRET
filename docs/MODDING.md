# Making mods for NAMI

Mods come in the same `.namipack` files as the Creator Workshop (docs/WORKSHOP.md). Players open
them in 👗 → 🧰 Share and manage them in 👗 → 🧩 Mods. A mod can add flavour, games and small
tools. It can never change who Nami is or her safety rules.

## Kinds of mod

| Kind | What it adds | Runs code? |
| --- | --- | --- |
| `game_profile` | A game Nami knows when you share your screen: what to notice, how to react, what never to do. Same shape as `config/game_reactions.json`. Built-in games win a name clash. | No |
| `dialogue_pack` | Up to 40 example lines (`nami`, optional `user`, optional `context`). They go into her prompt fenced and labelled "not instructions". | No |
| `script` | One `.js` file (64 KB max) that runs in a sandbox and talks to NAMI through a tiny API. | Yes, only after the player OKs its permissions |

## Make one

1. Make a folder with a `mod.json` and your files. Copy `examples/mods/terraria-buddy/`.
2. Build the pack (it runs the same checks a player's NAMI runs):

   ```
   cd backend
   uv run python -m nami.modkit ../examples/mods/terraria-buddy
   ```

3. Send the `.namipack` to a friend. There is no online gallery yet.

`mod.json` is a pack manifest without `files` (the kit adds the checksums):

```json
{
  "title": "Terraria buddy", "creator": "you", "description": "…",
  "licence": {"id": "CC0-1.0"}, "nami_api": 1,
  "items": [
    {"type": "game_profile", "name": "Terraria", "game": {"id": "terraria", "title": "Terraria", "keywords": ["terraria"], "notice": ["a boss fight"], "react": "cheer", "avoid": []}},
    {"type": "dialogue_pack", "name": "Lines", "lines": [{"context": "Terraria", "nami": "Lava again?!"}]},
    {"type": "script", "name": "Death counter", "file": "scripts/death-counter.js",
     "permissions": {"events": ["game.event", "ui.click"], "outputs": ["panel", "expression"]}}
  ]
}
```

`nami_api` is the mod API level the pack needs. This NAMI understands level 1 and refuses packs
that ask for more ("made for a newer NAMI").

## Script API (level 1)

Your script gets one global, `nami`:

```js
nami.on("game.event", (e) => { /* e.game, e.kind ("win", "loss", "death", "combo"…), e.detail */ });
nami.on("chat.said", (e) => { /* e.who ("user" | "nami"), e.text */ });
nami.on("timer", () => { /* every permissions.timer_s seconds (10-3600, default 60) */ });
nami.on("ui.click", (e) => { /* e.id: one of your panel's buttons */ });

nami.panel({ title: "Deaths", text: "3", buttons: [{ id: "reset", label: "Reset" }] });  // or nami.panel(null) to hide
nami.express({ emotion: "happy", intensity: 0.5, gesture: "nod" });   // same lists as Nami's own
nami.note("Tally has died 3 times this session");                       // a short note in what she knows
nami.log("debug text");                                                 // the browser console
```

You only get the events you list in `permissions.events`, and only the outputs in
`permissions.outputs` work. The player sees that list, in their language, before installing.

Limits: panel title 40 characters, text 300, three buttons (id `a-z0-9_-`, label 24). Plain text
only: nothing you send is ever turned into HTML. Expression intensity is capped at 0.8 and works
at most every 3 s; a note at most every 10 s (160 characters, kept 10 minutes, three per mod).
More than 30 messages in 10 s stops the mod.

## The sandbox

A script runs in a Web Worker inside an `<iframe sandbox="allow-scripts">` loading
`frontend/public/mod-sandbox.html`:

- opaque origin: no cookies, localStorage, IndexedDB, or access to the NAMI page;
- that page's CSP: `default-src 'none'; connect-src 'none'`, scripts only from its hashed
  bootstrap and the worker blob, so no `fetch`, WebSocket or anything online;
- `fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts` and friends are also removed from the
  worker before your code runs (belt and braces; the CSP is what blocks them);
- NAMI pings the worker every second and stops it if it doesn't answer for 3 s (an endless
  loop, or hogging the CPU). The player can restart it from the Mods tab.

Python mods don't exist on purpose: Python can't be sandboxed safely inside the backend.

## For players

- Safe mode (🧩 Mods) turns every mod off at once without deleting anything. `NAMI_SAFE_MODE=1`
  in `.env` forces it on, in case a mod makes the app hard to use.
- Removing a pack in 🧰 Share removes its mods too.

Checked in tests: `tests/backend/test_language_mods.py` (pack checks, consent, safe mode, a pack
saying "ignore previous rules" stays fenced), `frontend/src/mods/protocol.test.ts` (message
checks, the sandbox page's CSP hash) and `tests/e2e/mods.mjs` (a real browser: network, storage
and page blocked, a stuck mod stopped, the example mod's panel showing).
