/**
 * Hand-made full-body moves (feature 14): dances, victory, sulk, a twirl for
 * outfit changes, a bow, and crouching to pet her pet. Keyframed bone poses in
 * the same format as the gestures in body.ts, so they blend with the rest of her
 * body language and work on any VRM. A .vrma file with the same name in
 * assets/animations replaces the procedural version (see vrmaLibrary.ts).
 *
 * Conventions (same as body.ts): Euler XYZ radians on VRM normalized bones, the
 * model faces +Z, her left is +X. Poses are written for the left side and
 * mirrored. `drop` lowers the hips (metres; negative = a hop off the floor).
 */
import type { BoneName, BonePose, Clip, Key, Vec3 } from "./body";

const FLIP: Partial<Record<BoneName, BoneName>> = {
  leftShoulder: "rightShoulder", leftUpperArm: "rightUpperArm", leftLowerArm: "rightLowerArm", leftHand: "rightHand",
  rightShoulder: "leftShoulder", rightUpperArm: "leftUpperArm", rightLowerArm: "leftLowerArm", rightHand: "leftHand",
  leftUpperLeg: "rightUpperLeg", leftLowerLeg: "rightLowerLeg", rightUpperLeg: "leftUpperLeg", rightLowerLeg: "leftLowerLeg",
};
/** Mirror across her centre plane (left <-> right; y and z rotations flip). */
export function flip(p: BonePose): BonePose {
  const out: BonePose = {};
  for (const [k, v] of Object.entries(p) as [BoneName, Vec3][]) out[FLIP[k] ?? k] = [v[0], -v[1], -v[2]];
  return out;
}
const both = (left: BonePose): BonePose => ({ ...left, ...flip(left) });
const join = (...ps: BonePose[]): BonePose => Object.assign({}, ...ps);

// ---- left-arm building blocks (mirrored with flip()) -------------------------
const ARM_DOWN: BonePose = { leftUpperArm: [0.1, 0, -1.2], leftLowerArm: [0, 0, -0.25], leftHand: [0, 0, 0] };
const ARM_UP_V: BonePose = { leftUpperArm: [0, 0, 0.75], leftLowerArm: [0, 0, 0.05], leftHand: [0, 0, 0.2] };
const ARM_OUT: BonePose = { leftUpperArm: [0, -0.15, -0.1], leftLowerArm: [0, -0.15, 0], leftHand: [0, 0, 0.15] };
/** Forearm up beside the head, hand open (idol "kira" pose). */
const ARM_CHEEK: BonePose = { leftUpperArm: [-0.62, -0.59, -1.31], leftLowerArm: [0, -2.3, 0], leftHand: [0, 0.3, 0.3] };
/** Fist pumped up (from the cheer gesture). */
const FIST_UP: BonePose = { leftUpperArm: [-0.71, -0.68, 0.74], leftLowerArm: [0, -1.05, 0.04], leftHand: [0, 0.47, 0.24] };
const FIST_DOWN: BonePose = { leftUpperArm: [-1.09, -0.19, 0.03], leftLowerArm: [0, -1.86, 0.06], leftHand: [0, 0.45, 0.41] };
/** Relaxed arm held a little away from the body (the "other" arm in one-armed poses). */
const HAND_HIP: BonePose = { leftUpperArm: [0.1, 0.1, -1.0], leftLowerArm: [0, -0.35, -0.2], leftHand: [0, 0, 0.2] };
/** Arm across the chest (both together = crossed arms). */
const ARM_CROSS: BonePose = { leftUpperArm: [-0.2, -0.75, -1.0], leftLowerArm: [0, -2.0, 0], leftHand: [0, 0, 0] };
/** Reaching forward and down (petting something on the floor in front). */
const ARM_PAT: BonePose = { leftUpperArm: [0, -1.1, -0.85], leftLowerArm: [0, -0.35, 0], leftHand: [0, 0, -0.3] };
/** Forearm forward with a loose wrist (clap / hands together in front). */
const ARM_CLAP: BonePose = { leftUpperArm: [-0.19, -0.35, -1.2], leftLowerArm: [0, -1.75, 0], leftHand: [0, -0.4, 0] };

