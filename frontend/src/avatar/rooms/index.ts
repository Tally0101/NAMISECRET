/**
 * Built-in procedural rooms besides the neon bedroom (feature 13). Each has its
 * own walk spots, seats and floor map; the stage builds them like the bedroom.
 */
import type { Room, RoomQuality } from "../room";
import type { RoomSpots } from "../locomotion";
import type { RoomSeats } from "../sitting";
import { buildBeach, BEACH_SEATS, BEACH_SPOTS } from "./beach";
import { buildCafe, CAFE_SEATS, CAFE_SPOTS } from "./cafe";
import { buildArcade, ARCADE_SEATS, ARCADE_SPOTS } from "./arcade";

export interface BuiltinRoom { label: string; build(q: RoomQuality): Room; spots: RoomSpots; seats: RoomSeats }

export const BUILTIN_ROOMS: Record<string, BuiltinRoom> = {
  beach: { label: "Beach at sunset", build: buildBeach, spots: BEACH_SPOTS, seats: BEACH_SEATS },
  cafe: { label: "Café", build: buildCafe, spots: CAFE_SPOTS, seats: CAFE_SEATS },
  arcade: { label: "Retro arcade", build: buildArcade, spots: ARCADE_SPOTS, seats: ARCADE_SEATS },
};
