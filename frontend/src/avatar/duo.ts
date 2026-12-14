/**
 * Duo mode on the stage: where the second companion stands, how the webcam frames two people,
 * and who looks at whom. Pure (no three.js) so it's unit-tested.
 *
 * The webcam side of every room is +z, so "beside her" means along x: the partner stands
 * at her right (screen right) unless a wall is in the way, then at her left.
 */

export type Rect = [number, number, number, number]; // x0, z0, x1, z1
export interface Spot { x: number; z: number; yaw: number }

/** Two avatars at most (each VRM costs skinning + spring-bone time every frame). */
export const MAX_ON_STAGE = 2;
export const SIDE_GAP = 0.72;     // metres between the two, shoulder room for most VRoid models
const TURN_IN = 0.28;             // radians the partner turns toward her (reads as "together")
const WALL_MARGIN = 0.3;

function inside(b: Rect, x: number, z: number, m = WALL_MARGIN) {
  return x >= b[0] + m && x <= b[2] - m && z >= b[1] + m && z <= b[3] - m;
}

/** Hits a blocked rectangle (furniture), with a little margin. */
function blocked(rects: Rect[], x: number, z: number, m = 0.15) {
  return rects.some((r) => x >= r[0] - m && x <= r[2] + m && z >= r[1] - m && z <= r[3] + m);
}

/** Where the partner should stand next to her: her right, else her left, else a step in front. */
export function partnerSpot(her: { x: number; z: number }, bounds: Rect, rects: Rect[] = []): Spot {
  const tries: [number, number, number][] = [
    [her.x + SIDE_GAP, her.z + 0.05, -TURN_IN],   // her right, turned a little toward her
    [her.x - SIDE_GAP, her.z + 0.05, TURN_IN],    // her left
    [her.x + SIDE_GAP * 0.8, her.z + 0.45, -TURN_IN * 1.6],
    [her.x - SIDE_GAP * 0.8, her.z + 0.45, TURN_IN * 1.6],
  ];
  for (const [x, z, yaw] of tries) if (inside(bounds, x, z) && !blocked(rects, x, z)) return { x, z, yaw };
  // nowhere free: stand at her right, pulled inside the room
  const [x, z, yaw] = tries[0];
  return {
    x: Math.min(bounds[2] - WALL_MARGIN, Math.max(bounds[0] + WALL_MARGIN, x)),
    z: Math.min(bounds[3] - WALL_MARGIN, Math.max(bounds[1] + WALL_MARGIN, z)), yaw,
  };
}

/** Move toward a spot at walking speed. Returns the new position and how fast it moved (m/s). */
export function stepToward(cur: { x: number; z: number }, target: { x: number; z: number }, dt: number, maxSpeed = 1.1) {
  const dx = target.x - cur.x, dz = target.z - cur.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.01 || dt <= 0) return { x: target.x, z: target.z, speed: 0, heading: 0 };
  const step = Math.min(d, maxSpeed * dt);
  return { x: cur.x + (dx / d) * step, z: cur.z + (dz / d) * step, speed: step / dt, heading: Math.atan2(dx, dz) };
}

/**
 * Two-person framing: aim between both heads and step back far enough to fit both.
 * `distance` is the usual single face-shot distance.
 */
export function duoFraming(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, distance: number) {
  const sep = Math.hypot(a.x - b.x, a.z - b.z);
  return {
    focus: { x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) - 0.02, z: (a.z + b.z) / 2 },
    distance: distance + 0.35 + sep * 1.25,
  };
}

/**
 * Head yaw toward whoever is talking (radians, + turns toward +x). The listener looks over;
 * the talker mostly faces the webcam with a small glance across.
 */
export function gazeYaw(self: "lead" | "partner", talker: "lead" | "partner" | null, selfX: number, otherX: number): number {
  if (!talker) return 0;
  const toward = Math.sign(otherX - selfX) || 1;
  return talker === self ? toward * 0.08 : toward * 0.42;
}

/** A second reply voice must sound different: same voice id gets a higher pitch. */
export function partnerPitch(leadVoice: string, partnerVoice: string): number {
  return leadVoice === partnerVoice ? 1.12 : 1;
}
