/**
 * Where holiday floor decorations (tree, balloons, cake, pumpkins) can stand in a room
 * without getting in Nami's way: inside the walls, off furniture and Tally's own items,
 * clear of every path she walks, and never between her and the webcam at any of her
 * spots or seats (the webcam looks at her from the +Z side). Pure, so it's unit-tested.
 */
import { canPlace, type FloorMap, type Rect, walkSegments } from "./floor";
import type { RoomSpots } from "./locomotion";
import type { RoomSeats } from "./sitting";

/** Half-width of the view corridor in front of her (m), on top of the item's own half size. */
const VIEW_HALF = 0.55;
const STEP = 0.1;

/** Where she stands or sits in this room. */
function herPoints(spots: RoomSpots, seats: RoomSeats): [number, number][] {
  const pts: [number, number][] = [];
  for (const s of Object.values(spots)) if (s) pts.push(s.pos);
  for (const s of Object.values(seats)) if (s) pts.push(s.stand, s.hips);
  return pts;
}

/** Would something at (x, z) with half size h stand between her and the webcam? */
export function inView(x: number, z: number, h: number, her: [number, number][]): boolean {
  return her.some(([px, pz]) => z + h > pz - 0.15 && Math.abs(x - px) < VIEW_HALF + h);
}

/**
 * Find a free spot for each footprint size (metres, square), in order. Returns null for a
 * size that doesn't fit anywhere safe: better no tree than a tree in her face.
 */
export function floorSpots(map: FloorMap, spots: RoomSpots, seats: RoomSeats, others: Rect[], sizes: number[]): ([number, number] | null)[] {
  const segs = walkSegments(spots, seats);
  const her = herPoints(spots, seats);
  const taken: Rect[] = [...others];
  const [bx0, bz0, bx1, bz1] = map.bounds;
  return sizes.map((size) => {
    const h = size / 2;
    let best: [number, number] | null = null;
    let bestScore = Infinity;
    for (let x = bx0 + h; x <= bx1 - h + 1e-6; x += STEP) {
      for (let z = bz0 + h; z <= bz1 - h + 1e-6; z += STEP) {
        const r: Rect = [x - h, z - h, x + h, z + h];
        if (!canPlace(r, map, taken, segs).ok || inView(x, z, h, her)) continue;
        // snug against a wall, and toward the back of the room (out of the picture's way)
        const wall = Math.min(x - h - bx0, bx1 - (x + h), z - h - bz0);
        const score = wall * 2 + (z - bz0) / (bz1 - bz0);
        if (score < bestScore) { bestScore = score; best = [x, z]; }
      }
    }
    if (best) taken.push([best[0] - h, best[1] - h, best[0] + h, best[1] + h]);
    return best;
  });
}

/**
 * Small surfaces (furniture tops) for when a room has no safe floor left, like the neon
 * bedroom: there the tree becomes a mini tree on the windowsill, behind wherever she stands.
 * [x, y, z] of the top surface. Only rooms that need them are listed.
 */
export const SURFACES: Record<string, [number, number, number][]> = {
  neon: [
    [0.66, 0.98, -1.46],   // windowsill, left end
    [2.0, 0.55, -1.35],    // bed head, right corner (behind her when she sits on the bed)
    [-0.88, 0.78, -1.45],  // desk, right end by the drawers
  ],
};

export interface Slot { pos: [number, number, number]; surface: boolean }

/** A slot for each floor decoration: safe floor first, then a surface; null if neither is left. */
export function decorSlots(room: string, map: FloorMap, spots: RoomSpots, seats: RoomSeats, others: Rect[], sizes: number[],
                           blocked: [number, number, number][] = []): (Slot | null)[] {
  // things already standing somewhere (her story props): floor ones block the floor, any of them block a surface
  const near = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.35 && Math.abs(a[1] - b[1]) < 0.35;
  const floorBlocks: Rect[] = blocked.filter((b) => b[1] < 0.3).map(([x, , z]) => [x - 0.3, z - 0.3, x + 0.3, z + 0.3]);
  const floor = floorSpots(map, spots, seats, [...others, ...floorBlocks], sizes);
  const free = (SURFACES[room] ?? []).filter((s) => !blocked.some((b) => near(s, b)));
  return floor.map((f) => (f ? { pos: [f[0], 0, f[1]], surface: false } : free.length ? { pos: free.shift()!, surface: true } : null));
}
