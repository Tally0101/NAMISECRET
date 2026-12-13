/**
 * Dancing to music: small additive moves driven by the beat. Pure (no three.js)
 * so it is unit-testable. The music player gives the beat phase (0..1 within a
 * beat) and a beat counter; the move changes every 8 beats so it doesn't loop
 * the same thing forever. Seated: only head nods and a shoulder sway.
 *
 * All offsets are small on purpose: she bops along, it's not a stage show
 * (hand-made dance clips are a separate feature).
 */
import type { BoneName, BonePose, Vec3 } from "./body";

export type DanceMove = "bop" | "sway" | "pump" | "clap";
export const DANCE_MOVES: DanceMove[] = ["bop", "sway", "pump", "bop", "clap", "sway"];

export interface DanceInput {
  phase: number;     // 0..1 position inside the current beat
  beat: number;      // beats since the music started
  energy: number;    // 0..1 how hard to dance (fades in/out)
  seated: boolean;
  walking: boolean;
}

export interface DanceFrame {
  bones: BonePose;   // added to the pose
  head: { pitch: number; yaw: number; roll: number };
  bounce: number;    // metres, added to the vertical offset
  move: DanceMove;
}

const ZERO = { pitch: 0, yaw: 0, roll: 0 };

export function moveFor(beat: number): DanceMove {
  return DANCE_MOVES[Math.floor(Math.max(0, beat) / 8) % DANCE_MOVES.length];
}

/** A soft "down on the beat" pulse: 1 on the beat, easing to 0 halfway. */
export const pulse = (phase: number) => Math.pow(Math.cos(Math.PI * ((phase % 1 + 1) % 1)), 2);

export function dancePose(i: DanceInput): DanceFrame {
  const e = Math.max(0, Math.min(1, i.energy));
  const move = moveFor(i.beat);
  if (e <= 0.001) return { bones: {}, head: { ...ZERO }, bounce: 0, move };
  const down = pulse(i.phase);
  const side = (Math.floor(i.beat) % 2 === 0 ? 1 : -1);
  // smooth left-right over two beats
  const swing = Math.sin(Math.PI * (Math.floor(i.beat) % 2 + i.phase));
  const bones: BonePose = {};
  const head = { pitch: 0.12 * down * e, yaw: 0, roll: 0.05 * swing * e };
  let bounce = 0;

  if (i.seated) {
    // seated: a small nod only, no side-to-side (the chair back is right behind her hair)
    head.pitch = 0.06 * down * e;
    head.roll = 0;
    bones.chest = [0.03 * down * e, 0, 0.025 * swing * e];
    bones.leftShoulder = [0, 0, -0.06 * Math.max(0, swing) * e];
    bones.rightShoulder = [0, 0, 0.06 * Math.max(0, -swing) * e];
    return { bones, head, bounce: 0, move };
  }
  if (!i.walking) {
    // knees give a little on every beat
    const k = 0.18 * down * e;
    bones.leftUpperLeg = [-k, 0, 0];
    bones.rightUpperLeg = [-k, 0, 0];
    bones.leftLowerLeg = [k * 1.9, 0, 0];
    bones.rightLowerLeg = [k * 1.9, 0, 0];
    bounce = -0.03 * down * e;
  }
  bones.hips = [0, 0.08 * swing * e, 0.06 * swing * e];
  bones.spine = [0, -0.05 * swing * e, -0.04 * swing * e];

  if (move === "sway") {
    bones.leftUpperArm = [0, 0, 0.25 * e * Math.max(0, swing)];
    bones.rightUpperArm = [0, 0, -0.25 * e * Math.max(0, -swing)];
    head.roll = 0.1 * swing * e;
  } else if (move === "pump") {
    // one fist up on alternate beats (raise the arm out from the rest pose and bend the elbow)
    const up = (1 - down) * e;
    const arm: BoneName = side > 0 ? "rightUpperArm" : "leftUpperArm";
    const fore: BoneName = side > 0 ? "rightLowerArm" : "leftLowerArm";
    const s = side > 0 ? -1 : 1;
    bones[arm] = [-0.3 * up, 0, s * 0.9 * up];
    bones[fore] = [0, s * 0.6 * up, s * 0.5 * up];
  } else if (move === "clap") {
    // hands come together in front on the beat
    const c = down * e;
    bones.leftUpperArm = [-0.7 * c, 0.5 * c, 0.6 * c];
    bones.rightUpperArm = [-0.7 * c, -0.5 * c, -0.6 * c];
    bones.leftLowerArm = [0, 0.9 * c, 0];
    bones.rightLowerArm = [0, -0.9 * c, 0];
  } else {
    // bop: elbows swing a little with the hips
    bones.leftLowerArm = [0, 0, -0.2 * e * down];
    bones.rightLowerArm = [0, 0, 0.2 * e * down];
  }
  return { bones, head, bounce, move };
}

/** Add dance offsets to a pose (bones missing from the pose start at zero). */
export function mergeDance(bones: BonePose, dance: BonePose): BonePose {
  const out: BonePose = { ...bones };
  for (const [k, d] of Object.entries(dance) as [BoneName, Vec3][]) {
    const b = out[k] ?? [0, 0, 0];
    out[k] = [b[0] + d[0], b[1] + d[1], b[2] + d[2]];
  }
  return out;
}

/** Ease dancing energy toward a target so she starts and stops smoothly. */
export function easeEnergy(current: number, target: number, dt: number, rate = 1.5): number {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return current + (target - current) * k;
}
