import { describe, expect, it } from "vitest";
import {
  clampOrbit, dragOrbit, frameLayout, guideRect, orbitCamera, outputSize, photoFileName, shareLink, shareText,
  siteHost, SHOT_PRESETS, toView, wrapAngle, zoomOrbit, FILTERS, FRAMES, PHOTO_FACES, keepInside,
} from "./photo";
import { EMOTIONS } from "../lib/types";
import { PHOTO_POSES } from "../avatar/moves";
import { presenceFor, presenceProblem, sameUpdate } from "../play/presence";

describe("photo sizes and framing", () => {
  it("keeps the window shape for a picture, fixed sizes for wallpapers", () => {
    expect(outputSize("picture", 1600, 900)).toEqual({ w: 1920, h: 1080 });
    expect(outputSize("picture", 600, 1200)).toEqual({ w: 960, h: 1920 });
    expect(outputSize("phone", 1600, 900)).toEqual({ w: 1080, h: 2340 });
    expect(outputSize("desktop", 10, 10)).toEqual({ w: 1920, h: 1080 });
  });
  it("fits the guide inside the view with the output's shape", () => {
    const g = guideRect(1600, 900, 1080, 2340, 10);
    expect(g.h).toBeCloseTo(880);
    expect(g.w / g.h).toBeCloseTo(1080 / 2340);
    expect(g.x + g.w / 2).toBeCloseTo(800);
    const full = guideRect(1600, 900, 1920, 1080);
    expect(full).toEqual({ x: 0, y: 0, w: 1600, h: 900 });
  });
  it("maps the frame's photo area back onto the view", () => {
    const box = { x: 100, y: 50, w: 540, h: 1170 };
    const { photo } = frameLayout("polaroid", 1080, 2340);
    const v = toView(photo, box, 1080);
    expect(v.x).toBeGreaterThan(box.x);
    expect(v.y + v.h).toBeLessThan(box.y + box.h);
    expect(v.w / v.h).toBeCloseTo(photo.w / photo.h);
  });
  it("border frames shrink the photo, overlay frames don't", () => {
    expect(frameLayout("none", 100, 200).photo).toEqual({ x: 0, y: 0, w: 100, h: 200 });
    expect(frameLayout("sparkle", 100, 200).photo).toEqual({ x: 0, y: 0, w: 100, h: 200 });
    const p = frameLayout("polaroid", 1000, 1000);
    expect(p.caption).not.toBeNull();
    expect(p.photo.y + p.photo.h).toBe(p.caption!.y);
    const f = frameLayout("film", 1000, 500).photo;
    expect(f.y).toBeGreaterThan(0);
    expect(f.y * 2 + f.h).toBe(500);
  });
});

describe("orbit camera", () => {
  it("puts the camera in front of her at the chosen distance", () => {
    const { pos, aim } = orbitCamera({ ...SHOT_PRESETS.face, pitch: 0 }, { x: 1, z: -2 }, 1.5, 0);
    expect(aim.y).toBeCloseTo(1.42);
    expect(pos.x).toBeCloseTo(1);
    expect(pos.z).toBeCloseTo(-2 + 1.25);
  });
  it("follows the way she faces", () => {
    const { pos } = orbitCamera({ ...SHOT_PRESETS.half, pitch: 0 }, { x: 0, z: 0 }, 1.5, Math.PI / 2);
    expect(pos.x).toBeCloseTo(1.9);
    expect(Math.abs(pos.z)).toBeLessThan(1e-9);
  });
  it("never goes under the floor or out of range", () => {
    const o = clampOrbit({ yaw: 7, pitch: -3, dist: 99, height: -9, roll: 2 });
    expect(o.yaw).toBeCloseTo(wrapAngle(7));
    expect(o.pitch).toBe(-0.35);
    expect(o.dist).toBe(4.2);
    expect(o.roll).toBe(0.35);
    const { pos } = orbitCamera(o, { x: 0, z: 0 }, 1.5, 0);
    expect(pos.y).toBeGreaterThanOrEqual(0.08);
  });
  it("drag turns, wheel zooms", () => {
    const o = SHOT_PRESETS.half;
    expect(dragOrbit(o, 100, 0, 800).yaw).toBeLessThan(0);
    expect(dragOrbit(o, 0, 100, 800).pitch).toBeGreaterThan(o.pitch);
    expect(zoomOrbit(o, 100).dist).toBeGreaterThan(o.dist);
    expect(zoomOrbit(o, -100).dist).toBeLessThan(o.dist);
  });
});

