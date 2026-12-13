/**
 * Layered body language: posture, idle moves and gestures as keyframed bone
 * poses. Pure logic (no three.js) so it is unit-testable and model-agnostic.
 *
 * Layers, lowest to highest:
 *   posture  relaxed rest pose (arms down), always on
 *   idle     occasional small moves chosen by context (never while speaking)
 *   gesture  conversational gestures (wave, shrug, facepalm...), by priority
 * Head and face channels are additive offsets the director adds on top of its
 * own head motion. The mouth is never touched here: lip sync owns it.
 *
 * Bone rotations are Euler XYZ radians on VRM *normalized* bones. The model
 * faces +Z and its left is +X. Clips are written for both sides explicitly or
 * via `mirror()` (left-arm pose -> right arm).
 */
import type { CallPhase, Gesture } from "../lib/types";
import { MOVES, MOVE_GESTURES } from "./moves";

export type Vec3 = [number, number, number];
export type BoneName =
  | "hips" | "spine" | "chest" | "neck"
  | "leftShoulder" | "leftUpperArm" | "leftLowerArm" | "leftHand"
  | "rightShoulder" | "rightUpperArm" | "rightLowerArm" | "rightHand"
  | "leftUpperLeg" | "leftLowerLeg" | "rightUpperLeg" | "rightLowerLeg";
export type BonePose = Partial<Record<BoneName, Vec3>>;
export interface HeadOffset { pitch: number; yaw: number; roll: number }
export interface FaceOffset { happy?: number; surprised?: number; relaxed?: number; angry?: number; blush?: number; sad?: number }

export interface Key {
  t: number; // 0..1 of the clip
  bones?: BonePose;
  head?: Partial<HeadOffset>;
  face?: FaceOffset;
  gaze?: { x: number; y: number };
  lean?: number;
  /** Lower the hips by this much (metres; negative = hop up). Used by knee bends and jumps. */
  drop?: number;
}

export interface Clip {
  name: string;
  duration: number; // seconds
  keys: Key[];
  /** Higher interrupts lower. Idle clips are 0. */
  priority: number;
  /** Seconds before the same clip may play again. */
  cooldown: number;
  /** Fade in/out seconds (blend from/to the layer below). */
  fade: number;
}

/** Relaxed standing pose: arms down from the T-pose. */
export const REST: Required<Pick<BonePose, "leftUpperArm" | "rightUpperArm" | "leftLowerArm" | "rightLowerArm">> & BonePose = {
  leftUpperArm: [0.1, 0, -1.2],
  rightUpperArm: [0.1, 0, 1.2],
  leftLowerArm: [0, 0, -0.25],
  rightLowerArm: [0, 0, 0.25],
  // every other driven bone rests at zero so nothing is left over after a clip
  hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0],
  leftShoulder: [0, 0, 0], rightShoulder: [0, 0, 0], leftHand: [0, 0, 0], rightHand: [0, 0, 0],
};

const MIRROR: Partial<Record<BoneName, BoneName>> = {
  leftShoulder: "rightShoulder", leftUpperArm: "rightUpperArm", leftLowerArm: "rightLowerArm", leftHand: "rightHand",
  rightShoulder: "leftShoulder", rightUpperArm: "leftUpperArm", rightLowerArm: "leftLowerArm", rightHand: "leftHand",
};

/** Mirror a pose across the body's centre plane (x stays, y and z flip). */
export function mirror(p: BonePose): BonePose {
  const out: BonePose = {};
  for (const [k, v] of Object.entries(p) as [BoneName, Vec3][]) {
    out[MIRROR[k] ?? k] = [v[0], -v[1], -v[2]];
  }
  return out;
}

const both = (left: BonePose): BonePose => ({ ...left, ...mirror(left) });

// ---- clip library ----------------------------------------------------------
// Arm poses solved with a small IK search against the default avatar's arm
// lengths (wrist targets: face, chin, behind head...), then checked by eye.

