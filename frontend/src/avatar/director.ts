/**
 * Animation Director: turns conversation events into a per-frame AvatarPose.
 *
 * Inputs are only validated, closed-set events (CallPhase, ExpressionEvent)
 * and the lip-sync mouth shape. It never executes model-provided code. Both
 * avatar implementations (procedural placeholder and VRM) consume the same
 * pose, so behaviour stays consistent when the model file changes.
 */
import type { MouthShape } from "../audio/lipsync";
import type { CallPhase, Emotion, ExpressionEvent, Gesture } from "../lib/types";
import { BodyLayers, REST, isBodyGesture, type BonePose } from "./body";
import { GazeDirector } from "./gaze";

export const FACE_KEYS = ["happy", "angry", "sad", "relaxed", "surprised", "blush"] as const;
export type FaceKey = (typeof FACE_KEYS)[number];

export interface AvatarPose {
  face: Record<FaceKey, number>;
  mouth: MouthShape;
  blink: number; // 0 open .. 1 closed
  head: { pitch: number; yaw: number; roll: number }; // radians
  spine: { pitch: number; roll: number };
  lean: number; // -1..1 forward lean amount
  breath: number; // 0..1
  gaze: { x: number; y: number }; // -1..1 offset from looking at camera
  bounce: number; // vertical offset for laughs, metres
  bones: BonePose; // full body pose from the posture/idle/gesture layers
  bodyClip: string | null; // top body clip playing, for debug
}

const FACE_FOR: Record<Emotion, Partial<Record<FaceKey, number>>> = {
  neutral: {},
  happy: { happy: 0.6 },
  laughing: { happy: 1.0 },
  excited: { happy: 0.7, surprised: 0.3 },
  affectionate: { happy: 0.45, relaxed: 0.5, blush: 0.5 },
  curious: { surprised: 0.25 },
  thinking: { relaxed: 0.2 },
  confused: { sad: 0.15, angry: 0.1 },
  surprised: { surprised: 0.85 },
  embarrassed: { happy: 0.3, sad: 0.15, blush: 1.0 },
  frustrated: { angry: 0.45 },
  sad: { sad: 0.6 },
  playful: { happy: 0.5, relaxed: 0.2 },
  amused: { happy: 0.55 },
  sleepy: { relaxed: 0.6 },
  focused: { angry: 0.08 },
  annoyed: { angry: 0.35, relaxed: 0.1 },
  concerned: { sad: 0.35, surprised: 0.1 },
  smug: { happy: 0.3, relaxed: 0.4 },
};

/** Her mood between conversations (backend/nami/life/mood.py): a light, constant colour
 * under whatever she's expressing. Small on purpose; expressions still win. */
export const LIFE_MOODS = ["cheerful", "excited", "sleepy", "focused", "grumpy"] as const;
export type LifeMood = (typeof LIFE_MOODS)[number];
export const MOOD_TONE: Record<LifeMood, { face: Partial<Record<FaceKey, number>>; smile: number; lids: number; droop: number; pout: number; bob: number; breath: number }> = {
  cheerful: { face: {}, smile: 0.14, lids: 0, droop: 0, pout: 0, bob: 0, breath: 1 },
  excited: { face: { surprised: 0.12 }, smile: 0.28, lids: 0, droop: -0.02, pout: 0, bob: 0.004, breath: 1.25 },
  sleepy: { face: { relaxed: 0.35 }, smile: 0.06, lids: 0.38, droop: 0.07, pout: 0, bob: 0, breath: 0.7 },
  focused: { face: { relaxed: 0.1, angry: 0.05 }, smile: 0.08, lids: 0.08, droop: 0.03, pout: 0, bob: 0, breath: 0.9 },
  grumpy: { face: { angry: 0.22, sad: 0.08 }, smile: 0, lids: 0.1, droop: 0.02, pout: 0.12, bob: 0, breath: 1.1 },
};

const EMOTION_HOLD_S = 4.0; // how long an emotion stays at full strength
const GESTURE_LEN: Record<Gesture, number> = {
  none: 0, nod: 0.9, head_tilt: 1.8, head_shake: 1.0, laugh: 1.6, lean_in: 2.0,
  // body gestures: timing lives in their clips (body.ts)
  shrug: 0, wave: 0, facepalm: 0, eye_roll: 0, smirk: 0, explain: 0, sheepish: 0, think: 0, cheer: 0, recoil: 0,
  dance: 0, victory: 0, sulk: 0, spin: 0, bow: 0,
};

type Rng = () => number;

