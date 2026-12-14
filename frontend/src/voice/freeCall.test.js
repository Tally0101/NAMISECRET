import { describe, expect, it } from "vitest";
import { Vad, downsample, encodeWav, rms } from "./freeCall";
const run = (v, level, ms, talking = false) => {
    const out = [];
    for (let t = 0; t < ms; t += 40) {
        const e = v.push(level, 40, talking);
        if (e)
            out.push(e);
    }
    return out;
};
describe("free call voice detector", () => {
    it("cuts a spoken turn after a pause", () => {
        const v = new Vad();
        run(v, 0.003, 1000); // learn the room
        expect(run(v, 0.08, 1200)).toEqual(["start"]);
        expect(run(v, 0.003, 1000)).toEqual(["end"]);
    });
    it("drops clicks that are too short", () => {
        const v = new Vad();
        run(v, 0.003, 600);
        expect([...run(v, 0.08, 120), ...run(v, 0.003, 1000)]).toEqual(["start", "drop"]);
    });
    it("needs a louder, longer voice to talk over her", () => {
        const v = new Vad();
        run(v, 0.003, 600);
        expect(run(v, 0.03, 600, true)).toEqual([]); // her own voice leaking into the mic
        expect(run(v, 0.09, 400, true)).toEqual(["start"]);
    });
    it("makes 16 kHz WAV", () => {
        const s = downsample(new Float32Array(48000).fill(0.5), 48000);
        expect(s.length).toBe(16000);
        expect(rms(s)).toBeCloseTo(0.5);
        const w = new DataView(encodeWav(s));
        expect(w.getUint32(24, true)).toBe(16000);
        expect(w.byteLength).toBe(44 + 32000);
    });
});