const waveArm = (swing: number): BonePose => mirror({
  leftUpperArm: [-1.04, 0.25, -0.15 + swing],
  leftLowerArm: [0, -2.14, 0.06],
  leftHand: [0, 0.22, 0.41 + swing],
});
const FACEPALM = mirror({ leftUpperArm: [-1.12, -0.51, -1.31], leftLowerArm: [0, -2.39, 0], leftHand: [0, 0.64, 0.18] });
const CHIN = mirror({ leftUpperArm: [-0.62, -0.59, -1.31], leftLowerArm: [0, -2.44, 0], leftHand: [0, 0.39, 0.16] });
const BEHIND_HEAD = mirror({ leftUpperArm: [-1.87, -0.65, -0.42], leftLowerArm: [0, -2.39, 0.16], leftHand: [0, 0.5, -0.15] });
const FIST_UP = mirror({ leftUpperArm: [-0.71, -0.68, 0.74], leftLowerArm: [0, -1.05, 0.04], leftHand: [0, 0.47, 0.24] });
const FIST_DOWN = mirror({ leftUpperArm: [-1.09, -0.19, 0.03], leftLowerArm: [0, -1.86, 0.06], leftHand: [0, 0.45, 0.41] });
const explainArms = (bend: number): BonePose => both({ leftUpperArm: [-0.19, -0.1, -1.28], leftLowerArm: [0, -1.24 - bend, 0], leftHand: [0, -0.26, -0.12] });

