# Nami's 3D mouth pack

`frontend/public/models/nami_mouth.glb` holds stylized upper teeth, lower teeth and a tongue,
made for Nami's avatar and provided by the project owner (original pack notes in
`PACK_README.txt`). The OBJ copies from the pack aren't needed by the app and aren't kept.

How the app uses it (`frontend/src/avatar/mouthRig.ts`):

- The VRM file is never modified. The pack is attached at runtime.
- The fit is measured from the avatar's own `aa` mouth shape: where the lips meet, how wide
  the mouth is, and how far the lower lip drops for each expression. Any VRM with an `aa`
  shape gets a fit; one without it keeps its built-in mouth.
- Upper teeth follow the head bone. Lower teeth and tongue drop with the lower lip, driven by
  the live expression weights, so lip sync drives them with no extra wiring.
- When the lips close, the teeth ease back so they never poke through.
- Tuning (metres) is `DEFAULT_TUNING` in `mouthRig.ts`. To try values live in the browser
  console: `namiStage.debug.mouth.retune({ back: 0.003 })`, and
  `namiStage.debug.setMouth({open:1, aa:1, oh:0, ee:0})` to hold a mouth shape (`null` releases it).
