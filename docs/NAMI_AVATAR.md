# The official Nami avatar (the one we can sell)

The paid build can only ship a model whose licence allows it. Today's Nami ("ryoko 2",
`assets/avatars/nami.vrm`) says *only the author may use it, personal non-profit, no
redistribution*, so the paid build falls back to the code-drawn Nami. This page is how we get a
real Nami into it.

## The short answer

**Make her yourself in VRoid Studio, from VRoid's own presets plus anything you paint, and export
her with commercial use allowed.** That is free, she stays original (nobody else has her), and
VRoid's guidelines let anyone sell or use commercially "any mesh, texture, or preset item"
made in VRoid Studio, as long as no item shows special licence terms
([VRoid Studio guidelines](https://vroid.com/en/studio/guidelines), read 2026-12-13).

Because tally made "ryoko 2", the quickest path is to check her parts and re-export her: if every
part is a VRoid preset or self-made, only the export settings were holding her back.

What the checker found in today's `nami.vrm` (2026-12-13): VRoid Studio 2.17.1 export, author
tally, blocked only by its settings (*only the author*, *personal non-profit*) plus the missing
parts list. Its materials use VRoid's standard item names (body, face, eyes, hair, `Tops_01`,
`Onepiece_00`, `Shoes_01`), so nothing in the file points to a bought item. Bought VRoid items
use the same naming, though, so tally still has to confirm each part in step 2.

## The options

| Option | Cost | Can we sell it? | Notes |
|---|---|---|---|
| **A. Re-export "ryoko 2" from VRoid with new licence settings** | Free, ~15 min | Yes, if every part is a VRoid preset or self-made | Recommended first step. BOOTH parts block it unless their licence allows use in a sold app |
| **B. Build a fresh Nami in VRoid from presets only** | Free, an evening | Yes | Fallback if ryoko 2 uses parts we can't clear |
| C. Commission an artist (BOOTH / VGen / Skeb) | Paid; prices vary a lot by artist, get quotes | Yes, with a contract giving commercial rights | Best look; ask for a commercial licence that allows bundling in an app |
| D. Download a free VRoid Hub / BOOTH model | Free | Rarely | Only if its terms say commercial use by a corporation **and** redistribution are allowed. Most free models are personal-use only, and she wouldn't be unique to NAMI |
| E. Procedural / CC0 parts built in code | Free | Yes | The code-drawn Nami already exists; it's the fallback, not the star |

"Free VRoid model as the base": the best free base is VRoid Studio's **own new-avatar base** and
presets (option B). Those are pixiv's content, not CC0, but VRoid's guidelines allow commercial
use of what you export. A downloaded model from VRoid Hub is someone else's work and almost never
allows being bundled in an app you sell.

One VRoid rule to keep: NAMI must not become a tool that *outputs* new 3D models or avatar files
built from VRoid meshes (that needs a separate pixiv licence). Showing her, tinting her outfit at
runtime and animating her are fine; never add an "export her as a .vrm" button.

## Steps in VRoid Studio (tally)

1. Open VRoid Studio and load the "ryoko 2" project (or start a new avatar for option B).
2. **Check every part.** Go through Face, Hairstyle, Body, Outfit and Accessories. For each item,
   note where it came from:
   - a preset that was already in VRoid Studio: fine;
   - something you painted or drew yourself: fine;
   - something from BOOTH or another site (for example the DOLLHOUSE tee or the Xwear pieces):
     open its store page and check it says commercial use and use in apps/games are allowed.
     If not, swap it for a preset or your own texture.
3. Click the **Export** icon (top right) → **Export as VRM**. Reduce polygons/materials only if you
   want her lighter for integrated GPUs, then click **Export**.
4. Choose **VRM 1.0**. Fill in:
   - **Avatar name:** Nami
   - **Creator / author:** tally (or your business name)
   - **Who can use this avatar (avatar permission):** *Only separately licensed persons*
     (players are licensed through NAMI's terms). *Everyone* also passes the check, but then anyone
     could use her as their own VTuber avatar.
   - **Commercial use:** *Corporation* if a company sells NAMI, otherwise *Personal profit*.
     Never *Personal non-profit*.
   - **Other license URL:** your NAMI terms page (e.g. `https://<your-domain>/terms`).
   - **Redistribution:** not allowed. **Modification:** not allowed. **Credit:** your choice.
   - Violence / sexual content: leave off.
5. Save as `nami-official.vrm` and put it in `Documents\NAMI\assets\avatars\` (dev) or the build's
   avatars folder. NAMI now loads it first, ahead of your personal `nami.vrm`.
6. Make the parts list and check it:

   ```
   cd backend
   uv run python -m nami.avatar_release --template ../assets/avatars/nami-official.vrm
   ```

   Open `assets/avatars/nami-official.parts.json`, write one entry per part (`source` is
   `vroid-preset`, `self-made`, `cc0`, `purchased` or `commissioned`; bought, CC0 and commissioned
   parts need a `url`), and set `commercial_ok` to `true` only after reading that part's licence.
   Then:

   ```
   uv run python -m nami.avatar_release ../assets/avatars/nami-official.vrm
   ```

   It prints `ok, can ship in the paid build` or the exact reasons it can't. Re-exporting changes
   the file, so run `--template` again (it refuses to overwrite: update the `sha256` line instead).

The labels in VRoid's export dialog may be worded slightly differently between versions. The
checker reads the actual file, so if it passes, the settings are right.

## What the check enforces

`backend/nami/avatar_release.py` (tests: `tests/backend/test_avatar_release.py`):

- the file is a VRM with an author;
- avatar permission is not "only the author";
- commercial use is personal profit or corporation (VRM 0.x: "Allow");
- a licence URL is set when only licensed people may use her;
- a `nami-official.parts.json` next to it matches this exact export (sha256) and every part has
  a known source, a URL where needed, and `commercial_ok: true`.

`nami.vrm`, `*.vrm` and the official model stay git-ignored. The parts list is safe to commit.

## Release build

The release gate in the packaging work (PR 9, `packaging/check_release.py`) blocks every `.vrm`.
When both are on main, it should allow exactly `avatars/nami-official.vrm` when
`nami.avatar_release.check()` passes, and keep blocking every other model.
