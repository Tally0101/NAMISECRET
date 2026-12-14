/**
 * Photo mode (idea 3), the pure part: picture sizes, the framing guide, filters and frames,
 * the orbit camera maths, file names and share text. Tested in photo.test.ts; the drawing is
 * in compose.ts and the 3D side in avatar/stage.ts (enterPhoto / capturePhoto).
 *
 * "pack" on filters and frames is a label only for now (no paywall is built): later, packs
 * can be cosmetic extras. The "made with NAMI" tag is always drawn in this build.
 */
import type { Emotion } from "../lib/types";

export interface Rect { x: number; y: number; w: number; h: number }

// ---- what you save ---------------------------------------------------------------

export type FormatId = "picture" | "phone" | "desktop" | "square";
export interface Format { id: FormatId; label: string; hint: string; w?: number; h?: number }
export const FORMATS: Format[] = [
  { id: "picture", label: "📷 picture", hint: "the whole view, as you see it" },
  { id: "phone", label: "📱 phone wallpaper", hint: "1080 × 2340, tall", w: 1080, h: 2340 },
  { id: "desktop", label: "🖥 PC wallpaper", hint: "1920 × 1080", w: 1920, h: 1080 },
  { id: "square", label: "⬜ square post", hint: "1080 × 1080", w: 1080, h: 1080 },
];
export const PICTURE_LONG_SIDE = 1920;

/** Output size in pixels. "picture" keeps the window's shape with its long side at 1920. */
export function outputSize(format: FormatId, viewW: number, viewH: number): { w: number; h: number } {
  const f = FORMATS.find((x) => x.id === format) ?? FORMATS[0];
  if (f.w && f.h) return { w: f.w, h: f.h };
  const s = PICTURE_LONG_SIDE / Math.max(viewW, viewH, 1);
  return { w: Math.max(1, Math.round(viewW * s)), h: Math.max(1, Math.round(viewH * s)) };
}

/** The biggest box with the output's shape that fits inside the view, centred (what gets saved). */
export function guideRect(viewW: number, viewH: number, outW: number, outH: number, margin = 0): Rect {
  const aw = Math.max(1, viewW - 2 * margin), ah = Math.max(1, viewH - 2 * margin);
  const s = Math.min(aw / outW, ah / outH);
  const w = outW * s, h = outH * s;
  return { x: (viewW - w) / 2, y: (viewH - h) / 2, w, h };
}

/** Map a rectangle inside the output picture to view pixels, given where the output sits in the view. */
export function toView(r: Rect, box: Rect, outW: number): Rect {
  const s = box.w / outW;
  return { x: box.x + r.x * s, y: box.y + r.y * s, w: r.w * s, h: r.h * s };
}

// ---- looks -------------------------------------------------------------------------

export type FilterId = "none" | "soft" | "dreamy" | "vintage" | "mono" | "neon" | "cool";
export interface Filter { id: FilterId; label: string; css: string; overlay?: "vignette" | "pink" | "blue"; pack: string }
export const FILTERS: Filter[] = [
  { id: "none", label: "none", css: "none", pack: "starter" },
  { id: "soft", label: "✨ soft glow", css: "brightness(1.06) contrast(0.94) saturate(1.1)", pack: "starter" },
  { id: "dreamy", label: "🌸 dreamy", css: "brightness(1.08) saturate(1.25) hue-rotate(-10deg)", overlay: "pink", pack: "starter" },
  { id: "vintage", label: "📼 retro", css: "sepia(0.45) contrast(1.05) saturate(0.85)", overlay: "vignette", pack: "starter" },
  { id: "mono", label: "🖤 mono", css: "grayscale(1) contrast(1.12)", overlay: "vignette", pack: "starter" },
  { id: "neon", label: "💜 neon pop", css: "saturate(1.6) contrast(1.15)", pack: "starter" },
  { id: "cool", label: "🌙 night", css: "brightness(0.95) saturate(1.1) hue-rotate(12deg)", overlay: "blue", pack: "starter" },
];

export type FrameId = "none" | "polaroid" | "neon" | "sparkle" | "hearts" | "film" | "cover";
export interface Frame { id: FrameId; label: string; pack: string }
export const FRAMES: Frame[] = [
  { id: "none", label: "none", pack: "starter" },
  { id: "polaroid", label: "🖼 instant photo", pack: "starter" },
  { id: "neon", label: "💡 neon sign", pack: "starter" },
  { id: "sparkle", label: "⭐ sparkles", pack: "starter" },
  { id: "hearts", label: "💗 hearts", pack: "starter" },
  { id: "film", label: "🎞 film strip", pack: "starter" },
  { id: "cover", label: "📰 magazine cover", pack: "starter" },
];

/** Where the 3D picture goes inside the saved image (frames with a border shrink it). */
export function frameLayout(frame: FrameId, W: number, H: number): { photo: Rect; caption: Rect | null } {
  const u = Math.min(W, H);
  if (frame === "polaroid") {
    const side = Math.round(u * 0.05);
    const bottom = Math.round(u * 0.17);
    const photo = { x: side, y: side, w: W - 2 * side, h: H - side - bottom };
    return { photo, caption: { x: side, y: H - bottom, w: W - 2 * side, h: bottom } };
  }
  if (frame === "film") {
    const bar = Math.round(u * 0.09);
    return { photo: { x: 0, y: bar, w: W, h: H - 2 * bar }, caption: null };
  }
  return { photo: { x: 0, y: 0, w: W, h: H }, caption: null };
}

