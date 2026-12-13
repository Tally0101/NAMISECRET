# Hand-made moves (.vrma)

Nami's moves (dance, groove, victory, sulk, spin, bow, pet, plus the gestures wave,
cheer, shrug...) are built in as procedural keyframes (`frontend/src/avatar/moves.ts`).

To use a hand-made or motion-captured version instead, put a VRM Animation file named
after the move here, e.g. `dance.vrma` or `victory.vrma`, and restart NAMI. It replaces
the built-in move of the same name for VRM avatars. Any other name shows up in the Moves
tab of the 👗 panel too.

Make them in Blender (VRM add-on, "Export VRM Animation") or VRoid/other mocap tools.

**Licensing:** only add files you made or whose license allows use in a paid app if
NAMI will be sold. Note each file's source and license in docs/ASSET_LICENSES.md.
`.vrma` files here are git-ignored so personal-use-only files never get committed.
