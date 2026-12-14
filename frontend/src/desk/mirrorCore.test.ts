import { describe, expect, it } from "vitest";
import { MOUTH_STALE_MS, MouthFollower, MouthGate, packMouth, unpackMouth } from "./mirrorCore";

describe("desk overlay mirror", () => {
  it("packs and unpacks the mouth, clamping junk", () => {
    expect(packMouth({ open: 1.5, aa: 0.12345, oh: -1, ee: 0 })).toEqual([1, 0.123, 0, 0, 0, 0]);
    expect(packMouth({ open: 0.4, aa: 0, oh: 0, ee: 0, ih: 0.2, ou: 0.3 })).toEqual([0.4, 0, 0, 0, 0.2, 0.3]);
    expect(unpackMouth([0.5, "x", 2, null])).toEqual({ open: 0.5, aa: 0, oh: 1, ee: 0, ih: 0, ou: 0 });
    expect(unpackMouth("nope").open).toBe(0);
  });
  it("sends while open plus one closing frame, then stays quiet", () => {
    const g = new MouthGate();
    const shut = { open: 0, aa: 0, oh: 0, ee: 0 }, open = { open: 0.6, aa: 0.5, oh: 0, ee: 0 };
    expect(g.shouldSend(shut)).toBe(false);
    expect(g.shouldSend(open)).toBe(true);
    expect(g.shouldSend(shut)).toBe(true);
    expect(g.shouldSend(shut)).toBe(false);
  });
  it("follows the latest sample and closes when samples stop", () => {
    const f = new MouthFollower();
    f.set({ open: 0.8, aa: 0.8, oh: 0, ee: 0 }, 0);
    let m = f.sample(0.016, 10);
    for (let t = 30; t < 200; t += 16) m = f.sample(0.016, t);
    expect(m.open).toBeGreaterThan(0.7);
    for (let t = MOUTH_STALE_MS + 10; t < MOUTH_STALE_MS + 400; t += 16) m = f.sample(0.016, t);
    expect(m.open).toBeLessThan(0.05);
  });
});