/** Faces you can pick (closed list from the expression enum). */
export const PHOTO_FACES: { id: Emotion; label: string }[] = [
  { id: "happy", label: "😊 smile" },
  { id: "laughing", label: "😆 laugh" },
  { id: "playful", label: "😜 playful" },
  { id: "smug", label: "😏 smug" },
  { id: "affectionate", label: "🥰 sweet" },
  { id: "embarrassed", label: "😳 flustered" },
  { id: "surprised", label: "😮 surprised" },
  { id: "frustrated", label: "😤 pout" },
  { id: "sleepy", label: "😴 sleepy" },
];

// ---- the photo camera ------------------------------------------------------------------

/**
 * Orbit around her: yaw 0 = in front of her (follows the way she faces), pitch up/down,
 * dist from the aim point, height of the aim point relative to her head, roll = tilted frame.
 */
export interface Orbit { yaw: number; pitch: number; dist: number; height: number; roll: number }
export const ORBIT_LIMITS = {
  yaw: [-Math.PI, Math.PI], pitch: [-0.35, 0.9], dist: [0.55, 4.2], height: [-1.3, 0.25], roll: [-0.35, 0.35],
} as const;
export const SHOT_PRESETS: Record<"face" | "half" | "full", Orbit> = {
  face: { yaw: 0, pitch: 0.04, dist: 1.25, height: -0.08, roll: 0 },
  half: { yaw: 0, pitch: 0.08, dist: 1.9, height: -0.35, roll: 0 },
  full: { yaw: 0, pitch: 0.12, dist: 3.1, height: -0.62, roll: 0 },
};

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
/** Wrap an angle to -pi..pi. */
export function wrapAngle(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }

export function clampOrbit(o: Orbit): Orbit {
  return {
    yaw: wrapAngle(o.yaw),
    pitch: clamp(o.pitch, ORBIT_LIMITS.pitch),
    dist: clamp(o.dist, ORBIT_LIMITS.dist),
    height: clamp(o.height, ORBIT_LIMITS.height),
    roll: clamp(o.roll, ORBIT_LIMITS.roll),
  };
}

/** Camera position and aim point for an orbit around her (feet at x,z; head at headY; facing = her yaw). */
export function orbitCamera(o: Orbit, feet: { x: number; z: number }, headY: number, facing: number) {
  const aim = { x: feet.x, y: Math.max(0.15, headY + o.height), z: feet.z };
  const yaw = facing + o.yaw;
  const c = Math.cos(o.pitch);
  return {
    aim,
    pos: { x: aim.x + Math.sin(yaw) * c * o.dist, y: Math.max(0.08, aim.y + Math.sin(o.pitch) * o.dist), z: aim.z + Math.cos(yaw) * c * o.dist },
  };
}

/** Drag on the picture: sideways turns around her, up/down moves the camera up or down. */
export function dragOrbit(o: Orbit, dxPx: number, dyPx: number, viewH: number): Orbit {
  const k = 3.2 / Math.max(200, viewH);
  return clampOrbit({ ...o, yaw: o.yaw - dxPx * k, pitch: o.pitch + dyPx * k * 0.6 });
}

/** Mouse wheel / pinch: closer or further (multiplicative so it feels even at any distance). */
export function zoomOrbit(o: Orbit, wheelDelta: number): Orbit {
  return clampOrbit({ ...o, dist: o.dist * Math.exp(wheelDelta * 0.0012) });
}

// ---- saving and sharing ------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");
export function photoFileName(d: Date, format: FormatId): string {
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return `NAMI_${format === "picture" ? "photo" : format}_${stamp}.png`;
}

export const TAG_TEXT = "made with NAMI ✦";

/** The NAMI site with a tag saying where the visitor came from (no personal data). */
export function shareLink(siteUrl: string | null | undefined, from: "photo" | "clip"): string | null {
  if (!siteUrl) return null;
  try {
    const u = new URL(siteUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.searchParams.set("ref", from);
    return u.toString();
  } catch { return null; }
}

/** Text to paste with a shared photo or clip. */
export function shareText(from: "photo" | "clip", siteUrl?: string | null): string {
  const link = shareLink(siteUrl, from);
  const line = from === "photo" ? "Snapped with my AI gamer girl Nami ✦ made with NAMI" : "Clipped with my AI gamer girl Nami ✦ made with NAMI";
  return link ? `${line} ${link}` : line;
}

/** Host name for the small tag ("nami.gg"), or null when no site is set. */
export function siteHost(siteUrl: string | null | undefined): string | null {
  try { return siteUrl ? new URL(siteUrl).host.replace(/^www\./, "") || null : null; } catch { return null; }
}

export type Vec3 = { x: number; y: number; z: number };
export interface Box3 { min: [number, number, number]; max: [number, number, number] }

/**
 * Keep the photo camera inside the room's walls: if it would end up outside `box`, slide it
 * back along the line to the aim point (her) to where that line meets the wall.
 */
export function keepInside(pos: Vec3, aim: Vec3, box: Box3): Vec3 {
  const p = [pos.x, pos.y, pos.z], a = [aim.x, aim.y, aim.z];
  const ai = a.map((v, i) => Math.min(box.max[i], Math.max(box.min[i], v)));
  let t = 1;
  for (let i = 0; i < 3; i++) {
    const d = p[i] - ai[i];
    if (p[i] > box.max[i] && d > 0) t = Math.min(t, (box.max[i] - ai[i]) / d);
    if (p[i] < box.min[i] && d < 0) t = Math.min(t, (box.min[i] - ai[i]) / d);
  }
  t = Math.max(0, t);
  const out = p.map((v, i) => ai[i] + (v - ai[i]) * t);
  return { x: out[0], y: out[1], z: out[2] };
}
