import { describe, expect, it } from "vitest";
import { mergeWalk, NEON_SPOTS, placesOf, route, SPOTS, Walker, walkPose } from "./locomotion";
import { ROOM_LAYOUTS } from "./customRoom";
import { REST } from "./body";
// furniture footprints (x0, x1, z0, z1) from room.ts, padded by her body radius
const R = 0.15;
const BLOCKS = [
    [0.85, 2.35, -1.55, 0.35], // bed (head under the window, foot toward the viewer)
    [-2.25, -0.75, -1.58, -0.96], // desk + drawer unit
    [-1.85, -1.25, -0.72, -0.12], // gaming chair
    [-0.6, 0.4, -1.58, -1.18], // cubby unit with the CRT
    [0.46, 0.8, -1.57, -1.23], // nightstand
    [1.28, 2.08, 0.7, 1.2], // low table
    [-2.2, -1.9, 0.3, 0.6], // plant
];
const inside = (x, z) => BLOCKS.some(([a, b, c, d]) => x > a - R && x < b + R && z > c - R && z < d + R);
describe("routes", () => {
    it("never cross furniture between any two spots", () => {
        for (const a of placesOf(NEON_SPOTS))
            for (const b of placesOf(NEON_SPOTS)) {
                const pts = [NEON_SPOTS[a].pos, ...route(a, b)];
                for (let i = 1; i < pts.length; i++) {
                    for (let t = 0; t <= 1; t += 0.02) {
                        const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
                        const z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
                        expect(inside(x, z), `${a}->${b} at (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(false);
                    }
                }
            }
    });
});
describe("Walker", () => {
    it("walks to a spot, then turns to face the webcam", async () => {
        const w = new Walker();
        let done = null;
        void w.walkTo("tv").then((ok) => { done = ok; });
        let walked = false;
        for (let i = 0; i < 60 * 20 && done === null; i++) {
            const s = w.update(1 / 60);
            walked ||= s.walking;
            await Promise.resolve();
        }
        expect(done).toBe(true);
        expect(walked).toBe(true);
        expect(w.place).toBe("tv");
        expect(w.state.x).toBeCloseTo(SPOTS.tv.pos[0], 2);
        expect(w.state.yaw).toBeCloseTo(0, 2);
    });
    it("a new walk interrupts the old one", async () => {
        const w = new Walker();
        const first = w.walkTo("desk");
        w.update(0.2);
        const second = w.walkTo("bed");
        expect(await first).toBe(false);
        let ok = null;
        void second.then((v) => { ok = v; });
        for (let i = 0; i < 60 * 20 && ok === null; i++) {
            w.update(1 / 60);
            await Promise.resolve();
        }
        expect(ok).toBe(true);
        expect(w.place).toBe("bed");
    });
});
describe("walk cycle", () => {
    it("swings legs in opposition and leaves the rest pose alone when still", () => {
        const p = walkPose(Math.PI / 2, 1).bones;
        expect(p.leftUpperLeg[0]).toBeLessThan(0);
        expect(p.rightUpperLeg[0]).toBeGreaterThan(0);
        const still = mergeWalk(REST, walkPose(1.3, 0).bones);
        still.leftUpperArm.forEach((v, i) => expect(v).toBeCloseTo(REST.leftUpperArm[i]));
        still.leftUpperLeg.forEach((v) => expect(v).toBeCloseTo(0));
    });
});
describe("Lonely Starlight walk map", () => {
    // furniture footprints measured from the model (raycast floor map), metres
    const LS_BLOCKS = [
        [-4.0, -1.12, -1.76, 0.74], // bed
        [-3.2, 0.25, 1.52, 2.27], // couch cushions
        [-0.05, 0.55, 1.5, 3.0], // low table / cushions right of the couch
        [-4.0, 2.1, -2.0, -1.6], // hex-light wall
    ];
    const r = 0.12;
    const hit = (x, z) => LS_BLOCKS.some(([a, b, c, d]) => x > a - r && x < b + r && z > c - r && z < d + r);
    const spots = ROOM_LAYOUTS["lonely-starlight"].spots;
    it("has bed, window and couch, and routes avoid the furniture", () => {
        expect(placesOf(spots)).toEqual(["center", "bed", "window", "couch"]);
        const places = placesOf(spots);
        for (const a of places)
            for (const b of places) {
                const pts = [spots[a].pos, ...route(a, b, spots)];
                for (let i = 1; i < pts.length; i++)
                    for (let t = 0; t <= 1; t += 0.02) {
                        const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
                        expect(hit(x, z), `${a}->${b} at (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(false);
                    }
            }
    });
    it("refuses places the room doesn't have", async () => {
        const w = new Walker();
        w.setSpots(spots);
        expect(w.has("desk")).toBe(false);
        expect(await w.walkTo("desk")).toBe(false);
        let ok = null;
        void w.walkTo("couch").then((v) => { ok = v; });
        for (let i = 0; i < 60 * 20 && ok === null; i++) {
            w.update(1 / 60);
            await Promise.resolve();
        }
        expect(ok).toBe(true);
        expect(w.state.x).toBeCloseTo(spots.couch.pos[0], 2);
    });
});
