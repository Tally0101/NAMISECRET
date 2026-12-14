import { describe, expect, it } from "vitest";
import { MAX_MOUTH, speechMouth } from "../avatar/director";
import { shapeFromBands } from "./lipsync";
import { BLEND_S, VisemeTrack, mouthFromTrack, parseTrack } from "./visemeTrack";

const track = new VisemeTrack(parseTrack([
  { t: 0, d: 0.1, v: "mm", w: 1 },
  { t: 0.1, d: 0.2, v: "aa", w: 1 },
  { t: 0.3, d: 0.1, v: "mm", w: 1 },
  { t: 0.4, d: 0.2, v: "ou", w: 1 },
  { t: 0.6, d: 0.3, v: "rest", w: 0 },
]));

describe("timed visemes", () => {
  it("parses only valid segments, sorted", () => {
    const segs = parseTrack([{ t: 1, d: 0.1, v: "ee", w: 2 }, { t: 0, d: 0.1, v: "aa" }, { t: 0, d: 0, v: "aa" },
      { t: 0, d: 0.1, v: "<script>" }, null, "x"]);
    expect(segs).toEqual([{ t: 0, d: 0.1, v: "aa", w: 1 }, { t: 1, d: 0.1, v: "ee", w: 1 }]);
    expect(parseTrack("nope")).toEqual([]);
  });

  it("names the right shape mid-sound and closes the lips on m/b/p", () => {
    const a = track.at(0.2);
    expect(a.mix.aa).toBeCloseTo(1);
    expect(a.open).toBeCloseTo(1);
    expect(track.at(0.35).open).toBeLessThan(0.05);       // middle of "m": lips together
    expect(track.at(0.5).mix.ou).toBeCloseTo(1);
    expect(track.at(0.8).open).toBe(0);                   // pause
  });

  it("blends neighbours instead of snapping (coarticulation)", () => {
    // still inside the "m", the lips are already rounding for the "ou" that follows
    expect(track.at(0.4 - BLEND_S / 3).mix.ou).toBeGreaterThan(0);
    // just after it starts, the mouth is part-way open, not snapped wide
    const s = track.at(0.4 + BLEND_S / 3);
    expect(s.open).toBeGreaterThan(0.05);
    expect(s.open).toBeLessThan(0.9);
    // openness changes smoothly across a boundary
    let prev = track.at(0).open, maxJump = 0;
    for (let t = 0; t < 0.9; t += 1 / 120) { const o = track.at(t).open; maxJump = Math.max(maxJump, Math.abs(o - prev)); prev = o; }
    expect(maxJump).toBeLessThan(0.25);
  });

  it("loudness sets the size, the track sets the shape", () => {
    expect(mouthFromTrack({ open: 0.2, closed: 0, mix: { aa: 1, ih: 0, ou: 0, ee: 0, oh: 0 } }, 1).open).toBeGreaterThan(0.6);   // consonant: some jaw
    const quiet = mouthFromTrack(track.at(0.2), 0.3);
    const loud = mouthFromTrack(track.at(0.2), 1);
    expect(quiet.open).toBeCloseTo(0.3);
    expect(loud.aa).toBeGreaterThan(quiet.aa);
    expect(mouthFromTrack(track.at(0.35), 1).open).toBeLessThan(0.05);   // loud "m" still closed
    expect(mouthFromTrack(track.at(0.2), 0).open).toBe(0);
  });

  it("keeps Tally's mouth limits with the new shapes", () => {
    for (const v of ["aa", "ih", "ou", "ee", "oh"] as const) {
      const m = speechMouth({ open: 1, aa: 0, oh: 0, ee: 0, ih: 0, ou: 0, [v]: 1 });
      const sum = m.aa + m.oh + m.ee + (m.ih ?? 0) + (m.ou ?? 0);
      expect(sum).toBeLessThanOrEqual(MAX_MOUTH + 1e-9);
    }
    const ih = speechMouth({ open: 1, aa: 0, oh: 0, ee: 0, ih: 1 });
    const ou = speechMouth({ open: 1, aa: 0, oh: 0, ee: 0, ou: 1 });
    expect(ih.ih).toBeLessThan(ou.ou!);                   // the flat "i" stays small, like "ee"
  });
});

describe("live-call analysis (formant bands)", () => {
  it("tells open, front and back vowels apart", () => {
    const a = shapeFromBands(1, 10, 4, 3);   // energy low and strong: "a"
    const i = shapeFromBands(1, 2, 1, 9);    // weak F1, strong high F2: "i"
    const u = shapeFromBands(1, 3, 8, 1);    // weak F1, low F2: "u"/"o"
    expect(a.aa).toBeGreaterThan(Math.max(a.ih!, a.ou!));
    expect(i.ih! + i.ee).toBeGreaterThan(i.oh + i.ou! + i.aa);
    expect(u.ou! + u.oh).toBeGreaterThan(u.ih! + u.ee);
    expect(shapeFromBands(0, 1, 1, 1).open).toBe(0);
    const sum = a.aa + a.oh + a.ee + a.ih! + a.ou!;
    expect(sum).toBeCloseTo(1);
  });
});
