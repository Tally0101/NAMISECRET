/**
 * Where her eyes go: a small set of human habits instead of a fixed stare. Pure and tested.
 *
 *   you're talking       at you, steady, with small nods now and then
 *   she's thinking       glances up or to the side for 0.5-1.5 s, then back
 *   she's talking        at you as she starts and at pauses (sentence ends); short glances away between
 *   watching your game   at the game, back to you when she reacts
 *   idle                 looks around the room, comes back to you every few seconds
 *
 * On top of that, micro-saccades: tiny eye jumps every 0.5-2 s, which keep a held look alive.
 * Units: x/y in -1..1 offsets from "at you" (the director scales them to eye and head angles).
 * "At you" is the camera, plus `bias` where the viewer isn't straight ahead of her (the desk
 * overlay sits in a corner, so "you" are towards the middle of the screen).
 */
import type { CallPhase } from "../lib/types";

type Rng = () => number;
export interface Vec2 { x: number; y: number }

/** Fraction of an eye turn the head follows (people turn the head about a third of the way). */
export const HEAD_FOLLOW = 0.3;
/** Tiny eye jumps: size (gaze units) and interval range (s). */
export const SACCADE = { size: 0.035, min: 0.5, max: 2.0 } as const;
/** A pause in her speech this long counts as a sentence end: look back at you. */
export const SPEECH_PAUSE_S = 0.3;

export interface GazeInput {
  phase: CallPhase;
  /** Her mouth openness this frame (0..1), to find pauses while she talks. */
  mouthOpen: number;
  /** She is watching your shared screen / game. */
  watching: boolean;
}

export interface GazeOut {
  /** Eye target (with micro-saccades). */
  eye: Vec2;
  /** Head target: HEAD_FOLLOW of the eye turn, without the saccades. */
  head: Vec2;
  /** Small listening nod (radians of head pitch, added by the director). */
  nod: number;
}

export class GazeDirector {
  /** Where "you" are relative to her camera (desk overlay: middle of the screen). */
  bias: Vec2 = { x: 0, y: 0 };
  /** Where the game is, from her point of view, while she watches it. */
  watchSpot: Vec2 = { x: -0.5, y: -0.35 };
  private target: Vec2 = { x: 0, y: 0 };
  private hold = 0;             // seconds until the next look decision
  private phase: CallPhase = "idle";
  private wasWatching = false;
  private contactFor = 0;       // forced eye contact (wake word, reactions)
  private saccade: Vec2 = { x: 0, y: 0 };
  private nextSaccade = 1;
  private quiet = 0;            // how long her mouth has been closed while speaking
  private glancing = false;     // speaking: currently looking away
  private spokeFor = 0;
  private nodT = -1;
  private nextNod = 2;
  private firstThink = true;

  constructor(private rng: Rng = Math.random) {}

  /** Look straight at you for a moment (she heard her name, or is reacting to you). */
  lookAtYou(seconds = 1.5) {
    this.contactFor = Math.max(this.contactFor, seconds);
    this.target = { x: 0, y: 0 };
    this.glancing = false;
  }

  private r() { return this.rng() * 2 - 1; }
  private between(a: number, b: number) { return a + this.rng() * (b - a); }