/** How fast the mouth follows the lip sync (per second); smooths jitter without lag. */
const MOUTH_RATE = 22;
/** Most the visemes may add up to: the avatars' full "aa" is a shout, not speech. */
export const MAX_MOUTH = 0.5;
/** Fraction of the smile removed at full mouth openness. */
const SMILE_WHILE_TALKING_CUT = 0.7;
/**
 * VRoid's "angry" and "sad" morphs also pull the mouth (corners down, teeth bared) and
 * lower the lids. Stacked on a talking mouth they read as a disgusted glare, so keep them
 * small, cap the two together, and ease them (and "surprised", which also opens the
 * mouth) off while she talks: her brows and voice carry the feeling instead.
 */
export const NEG_FACE_MAX = { angry: 0.3, sad: 0.45, both: 0.5 } as const;
const NEG_WHILE_TALKING_CUT = 0.6;
const SURPRISE_WHILE_TALKING_CUT = 0.5;

/** Keep frowns gentle: caps angry/sad (alone and together) and eases them off while talking. */
export function softenFace(face: Record<FaceKey, number>, mouthOpen: number): void {
  const talk = Math.min(Math.max(mouthOpen, 0), 1);
  let angry = Math.min(face.angry, NEG_FACE_MAX.angry);
  let sad = Math.min(face.sad, NEG_FACE_MAX.sad);
  const sum = angry + sad;
  if (sum > NEG_FACE_MAX.both) { const k = NEG_FACE_MAX.both / sum; angry *= k; sad *= k; }
  const cut = 1 - talk * NEG_WHILE_TALKING_CUT;
  face.angry = angry * cut;
  face.sad = sad * cut;
  face.surprised *= 1 - talk * SURPRISE_WHILE_TALKING_CUT;
}

/**
 * Turn raw lip-sync shapes into natural speech visemes: mostly "aa" with some
 * "oh" for roundness, only a little "ee" (it stretches the lips into a flat slit),
 * and a capped total opening.
 */
export function speechMouth(m: MouthShape): MouthShape {
  if (m.open <= 0) return { open: 0, aa: 0, oh: 0, ee: 0 };
  // Tally's approved mix: oh-heavy and rounded, little ee. The two newer shapes follow the same
  // rule: "ou" (rounded, small) is safe, "ih" stretches the lips like "ee" so it stays small.
  // Front vowels lend most of their opening to the rounded aa/oh shapes, so an "i"/"e" still
  // opens the mouth a little instead of shrinking it to a slit.
  const mih = m.ih ?? 0, mou = m.ou ?? 0;
  let aa = m.aa * 0.4 + m.ee * 0.3 + mih * 0.25;
  let oh = m.oh * 0.8 + m.aa * 0.6 + m.ee * 0.3 + mih * 0.25 + mou * 0.3;
  let ee = m.ee * 0.2;
  let ih = mih * 0.2;
  let ou = mou * 0.6;
  const sum = aa + oh + ee + ih + ou;
  const max = MAX_MOUTH * Math.min(1, m.open);
  if (sum > max) { const k = max / sum; aa *= k; oh *= k; ee *= k; ih *= k; ou *= k; }
  return { open: Math.min(m.open, 1), aa, oh, ee, ih, ou };
}

/** Head turn (radians) for a gaze offset of 1 (the head follows HEAD_FOLLOW of it, see gaze.ts). */
const HEAD_RANGE = { yaw: 0.6, pitch: 0.4 } as const;

const lerpRate = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

export class AnimationDirector {
  phase: CallPhase = "idle";
  mood: LifeMood = "cheerful";
  emotion: ExpressionEvent = { emotion: "neutral", intensity: 0, gesture: "none" };
  private emotionAge = Infinity;
  private gesture: Gesture = "none";
  private gestureT = 0;
  private t = 0;
  private nextBlink = 2;
  private blinkT = -1;
  /** Eye habits (gaze.ts): eye contact, glances, micro-saccades; `bias` aims at the viewer. */
  readonly eyes: GazeDirector;
  /** She is watching Tally's shared screen / game (eyes go to the game, back when reacting). */
  watching = false;
  private headGaze = { x: 0, y: 0 };
  private pose: AvatarPose;
  private nextBeat = 2;
  readonly body: BodyLayers;
  /** Set by the stage: plays a move from a .vrma file when one exists; returns true if it did. */
  override: ((name: string) => boolean) | null = null;

  /** Play any body clip by name (moves menu, pet, outfit twirl). */
  playMove(name: string): boolean {
    if (this.override?.(name)) return true;
    return this.body.play(name, { force: true });
  }

  constructor(private rng: Rng = Math.random) {
    this.pose = AnimationDirector.restPose();
    this.body = new BodyLayers(rng);
    this.eyes = new GazeDirector(rng);
  }

