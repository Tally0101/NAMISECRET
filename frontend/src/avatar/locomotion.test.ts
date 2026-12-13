import { describe, expect, it } from "vitest";
import { mergeWalk, PLACES, route, SPOTS, Walker, walkPose } from "./locomotion";
import { REST } from "./body";

// furniture footprints (x0, x1, z0, z1) from room.ts, padded by her body radius
const R = 0.15;
const BLOCKS: [number, number, number, number][] = [
  [0.3, 1.8, -1.55, -0.55],     // bed
  [-1.8, -0.45, -1.53, -0.91],  // desk + drawer unit
  [-1.45, -0.95, -0.8, -0.3],   // gaming chair
  [-0.06, 0.3, -1.52, -1.18],   // bedside table
  [1.65, 2.35, -0.15, 0.35],    // low table
  [1.65, 2.25, -1.58, -1.18],   // CRT shelf unit
];
const inside = (x: number, z: number) => BLOCKS.some(([a, b, c, d]) => x > a - R && x < b + R && z > c - R && z < d + R);

describe("routes", () => {
  it("never cross furniture between any two spots", () => {
    for (const a of PLACES) for (const b of PLACES) {
      const pts = [SPOTS[a].pos, ...route(a, b)];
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
    let done: boolean | null = null;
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
    let ok: boolean | null = null;
    void second.then((v) => { ok = v; });
    for (let i = 0; i < 60 * 20 && ok === null; i++) { w.update(1 / 60); await Promise.resolve(); }
    expect(ok).toBe(true);
    expect(w.place).toBe("bed");
  });
});

describe("walk cycle", () => {
  it("swings legs in opposition and leaves the rest pose alone when still", () => {
    const p = walkPose(Math.PI / 2, 1).bones;
    expect(p.leftUpperLeg![0]).toBeLessThan(0);
    expect(p.rightUpperLeg![0]).toBeGreaterThan(0);
    const still = mergeWalk(REST, walkPose(1.3, 0).bones);
    still.leftUpperArm!.forEach((v, i) => expect(v).toBeCloseTo(REST.leftUpperArm[i]));
    still.leftUpperLeg!.forEach((v) => expect(v).toBeCloseTo(0));
  });
});