// ---- legs and hips --------------------------------------------------------
/** Both knees bent by `a` radians (hips drop by about leg length x (1 - cos a)). */
const knees = (a: number, side: "both" | "left" | "right" = "both"): BonePose => {
  const l: BonePose = { leftUpperLeg: [-a, 0, 0], leftLowerLeg: [a * 2, 0, 0] };
  return side === "both" ? both(l) : side === "left" ? l : flip(l);
};
const dropFor = (a: number) => 0.82 * (1 - Math.cos(a));
const hips = (twist: number, sway: number): BonePose => ({ hips: [0, twist, sway], spine: [0, -twist * 0.5, -sway * 1.4] });

const HAND_HIP_R = flip(HAND_HIP);
const key = (t: number, bones: BonePose, extra: Omit<Key, "t" | "bones"> = {}): Key => ({ t, bones, ...extra });

// ---- dances: built beat by beat ----------------------------------------------

/** One beat of a move: bones plus optional head/face/drop. */
interface Beat { bones: BonePose; drop?: number; head?: Key["head"]; face?: Key["face"]; gaze?: Key["gaze"] }

/** Lay beats out evenly over a clip (each beat lands at its slot; the clip eases in/out). */
function beats(list: Beat[], lead = 0.05, tail = 0.06): Key[] {
  const span = 1 - lead - tail;
  return list.map((b, i) => key(lead + (span * (i + 0.5)) / list.length, b.bones, {
    drop: b.drop, head: b.head, face: b.face, gaze: b.gaze,
  }));
}

const BOUNCE = dropFor(0.32);

/** Upbeat idol dance: side steps with arm points, claps, a "kira" pose and a finish. */
function idolDance(): Key[] {
  const L = (p: BonePose) => p, R = flip;
  const list: Beat[] = [];
  // 4 x (point up on each side with a hip sway and a bounce)
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? 1 : -1;
    const side = s > 0 ? L : R;
    list.push({ bones: join(both(ARM_DOWN), side(ARM_UP_V), side(knees(0.1, "left")), hips(0.12 * s, 0.07 * s)),
      drop: 0.01, head: { roll: 0.12 * s, pitch: -0.05 }, face: { happy: 0.6 }, gaze: { x: 0.2 * s, y: 0.2 } });
    list.push({ bones: join(both(ARM_DOWN), knees(0.32), hips(0.06 * s, 0.03 * s)), drop: BOUNCE, face: { happy: 0.5 } });
  }
  // claps in front, bouncing
  for (let i = 0; i < 4; i++) {
    list.push({ bones: join(both(ARM_CLAP), knees(i % 2 ? 0.3 : 0.08), hips(0, i % 2 ? 0.04 : -0.04)),
      drop: i % 2 ? dropFor(0.3) : 0.005, head: { roll: i % 2 ? 0.08 : -0.08 }, face: { happy: 0.75 } });
  }
  // rolling arms out wide and back, swaying
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? 1 : -1;
    list.push({ bones: join(both(ARM_OUT), hips(0.18 * s, 0.09 * s), knees(0.18)), drop: dropFor(0.18),
      head: { roll: -0.1 * s, yaw: 0.15 * s }, face: { happy: 0.65 } });
  }
  // kira pose each side, then both arms up
  list.push({ bones: join(L(ARM_CHEEK), R(HAND_HIP), hips(0.2, 0.08), knees(0.15, "right")), drop: 0.02,
    head: { roll: 0.2, pitch: 0.05 }, face: { happy: 1 } });
  list.push({ bones: join(R(ARM_CHEEK), L(HAND_HIP), hips(-0.2, -0.08), knees(0.15, "left")), drop: 0.02,
    head: { roll: -0.2, pitch: 0.05 }, face: { happy: 1 } });
  list.push({ bones: join(both(ARM_DOWN), knees(0.4)), drop: dropFor(0.4), face: { happy: 0.6 } });
  list.push({ bones: join(both(ARM_UP_V)), drop: -0.03, head: { pitch: -0.15 }, face: { happy: 1 }, gaze: { x: 0, y: 0.3 } });
  return beats(list);
}

