import { describe, expect, it } from "vitest";
import { AnimationDirector } from "./director";
import { GazeDirector, HEAD_FOLLOW, SACCADE, deskGazeBias, type GazeInput } from "./gaze";

function seeded(seed = 7) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}
const STEP = 1 / 60;
function run(g: GazeDirector, secs: number, inp: Partial<GazeInput> = {}, mouth?: (t: number) => number) {
  const out = [];
  for (let t = 0; t < secs; t += STEP) {
    out.push(g.update(STEP, { phase: "idle", mouthOpen: mouth ? mouth(t) : 0, watching: false, ...inp }));
  }
  return out;
}
const dist = (v: { x: number; y: number }) => Math.hypot(v.x, v.y);

describe("gaze habits", () => {
  it("listening: steady eye contact with small nods", () => {
    const frames = run(new GazeDirector(seeded()), 12, { phase: "listening" });
    expect(Math.max(...frames.map((f) => dist(f.eye)))).toBeLessThan(0.15);
    const nods = frames.filter((f, i) => f.nod > 0 && (frames[i - 1]?.nod ?? 0) === 0).length;
    expect(nods).toBeGreaterThanOrEqual(2);
    expect(Math.max(...frames.map((f) => f.nod))).toBeLessThan(0.08);
  });

  it("thinking: glances up or to the side, then comes back", () => {
    const frames = run(new GazeDirector(seeded()), 4, { phase: "thinking" });
    expect(dist(frames[30].eye)).toBeGreaterThan(0.3);            // 0.5 s in: away
    expect(frames[30].eye.y).toBeGreaterThan(0.15);                // ...and up
    expect(frames.some((f) => dist(f.eye) < 0.12)).toBe(true);     // back at some point
  });

  it("speaking: at you as she starts and at pauses, short glances between", () => {
    const g = new GazeDirector(seeded(3));
    // talks in 2 s sentences with 0.5 s pauses
    const mouth = (t: number) => (t % 2.5 < 2 ? 0.4 : 0);
    const frames = run(g, 15, { phase: "speaking" }, mouth);
    expect(frames.slice(0, 30).every((f) => dist(f.eye) < 0.1)).toBe(true);   // first half second
    const away = frames.filter((f) => dist(f.eye) > 0.15).length;
    expect(away).toBeGreaterThan(0);
    expect(away / frames.length).toBeLessThan(0.4);               // mostly eye contact
    // at the end of every pause she's looking at you
    for (let k = 1; k < 6; k++) {
      const i = Math.round((k * 2.5 - 0.05) / STEP);
      expect(dist(frames[i].eye)).toBeLessThan(0.12);
    }
  });

  it("watching: on the game, back to you when reacting", () => {
    const d = new AnimationDirector(seeded());
    d.watching = true;
    const closed = { open: 0, aa: 0, oh: 0, ee: 0 };
    for (let i = 0; i < 60; i++) d.update(STEP, closed);
    const onGame = d.update(STEP, closed).gaze;
    expect(onGame.y).toBeLessThan(-0.2);
    d.express({ emotion: "excited", intensity: 0.8, gesture: "none" });
    let g = onGame;
    for (let i = 0; i < 20; i++) g = d.update(STEP, closed).gaze;
    expect(dist(g)).toBeLessThan(0.12);
  });

  it("idle: looks around and keeps coming back", () => {
    const frames = run(new GazeDirector(seeded()), 30);
    expect(frames.some((f) => dist(f.eye) > 0.3)).toBe(true);
    let longestAway = 0, cur = 0;
    for (const f of frames) { cur = dist(f.eye) > 0.15 ? cur + STEP : 0; longestAway = Math.max(longestAway, cur); }
    expect(longestAway).toBeLessThan(3.5);
  });

  it("micro-saccades: tiny jumps every 0.5-2 s that the head doesn't copy", () => {
    const frames = run(new GazeDirector(seeded()), 10, { phase: "listening" });
    let jumps = 0;
    for (let i = 1; i < frames.length; i++) {
      const d = Math.hypot(frames[i].eye.x - frames[i - 1].eye.x, frames[i].eye.y - frames[i - 1].eye.y);
      if (d > 0.004) { jumps++; expect(d).toBeLessThan(SACCADE.size * 3); }
    }
    expect(jumps).toBeGreaterThanOrEqual(4);
    expect(jumps).toBeLessThanOrEqual(25);
    for (const f of frames) expect(Math.abs(f.head.x)).toBeLessThanOrEqual(0.06 * HEAD_FOLLOW + 1e-9);
  });

  it("head follows about a third of the eye turn", () => {
    const g = new GazeDirector(seeded());
    const f = run(g, 0.5, { phase: "thinking" }).at(-1)!;
    expect(Math.abs(f.head.x)).toBeGreaterThan(0);
    const base = Math.abs(f.head.x / HEAD_FOLLOW);
    expect(Math.abs(Math.abs(f.eye.x) - base)).toBeLessThanOrEqual(SACCADE.size + 1e-9);
  });

  it("lookAtYou turns her eyes to you right away (wake word)", () => {
    const g = new GazeDirector(seeded());
    run(g, 0.6, { phase: "thinking" });
    g.lookAtYou(1);
    const f = run(g, 0.5, { phase: "thinking" }).at(-1)!;
    expect(dist(f.eye)).toBeLessThan(0.08);
  });

  it("desk overlay: aims at the middle of the screen from her corner", () => {
    const screen = { w: 1920, h: 1080 };
    const br = deskGazeBias({ x: 1520, y: 680, w: 400, h: 400 }, screen);   // bottom-right corner
    expect(br.x).toBeLessThan(0);   // centre is to her left (camera -x)
    expect(br.y).toBeGreaterThan(0); // and above
    const tl = deskGazeBias({ x: 0, y: 0, w: 400, h: 400 }, screen);
    expect(tl.x).toBeGreaterThan(0);
    expect(tl.y).toBeLessThan(0);
    expect(deskGazeBias({ x: 760, y: 340, w: 400, h: 400 }, screen)).toEqual({ x: 0, y: -0 });
    const g = new GazeDirector(seeded());
    g.bias = br;
    const f = run(g, 3, { phase: "listening" }).at(-1)!;
    expect(f.eye.x).toBeLessThan(-0.2);
  });
});
