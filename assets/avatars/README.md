# Avatars

Put `.vrm` files here. NAMI loads `nami.vrm` automatically (or the first `.vrm`
it finds). Without one, a built-in placeholder Nami is shown.

`.vrm` files are git-ignored because each model has its own licence. Check the
licence in the model's VRM metadata (or where you downloaded it) before you
redistribute it or ship it in a build.

Quick placeholder: `python scripts/fetch_avatar.py` downloads a CC0 avatar from
the 100Avatars collection (Polygonal Mind) via the open-source-avatars registry.
For the real Nami, a custom model made in VRoid Studio or commissioned is the
plan (see ROADMAP.md, Sprint 4).

## Current default

`nami.vrm` = "ryoko 2" by tally (VRM 1.0, made in VRoid). Licence metadata:
only the author may use it as an avatar, personal non-profit use, credit
required, **no redistribution, no modification**. Keep it out of git and out
of any public build; the author can change these terms in VRoid if needed.
