import { describe, expect, it } from "vitest";
import { fitMouth, jawDrop, meanDy } from "./mouthRig";

// A tiny synthetic "face": upper lip, lower lip, a mouth corner, a cavity vertex
// behind the lips, and a cheek vertex that doesn't move.
const positions = [
  0, 1.500, 0.073, // 0 upper lip
  0, 1.497, 0.073, // 1 lower lip
  0.02, 1.4985, 0.070, // 2 corner (moves a little)
  -0.02, 1.4985, 0.070, // 3 corner
  0, 1.495, 0.050, // 4 cavity, far behind the lips
  0.05, 1.52, 0.06, // 5 cheek
];
const aa = [
  0, 0.007, 0,
  0, -0.009, -0.007,
  0, 0.003, 0,
  0, 0.003, 0,
  0, -0.011, 0, // cavity drops more than the lip, but is too deep to count as lip
  0, 0, 0,
];

describe("fitMouth", () => {
  it("finds the lip seam, width and lower lip from the aa morph", () => {
    const fit = fitMouth(positions, aa)!;
    expect(fit).not.toBeNull();
    expect(fit.lowerLip).toEqual([1]);
    expect(fit.seam.y).toBeCloseTo(1.4985, 4);
    expect(fit.seam.z).toBeCloseTo(0.073, 4);
    expect(fit.width).toBeCloseTo(0.04, 4);
  });

  it("returns null when the morph doesn't open the mouth", () => {
    const smile = aa.map((v, i) => (i % 3 === 1 ? Math.abs(v) : v));
    expect(fitMouth(positions, smile)).toBeNull();
  });
});

describe("jaw drop", () => {
  it("measures a morph's lower-lip drop", () => {
    expect(meanDy(aa, [1])).toBeCloseTo(-0.009);
    expect(meanDy(aa, [])).toBe(0);
  });

  it("mixes expression weights, ignores closing shapes and clamps", () => {
    const drops = { aa: 0.009, oh: 0.012, relaxed: -0.003 };
    expect(jawDrop({ aa: 0.5 }, drops, 0.02)).toBeCloseTo(0.0045);
    expect(jawDrop({ aa: 0, relaxed: 1 }, drops, 0.02)).toBe(0);
    expect(jawDrop({ aa: 1, oh: 1 }, drops, 0.02)).toBe(0.02);
    expect(jawDrop({ unknown: 1 }, drops, 0.02)).toBe(0);
  });
});

describe("buildAnimeMouth", () => {
  it("builds flat cavity, teeth and tongue in pack units", async () => {
    const { buildAnimeMouth, ANIME_COLORS, PACK_DENTAL_WIDTH } = await import("./mouthRig");
    const m = buildAnimeMouth();
    expect(m.upper.name).toBe("upper_teeth");
    expect(m.lower.name).toBe("lower_teeth");
    expect(m.tongue.name).toBe("tongue");
    expect((m.cavity.material as unknown as { color: { getHex(): number } }).color.getHex()).toBe(ANIME_COLORS.cavity);
    // the tooth band stays inside the dental arch and sits behind the cavity's front
    const geo = (m.upper as unknown as { geometry: { computeBoundingBox(): void; boundingBox: { max: { x: number } } } }).geometry;
    geo.computeBoundingBox();
    expect(geo.boundingBox.max.x).toBeLessThan(PACK_DENTAL_WIDTH / 2);
    expect(m.cavity.position.z).toBeLessThan(m.tongue.position.z);
  });
});
