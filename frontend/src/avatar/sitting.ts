/**
 * Sitting down on a seat in the room: where each seat is, the seated pose
 * worked out from her own leg lengths (so her feet reach the floor and her
 * hips rest on the seat instead of sinking into it), and the sit-down /
 * stand-up transition. Pure maths, unit-testable, like locomotion.ts.
 *
 * Room frame as in locomotion.ts: floor y=0, she faces +Z when yaw=0.
 */
import type { BonePose, Vec3 } from "./body";
import type { Place } from "./locomotion";

export type SeatName = "bed" | "chair" | "couch" | "beanbag" | "cushion";
/** beanbag / cushion exist only where they've been placed with room decorating. */
export const SEAT_NAMES: SeatName[] = ["bed", "chair", "couch", "beanbag", "cushion"];

export interface Seat {
  /** The walk spot this seat belongs to (routes back out go through it). */
  place: Place;
  /** Waypoints from the room's center to `stand` (keeps her off the furniture). */
  via: [number, number][];
  /** Where she stands with her back to the seat, just before sitting. */
  stand: [number, number];
  /** Where her hips end up (x, z) and which way she faces while seated. */
  hips: [number, number];
  yaw: number;
  /** Height of the seat surface (m). */
  height: number;
  /** A swivel chair turns round to face the same way she will (object name in the room). */
  swivel?: { name: string; yaw: number };
}
export type RoomSeats = Partial<Record<SeatName, Seat>>;

/** The neon bedroom: the gaming chair (swivels to face the webcam) and the foot of the bed. */
export const NEON_SEATS: RoomSeats = {
  chair: { place: "desk", via: [[-0.7, 0.15]], stand: [-1.55, -0.04], hips: [-1.55, -0.44], yaw: 0,
    height: 0.53, swivel: { name: "gamerChair", yaw: Math.PI } },
  bed: { place: "bed", via: [[0.7, 0.55]], stand: [1.45, 0.62], hips: [1.45, 0.14], yaw: 0, height: 0.55 },
};

export const seatsOf = (seats: RoomSeats): SeatName[] => SEAT_NAMES.filter((s) => seats[s]);

/** Her leg geometry at rest (m): hip-joint height above the floor, thigh and shin lengths. */
export interface Legs { joint: number; thigh: number; shin: number }
export const DEFAULT_LEGS: Legs = { joint: 0.8, thigh: 0.38, shin: 0.4 };

/** Seated angles for a seat height: thigh pitch, knee bend and how far her hips drop. */
export function seatedAngles(legs: Legs, height: number) {
  // hip joints sit a little above the cushion (the thigh has thickness)
  const joint = height + 0.07;
  // tilt the thighs down just enough that the feet reach the floor; on a high seat the
  // thighs stay level and the feet hang, on a low one the knees come up
  const reach = (joint - legs.shin * 0.98) / legs.thigh;
  const thigh = Math.min(1.75, Math.max(1.05, Math.acos(Math.min(1, Math.max(-0.35, reach)))));
  return { thigh, knee: thigh, drop: joint - legs.joint };
}

/** Seated body pose at weight w (0 standing .. 1 seated). Legs are owned by sitting. */
export function sitPose(w: number, a: { thigh: number; knee: number }): BonePose {
  const k = Math.min(1, Math.max(0, w));
  return {
    leftUpperLeg: [-a.thigh * k, 0, 0.04 * k],
    rightUpperLeg: [-a.thigh * k, 0, -0.04 * k],
    leftLowerLeg: [a.knee * k, 0, 0],
    rightLowerLeg: [a.knee * k, 0, 0],
  };
}

/** Lean forward while getting up or down (hips back, chest over the knees), 0 when settled. */
export const transitionLean = (w: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, w))) * 0.35;

/** Hands resting on her lap, added onto the arm pose when seated. */
export const LAP_ARMS: BonePose = {
  // upper arms forward and close to her sides, forearms bent forward onto the thighs
  leftUpperArm: [-0.5, 0, -0.14],
  rightUpperArm: [-0.5, 0, 0.14],
  leftLowerArm: [0, -0.95, 0],
  rightLowerArm: [0, 0.95, 0],
};

const add3 = (a: Vec3 = [0, 0, 0], b: Vec3 = [0, 0, 0], w = 1): Vec3 => [a[0] + b[0] * w, a[1] + b[1] * w, a[2] + b[2] * w];

/** Merge the seated pose onto the body pose (legs replaced, arms and spine added). */
export function mergeSit(bones: BonePose, w: number, a: { thigh: number; knee: number }): BonePose {
  if (w <= 0) return bones;
  const out: BonePose = { ...bones, ...sitPose(w, a) };
  for (const k of ["leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm"] as const) out[k] = add3(bones[k], LAP_ARMS[k], w);
  out.spine = add3(bones.spine, [transitionLean(w) + 0.05 * w, 0, 0]);
  return out;
}

const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

export type SitState = "standing" | "sitting_down" | "seated" | "standing_up";

/** The sit-down / stand-up transition. Drives weight and hip position; the stage applies them. */
export class Sitter {
  state: SitState = "standing";
  seat: Seat | null = null;
  name: SeatName | null = null;
  w = 0;
  private t = 0;
  private done: ((ok: boolean) => void) | null = null;
  readonly downS = 1.2;
  readonly upS = 1.0;

  get seated() { return this.state === "seated"; }
  get active() { return this.state !== "standing"; }

  sitDown(name: SeatName, seat: Seat): Promise<boolean> {
    this.done?.(false);
    this.name = name; this.seat = seat;
    this.state = "sitting_down"; this.t = 0;
    return new Promise((r) => { this.done = r; });
  }

  standUp(): Promise<boolean> {
    if (this.state === "standing") return Promise.resolve(true);
    this.done?.(false);
    this.state = "standing_up"; this.t = 0;
    return new Promise((r) => { this.done = r; });
  }

  /** Cancel instantly (room change). */
  reset() {
    this.done?.(false); this.done = null;
    this.state = "standing"; this.w = 0; this.seat = null; this.name = null;
  }

  /** Advance; returns where her hips should be (x, z) while active, else null. */
  update(dt: number): { x: number; z: number; w: number } | null {
    const s = this.seat;
    if (!s || this.state === "standing") return null;
    this.t += dt;
    if (this.state === "sitting_down") {
      // turn is done by the walker; lower over the first part, settle back over the rest
      this.w = smooth(this.t / this.downS);
      if (this.t >= this.downS) { this.state = "seated"; this.w = 1; this.finish(true); }
    } else if (this.state === "standing_up") {
      this.w = 1 - smooth(this.t / this.upS);
      if (this.t >= this.upS) {
        this.state = "standing"; this.w = 0;
        const out = { x: s.stand[0], z: s.stand[1], w: 0 };
        this.seat = null; this.name = null;
        this.finish(true);
        return out;
      }
    }
    // hips travel from the standing spot back onto the seat (ahead of the lowering, so she
    // never hovers in front of the seat or sinks behind it)
    const p = smooth(Math.min(1, this.w * 1.15));
    return { x: s.stand[0] + (s.hips[0] - s.stand[0]) * p, z: s.stand[1] + (s.hips[1] - s.stand[1]) * p, w: this.w };
  }

  private finish(ok: boolean) { const d = this.done; this.done = null; d?.(ok); }
}
