/**
 * Floor maps: where things can go in each room. Used by room decorating (is
 * this spot free?) and by her pet (where can it wander or nap?). Pure maths,
 * unit-testable. Room frame as in locomotion.ts (floor y=0, +Z toward the webcam).
 */
import type { RoomSpots } from "./locomotion";
import type { RoomSeats } from "./sitting";

/** Axis-aligned rectangle on the floor: [x0, z0, x1, z1]. */
export type Rect = [number, number, number, number];

export interface FloorMap {
  /** Open floor inside the walls. */
  bounds: Rect;
  /** Built-in furniture footprints (nothing can be placed there). */
  blocked: Rect[];
  /** Where a pet likes to nap (x, y, z): e.g. on the bed. */
  nap?: [number, number, number];
}

export const FLOORS: Record<string, FloorMap> = {
  neon: {
    bounds: [-2.2, -1.5, 2.3, 1.7],
    blocked: [
      [-2.3, -1.6, -0.7, -0.95],  // desk
      [-1.95, -0.85, -1.15, -0.05], // gaming chair
      [-0.7, -1.6, 0.5, -1.15],    // cubby unit + CRT
      [0.4, -1.6, 0.9, -1.1],      // nightstand
      [0.85, -1.6, 2.4, 0.4],      // bed
      [1.35, 0.65, 2.05, 1.25],    // low table
    ],
    nap: [1.75, 0.58, -0.25],
  },
  beach: {
    bounds: [-2.3, -1.6, 2.3, 1.8],
    blocked: [
      [-2.6, -1.5, -2.0, -0.9],   // left palm
      [2.2, -0.9, 2.8, -0.3],     // right palm
      [-2.15, 0.75, -1.85, 1.05], // umbrella pole
      [-2.15, -0.65, -0.75, -0.2], // driftwood bench
      [1.05, -0.85, 1.85, -0.05], // bonfire
      [1.6, 0.7, 2.2, 1.1],       // cooler
    ],
    nap: [-1.6, 0.02, 1.05],      // on the beach towel
  },
  cafe: {
    bounds: [-2.2, -1.5, 2.3, 1.9],
    blocked: [
      [-1.85, -1.6, 0.85, -0.95],  // counter
      [-1.65, 0.35, -0.85, 1.15],  // round table
      [-1.5, 1.45, -1.0, 1.95],    // chair she sits on
      [-2.1, 0.15, -1.6, 0.65],    // second chair
      [1.25, -0.35, 1.85, 0.45],   // booth table
      [1.8, -0.2, 2.4, 1.4],       // booth
      [-2.2, -1.5, -1.8, -1.1], [1.9, -1.5, 2.3, -1.1], // plants
    ],
    nap: [2.05, 0.5, 1.15],        // curled up on the booth seat
  },
  arcade: {
    bounds: [-2.2, -1.5, 2.3, 1.9],
    blocked: [
      [-2.0, -1.6, 0.9, -0.85],    // cabinet row
      [1.4, -1.55, 2.35, -0.65],   // claw machine
      [-1.9, -0.05, -1.0, 0.6],    // racing cabinet
      [-1.75, 0.7, -1.15, 1.3],    // racing seat
      [1.65, 0.2, 2.35, 1.7],      // sofa
    ],
    nap: [1.95, 0.42, 1.2],        // on the sofa
  },
  "lonely-starlight": {
    bounds: [-1.0, -1.2, 1.4, 1.4],
    blocked: [[-4, -1.8, -1.1, 0.7], [-3, 1.5, 0.2, 2.4]],
  },
};

/** A room without a map: a small square around her mark. */
export const DEFAULT_FLOOR: FloorMap = { bounds: [-1, -0.8, 1, 1.2], blocked: [] };
export const floorOf = (room: string): FloorMap => FLOORS[room] ?? DEFAULT_FLOOR;

