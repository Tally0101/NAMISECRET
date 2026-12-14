# 3D assets and animations: what v3 needs, where it can come from, licences

Rule: nothing goes into the repo without a licence that allows it. Trademarked game,
console and anime designs (PS2, Silent Hill, Persona, Hello Kitty, Evangelion…) are never
copied. Rooms and props use original, look-alike-free art.

## In use now

| Asset | Source | Licence | Where |
|---|---|---|---|
| Nami avatar "ryoko 2" (VRM 1.0, VRoid) | The user's own model | VRM meta: only the author may use it, personal non-profit use, credit required, no redistribution, no modification | `assets/avatars/nami.vrm`, git-ignored, kept out of the tarball |
| Official Nami (`nami-official.vrm`, planned) | Re-export from VRoid Studio by the user, commercial settings | Must pass `nami.avatar_release` (VRM licence + parts list), see docs/NAMI_AVATAR.md | `assets/avatars/`, git-ignored; parts list committed |
| Mouth pack (teeth, tongue) | Made for Nami, provided by the user | The user's own asset | `frontend/public/models/nami_mouth.glb` |
| Gestures and idle moves | Written in code (`frontend/src/avatar/body.ts`), arm poses solved with IK against the avatar's arm lengths | Ours | — |
| Room, props, neon signs | Procedural three.js geometry | Ours | `frontend/src/avatar/room.ts` |
| Beach, café, arcade rooms | Procedural three.js geometry and canvas textures | Ours | `frontend/src/avatar/rooms/` |
| Decorating items, pets (cat, robot) | Procedural primitives | Ours | `frontend/src/avatar/decor.ts`, `pets.ts` |
| Moves (dance, groove, victory, sulk, twirl, bow, pet) | Keyframed in code | Ours | `frontend/src/avatar/moves.ts` |
| Outfit colour looks | Runtime tints of the user's model | Ours (model untouched) | `frontend/src/avatar/outfits.ts` |
| "Hey Nami" wake-word model | Trained by a developer with livekit-wakeword (docs/WAKE_WORD.md); not in the repo yet | Apache-2.0 runtime/encoders; training-speech terms to confirm before selling | `assets/wake/hey_nami.onnx` |

| Nami's voice (calls, text replies) | Not recorded yet: an adult voice actor under a written AI-voice contract (docs/VOICE.md) | Contract reference goes in `nami_core/voice_config.json` → `own_voice.licence.contract_ref`; add the voice here when signed | OpenAI custom voice + ElevenLabs clone (account owner's accounts) |
| Kokoro voices (optional free voice) | Kokoro-82M via kokoro-onnx release model-files-v1.0 | Weights Apache-2.0; espeak-ng phonemiser GPL-3.0, so a user-installed extra, not bundled | `data/voices/kokoro/` (downloaded on request) |
| Optional `.vrma` moves, outfit `.vrm` files | Supplied by the user | Per file: list each one here before shipping | `assets/animations/`, `assets/avatars/outfits/` (git-ignored) |

## Needed for later sprints

| Need (sprint) | Candidates | Licence notes |
|---|---|---|
| Body animation clips: sit, lie down, walk to bed, typing, gaming with controller (2–4) | **Quaternius Universal Animation Library 1 & 2** (quaternius.com) | CC0: free to use and ship. Retarget to VRM with `@pixiv/three-vrm-animation` (MIT, 3.6.1 checked) or Blender |
| | VRoid Hub / BOOTH `.vrma` packs | Per item: read each licence; many forbid redistribution, so ship only if allowed |
| | Mixamo | Adobe terms: use in your app is OK, redistributing raw files isn't. Only bake into builds, never commit the FBX files |
| Outfits (2) | VRoid Studio outfit textures made by the user; BOOTH VRoid outfits | User-made outfits are fine. BOOTH items are per-licence (many personal-use only) |
| Furniture: bed, desk, beanbag, chair (3) | Kenney Furniture Kit, Quaternius furniture | Both CC0 |
| Cat for the pet (5) | Quaternius animals (CC0) or original low-poly cat | CC0. The "fat chaotic black cat" can be a re-proportioned CC0 base |
| Music for the music player (4) | Built-in stations are generated live by our own code (frontend/src/everyday/stations.ts): original, no licence needed. The user's own tracks play locally and are never bundled. Free Music Archive CC-BY/CC0 later | Show attribution for CC-BY tracks in the player |
| Sound effects (4–6) | Kenney audio packs; freesound.org CC0 | Check each freesound file (CC0 vs CC-BY) |

The Mixamo, BOOTH and VRoid licences were read from their store pages in Sprint 0.
Check them again for each file before it's committed.
