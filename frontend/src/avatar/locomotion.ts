/**
 * Walking around the bedroom: named spots, simple obstacle-free routes through
 * the middle of the room, turning, and a procedural walk cycle for the legs
 * and arms. Pure maths (no three.js scene access) so it's unit-testable.
 *
 * Room frame: +Z toward the viewer (the webcam side), back wall at z=-1.6,
 * floor y=0. Nami faces +Z when yaw=0.
 */
import type { BonePose, Vec3 } from "./body";

export type Place = "center" | "desk" | "bed" | "window" | "tv" | "shelves";
export const PLACES: Place[] = ["center", "desk", "bed", "window", "tv", "shelves"];

export interface Spot {
  /** Where she stands (x, z). */
  pos: [number, number];
  /** Waypoints from the middle of the room, in order (keeps her off the furniture). */
  via: [number, number][];
  /** What she looks at / shows there (world x, y, z). */
  look: Vec3;
}

export const SPOTS: Record<Place, Spot> = {
  center: { pos: [0, 0.05], via: [], look: [0, 1.4, 2] },
  desk: { pos: [-0.95, -0.62], via: [[-0.5, -0.3]], look: [-1.5, 0.95, -1.35] },
  bed: { pos: [0.45, -0.1], via: [], look: [1.6, 0.55, -0.7] },
  window: { pos: [0.58, -0.78], via: [[0.42, -0.3]], look: [1.4, 1.6, -1.6] },
  tv: { pos: [-0.1, -0.88], via: [[-0.05, -0.4]], look: [-0.15, 1.15, -1.4] },
  shelves: { pos: [-0.68, -0.72], via: [[-0.45, -0.35]], look: [-1.6, 1.85, -1.45] },
};

/** Route from one spot to another: back out through the middle when needed. */
export function route(from: Place, to: Place): [number, number][] {
  if (from === to) return [];
  const back = [...SPOTS[from].via].reverse();
  const hub: [number, number][] = from === "center" || to === "center" ? [] : [SPOTS.center.pos];
  return [...back, ...hub, ...SPOTS[to].via, SPOTS[to].pos];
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

  get busy() { return this.path.length > 0 || this.finalYaw !== null && Math.abs(wrap(this.finalYaw - this.state.yaw)) > 0.05; }

  /** Start walking; resolves when she has arrived and turned (false if interrupted). */
  walkTo(to: Place, faceYaw = 0): Promise<boolean> {
    this.done?.(false);
    this.path = route(this.place, to);
    this.target = to;
    this.finalYaw = faceYaw;
    return new Promise((res) => { this.done = res; });
  }

  /** Put her on a spot instantly (e.g. when the room changes). Cancels any walk. */
  teleport(to: Place) {
    this.done?.(false);
    this.done = null;
    this.path = [];
    this.finalYaw = null;
    this.place = this.target = to;
    Object.assign(this.state, { x: SPOTS[to].pos[0], z: SPOTS[to].pos[1], yaw: 0, speed: 0, walking: false });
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

/** Add walk offsets onto a body pose (arms are additive; legs are owned by walking). */
export function mergeWalk(bones: BonePose, walk: BonePose): BonePose {
  const out: BonePose = { ...bones };
  for (const k of ["leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg"] as const) out[k] = walk[k] ?? [0, 0, 0];
  for (const k of ["leftUpperArm", "rightUpperArm"] as const) {
    const b = bones[k], d = walk[k];
    if (b && d) out[k] = [b[0] + d[0], b[1] + d[1], b[2] + d[2]];
  }
  return out;
}