  static restPose(): AvatarPose {
    return {
      face: { happy: 0, angry: 0, sad: 0, relaxed: 0, surprised: 0, blush: 0 },
      mouth: { open: 0, aa: 0, oh: 0, ee: 0, ih: 0, ou: 0 },
      blink: 0,
      head: { pitch: 0, yaw: 0, roll: 0 },
      spine: { pitch: 0, roll: 0 },
      lean: 0,
      breath: 0,
      gaze: { x: 0, y: 0 },
      bounce: 0,
      bones: { ...REST },
      bodyClip: null,
    };
  }

  setPhase(phase: CallPhase) {
    if (phase === this.phase) return;
    this.phase = phase;
  }

  /** Turn to the viewer and hold eye contact for a moment (wake word, a reaction). */
  lookAtYou(seconds = 1.5) { this.eyes.lookAtYou(seconds); }

  setMood(m: string) {
    if ((LIFE_MOODS as readonly string[]).includes(m)) this.mood = m as LifeMood;
  }

  express(e: ExpressionEvent) {
    this.emotion = e;
    this.emotionAge = 0;
    if (this.watching && e.intensity > 0.3) this.eyes.lookAtYou(1.2);   // reacting: back to you
    if (e.gesture !== "none") this.playGesture(e.gesture);
  }

  /** Returns whether the gesture started (body gestures obey priority and cooldown). */
  playGesture(g: Gesture, opts: { force?: boolean } = {}): boolean {
    if (this.override?.(g)) return true; // a .vrma file plays this move instead
    if (isBodyGesture(g)) return this.body.play(g, opts);
    this.gesture = g;
    this.gestureT = 0;
    return g !== "none";
  }

  get activeGesture(): Gesture | string {
    return this.gesture !== "none" ? this.gesture : this.body.activeGesture ?? "none";
  }

