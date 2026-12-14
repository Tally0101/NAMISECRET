import { describe, expect, it } from "vitest";
import { CLOSED, EnvelopeFollower, rmsOf, shapeFrom } from "../audio/lipsync";
import { toExpression } from "../lib/types";
import { AnimationDirector, NEG_FACE_MAX, softenFace } from "./director";

function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const run = (d: AnimationDirector, seconds: number, mouth = CLOSED) => {
  let pose = d.update(0, mouth);
  for (let t = 0; t < seconds; t += 1 / 60) pose = d.update(1 / 60, mouth);
  return pose;
};

describe("AnimationDirector", () => {
  it("transitions smoothly instead of snapping", () => {
    const d = new AnimationDirector(seeded());
    run(d, 1);
    d.express({ emotion: "laughing", intensity: 1, gesture: "none" });
    const first = d.update(1 / 60, CLOSED).face.happy;
    expect(first).toBeLessThan(0.4);
    expect(run(d, 1).face.happy).toBeGreaterThan(0.9);
  });

  it("relaxes back toward a resting smile after an emotion", () => {
    const d = new AnimationDirector(seeded());
    d.express({ emotion: "sad", intensity: 1, gesture: "none" });
    expect(run(d, 2).face.sad).toBeGreaterThan(0.35); // capped by softenFace, still clearly sad
    expect(run(d, 15).face.sad).toBeLessThan(0.05);
  });

  it("blinks periodically", () => {
    const d = new AnimationDirector(seeded(7));
    let blinks = 0, prev = 0;
    d.update(0, CLOSED);
    for (let i = 0; i < 60 * 20; i++) {
      const b = d.update(1 / 60, CLOSED).blink;
      if (b > 0.9 && prev <= 0.9) blinks++;
      prev = b;
    }
    expect(blinks).toBeGreaterThanOrEqual(3);
    expect(blinks).toBeLessThanOrEqual(15);
  });

  it("gestures finish and head motion stays bounded", () => {
    const d = new AnimationDirector(seeded());
    d.setPhase("speaking");
    d.express({ emotion: "excited", intensity: 1, gesture: "head_shake" });
    let maxYaw = 0;
    for (let i = 0; i < 120; i++) maxYaw = Math.max(maxYaw, Math.abs(d.update(1 / 60, CLOSED).head.yaw));
    expect(d.activeGesture).toBe("none");
    expect(maxYaw).toBeLessThan(0.35); // ~20 degrees: visible, not exaggerated
  });

  it("thinking looks away, listening keeps eye contact", () => {
    const d = new AnimationDirector(seeded());
    d.setPhase("thinking");
    const g = run(d, 1).gaze;
    expect(Math.hypot(g.x, g.y)).toBeGreaterThan(0.25);
    d.setPhase("listening");
    const g2 = run(d, 1).gaze;
    expect(Math.hypot(g2.x, g2.y)).toBeLessThan(0.15);
  });

  it("survives huge dt without NaN", () => {
    const d = new AnimationDirector(seeded());
    const p = d.update(1000, { open: 1, aa: 1, oh: 0, ee: 0 });
    expect(Number.isFinite(p.head.pitch)).toBe(true);
  });
});

