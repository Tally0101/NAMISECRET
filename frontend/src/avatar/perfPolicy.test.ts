import { describe, expect, it } from "vitest";
import {
  ceilingFor, firstGuess, frameCapFor, gpuClass, NO_CONTEXT, parseChoice, parseLearned, PerfGovernor,
  TIERS, type PerfChange, type PerfContext, type Tier,
} from "./perfPolicy";

/** Run `seconds` of frames at `ms` each through the governor, honouring the cap of the tier in use. */
function run(g: PerfGovernor, seconds: number, ms: number | ((t: number) => number), ctx: PerfContext = NO_CONTEXT,
             t0 = 0, res = { min: true, max: true }) {
  const changes: PerfChange[] = [];
  let t = t0;
  while (t < t0 + seconds) {
    const cap = frameCapFor(g.tier, ctx);
    const want = typeof ms === "function" ? ms(t) : ms;
    const frame = Math.max(want, 1000 / cap);   // the cap holds frames back; a slow GPU can't go faster
    t += frame / 1000;
    const c = g.sample(frame, t, ctx, cap, res.min, res.max);
    if (c) changes.push(c);
  }
  return { changes, t };
}
const tiersOf = (cs: PerfChange[]) => cs.map((c) => c.tier);

describe("gpu guess", () => {
  it("classifies common renderer strings", () => {
    expect(gpuClass("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("integrated");
    expect(gpuClass("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("integrated");
    expect(gpuClass("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)")).toBe("integrated");
    expect(gpuClass("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("discrete");
    expect(gpuClass("ANGLE (AMD, AMD Radeon RX 6600 Direct3D11)")).toBe("discrete");
    expect(gpuClass("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe("software");
    expect(gpuClass("")).toBe("unknown");
    expect(gpuClass(null)).toBe("unknown");
  });
  it("integrated starts at Balanced, dedicated at High, software at Low", () => {
    expect(firstGuess("Intel(R) UHD Graphics").tier).toBe("balanced");
    expect(firstGuess("NVIDIA GeForce GTX 1650").tier).toBe("high");
    expect(firstGuess("llvmpipe (LLVM 15.0.7, 256 bits)").tier).toBe("low");
    expect(firstGuess(undefined).tier).toBe("balanced");
  });
});

describe("governor (auto)", () => {
  it("steady 16 ms on High stays High, never flips", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const { changes } = run(g, 300, 16);
    expect(changes).toEqual([]);
    expect(g.tier).toBe("high");
  });

  it("steady 45 ms steps down once, then holds", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const { changes } = run(g, 300, 45);
    // 45 ms = 22 fps: under High's 60 and Balanced's 45, and under Low's 30 cap too
    expect(tiersOf(changes)).toEqual(["balanced", "low", "battery"]);
    expect(g.tier).toBe("battery");
  });

  it("steady 30 ms settles at Low and doesn't bounce back up", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const { changes } = run(g, 600, 30);
    expect(g.tier).toBe("low");
    // each failed step up doubles the wait: few changes in 10 minutes
    expect(changes.length).toBeLessThanOrEqual(6);
    const ups = changes.filter((c, i) => i > 0 && c.tier === "balanced").length;
    expect(ups).toBeLessThanOrEqual(2);
  });

  it("a 2-second spike doesn't change the tier", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const { changes } = run(g, 120, (t) => (t > 40 && t < 42 ? 120 : 16));
    expect(changes).toEqual([]);
  });

  it("waits for the resolution to bottom out before stepping down", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const { changes } = run(g, 60, 30, NO_CONTEXT, 0, { min: false, max: false });
    expect(changes).toEqual([]);
  });

  it("steps back up after 30 s steady at the cap", () => {
    const g = new PerfGovernor({ choice: "auto", start: "low" });
    const { changes } = run(g, 40, 10);
    expect(tiersOf(changes)).toEqual(["balanced"]);
  });

  it("at most one change every 20 s", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const { changes } = run(g, 100, 200);
    expect(changes.length).toBeLessThanOrEqual(3);
  });

  it("warm-up decides quickly and reports its result", () => {
    const slow = new PerfGovernor({ choice: "auto", start: "high", warmup: true });
    const a = run(slow, 6, 40);
    expect(tiersOf(a.changes)).toEqual(["low"]);   // 25 fps against 60: two steps
    const fast = new PerfGovernor({ choice: "auto", start: "balanced", warmup: true });
    const b = run(fast, 6, 10);
    expect(tiersOf(b.changes)).toEqual(["balanced"]);   // fine: same tier, reason says so
    expect(b.changes[0].reason).toMatch(/warm-up/);
  });
});

describe("context", () => {
  it("battery caps at Battery and lifts when plugged back in", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const on = run(g, 5, 16, { ...NO_CONTEXT, onBattery: true });
    expect(tiersOf(on.changes)).toEqual(["battery"]);
    const off = run(g, 5, 16, NO_CONTEXT, on.t);
    expect(tiersOf(off.changes)).toEqual(["high"]);
  });

  it("game overlay caps at Low", () => {
    const g = new PerfGovernor({ choice: "auto", start: "high" });
    const { changes } = run(g, 5, 16, { ...NO_CONTEXT, overlay: true });
    expect(tiersOf(changes)).toEqual(["low"]);
    expect(ceilingFor({ ...NO_CONTEXT, overlay: true }).reason).toMatch(/overlay/);
  });

  it("manual choice doesn't auto-change but still honours battery", () => {
    const g = new PerfGovernor({ choice: "high", start: "high" });
    expect(run(g, 120, 45).changes).toEqual([]);
    expect(tiersOf(run(g, 3, 16, { ...NO_CONTEXT, onBattery: true }, 200).changes)).toEqual(["battery"]);
  });

  it("idle window drops the frame rate", () => {
    expect(frameCapFor("high", NO_CONTEXT)).toBe(60);
    expect(frameCapFor("high", { ...NO_CONTEXT, idle: true })).toBe(30);
    expect(frameCapFor("battery", { ...NO_CONTEXT, idle: true })).toBe(15);
    expect(frameCapFor("high", NO_CONTEXT, 30)).toBe(30);
  });
});

describe("saved settings", () => {
  it("old saves migrate", () => {
    expect(parseChoice(null)).toBe("auto");
    expect(parseChoice("high")).toBe("auto");
    expect(parseChoice("low")).toBe("low");
    expect(parseChoice("battery")).toBe("battery");
    expect(parseChoice("ultra")).toBe("auto");
  });
  it("remembered result only counts on the same GPU", () => {
    const raw = JSON.stringify({ tier: "low", gpu: "Intel UHD", at: 1 });
    expect(parseLearned(raw, "Intel UHD")?.tier).toBe("low");
    expect(parseLearned(raw, "RTX 4070")).toBeNull();
    expect(parseLearned("{bad", "x")).toBeNull();
    expect(parseLearned(JSON.stringify({ tier: "ultra", gpu: "x" }), "x")).toBeNull();
  });
  it("tiers get cheaper down the list", () => {
    const order: Tier[] = ["high", "balanced", "low", "battery"];
    for (let i = 1; i < order.length; i++) {
      expect(TIERS[order[i]].fps).toBeLessThanOrEqual(TIERS[order[i - 1]].fps);
      expect(TIERS[order[i]].maxPixelRatio).toBeLessThanOrEqual(TIERS[order[i - 1]].maxPixelRatio);
    }
  });
});
