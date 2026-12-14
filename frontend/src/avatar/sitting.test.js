import { describe, expect, it } from "vitest";
import { DEFAULT_LEGS, mergeSit, NEON_SEATS, seatedAngles, seatsOf, Sitter } from "./sitting";
import { ROOM_LAYOUTS } from "./customRoom";
import { Walker } from "./locomotion";
describe("sitting", () => {
    it("bends the legs so her feet reach the floor from the seat", () => {
        const legs = { joint: 0.88, thigh: 0.38, shin: 0.5 };
        for (const h of [0.36, 0.5, 0.55]) {
            const a = seatedAngles(legs, h);
            const knee = h + 0.07 - legs.thigh * Math.cos(a.thigh);
            expect(knee - legs.shin).toBeLessThan(0.06); // feet at (or just above) the floor
            expect(knee - legs.shin).toBeGreaterThan(-0.12); // and not pushed through it
            expect(a.drop).toBeCloseTo(h + 0.07 - legs.joint);
        }
    });
    it("goes down onto the seat and back up to where she stood", async () => {
        const s = new Sitter();
        const seat = NEON_SEATS.bed;
        const down = s.sitDown("bed", seat);
        let p = null;
        for (let t = 0; t < 1.5; t += 0.05)
            p = s.update(0.05) ?? p;
        expect(await down).toBe(true);
        expect(s.seated).toBe(true);
        expect(p.x).toBeCloseTo(seat.hips[0]);
        expect(p.z).toBeCloseTo(seat.hips[1]);
        const up = s.standUp();
        for (let t = 0; t < 1.5; t += 0.05)
            p = s.update(0.05) ?? p;
        expect(await up).toBe(true);
        expect(s.active).toBe(false);
        expect(p.z).toBeCloseTo(seat.stand[1]);
    });
    it("replaces the legs and puts the hands on her lap only while seated", () => {
        const a = seatedAngles(DEFAULT_LEGS, 0.5);
        const rest = { leftUpperArm: [0.1, 0, -1.2] };
        expect(mergeSit(rest, 0, a)).toBe(rest);
        const seated = mergeSit(rest, 1, a);
        expect(seated.leftUpperLeg[0]).toBeCloseTo(-a.thigh);
        expect(seated.leftUpperArm[0]).toBeLessThan(0);
    });
    it("knows each room's seats", () => {
        expect(seatsOf(NEON_SEATS)).toEqual(["bed", "chair"]);
        expect(seatsOf(ROOM_LAYOUTS["lonely-starlight"].seats)).toEqual(["bed", "couch"]);
    });
    it("walks to a seat and back out the same way", async () => {
        const w = new Walker();
        const seat = NEON_SEATS.chair;
        let arrived = false;
        const go = w.walkPoints([...seat.via, seat.stand], seat.yaw, seat.place, seat.via).then((ok) => (arrived = ok));
        for (let i = 0; i < 800 && !arrived; i++) {
            w.update(0.05);
            await Promise.resolve();
        }
        expect(await go).toBe(true);
        expect(w.state.x).toBeCloseTo(seat.stand[0]);
        expect(w.state.z).toBeCloseTo(seat.stand[1]);
        let there = false;
        const back = w.walkTo("bed").then((ok) => (there = ok));
        const xs = [];
        for (let i = 0; i < 800 && !there; i++) {
            w.update(0.05);
            xs.push([w.state.x, w.state.z]);
            await Promise.resolve();
        }
        expect(await back).toBe(true);
        // went back through the chair's approach point before crossing the room
        expect(xs.some(([x, z]) => Math.abs(x - seat.via[0][0]) < 0.05 && Math.abs(z - seat.via[0][1]) < 0.05)).toBe(true);
    });
});