  /** Advance by dt seconds and return the pose for this frame. */
  update(dt: number, mouth: MouthShape): AvatarPose {
    dt = Math.min(Math.max(dt, 0), 0.1); // clamp hitches (tab switch, slow frame)
    this.t += dt;
    this.emotionAge += dt;
    const p = this.pose;

    // --- facial expression: hold, then ease back toward a soft resting smile
    const strength = this.emotionAge < EMOTION_HOLD_S
      ? this.emotion.intensity
      : this.emotion.intensity * Math.exp(-(this.emotionAge - EMOTION_HOLD_S) / 2);
    const targets = FACE_FOR[this.emotion.emotion];
    const tone = MOOD_TONE[this.mood];
    const restingSmile = this.phase === "idle" ? tone.smile : Math.max(0.18, tone.smile);
    const calm = 1 - Math.min(1, strength * 1.4);   // mood shows most when she isn't expressing something
    // beat gestures while talking: occasional, never back to back (body cooldowns)
    if (this.phase === "speaking") {
      this.nextBeat -= dt;
      if (this.nextBeat <= 0) {
        if (this.rng() < 0.4) this.body.play("explain");
        this.nextBeat = 3 + this.rng() * 4;
      }
    }
    const frame = this.body.update(dt, this.phase);
    for (const k of Object.keys(p.face) as FaceKey[]) {
      let target = (targets[k] ?? 0) * Math.min(1, strength * 1.4) + (frame.face[k as keyof typeof frame.face] ?? 0)
        + (tone.face[k] ?? 0) * calm;
      if (k === "happy") target = Math.max(target, restingSmile);
      p.face[k] = lerpRate(p.face[k], target, 6, dt);
    }

    // --- mouth from lip sync, shaped for a rounder, natural opening
    const target = speechMouth(mouth);
    p.mouth = {
      open: lerpRate(p.mouth.open, target.open, MOUTH_RATE, dt),
      aa: lerpRate(p.mouth.aa, target.aa, MOUTH_RATE, dt),
      oh: lerpRate(p.mouth.oh, target.oh, MOUTH_RATE, dt),
      ee: lerpRate(p.mouth.ee, target.ee, MOUTH_RATE, dt),
      ih: lerpRate(p.mouth.ih ?? 0, target.ih ?? 0, MOUTH_RATE, dt),
      ou: lerpRate(p.mouth.ou ?? 0, target.ou ?? 0, MOUTH_RATE, dt),
    };
    // Many models' "happy" morph also opens and widens the mouth; while talking that
    // stacks into a wide flat slit, so ease the smile's mouth off as the mouth opens.
    p.face.happy *= 1 - Math.min(p.mouth.open, 1) * SMILE_WHILE_TALKING_CUT;
    softenFace(p.face, p.mouth.open);

    // --- blinking: random 2-6 s, occasional double blink, ~150 ms close
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.blinkT < 0) {
      this.blinkT = 0;
      this.nextBlink = this.rng() < 0.15 ? 0.25 : 2 + this.rng() * 4;
    }
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      // close 60 ms, hold closed 40 ms, open 90 ms (holds survive low frame rates)
      const close = 0.06, hold = 0.04, open = 0.09, bt = this.blinkT;
      p.blink = bt < close ? bt / close : bt < close + hold ? 1 : Math.max(0, 1 - (bt - close - hold) / open);
      if (bt >= close + hold + open) { this.blinkT = -1; p.blink = 0; }
    }
    // laughing squints the eyes a bit; sleepy keeps them heavy
    p.blink = Math.max(p.blink, p.face.happy > 0.8 ? 0.35 : 0,
      this.emotion.emotion === "sleepy" ? 0.35 * Math.min(1, strength * 1.4) : 0, tone.lids * calm);

    // --- gaze: human habits (gaze.ts); body clips (eye roll, look around) steer the eyes instead
    const look = this.eyes.update(dt, { phase: this.phase, mouthOpen: p.mouth.open, watching: this.watching });
    const eye = frame.gaze ?? look.eye;
    const headTo = frame.gaze ? { x: frame.gaze.x * 0.3, y: frame.gaze.y * 0.3 } : look.head;
    // eyes jump quickly (saccades are fast), the head follows slowly
    p.gaze.x = lerpRate(p.gaze.x, eye.x, 25, dt);
    p.gaze.y = lerpRate(p.gaze.y, eye.y, 25, dt);
    this.headGaze.x = lerpRate(this.headGaze.x, headTo.x, 4, dt);
    this.headGaze.y = lerpRate(this.headGaze.y, headTo.y, 4, dt);

    // --- body: breathing, idle sway, phase posture
    p.breath = 0.5 + 0.5 * Math.sin(this.t * (this.phase === "speaking" ? 1.9 : 1.3 * tone.breath));
    const sway = (f: number, a: number, o = 0) => Math.sin(this.t * f + o) * a;
    let headPitch = sway(0.7, 0.015) - this.headGaze.y * HEAD_RANGE.pitch + look.nod + tone.droop * calm;
    let headYaw = sway(0.5, 0.03, 1) + this.headGaze.x * HEAD_RANGE.yaw + (this.phase === "idle" ? tone.pout * calm : 0);
    let headRoll = sway(0.43, 0.02, 2);
    let lean = 0;
    if (this.phase === "listening") { lean = 0.35; headRoll += 0.05; }
    if (this.phase === "thinking") { headRoll -= 0.06; headPitch -= 0.04; }
    if (this.phase === "speaking") {
      headPitch += mouth.open * 0.05 + sway(3.1, 0.015);
      headYaw += sway(1.7, 0.03);
    }

    // --- gestures (additive, short)
    let bounce = tone.bob * calm * Math.abs(Math.sin(this.t * 4.2));
    if (this.gesture !== "none") {
      this.gestureT += dt;
      const len = GESTURE_LEN[this.gesture];
      const u = Math.min(1, this.gestureT / len);
      const env = Math.sin(Math.PI * u); // ease in/out
      switch (this.gesture) {
        case "nod": headPitch += Math.sin(u * Math.PI * 4) * 0.12 * env; break;
        case "head_tilt": headRoll += 0.2 * env; break;
        case "head_shake": headYaw += Math.sin(u * Math.PI * 6) * 0.15 * env; break;
        case "laugh": bounce = Math.abs(Math.sin(u * Math.PI * 7)) * 0.012 * env; headPitch -= 0.08 * env; break;
        case "lean_in": lean += 0.6 * env; break;
      }
      if (u >= 1) this.gesture = "none";
    }

    headPitch += frame.head.pitch; headYaw += frame.head.yaw; headRoll += frame.head.roll;
    lean += frame.lean;
    p.bones = frame.bones;
    p.bodyClip = frame.active;
    p.head.pitch = lerpRate(p.head.pitch, headPitch, 8, dt);
    p.head.yaw = lerpRate(p.head.yaw, headYaw, 8, dt);
    p.head.roll = lerpRate(p.head.roll, headRoll, 8, dt);
    p.lean = lerpRate(p.lean, lean, 3, dt);
    p.spine.pitch = p.lean * 0.08 + (p.breath - 0.5) * 0.01;
    p.spine.roll = sway(0.31, 0.012);
    p.bounce = bounce - frame.drop;
    return p;
  }
}