  update(dt: number, inp: GazeInput): GazeOut {
    if (inp.phase !== this.phase) {
      this.phase = inp.phase;
      this.hold = 0;
      this.spokeFor = 0;
      this.quiet = 0;
      this.glancing = false;
      this.firstThink = true;
      if (inp.phase === "speaking") this.lookAtYou(this.between(0.6, 1.0));   // start of her turn
    }
    let startWatch = false;
    if (inp.watching !== this.wasWatching) { this.wasWatching = inp.watching; this.hold = 0; startWatch = inp.watching; }
    this.hold -= dt;
    this.contactFor = Math.max(0, this.contactFor - dt);
    let nod = 0;

    if (this.contactFor > 0) {
      this.target = { x: 0, y: 0 };
    } else if (inp.phase === "speaking") {
      this.spokeFor += dt;
      this.quiet = inp.mouthOpen < 0.03 ? this.quiet + dt : 0;
      if (this.quiet >= SPEECH_PAUSE_S && this.glancing) {
        // end of a sentence: back to you, and stay a beat
        this.glancing = false;
        this.target = { x: 0, y: 0 };
        this.hold = this.between(0.8, 1.6);
      } else if (this.hold <= 0) {
        if (this.glancing) {
          this.glancing = false;
          this.target = { x: 0, y: 0 };
          this.hold = this.between(1.0, 2.2);
        } else if (this.rng() < 0.45) {
          this.glancing = true;   // a short look away mid-sentence, as people do while thinking aloud
          this.target = { x: this.r() * 0.4, y: this.between(-0.1, 0.25) };
          this.hold = this.between(0.3, 0.8);
        } else {
          this.target = { x: 0, y: 0 };
          this.hold = this.between(0.8, 1.6);
        }
      }
    } else if (inp.phase === "thinking") {
      if (this.hold <= 0) {
        const away = !(Math.abs(this.target.x) > 0.2 || this.target.y > 0.2);
        this.target = away
          ? { x: (this.rng() < 0.5 ? -1 : 1) * this.between(0.35, 0.6), y: this.between(0.25, 0.5) }   // up and to the side
          : { x: this.r() * 0.05, y: 0 };
        // the first look away (right as she starts thinking) is the longest
        this.hold = away ? (this.firstThink ? this.between(0.9, 1.5) : this.between(0.5, 1.2)) : this.between(0.4, 0.9);
        this.firstThink = false;
      }
    } else if (inp.watching) {
      if (this.hold <= 0) {
        // mostly on the game, a quick check on you now and then
        const atGame = startWatch || this.rng() < 0.85;
        this.target = atGame
          ? { x: this.watchSpot.x + this.r() * 0.08, y: this.watchSpot.y + this.r() * 0.05 }
          : { x: 0, y: 0 };
        this.hold = atGame ? this.between(2, 5) : this.between(0.6, 1.2);
      }
    } else if (inp.phase === "listening") {
      if (this.hold <= 0) {
        this.target = { x: this.r() * 0.05, y: this.r() * 0.03 };   // steady eye contact
        this.hold = this.between(1.5, 3.5);
      }
      // small "mm-hm" nods now and then
      this.nextNod -= dt;
      if (this.nextNod <= 0 && this.nodT < 0) { this.nodT = 0; this.nextNod = this.between(2.5, 5); }
    } else {   // idle / connecting
      if (this.hold <= 0) {
        const around = Math.abs(this.target.x) < 0.2 && this.rng() < 0.55;
        this.target = around
          ? { x: this.r() * 0.75, y: this.between(-0.25, 0.3) }    // something in the room
          : { x: this.r() * 0.05, y: 0 };                          // back to you
        this.hold = around ? this.between(1.2, 3) : this.between(2, 4.5);
      }
    }

    if (this.nodT >= 0) {
      this.nodT += dt;
      const len = 0.7;
      nod = this.nodT < len ? Math.sin((this.nodT / len) * Math.PI) * 0.06 : 0;
      if (this.nodT >= len || inp.phase !== "listening") this.nodT = -1;
    }

    // micro-saccades: tiny jumps around the current target
    this.nextSaccade -= dt;
    if (this.nextSaccade <= 0) {
      this.saccade = { x: this.r() * SACCADE.size, y: this.r() * SACCADE.size * 0.6 };
      this.nextSaccade = this.between(SACCADE.min, SACCADE.max);
    }

    const t = this.target;
    const atYou = Math.hypot(t.x, t.y) < 0.12 && !inp.watching;
    // "you" are where the bias says; looks elsewhere are relative to the room, so the bias
    // fades out as she looks away
    const b = atYou ? this.bias : { x: this.bias.x * 0.3, y: this.bias.y * 0.3 };
    const base = { x: clamp(t.x + b.x), y: clamp(t.y + b.y) };
    return {
      eye: { x: clamp(base.x + this.saccade.x), y: clamp(base.y + this.saccade.y) },
      head: { x: base.x * HEAD_FOLLOW, y: base.y * HEAD_FOLLOW },
      nod,
    };
  }
}

const clamp = (v: number) => Math.min(1, Math.max(-1, v));

/**
 * Desk overlay: she sits in a corner of the screen, so "you" (your face, in front of the middle of
 * the screen) are off to one side of her camera. Returns the gaze bias towards the screen centre.
 * Screen y grows downward; gaze y grows upward. Gaze x is the camera's own x (her look target
 * is the camera plus this offset), so screen-right is +x.
 */
export function deskGazeBias(win: { x: number; y: number; w: number; h: number },
                             screen: { w: number; h: number }): Vec2 {
  if (screen.w <= 0 || screen.h <= 0) return { x: 0, y: 0 };
  const dx = (screen.w / 2 - (win.x + win.w / 2)) / (screen.w / 2);   // + = centre is right of her window
  const dy = (screen.h / 2 - (win.y + win.h / 2)) / (screen.h / 2);   // + = centre is below her window
  return { x: clamp(dx * 0.6), y: clamp(-dy * 0.4) };
}