export const inside = (x: number, z: number, r: Rect, pad = 0) =>
  x >= r[0] - pad && x <= r[2] + pad && z >= r[1] - pad && z <= r[3] + pad;

export const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Footprint of something w x d centred at (x, z), turned by a multiple of 90 degrees. */
export function footprint(x: number, z: number, w: number, d: number, rot: number): Rect {
  const quarter = Math.round(rot / (Math.PI / 2)) % 2 !== 0;
  const hw = (quarter ? d : w) / 2, hd = (quarter ? w : d) / 2;
  return [x - hw, z - hd, x + hw, z + hd];
}

/** Distance from point p to segment ab. */
export function segDist(px: number, pz: number, a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / len2)) : 0;
  return Math.hypot(px - (a[0] + t * dx), pz - (a[1] + t * dz));
}

/** Every path segment she walks in a room (center -> each spot and each seat). */
export function walkSegments(spots: RoomSpots, seats: RoomSeats = {}): [[number, number], [number, number]][] {
  const out: [[number, number], [number, number]][] = [];
  const chain = (pts: [number, number][]) => { for (let i = 1; i < pts.length; i++) out.push([pts[i - 1], pts[i]]); };
  const c = spots.center.pos;
  for (const s of Object.values(spots)) if (s) chain([c, ...s.via, s.pos]);
  for (const s of Object.values(seats)) if (s) chain([c, ...s.via, s.stand]);
  return out;
}

/** Does a rectangle come within `clear` metres of any of her paths? */
export function blocksPath(r: Rect, segs: [[number, number], [number, number]][], clear = 0.22): boolean {
  const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
  const reach = Math.hypot(r[2] - r[0], r[3] - r[1]) / 2;
  for (const [a, b] of segs) {
    if (segDist(cx, cz, a, b) > reach + clear) continue; // far away
    // sample the rectangle's edges and middle
    for (const [x, z] of [[cx, cz], [r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]], [cx, r[1]], [cx, r[3]], [r[0], cz], [r[2], cz]] as const) {
      if (segDist(x, z, a, b) < clear) return true;
    }
    // the path might cross the rectangle without coming near a sample point
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      if (inside(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, r, clear * 0.5)) return true;
    }
  }
  return false;
}

export type PlaceCheck = { ok: true } | { ok: false; why: string };

/** Can something with footprint `r` go here? */
export function canPlace(r: Rect, map: FloorMap, others: Rect[], segs: [[number, number], [number, number]][]): PlaceCheck {
  const b = map.bounds;
  if (r[0] < b[0] || r[1] < b[1] || r[2] > b[2] || r[3] > b[3]) return { ok: false, why: "too close to the wall" };
  if (map.blocked.some((x) => overlaps(r, x))) return { ok: false, why: "there's furniture there" };
  if (others.some((x) => overlaps(r, x))) return { ok: false, why: "something's already there" };
  if (blocksPath(r, segs)) return { ok: false, why: "that would block where Nami walks" };
  return { ok: true };
}

/** Is a straight line clear of furniture (for the pet)? */
export function lineClear(a: [number, number], b: [number, number], rects: Rect[], pad = 0.08): boolean {
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    if (rects.some((r) => inside(x, z, r, pad))) return false;
  }
  return true;
}

/** A random free floor point reachable in a straight line from `from` (or null after a few tries). */
export function randomFreePoint(from: [number, number], map: FloorMap, rects: Rect[], rng: () => number = Math.random): [number, number] | null {
  const b = map.bounds;
  for (let i = 0; i < 24; i++) {
    const p: [number, number] = [b[0] + 0.2 + rng() * (b[2] - b[0] - 0.4), b[1] + 0.2 + rng() * (b[3] - b[1] - 0.4)];
    if (Math.hypot(p[0] - from[0], p[1] - from[1]) < 0.5) continue;
    if (rects.some((r) => inside(p[0], p[1], r, 0.12))) continue;
    if (lineClear(from, p, rects)) return p;
  }
  return null;
}
