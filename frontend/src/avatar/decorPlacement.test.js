import { describe, expect, it } from "vitest";
import { roomSeats, roomSpots } from "./customRoom";
import { decorSlots, floorSpots, inView } from "./decorPlacement";
import { canPlace, floorOf, walkSegments } from "./floor";
const ROOMS = ["neon", "beach", "cafe", "arcade", "lonely-starlight"];
const SIZES = [0.75, 0.5, 0.4];
function her(room) {
    const pts = [];
    for (const s of Object.values(roomSpots(room, "neon")))
        if (s)
            pts.push(s.pos);
    for (const s of Object.values(roomSeats(room, "neon")))
        if (s)
            pts.push(s.stand, s.hips);
    return pts;
}
describe("holiday decor placement", () => {
    it("puts nothing between her and the webcam", () => {
        expect(inView(0, 0.6, 0.3, [[0, 0]])).toBe(true); // right in front of her
        expect(inView(0, -1.2, 0.3, [[0, 0]])).toBe(false); // behind her
        expect(inView(1.5, 0.6, 0.3, [[0, 0]])).toBe(false); // well off to the side
    });
    for (const room of ROOMS) {
        it(`${room}: floor spots are clear of her spots, paths, view and each other`, () => {
            const map = floorOf(room);
            const spots = roomSpots(room, "neon");
            const seats = roomSeats(room, "neon");
            const segs = walkSegments(spots, seats);
            const got = floorSpots(map, spots, seats, [], SIZES);
            const placed = [];
            got.forEach((p, i) => {
                if (!p)
                    return;
                const h = SIZES[i] / 2;
                const r = [p[0] - h, p[1] - h, p[0] + h, p[1] + h];
                expect(canPlace(r, map, placed, segs).ok).toBe(true);
                expect(inView(p[0], p[1], h, her(room))).toBe(false);
                placed.push(r);
            });
        });
    }
    it("neon bedroom: no safe floor, so the tree goes on a surface behind her", () => {
        const slots = decorSlots("neon", floorOf("neon"), roomSpots("neon", "neon"), roomSeats("neon", "neon"), [], SIZES);
        expect(slots[0]?.surface).toBe(true);
        for (const s of slots)
            if (s)
                expect(inView(s.pos[0], s.pos[2], 0.1, her("neon"))).toBe(false);
    });
    it("avoids Tally's own furniture", () => {
        const map = floorOf("cafe");
        const spots = roomSpots("cafe", "neon");
        const seats = roomSeats("cafe", "neon");
        const first = floorSpots(map, spots, seats, [], [0.75])[0];
        const blocker = [first[0] - 0.5, first[1] - 0.5, first[0] + 0.5, first[1] + 0.5];
        const second = floorSpots(map, spots, seats, [blocker], [0.75])[0];
        expect(second).not.toEqual(first);
    });
    it("doesn't put the tree on top of her story props (telescope on the windowsill)", () => {
        const telescope = [0.62, 0.98, -1.42];
        const slots = decorSlots("neon", floorOf("neon"), roomSpots("neon", "neon"), roomSeats("neon", "neon"), [], SIZES, [telescope]);
        for (const s of slots)
            if (s)
                expect(Math.hypot(s.pos[0] - telescope[0], s.pos[2] - telescope[2])).toBeGreaterThan(0.35);
    });
});
