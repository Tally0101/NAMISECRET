import { describe, expect, it } from "vitest";
import { CHANGE, HEARTBEAT_MS, MIN_GAP_MS, SamplePolicy, difference, fitSize, signature } from "./screenShare";
const flat = (v, n = 4) => new Float32Array(n).fill(v);
describe("screen sampling", () => {
    it("makes a grey signature from RGBA", () => {
        const s = signature(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]));
        expect(s[0]).toBeCloseTo(1);
        expect(s[1]).toBe(0);
    });
    it("measures change between thumbnails", () => {
        expect(difference(null, flat(0.5))).toBe(1);
        expect(difference(flat(0.5), flat(0.5))).toBe(0);
        expect(difference(flat(0.2), flat(0.7))).toBeCloseTo(0.5);
    });
    it("sends the first frame, then only on change after the gap, plus a heartbeat", () => {
        const p = new SamplePolicy();
        expect(p.shouldSend(0, flat(0.5))).toBe(true);
        p.sent(0, flat(0.5));
        expect(p.shouldSend(1000, flat(0.9))).toBe(false); // changed, but too soon
        expect(p.shouldSend(MIN_GAP_MS, flat(0.5 + CHANGE / 2))).toBe(false); // barely changed
        expect(p.shouldSend(MIN_GAP_MS, flat(0.9))).toBe(true); // changed and gap passed
        expect(p.shouldSend(HEARTBEAT_MS, flat(0.5))).toBe(true); // keep-alive
    });
    it("shrinks big screens to at most 1024 wide", () => {
        expect(fitSize(2560, 1440)).toEqual([1024, 576]);
        expect(fitSize(800, 600)).toEqual([800, 600]);
    });
});
