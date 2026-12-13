/**
 * Daily routine on screen (feature 7): pick the one move that puts Nami where her
 * routine says she'd be, using only the walk/sit actions the room really has.
 * Pure, so it's tested without a 3D scene.
 */
import type { SceneAction } from "../avatar/stage";
import type { RoutineBlock } from "./lifeApi";

export interface Where { location: string; sitting: string | null; places: string[] | null; seats: string[] | null }

export function routineMove(block: RoutineBlock, where: Where): SceneAction | null {
  const seats = where.seats ?? [];
  const places = where.places ?? [];
  const seat = block.seats.find((s) => seats.includes(s));
  if (seat) return where.sitting === seat ? null : { type: "sit", target: seat };
  const place = block.places.find((p) => places.includes(p));
  if (place) {
    if (where.sitting) return { type: "stand", target: "none" };   // get up first, walk next time
    return where.location === place ? null : { type: "walk_to", target: place };
  }
  return null;   // this room has nowhere fitting: she stays put
}

/** Minutes of quiet before she goes back to her routine (never while you're talking or playing). */
export const IDLE_BEFORE_ROUTINE_MS = 2 * 60 * 1000;
