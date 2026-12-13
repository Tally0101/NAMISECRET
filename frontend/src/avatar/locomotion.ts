/**
 * Walking around the bedroom: named spots, simple obstacle-free routes through
 * the middle of the room, turning, and a procedural walk cycle for the legs
 * and arms. Pure maths (no three.js scene access) so it's unit-testable.
 *
 * Room frame: +Z toward the viewer (the webcam side), back wall at z=-1.6,
 * floor y=0. Nami faces +Z when yaw=0.
 */
import type { BonePose, Vec3 } from "./body";

export type Place = "center" | "desk" | "bed" | "window" | "tv" | "shelves" | "couch"
  | "shore" | "bonfire" | "counter" | "table" | "cabinets" | "prizes";
/** Every place name any room may have; each room has its own subset (see {@link RoomSpots}). */
export const PLACES: Place[] = ["center", "desk", "bed", "window", "tv", "shelves", "couch",
  "shore", "bonfire", "counter", "table", "cabinets", "prizes"];

export interface Spot {
  /** Where she stands (x, z). */
  pos: [number, number];
  /** Waypoints from the middle of the room, in order (keeps her off the furniture). */
  via: [number, number][];
  /** What she looks at / shows there (world x, y, z). */
  look: Vec3;
}

/** The spots of one room. "center" is required: it's the hub routes go through. */
export type RoomSpots = Partial<Record<Place, Spot>> & { center: Spot };

/** The built-in neon bedroom. */
export const SPOTS = {
  center: { pos: [0, 0.05], via: [], look: [0, 1.4, 2] },
  desk: { pos: [-0.95, -0.62], via: [[-0.5, -0.3]], look: [-1.5, 0.95, -1.35] },
  bed: { pos: [0.45, -0.1], via: [], look: [1.6, 0.55, -0.7] },
  window: { pos: [0.58, -0.78], via: [[0.42, -0.3]], look: [1.4, 1.6, -1.6] },
  tv: { pos: [-0.1, -0.88], via: [[-0.05, -0.4]], look: [-0.15, 1.15, -1.4] },
  shelves: { pos: [-0.68, -0.72], via: [[-0.45, -0.35]], look: [-1.6, 1.85, -1.45] },
} satisfies RoomSpots;
export const NEON_SPOTS: RoomSpots = SPOTS;

/** Places a room has, in a stable order. */
export const placesOf = (spots: RoomSpots): Place[] => PLACES.filter((p) => spots[p]);