describe("looks", () => {
  it("has a none option and unique ids", () => {
    expect(FILTERS[0].id).toBe("none");
    expect(FRAMES[0].id).toBe("none");
    expect(new Set(FILTERS.map((f) => f.id)).size).toBe(FILTERS.length);
    expect(new Set(FRAMES.map((f) => f.id)).size).toBe(FRAMES.length);
  });
  it("faces come from the closed expression list", () => {
    for (const f of PHOTO_FACES) expect(EMOTIONS).toContain(f.id);
  });
  it("poses only move real bones by sane amounts", () => {
    for (const p of Object.values(PHOTO_POSES)) {
      for (const v of Object.values(p.bones)) for (const a of v!) expect(Math.abs(a)).toBeLessThan(3.2);
    }
  });
});

describe("saving and sharing", () => {
  it("names files by date and kind", () => {
    const d = new Date(2026, 11, 13, 9, 5, 7);
    expect(photoFileName(d, "picture")).toBe("NAMI_photo_2026-12-13_09-05-07.png");
    expect(photoFileName(d, "phone")).toBe("NAMI_phone_2026-12-13_09-05-07.png");
  });
  it("adds a ref tag to the site link and nothing else", () => {
    expect(shareLink("https://nami.example", "photo")).toBe("https://nami.example/?ref=photo");
    expect(shareLink("https://nami.example/?a=1", "clip")).toBe("https://nami.example/?a=1&ref=clip");
    expect(shareLink(null, "photo")).toBeNull();
    expect(shareLink("javascript:alert(1)", "photo")).toBeNull();
    expect(shareText("photo", null)).toContain("made with NAMI");
    expect(shareText("clip", "https://nami.example")).toMatch(/https:\/\/nami\.example\/\?ref=clip$/);
    expect(siteHost("https://www.nami.example/buy")).toBe("nami.example");
    expect(siteHost(null)).toBeNull();
  });
});

describe("Discord status", () => {
  it("picks the most specific activity", () => {
    expect(presenceFor({}).activity).toBe("hangout");
    expect(presenceFor({ mcPlaying: true, sharing: "game", screenGame: "X" }).activity).toBe("minecraft");
    expect(presenceFor({ mcPlaying: true, mcGame: "luanti" })).toEqual({ activity: "minecraft", title: "Luanti" });
    expect(presenceFor({ game: "rally" }).activity).toBe("rally");
    expect(presenceFor({ consoleTitle: "Retro Quest" })).toEqual({ activity: "console", title: "Retro Quest" });
    expect(presenceFor({ sharing: "game", screenGame: "Stardew" })).toEqual({ activity: "game", title: "Stardew" });
    expect(presenceFor({ sharing: "watch" }).activity).toBe("watch");
    expect(presenceFor({ focus: true, music: true }).activity).toBe("study");
    expect(presenceFor({ inCall: true }).activity).toBe("call");
    expect(presenceFor({ photo: true, mcPlaying: true }).activity).toBe("photo");
  });
  it("compares updates and explains problems", () => {
    expect(sameUpdate(null, { activity: "hangout", title: null })).toBe(false);
    expect(sameUpdate({ activity: "game", title: "a" }, { activity: "game", title: "a" })).toBe(true);
    expect(presenceProblem("off")).toBeNull();
    expect(presenceProblem("no_app_id")).toMatch(/NAMI_DISCORD_APP_ID/);
    expect(presenceProblem("discord_not_running")).toMatch(/isn't open/);
  });
});

describe("keepInside", () => {
  const room = { min: [-2, 0.1, -1.5], max: [2, 2.6, 2.2] } as { min: [number, number, number]; max: [number, number, number] };
  it("leaves a camera that's already inside alone", () => {
    expect(keepInside({ x: 0.5, y: 1.4, z: 1 }, { x: 0, y: 1.2, z: 0 }, room)).toEqual({ x: 0.5, y: 1.4, z: 1 });
  });
  it("slides a camera behind a wall back along the line to her", () => {
    const p = keepInside({ x: 0, y: 1.6, z: -3.5 }, { x: 0, y: 1.2, z: 0 }, room);
    expect(p.z).toBeCloseTo(-1.5);
    expect(p.y).toBeGreaterThan(1.2);
    expect(p.y).toBeLessThan(1.6);
  });
  it("handles a corner (two walls at once)", () => {
    const p = keepInside({ x: 4, y: 1.2, z: 4 }, { x: 0, y: 1.2, z: 0 }, room);
    expect(p.x).toBeLessThanOrEqual(2 + 1e-9);
    expect(p.z).toBeLessThanOrEqual(2.2 + 1e-9);
    expect(p.x).toBeCloseTo(p.z);
  });
});
