import { buildBeach, BEACH_SEATS, BEACH_SPOTS } from "./beach";
import { buildCafe, CAFE_SEATS, CAFE_SPOTS } from "./cafe";
import { buildArcade, ARCADE_SEATS, ARCADE_SPOTS } from "./arcade";
export const BUILTIN_ROOMS = {
    beach: { label: "Beach at sunset", build: buildBeach, spots: BEACH_SPOTS, seats: BEACH_SEATS },
    cafe: { label: "Café", build: buildCafe, spots: CAFE_SPOTS, seats: CAFE_SEATS },
    arcade: { label: "Retro arcade", build: buildArcade, spots: ARCADE_SPOTS, seats: ARCADE_SEATS },
};
