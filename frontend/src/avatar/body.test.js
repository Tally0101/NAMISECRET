import { describe, expect, it } from "vitest";
import { BodyLayers, REST, clipFor, mirror, sampleClip, BODY_GESTURES, IDLE_CLIPS } from "./body";
import { GESTURES } from "../lib/types";
const run = (b, secs, phase = "idle") => {
    let f = b.update(0, phase);
    for (let t = 0; t < secs; t += 1 / 30)
        f = b.update(1 / 30, phase);
    return f;
};
describe("body clips", () => {
    it("every body gesture is a known gesture and has a clip", () => {
        for (const g of BODY_GESTURES) {
            expect(GESTURES).toContain(g);
            expect(clipFor(g)?.priority).toBeGreaterThan(0);
        }
        for (const i of IDLE_CLIPS)
            expect(clipFor(i)?.priority).toBe(0);
    });
    it("mirror swaps sides and flips y/z", () => {
        expect(mirror({ leftUpperArm: [0.1, 0.2, 0.3] })).toEqual({ rightUpperArm: [0.1, -0.2, -0.3] });
    });
    it("clips start and end at the base pose", () => {
        const wave = clipFor("wave");
        const close = (a, b) => b.forEach((v, i) => expect(a?.[i]).toBeCloseTo(v, 9));
        close(sampleClip(wave, 0, REST).bones.rightUpperArm, REST.rightUpperArm);
        close(sampleClip(wave, 1, REST).bones.rightUpperArm, REST.rightUpperArm);
        expect(sampleClip(wave, 0.3, REST).bones.rightUpperArm).not.toEqual(REST.rightUpperArm);
    });
});
describe("BodyLayers", () => {
    it("plays a gesture, then returns exactly to rest", () => {
        const b = new BodyLayers(() => 0.99); // no idle for a while
        expect(b.play("wave")).toBe(true);
        const mid = run(b, 1.0);
        expect(mid.active).toBe("wave");
        expect(mid.bones.rightUpperArm).not.toEqual(REST.rightUpperArm);
        const end = run(b, 1.5);
        expect(end.active).toBeNull();
        expect(end.bones).toEqual(REST);
    });
    it("blocks immediate repeats and lower-priority interruptions", () => {
        const b = new BodyLayers(() => 0.99);
        expect(b.play("facepalm")).toBe(true); // priority 3
        expect(b.play("think")).toBe(false); // priority 1 can't interrupt
        run(b, 3);
        expect(b.play("facepalm")).toBe(false); // still cooling down
        expect(b.play("facepalm", { force: true })).toBe(true);
        expect(b.dropped).toBe(2);
    });
    it("higher priority replaces lower, and gestures cancel idle moves", () => {
        const b = new BodyLayers(() => 0.99);
        expect(b.playIdle("stretch")).toBe(true);
        run(b, 0.5);
        expect(b.play("explain")).toBe(true);
        expect(b.activeIdle).toBeNull();
        expect(b.play("cheer")).toBe(true);
        expect(b.activeGesture).toBe("cheer");
    });
    it("idles only when not talking, and never the same idle twice in a row", () => {
        let i = 0;
        const seq = [0, 0, 0.1, 0.1, 0.5, 0.5, 0.9, 0.9];
        const b = new BodyLayers(() => seq[i++ % seq.length]);
        run(b, 30, "speaking");
        expect(b.activeIdle).toBeNull();
        const seen = [];
        for (let k = 0; k < 600; k++) {
            b.update(0.1, "idle");
            const cur = b.activeIdle;
            if (cur && cur !== seen.at(-1))
                seen.push(cur);
        }
        expect(seen.length).toBeGreaterThan(2);
        for (let k = 1; k < seen.length; k++)
            expect(seen[k]).not.toBe(seen[k - 1]);
    });
    it("never drives the mouth", () => {
        for (const g of [...BODY_GESTURES, ...IDLE_CLIPS]) {
            for (const k of clipFor(g).keys)
                expect(Object.keys(k.face ?? {})).not.toContain("aa");
        }
    });
});