const CLIPS: Record<string, Clip> = {
  // --- gestures
  wave: {
    name: "wave", duration: 2.0, priority: 2, cooldown: 6, fade: 0.3,
    keys: [
      { t: 0.15, bones: waveArm(0), face: { happy: 0.4 } },
      { t: 0.3, bones: waveArm(-0.35) }, { t: 0.45, bones: waveArm(0.3) },
      { t: 0.6, bones: waveArm(-0.35) }, { t: 0.75, bones: waveArm(0.3), face: { happy: 0.4 } },
      { t: 0.88, bones: waveArm(0) },
    ],
  },
  shrug: {
    name: "shrug", duration: 1.6, priority: 2, cooldown: 4, fade: 0.25,
    keys: [{
      t: 0.5, head: { roll: 0.1, pitch: -0.04 }, face: { relaxed: 0.2 },
      bones: both({ leftShoulder: [0, 0, 0.15], leftUpperArm: [-0.2, 0.27, -1.23], leftLowerArm: [0, -1.16, 0], leftHand: [0, -0.3, 0.47] }),
    }],
  },
  facepalm: {
    name: "facepalm", duration: 2.2, priority: 3, cooldown: 8, fade: 0.35,
    keys: [
      { t: 0.35, head: { pitch: 0.28, yaw: 0.05 }, gaze: { x: 0, y: -0.6 }, bones: FACEPALM },
      { t: 0.75, head: { pitch: 0.32, yaw: -0.05 }, bones: FACEPALM },
    ],
  },
  think: {
    name: "think", duration: 3.0, priority: 1, cooldown: 6, fade: 0.4,
    keys: [{
      t: 0.5, head: { roll: -0.08, pitch: -0.05 }, gaze: { x: 0.45, y: 0.4 },
      bones: CHIN,
    }],
  },
  cheer: {
    name: "cheer", duration: 1.6, priority: 3, cooldown: 5, fade: 0.2,
    keys: [
      { t: 0.25, face: { happy: 0.8 }, bones: FIST_DOWN },
      { t: 0.45, face: { happy: 0.8 }, bones: FIST_UP },
      { t: 0.65, face: { happy: 0.8 }, bones: FIST_DOWN },
      { t: 0.85, face: { happy: 0.8 }, bones: FIST_UP },
    ],
  },
  explain: {
    name: "explain", duration: 2.4, priority: 1, cooldown: 3, fade: 0.35,
    keys: [
      { t: 0.25, bones: explainArms(0) },
      { t: 0.45, bones: explainArms(0.25) },
      { t: 0.65, bones: explainArms(-0.05) },
    ],
  },
  sheepish: {
    name: "sheepish", duration: 2.4, priority: 2, cooldown: 8, fade: 0.35,
    keys: [{
      t: 0.5, head: { roll: 0.1, pitch: 0.06 }, face: { happy: 0.35, blush: 0.6 }, gaze: { x: -0.3, y: -0.2 },
      bones: BEHIND_HEAD,
    }],
  },
  recoil: {
    name: "recoil", duration: 1.2, priority: 3, cooldown: 4, fade: 0.12,
    keys: [{
      t: 0.3, lean: -0.6, head: { pitch: -0.12 }, face: { surprised: 0.8 },
      bones: both({ leftUpperArm: [-0.15, 0.14, -1.28], leftLowerArm: [0, -2.03, 0], leftHand: [0, -0.74, 0.2] }),
    }],
  },
  eye_roll: {
    name: "eye_roll", duration: 1.3, priority: 1, cooldown: 6, fade: 0.15,
    keys: [
      { t: 0.25, gaze: { x: -0.4, y: 0.7 }, head: { roll: -0.06 } },
      { t: 0.55, gaze: { x: 0.4, y: 0.7 }, head: { roll: 0.06, pitch: -0.05 } },
      { t: 0.8, gaze: { x: 0.1, y: 0 }, face: { relaxed: 0.3 } },
    ],
  },
  smirk: {
    name: "smirk", duration: 1.6, priority: 1, cooldown: 4, fade: 0.25,
    keys: [{ t: 0.5, face: { happy: 0.35, relaxed: 0.35 }, head: { roll: 0.12, pitch: 0.05 }, gaze: { x: 0.1, y: -0.05 } }],
  },

  // --- idle moves (priority 0)
  look_around: {
    name: "look_around", duration: 4.0, priority: 0, cooldown: 25, fade: 0.6,
    keys: [
      { t: 0.25, head: { yaw: 0.45, pitch: 0.03 }, gaze: { x: 0.8, y: 0 } },
      { t: 0.6, head: { yaw: -0.35, pitch: -0.05 }, gaze: { x: -0.7, y: 0.1 } },
    ],
  },
  posture_shift: {
    name: "posture_shift", duration: 3.0, priority: 0, cooldown: 15, fade: 0.8,
    keys: [{ t: 0.5, bones: { spine: [0, 0.06, 0.05], hips: [0, -0.04, -0.02] }, head: { roll: -0.04 } }],
  },
  stretch: {
    name: "stretch", duration: 3.6, priority: 0, cooldown: 90, fade: 0.7,
    keys: [{
      t: 0.5, head: { pitch: -0.18 }, face: { relaxed: 0.6 }, gaze: { x: 0, y: 0.4 },
      bones: { ...both({ leftUpperArm: [0.04, 0, 1.45], leftLowerArm: [0, -0.2, 0.1] }), chest: [-0.08, 0, 0] },
    }],
  },
  hair_tuck: {
    name: "hair_tuck", duration: 2.4, priority: 0, cooldown: 40, fade: 0.45,
    keys: [{
      t: 0.5, head: { roll: -0.1 }, gaze: { x: -0.2, y: -0.1 },
      bones: { leftUpperArm: [-1.48, -0.25, -0.64], leftLowerArm: [0, -2.6, 0.03], leftHand: [0, 0.95, 0.03] },
    }],
  },
  // --- full-body moves: dances, victory, sulk, twirl, bow, petting (moves.ts)
  ...MOVES,
};

/** Gestures that map to a body clip (the rest are head-only, handled by the director). */
export const BODY_GESTURES = ["wave", "shrug", "facepalm", "think", "cheer", "explain", "sheepish", "recoil", "eye_roll", "smirk", ...MOVE_GESTURES] as const;
export const IDLE_CLIPS = ["look_around", "posture_shift", "stretch", "hair_tuck"] as const;
export type IdleClip = (typeof IDLE_CLIPS)[number];

/** Which idle moves fit which call phase. Speaking/thinking get none. */
const IDLE_FOR: Partial<Record<CallPhase, IdleClip[]>> = {
  idle: ["look_around", "posture_shift", "stretch", "hair_tuck"],
  listening: ["posture_shift", "hair_tuck"],
};