/** Route from one spot to another: back out through the middle when needed. */
export function route(from: Place, to: Place, spots: RoomSpots = NEON_SPOTS): [number, number][] {
  if (from === to) return [];
  const a = spots[from] ?? spots.center, b = spots[to];
  if (!b) return [];
  const back = [...a.via].reverse();
  const hub: [number, number][] = from === "center" || to === "center" ? [] : [spots.center.pos];
  return [...back, ...hub, ...b.via, b.pos];
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Yaw (about +Y) that faces from (x,z) toward (tx,tz); 0 faces +Z. */
export const yawToward = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

export interface WalkState { x: number; z: number; yaw: number; speed: number; phase: number; walking: boolean }

export const WALK_SPEED = 0.75; // m/s
const ACCEL = 2.0;              // m/s²
const TURN_RATE = 4.0;          // rad/s
const TURN_IN_PLACE = 1.1;      // rad: bigger heading errors turn before stepping

/** Moves Nami along a route, then turns her to a final heading. */
export class Walker {
  state: WalkState = { x: SPOTS.center.pos[0], z: SPOTS.center.pos[1], yaw: 0, speed: 0, phase: 0, walking: false };
  place: Place = "center";
  private path: [number, number][] = [];
  private finalYaw: number | null = 0;
  private done: ((ok: boolean) => void) | null = null;
  private target: Place = "center";
  /** The current room's spots (the neon bedroom by default). */
  spots: RoomSpots = NEON_SPOTS;

  has(place: string): place is Place { return !!this.spots[place as Place]; }

  /** Switch rooms: new spots, and she starts on the new room's center mark. */
  setSpots(spots: RoomSpots) {
    this.spots = spots;
    this.teleport("center");
  }

  get busy() { return this.path.length > 0 || this.finalYaw !== null && Math.abs(wrap(this.finalYaw - this.state.yaw)) > 0.05; }

  /** Start walking; resolves when she has arrived and turned (false if interrupted). */
  walkTo(to: Place, faceYaw = 0): Promise<boolean> {
    this.done?.(false);
    if (!this.spots[to]) return Promise.resolve(false);
    if (this.exit) {
      // standing next to a seat, not on a spot: back out the way she came, through the center
      const b = this.spots[to]!;
      this.path = [...this.exit, ...(to === "center" ? [] : [this.spots.center.pos]), ...b.via, b.pos];
      this.exit = null;
    } else this.path = route(this.place, to, this.spots);
    this.target = to;
    this.finalYaw = faceYaw;
    return new Promise((res) => { this.done = res; });
  }

  /** Way back to the room's center from where she is now (set after sitting somewhere). */
  private exit: [number, number][] | null = null;

  /** Walk through the center and then these points (e.g. to stand in front of a seat). */
  walkPoints(points: [number, number][], faceYaw: number, place: Place, exit: [number, number][]): Promise<boolean> {
    this.done?.(false);
    const back = this.exit ?? [...(this.spots[this.place]?.via ?? [])].reverse();
    const hub: [number, number][] = this.place === "center" && !this.exit ? [] : [this.spots.center.pos];
    this.path = [...back, ...hub, ...points];
    this.exit = [...exit].reverse();
    this.target = place;
    this.finalYaw = faceYaw;
    return new Promise((res) => { this.done = res; });
  }

  /** Put her on a spot instantly (e.g. when the room changes). Cancels any walk. */
  teleport(to: Place) {
    this.done?.(false);
    this.done = null;
    this.path = [];
    this.exit = null;
    this.finalYaw = null;
    this.place = this.target = to;
    const spot = this.spots[to] ?? this.spots.center;
    Object.assign(this.state, { x: spot.pos[0], z: spot.pos[1], yaw: 0, speed: 0, walking: false });
  }

  /** Turn on the spot (e.g. to look at something), resolves when facing it. */
  turnTo(yaw: number): Promise<boolean> {
    this.done?.(false);
    this.path = [];
    this.finalYaw = yaw;
    return new Promise((res) => { this.done = res; });
  }

  update(dt: number): WalkState {
    const s = this.state;
    const next = this.path[0];
    let wantSpeed = 0;
    if (next) {
      const dx = next[0] - s.x, dz = next[1] - s.z;
      const dist = Math.hypot(dx, dz);
      const err = wrap(yawToward(s.x, s.z, next[0], next[1]) - s.yaw);
      s.yaw = wrap(s.yaw + Math.sign(err) * Math.min(Math.abs(err), TURN_RATE * dt));
      const last = this.path.length === 1;
      if (Math.abs(err) < TURN_IN_PLACE) wantSpeed = last ? Math.min(WALK_SPEED, dist * 2.2 + 0.15) : WALK_SPEED;
      const step = Math.min(dist, s.speed * dt);
      if (dist > 1e-4) { s.x += (dx / dist) * step; s.z += (dz / dist) * step; }
      if (dist < 0.03) {
        this.path.shift();
        if (!this.path.length) { s.x = next[0]; s.z = next[1]; this.place = this.target; }
      }
    } else if (this.finalYaw !== null) {
      const err = wrap(this.finalYaw - s.yaw);
      s.yaw = wrap(s.yaw + Math.sign(err) * Math.min(Math.abs(err), TURN_RATE * 0.7 * dt));
      if (Math.abs(err) < 0.02) {
        s.yaw = this.finalYaw;
        this.finalYaw = null;
        const d = this.done; this.done = null; d?.(true);
      }
    }
    // ease speed; turning in place still shuffles the feet a little
    const turning = !next && this.finalYaw !== null;
    const target = Math.max(wantSpeed, turning ? 0.18 : 0);
    s.speed += Math.sign(target - s.speed) * Math.min(Math.abs(target - s.speed), ACCEL * dt);
    s.phase += dt * Math.PI * 2 * 0.95 * Math.max(s.speed, 0) / WALK_SPEED;
    s.walking = s.speed > 0.02;
    return s;
  }
}

/** Walk-cycle bone offsets (normalized VRM bones, model facing +Z) and hip bob. */
export function walkPose(phase: number, weight: number): { bones: BonePose; bob: number } {
  const w = Math.min(Math.max(weight, 0), 1);
  const s = Math.sin(phase), c = Math.cos(phase);
  const leg = 0.42 * w, knee = 0.75 * w, arm = 0.28 * w;
  return {
    bones: {
      leftUpperLeg: [-leg * s, 0, 0],
      rightUpperLeg: [leg * s, 0, 0],
      leftLowerLeg: [knee * Math.max(0, c), 0, 0],
      rightLowerLeg: [knee * Math.max(0, -c), 0, 0],
      leftUpperArm: [arm * s, 0, 0],
      rightUpperArm: [-arm * s, 0, 0],
    },
    bob: -0.018 * w * Math.abs(c),
  };
}

/** Add walk offsets onto a body pose (additive: dances bend the knees, walking swings the legs). */
export function mergeWalk(bones: BonePose, walk: BonePose): BonePose {
  const out: BonePose = { ...bones };
  for (const k of ["leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg"] as const) {
    const b = bones[k] ?? [0, 0, 0], d = walk[k] ?? [0, 0, 0];
    out[k] = [b[0] + d[0], b[1] + d[1], b[2] + d[2]];
  }
  for (const k of ["leftUpperArm", "rightUpperArm"] as const) {
    const b = bones[k], d = walk[k];
    if (b && d) out[k] = [b[0] + d[0], b[1] + d[1], b[2] + d[2]];
  }
  return out;
}