describe("lip sync", () => {
  it("opens on loud audio and closes on silence", () => {
    const env = new EnvelopeFollower();
    let v = 0;
    for (let i = 0; i < 10; i++) v = env.step(0.2, 1 / 60);
    expect(v).toBeGreaterThan(0.8);
    for (let i = 0; i < 60; i++) v = env.step(0, 1 / 60);
    expect(v).toBe(0);
  });

  it("attack is faster than release", () => {
    const a = new EnvelopeFollower();
    const up = a.step(0.2, 1 / 60);
    const b = new EnvelopeFollower();
    for (let i = 0; i < 30; i++) b.step(0.2, 1 / 60);
    const before = b.step(0.2, 1 / 60);
    const down = before - b.step(0, 1 / 60);
    expect(up).toBeGreaterThan(down);
  });

  it("ignores the noise floor", () => {
    const env = new EnvelopeFollower();
    for (let i = 0; i < 30; i++) expect(env.step(0.01, 1 / 60)).toBe(0);
  });

  it("rms and vowel split", () => {
    expect(rmsOf(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
    const dark = shapeFrom(1, 10, 1);
    const bright = shapeFrom(1, 1, 10);
    expect(dark.oh).toBeGreaterThan(bright.oh);
    expect(bright.ee).toBeGreaterThan(dark.ee);
    expect(shapeFrom(0, 1, 1)).toEqual(CLOSED);
  });
});

describe("toExpression", () => {
  it("rejects anything outside the closed sets", () => {
    const e = toExpression({ emotion: "eval(x)", gesture: "explode", intensity: 9 });
    expect(e).toMatchObject({ emotion: "neutral", gesture: "none", intensity: 1 });
    expect(toExpression(null).emotion).toBe("neutral");
  });
});

describe("speechMouth", () => {
  it("caps the opening and keeps the shape round rather than a flat slit", async () => {
    const { speechMouth, MAX_MOUTH } = await import("./director");
    const loud = speechMouth({ open: 1, aa: 1, oh: 0, ee: 1 });
    expect(loud.aa + loud.oh + loud.ee).toBeLessThanOrEqual(MAX_MOUTH + 1e-9);
    expect(loud.ee).toBeLessThan(loud.aa);
    expect(loud.oh).toBeGreaterThan(0);
    expect(speechMouth(CLOSED)).toEqual(CLOSED);
  });

  it("closes the mouth smoothly instead of snapping", () => {
    const d = new AnimationDirector();
    run(d, 0.5, { open: 1, aa: 1, oh: 0, ee: 0 });
    const next = d.update(1 / 60, CLOSED);
    expect(next.mouth.aa).toBeGreaterThan(0);
    expect(run(d, 0.5).mouth.aa).toBeLessThan(0.01);
  });
});

describe("life moods", () => {
  const settle = (d: AnimationDirector) => { let p = d.update(0.016, { open: 0, aa: 0, oh: 0, ee: 0 }); for (let i = 0; i < 300; i++) p = d.update(0.016, { open: 0, aa: 0, oh: 0, ee: 0 }); return p; };
  it("sleepy has heavy lids and a lower head, grumpy pouts, unknown moods are ignored", () => {
    const base = settle(new AnimationDirector(() => 0.5));
    const sleepy = new AnimationDirector(() => 0.5); sleepy.setMood("sleepy");
    const s = settle(sleepy);
    expect(s.blink).toBeGreaterThan(0.3);
    expect(s.face.relaxed).toBeGreaterThan(base.face.relaxed + 0.2);
    const grumpy = new AnimationDirector(() => 0.5); grumpy.setMood("grumpy");
    const g = settle(grumpy);
    expect(g.face.angry).toBeGreaterThan(0.15);
    expect(g.face.happy).toBeLessThan(base.face.happy);
    const odd = new AnimationDirector(() => 0.5); odd.setMood("evil");
    expect(odd.mood).toBe("cheerful");
  });
});

describe("softenFace (no glaring, snarling face)", () => {
  const face = (o: Partial<Record<"happy" | "angry" | "sad" | "relaxed" | "surprised" | "blush", number>>) =>
    ({ happy: 0, angry: 0, sad: 0, relaxed: 0, surprised: 0, blush: 0, ...o });

  it("caps angry and sad, alone and together", () => {
    const f = face({ angry: 0.9, sad: 0.9 });
    softenFace(f, 0);
    expect(f.angry).toBeLessThanOrEqual(NEG_FACE_MAX.angry);
    expect(f.sad).toBeLessThanOrEqual(NEG_FACE_MAX.sad);
    expect(f.angry + f.sad).toBeLessThanOrEqual(NEG_FACE_MAX.both + 1e-9);
  });

  it("eases frowns and surprise off while the mouth is open", () => {
    const quiet = face({ angry: 0.25, sad: 0.1, surprised: 0.6 });
    const talking = face({ angry: 0.25, sad: 0.1, surprised: 0.6 });
    softenFace(quiet, 0);
    softenFace(talking, 1);
    expect(talking.angry).toBeLessThan(quiet.angry * 0.5);
    expect(talking.sad).toBeLessThan(quiet.sad * 0.5);
    expect(talking.surprised).toBeLessThan(quiet.surprised);
    expect(quiet.angry).toBeCloseTo(0.25);   // a small frown with a closed mouth stays as it was
  });

  it("an annoyed, grumpy, sulking Nami talking stays under the caps", () => {
    const d = new AnimationDirector(() => 0.5);
    d.setMood("grumpy");
    d.express({ emotion: "frustrated", intensity: 1, gesture: "none" });
    d.setPhase("speaking");
    let p = d.update(0.016, { open: 1, aa: 1, oh: 0, ee: 0 });
    for (let i = 0; i < 120; i++) p = d.update(0.016, { open: 1, aa: 1, oh: 0, ee: 0 });
    expect(p.face.angry).toBeLessThanOrEqual(NEG_FACE_MAX.angry * 0.4 + 1e-6);
    expect(p.face.angry + p.face.sad).toBeLessThanOrEqual(NEG_FACE_MAX.both * 0.4 + 1e-6);
  });
});