export function clipFor(name: string): Clip | undefined { return CLIPS[name]; }

const smooth = (u: number) => u * u * (3 - 2 * u);
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerp3 = (a: Vec3, b: Vec3, u: number): Vec3 => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];

interface Sample { bones: BonePose; head: HeadOffset; face: FaceOffset; gaze: { x: number; y: number } | null; lean: number; drop: number }

/**
 * Sample a clip at local time u (0..1). Keys hold "absolute" bone targets;
 * before the first key and after the last the clip blends from/to `base`.
 */
export function sampleClip(clip: Clip, u: number, base: BonePose): Sample {
  const keys = [{ t: 0 } as Key, ...clip.keys, { t: 1 } as Key];
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1];
  const w = b.t > a.t ? smooth(Math.min(1, Math.max(0, (u - a.t) / (b.t - a.t)))) : 1;

  const bones: BonePose = {};
  const names = new Set<BoneName>();
  for (const k of clip.keys) for (const n of Object.keys(k.bones ?? {}) as BoneName[]) names.add(n);
  for (const n of names) {
    const from = a.bones?.[n] ?? base[n] ?? [0, 0, 0];
    const to = b.bones?.[n] ?? base[n] ?? [0, 0, 0];
    bones[n] = lerp3(from, to, w);
  }
  const h = (k: Key, f: keyof HeadOffset) => k.head?.[f] ?? 0;
  const head = { pitch: lerp(h(a, "pitch"), h(b, "pitch"), w), yaw: lerp(h(a, "yaw"), h(b, "yaw"), w), roll: lerp(h(a, "roll"), h(b, "roll"), w) };
  const face: FaceOffset = {};
  for (const f of ["happy", "surprised", "relaxed", "angry", "blush", "sad"] as const) {
    const v = lerp(a.face?.[f] ?? 0, b.face?.[f] ?? 0, w);
    if (v) face[f] = v;
  }
  const gaze = a.gaze || b.gaze
    ? { x: lerp(a.gaze?.x ?? 0, b.gaze?.x ?? 0, w), y: lerp(a.gaze?.y ?? 0, b.gaze?.y ?? 0, w) } : null;
  const lean = lerp(a.lean ?? 0, b.lean ?? 0, w);
  const drop = lerp(a.drop ?? 0, b.drop ?? 0, w);
  return { bones, head, face, gaze, lean, drop };
}

interface Playing { clip: Clip; t: number }

export interface BodyFrame {
  bones: BonePose; // full pose for every driven bone (rest + layers)
  head: HeadOffset;
  face: FaceOffset;
  gaze: { x: number; y: number } | null; // overrides the director's gaze when set
  lean: number;
  drop: number; // hips lowered by knee bends (metres; negative = in the air)
  active: string | null; // name of the clip on top, for debug
}

type Rng = () => number;

/** Runs the idle and gesture layers with priorities, cooldowns and no immediate repeats. */
export class BodyLayers {
  private gesture: Playing | null = null;
  private idle: Playing | null = null;
  private lastPlayed = new Map<string, number>();
  private lastIdle: string | null = null;
  private lastGesture: string | null = null;
  private now = 0;
  private nextIdle: number;
  /** Gestures fired while the same gesture just played are dropped, not queued. */
  dropped = 0;

  constructor(private rng: Rng = Math.random) {
    this.nextIdle = 6 + rng() * 6;
  }

  get activeGesture(): string | null { return this.gesture?.clip.name ?? null; }
  get activeIdle(): string | null { return this.idle?.clip.name ?? null; }

