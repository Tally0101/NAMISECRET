import { describe, expect, it } from "vitest";
import { dancePose, easeEnergy, mergeDance, moveFor, pulse } from "./dance";
describe("dance", () => {
    it("does nothing with no energy", () => {
        const f = dancePose({ phase: 0, beat: 0, energy: 0, seated: false, walking: false });
        expect(f.bones).toEqual({});
        expect(f.bounce).toBe(0);
    });
    it("dips on the beat and rises between beats", () => {
        const on = dancePose({ phase: 0, beat: 4, energy: 1, seated: false, walking: false });
        const off = dancePose({ phase: 0.5, beat: 4, energy: 1, seated: false, walking: false });
        expect(on.bounce).toBeLessThan(off.bounce);
        expect(on.head.pitch).toBeGreaterThan(off.head.pitch);
        expect(pulse(0)).toBeCloseTo(1);
        expect(pulse(0.5)).toBeCloseTo(0);
    });
    it("only nods and sways when seated, and leaves legs to walking", () => {
        const sit = dancePose({ phase: 0, beat: 0, energy: 1, seated: true, walking: false });
        expect(Object.keys(sit.bones).some((k) => k.includes("Leg") || k.includes("Arm"))).toBe(false);
        const walk = dancePose({ phase: 0, beat: 0, energy: 1, seated: false, walking: true });
        expect(Object.keys(walk.bones).some((k) => k.includes("Leg"))).toBe(false);
    });
    it("changes moves every 8 beats and keeps offsets small", () => {
        expect(moveFor(0)).not.toBe(moveFor(8));
        for (let beat = 0; beat < 64; beat++)
            for (const phase of [0, 0.25, 0.5, 0.75]) {
                const f = dancePose({ phase, beat, energy: 1, seated: false, walking: false });
                for (const v of Object.values(f.bones))
                    for (const x of v)
                        expect(Math.abs(x)).toBeLessThan(1.2);
            }
    });
    it("adds onto the pose and eases energy", () => {
        expect(mergeDance({ hips: [0.1, 0, 0] }, { hips: [0.1, 0.2, 0], chest: [0, 0, 0.1] }))
            .toEqual({ hips: [0.2, 0.2, 0], chest: [0, 0, 0.1] });
        const e = easeEnergy(0, 1, 0.5);
        expect(e).toBeGreaterThan(0);
        expect(e).toBeLessThan(1);
    });
});