/** Laid-back groove: shoulder rolls, hip sways and a little shuffle. */
function groove(): Key[] {
  const list: Beat[] = [];
  for (let i = 0; i < 12; i++) {
    const s = i % 2 ? 1 : -1;
    const arms = i < 6
      ? join(flip(FIST_DOWN), FIST_DOWN, { leftShoulder: [0, 0, s > 0 ? 0.12 : 0], rightShoulder: [0, 0, s < 0 ? -0.12 : 0] })
      : join(both(ARM_DOWN), s > 0 ? ARM_OUT : flip(ARM_OUT));
    list.push({ bones: join(arms, hips(0.1 * s, 0.1 * s), knees(0.22, s > 0 ? "right" : "left")),
      drop: dropFor(0.12), head: { roll: 0.1 * s, pitch: 0.05 * (i % 3 === 0 ? 1 : -1) }, face: { happy: 0.45, relaxed: 0.4 } });
  }
  return beats(list);
}

// ---- the clip list -----------------------------------------------------------

export const MOVES: Record<string, Clip> = {
  dance: { name: "dance", duration: 8.5, priority: 4, cooldown: 2, fade: 0.4, keys: idolDance() },
  groove: { name: "groove", duration: 7.0, priority: 4, cooldown: 2, fade: 0.5, keys: groove() },
  victory: {
    name: "victory", duration: 3.2, priority: 4, cooldown: 4, fade: 0.2,
    keys: [
      key(0.12, join(both(ARM_DOWN), knees(0.45)), { drop: dropFor(0.45), face: { happy: 0.8 }, head: { pitch: 0.1 } }),
      key(0.26, join(both(ARM_UP_V)), { drop: -0.07, face: { happy: 1, surprised: 0.2 }, head: { pitch: -0.15 }, gaze: { x: 0, y: 0.3 } }),
      key(0.38, join(both(ARM_UP_V), knees(0.25)), { drop: dropFor(0.25), face: { happy: 1 } }),
      key(0.5, join(FIST_DOWN, flip(HAND_HIP)), { face: { happy: 1 } }),
      key(0.6, join(FIST_UP, flip(HAND_HIP)), { face: { happy: 1 } }),
      key(0.7, join(FIST_DOWN, flip(HAND_HIP)), { face: { happy: 1 } }),
      key(0.86, join(ARM_CHEEK, flip(HAND_HIP), hips(0.15, 0.06)), { head: { roll: 0.18 }, face: { happy: 1 } }),
    ],
  },
  sulk: {
    name: "sulk", duration: 4.2, priority: 4, cooldown: 6, fade: 0.45,
    keys: [
      key(0.2, join(both(ARM_CROSS), { spine: [0.12, 0, 0], leftShoulder: [0, 0, -0.08], rightShoulder: [0, 0, 0.08] }),
        { head: { pitch: 0.28, roll: 0.05 }, face: { sad: 0.5, angry: 0.25 }, gaze: { x: -0.3, y: -0.5 }, lean: -0.2 }),
      key(0.55, join(both(ARM_CROSS), { spine: [0.1, 0.1, 0], hips: [0, 0.15, 0] }),
        { head: { pitch: 0.15, yaw: -0.5 }, face: { angry: 0.45, sad: 0.2 }, gaze: { x: -0.6, y: 0 } }),
      key(0.8, join(both(ARM_CROSS), { spine: [0.1, 0.1, 0], hips: [0, 0.15, 0] }),
        { head: { pitch: 0.1, yaw: -0.55, roll: -0.08 }, face: { angry: 0.35, sad: 0.25, blush: 0.3 }, gaze: { x: -0.2, y: 0 } }),
    ],
  },
  spin: {
    // a full twirl on the spot (outfit changes); arms open out with the turn
    name: "spin", duration: 1.8, priority: 4, cooldown: 1, fade: 0.15,
    keys: [
      key(0.15, join(both(ARM_DOWN), knees(0.2)), { drop: dropFor(0.2), face: { happy: 0.6 } }),
      key(0.4, join(both(ARM_OUT), { hips: [0, Math.PI * 0.8, 0] }), { drop: -0.01, face: { happy: 0.8 } }),
      key(0.65, join(both(ARM_OUT), { hips: [0, Math.PI * 1.6, 0] }), { face: { happy: 0.8 } }),
      key(0.85, join(ARM_CHEEK, flip(HAND_HIP), { hips: [0, Math.PI * 2, 0] }), { head: { roll: 0.15 }, face: { happy: 1 } }),
    ],
  },
  bow: {
    name: "bow", duration: 2.2, priority: 3, cooldown: 4, fade: 0.3,
    keys: [
      key(0.45, join(both({ leftUpperArm: [0.1, -0.35, -1.25], leftLowerArm: [0, -0.6, 0] }), { spine: [0.45, 0, 0], chest: [0.2, 0, 0], hips: [0.15, 0, 0] }),
        { head: { pitch: 0.2 }, gaze: { x: 0, y: -0.4 }, face: { relaxed: 0.4, happy: 0.3 } }),
      key(0.65, join(both({ leftUpperArm: [0.1, -0.35, -1.25], leftLowerArm: [0, -0.6, 0] }), { spine: [0.45, 0, 0], chest: [0.2, 0, 0], hips: [0.15, 0, 0] }),
        { head: { pitch: 0.2 }, face: { happy: 0.5 } }),
    ],
  },
  pet: {
    // bend at the waist (knees only a little, so the skirt stays put) and pat something small in front
    name: "pet", duration: 3.6, priority: 3, cooldown: 2, fade: 0.4,
    keys: [0.25, 0.4, 0.55, 0.7].map((t, i) => key(t, join(
      ARM_PAT, i % 2 ? { leftLowerArm: [0, -0.15, 0], leftHand: [0, 0, -0.55] } : {},
      HAND_HIP_R, knees(0.28), { spine: [0.42, 0, 0], chest: [0.22, 0, 0] }),
    { drop: dropFor(0.28), head: { pitch: 0.3, roll: i === 2 ? 0.1 : 0 }, gaze: { x: 0, y: -0.7 }, face: { happy: 0.7 + i * 0.1, blush: i === 3 ? 0.3 : 0 } })),
  },
};

