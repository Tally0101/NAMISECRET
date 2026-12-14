# Creator Workshop (idea 10)

## What's built (version 1: local files only)
Share outfits, moves, room layouts, room models and companions as one **`.namipack`** file.
Make one in 👗 → 🧰 Share → "Make a pack"; a friend opens it in the same tab. There is **no
online service, upload, gallery or payment** in this version.
Packs can also carry **mods** (game profiles, extra lines, sandboxed scripts): see docs/MODDING.md.

### Pack format (`nami_pack: 1`)
A zip file:
```
manifest.json
outfits/<name>.vrm        (outfit: whole-model VRM)
moves/<move>.vrma         (move: VRM Animation, replaces the built-in move of that name)
rooms/<name>/room.fbx     (room model + its .png/.jpg/.webp textures)
companions/<name>.vrm     (optional companion model)
```
`manifest.json`: `title`, `creator`, `description`, `licence` (`CC0-1.0`, `CC-BY-4.0`,
`CC-BY-SA-4.0`, `CC-BY-NC-4.0` or `NAMI-share`), `made_by_creator: true`, `items` (type, name,
file / textures / room + layout / companion profile) and `files` (path → sha256).
Room layouts and companion profiles are data inside the manifest (validated with the same
`DecorLayout` and `CompanionIn` models the app uses).

### Safety checks (`backend/nami/workshop.py`, run on import AND export)
- Size limits: pack ≤ 300 MB, unpacked ≤ 400 MB, one file ≤ 150 MB, ≤ 64 files, ≤ 32 items.
- Zip bombs: unpacked/packed ratio ≤ 200 for files over 1 MB; reads never trust header sizes.
- Paths: relative, `/` only, no `..`, `.`, drive letters, backslashes, NUL; at most 3 deep.
- No symlinks/special files, no password-protected entries, no duplicate names, no stray files.
- Only `.json .vrm .vrma .fbx .png .jpg .jpeg .webp`; each file checked by its first bytes
  (glTF, Kaydara FBX, PNG, JPEG, RIFF/WEBP). Executables/scripts/HTML are refused.
- sha256 of every file must match the manifest (catches tampering and damage).
- Models (.vrm/.vrma) may not point at outside files or web links (only embedded data).
- `.vrma` must declare `VRMC_vrm_animation`.
- **VRM licence check** (same reader as the character creator, `vrm_meta.py`): a .vrm goes in a
  pack only if its licence says *everyone* may use it **and** allows redistribution. Personal-only
  models (most VRoid Hub/BOOTH downloads, tally's own "ryoko 2" export) can never be packed or
  installed from a pack. Companions with such a model are shared as a profile only.
- Companions based on real people can't be shared.
- `.vrma` and `.fbx` files carry no licence data, so the creator must tick "I made everything in
  this pack (or have the rights to share it)"; the pack licence then applies.
- Inspect first, install second: opening a pack installs nothing. Moves and room layouts never
  replace yours unless you tick "replace"; outfits/room models get a free name (`-2`).
- Installed packs are listed with credit and can be removed: removal deletes exactly the files and
  companions that pack added (`data/workshop/installed.json`).
- Nothing from a pack is ever run: NAMI only loads models and data.

## Design only: online gallery and Steam Workshop (NOT built)
Nothing below exists yet. It needs the Steam build, the sales site and a moderation plan first.

### Own gallery (on the NAMI website)
- Upload = the same `.namipack`, checked server-side with the same `read_pack` rules, plus a
  virus scan and an image check of the preview picture before it's public.
- Every listing shows creator, licence, the model licence summary and a **Report** button
  (reasons: stolen/unlicensed, sexual or violent content against the model licence, real
  person without consent, broken file, other). Reported items are hidden after N reports until
  reviewed. Takedown requests (DMCA-style) go to one address with a 48 h response goal.
- Accounts needed to upload (rate-limited); downloads open the in-app inspect screen
  (deep link), never install silently.
- Paid creator items (later): creators set a price; NAMI keeps a share (to decide, e.g. 30% like
  stores), free items stay free, payouts via the payment provider's marketplace feature.
  Only cosmetics: never moods, friendship or advantages (fair-play rules in nami-business).

### Steam Workshop (Steam build only)
Checked in Steamworks docs (docs/RESEARCH.md): items are made with `ISteamUGC::CreateItem`, then
`StartItemUpdate` → `SetItemTitle/Description/Content/Preview/Visibility` → `SubmitItemUpdate`;
items stay hidden until the creator accepts the Steam Workshop Legal Agreement
(`m_bUserNeedsToAcceptWorkshopLegalAgreement`). Players subscribe; Steam downloads the folder and
`GetItemInstallInfo` gives its path. Plan:
- Upload the unpacked pack folder (manifest + files) as the item content.
- On `ItemInstalled_t`, run the same `read_pack`-style checks on the folder and show the inspect
  screen; never trust Steam content more than a file from a friend.
- Steam's own Report button and moderation apply; we add the licence check.
- Paid Workshop items need Valve's curated/microtransaction setup; treat as a later decision.

### Open questions for tally
- Revenue share percentage and whether paid items wait for the Steam build.
- Who moderates reports at launch (you, or a paid service).
- Whether `CC-BY-NC-4.0` packs may be shown in paid streams (the licence says no money-making).
