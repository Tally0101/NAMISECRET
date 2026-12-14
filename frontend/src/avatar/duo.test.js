import { describe, expect, it } from "vitest";
import { duoFraming, gazeYaw, MAX_ON_STAGE, partnerPitch, partnerSpot, SIDE_GAP, stepToward } from "./duo";
const ROOM = [-2.2, -1.5, 2.3, 1.7];
describe("duo stage", () => {
    it("stands at her right, turned toward her", () => {
        const s = partnerSpot({ x: 0, z: 0 }, ROOM);
        expect(s.x).toBeCloseTo(SIDE_GAP);
        expect(s.yaw).toBeLessThan(0);
    });
    it("goes to her left next to the right wall, and avoids furniture", () => {
        expect(partnerSpot({ x: 1.9, z: 0 }, ROOM).x).toBeLessThan(1.9);
        const desk = [0.4, -0.4, 1.2, 0.4];
        const s = partnerSpot({ x: 0, z: 0 }, ROOM, [desk]);
        expect(s.x).toBeLessThan(0);
    });
    it("stays inside the room when there's nowhere free", () => {
        const tiny = [-0.5, -0.5, 0.5, 0.5];
        const s = partnerSpot({ x: 0, z: 0 }, tiny);
        expect(s.x).toBeLessThanOrEqual(0.2);
        expect(s.z).toBeLessThanOrEqual(0.2);
    });
    it("walks at walking speed, never teleports", () => {
        const a = stepToward({ x: 0, z: 0 }, { x: 2, z: 0 }, 0.1);
        expect(a.x).toBeCloseTo(0.11);
        expect(a.speed).toBeCloseTo(1.1);
        expect(stepToward({ x: 1, z: 1 }, { x: 1, z: 1 }, 0.1).speed).toBe(0);
    });
    it("frames both heads", () => {
        const f = duoFraming({ x: 0, y: 1.5, z: 0 }, { x: 0.7, y: 1.45, z: 0 }, 1.4);
        expect(f.focus.x).toBeCloseTo(0.35);
        expect(f.distance).toBeGreaterThan(1.4 + 0.7);
    });
    it("the listener looks at the talker", () => {
        expect(gazeYaw("lead", "partner", 0, 0.7)).toBeGreaterThan(0.3);
        expect(gazeYaw("partner", "lead", 0.7, 0)).toBeLessThan(-0.3);
        expect(Math.abs(gazeYaw("lead", "lead", 0, 0.7))).toBeLessThan(0.1);
        expect(gazeYaw("lead", null, 0, 0.7)).toBe(0);
    });
    it("keeps the two voices apart and the cast small", () => {
        expect(partnerPitch("piper:a", "piper:a")).toBeGreaterThan(1);
        expect(partnerPitch("piper:a", "piper:b")).toBe(1);
        expect(MAX_ON_STAGE).toBe(2);
    });
});