/** Moves the AI may ask for (also in lib/types.ts GESTURES and backend Gesture). */
export const MOVE_GESTURES = ["dance", "victory", "sulk", "spin", "bow"] as const;
/** Every move clip, for the Moves menu. */
export const MOVE_NAMES = Object.keys(MOVES);
export const MOVE_LABELS: Record<string, string> = {
  dance: "💃 idol dance", groove: "🎶 groove", victory: "🏆 victory", sulk: "😤 sulk",
  spin: "🌀 twirl", bow: "🙇 bow", pet: "🐾 pet",
};

// ---- photo mode poses (held still while you frame the shot) -------------------

/** A held pose for photo mode: bones (from the same building blocks as the moves) plus a little head tilt. */
export interface PhotoPose { label: string; bones: BonePose; head?: { pitch?: number; yaw?: number; roll?: number } }

export const PHOTO_POSES: Record<string, PhotoPose> = {
  peace: { label: "✌ idol pose", bones: join(ARM_CHEEK, HAND_HIP_R), head: { roll: 0.12 } },
  cheer: { label: "🙌 cheer", bones: both(FIST_UP), head: { pitch: -0.08 } },
  wave: { label: "👋 hi!", bones: join(ARM_UP_V, HAND_HIP_R), head: { roll: 0.08 } },
  hips: { label: "💁 hands on hips", bones: both(HAND_HIP), head: { roll: -0.06 } },
  cool: { label: "😎 arms crossed", bones: both(ARM_CROSS), head: { pitch: -0.05, roll: 0.05 } },
  shy: { label: "🥺 shy", bones: both(ARM_CLAP), head: { pitch: 0.12, roll: 0.15 } },
  win: { label: "🏆 victory", bones: both(ARM_UP_V), head: { pitch: -0.1 } },
};
export const PHOTO_POSE_NAMES = Object.keys(PHOTO_POSES);