  /**
   * Request a gesture. Returns whether it started. A higher or equal priority
   * gesture replaces the current one; the same gesture can't repeat back to
   * back within its cooldown; idle moves always yield.
   */
  play(name: string, opts: { force?: boolean } = {}): boolean {
    const clip = CLIPS[name];
    if (!clip || clip.priority === 0 && !opts.force) return false;
    if (!opts.force) {
      const last = this.lastPlayed.get(name);
      if (last !== undefined && this.now - last < clip.cooldown) { this.dropped++; return false; }
      if (this.gesture && this.gesture.clip.priority > clip.priority) { this.dropped++; return false; }
    }
    this.gesture = { clip, t: 0 };
    this.idle = null; // a gesture cancels any idle move
    this.lastPlayed.set(name, this.now);
    this.lastGesture = name;
    return true;
  }

  /** Play an idle move now (debug/testing). */
  playIdle(name: IdleClip): boolean {
    const clip = CLIPS[name];
    if (!clip || this.gesture) return false;
    this.idle = { clip, t: 0 };
    this.lastIdle = name;
    this.lastPlayed.set(name, this.now);
    return true;
  }

  private pickIdle(phase: CallPhase): void {
    const options = (IDLE_FOR[phase] ?? []).filter((n) => {
      const last = this.lastPlayed.get(n);
      return n !== this.lastIdle && (last === undefined || this.now - last >= CLIPS[n].cooldown);
    });
    if (!options.length) return;
    this.playIdle(options[Math.floor(this.rng() * options.length)]);
  }

  /** Debug/authoring: hold a clip at one point (0..1) instead of playing it. null = normal playback. */
  scrub: { name: string; u: number } | null = null;

  update(dt: number, phase: CallPhase): BodyFrame {
    this.now += dt;
    if (this.scrub && CLIPS[this.scrub.name]) {
      const clip = CLIPS[this.scrub.name];
      this.gesture = { clip, t: Math.min(Math.max(this.scrub.u, 0.001), 0.999) * clip.duration };
      this.gesture.t = Math.max(clip.fade, Math.min(clip.duration - clip.fade, this.gesture.t));
      this.idle = null;
    }
    if (this.gesture) {
      this.gesture.t += dt;
      if (this.gesture.t >= this.gesture.clip.duration) this.gesture = null;
    }
    if (this.idle) {
      this.idle.t += dt;
      if (this.idle.t >= this.idle.clip.duration) this.idle = null;
      // Idle moves stop as soon as she starts talking or thinking.
      else if (!IDLE_FOR[phase]?.length) this.idle = null;
    }
    if (!this.gesture && !this.idle) {
      this.nextIdle -= dt;
      if (this.nextIdle <= 0) {
        this.pickIdle(phase);
        this.nextIdle = 8 + this.rng() * 10;
      }
    }

    const frame: BodyFrame = {
      bones: { ...REST }, head: { pitch: 0, yaw: 0, roll: 0 }, face: {}, gaze: null, lean: 0, drop: 0, active: null,
    };
    for (const layer of [this.idle, this.gesture]) {
      if (!layer) continue;
      const { clip, t } = layer;
      const s = sampleClip(clip, Math.min(1, t / clip.duration), frame.bones);
      // Fade the whole layer in/out so it blends from whatever is below.
      const fadeW = Math.min(1, t / clip.fade, (clip.duration - t) / clip.fade);
      const w = smooth(Math.max(0, fadeW));
      for (const [n, v] of Object.entries(s.bones) as [BoneName, Vec3][]) {
        frame.bones[n] = lerp3(frame.bones[n] ?? [0, 0, 0], v, w);
      }
      frame.head.pitch += s.head.pitch * w; frame.head.yaw += s.head.yaw * w; frame.head.roll += s.head.roll * w;
      for (const [f, v] of Object.entries(s.face) as [keyof FaceOffset, number][]) frame.face[f] = (frame.face[f] ?? 0) + v * w;
      if (s.gaze) frame.gaze = { x: s.gaze.x * w, y: s.gaze.y * w };
      frame.lean += s.lean * w;
      frame.drop += s.drop * w;
      frame.active = clip.name;
    }
    return frame;
  }

  /** For tests: was this gesture the last one played? */
  get last(): string | null { return this.lastGesture; }
}

/** Is this gesture handled by a body clip? */
export const isBodyGesture = (g: Gesture | string): boolean => (BODY_GESTURES as readonly string[]).includes(g);
