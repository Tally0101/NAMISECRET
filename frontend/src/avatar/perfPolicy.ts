/**
 * Auto performance mode: four graphics tiers and the policy that picks one.
 * Pure (no Three.js, no DOM) so it can be tested with made-up frame times; stage.ts feeds it
 * frame intervals and applies the tier it returns.
 *
 * - First guess from the GPU name (integrated graphics start at Balanced), then a short warm-up
 *   on first launch whose result is remembered.
 * - Hysteresis: step down after 6 s under the frame cap (with resolution already at the tier's
 *   lowest), step up only after 30 s steady at the cap, at most one change every 20 s. A step up
 *   that has to be undone is undone at once, doubles the wait before the next try, and after two
 *   failures that tier isn't tried again this session, so it never flickers.
 * - Context: the game overlay caps at Low, running on battery caps at Battery, and an idle
 *   window (not focused, she isn't talking) drops the frame rate.
 * - A manual choice in Settings turns Auto off (the tier then stays put; only context caps apply).
 */

export type Tier = "high" | "balanced" | "low" | "battery";
export type GraphicsChoice = "auto" | Tier;

/** Best first. */
export const TIER_ORDER: readonly Tier[] = ["high", "balanced", "low", "battery"];

export interface TierSpec {
  label: string;
  /** Frame cap while active. */
  fps: number;
  /** Frame cap when the window is idle (not focused, she isn't talking). */
  idleFps: number;
  maxPixelRatio: number;
  minPixelRatio: number;
  /** Room build: "high" has PBR materials + one soft shadow map; "low" has neither. */
  room: "high" | "low";
  bloom: boolean;
  /** Holiday/story decoration animation (bobbing, twinkling). */
  decorAnim: boolean;
  /** Update the pet every Nth frame. */
  petEvery: 1 | 2;
  /** Update hair/skirt physics (VRM spring bones) every Nth frame. */
  hairEvery: 1 | 2;
}

export const TIERS: Record<Tier, TierSpec> = {
  high:     { label: "High",     fps: 60, idleFps: 30, maxPixelRatio: 1.5, minPixelRatio: 0.75, room: "high", bloom: true,  decorAnim: true,  petEvery: 1, hairEvery: 1 },
  balanced: { label: "Balanced", fps: 45, idleFps: 30, maxPixelRatio: 1.0, minPixelRatio: 0.6,  room: "high", bloom: false, decorAnim: true,  petEvery: 2, hairEvery: 1 },
  low:      { label: "Low",      fps: 30, idleFps: 30, maxPixelRatio: 0.8, minPixelRatio: 0.6,  room: "low",  bloom: false, decorAnim: false, petEvery: 2, hairEvery: 2 },
  battery:  { label: "Battery",  fps: 30, idleFps: 15, maxPixelRatio: 0.6, minPixelRatio: 0.6,  room: "low",  bloom: false, decorAnim: false, petEvery: 2, hairEvery: 2 },
};

export const rank = (t: Tier) => TIER_ORDER.indexOf(t);
/** The lower (cheaper) of two tiers. */
export const lowerOf = (a: Tier, b: Tier): Tier => (rank(a) >= rank(b) ? a : b);
const stepDown = (t: Tier): Tier => TIER_ORDER[Math.min(rank(t) + 1, TIER_ORDER.length - 1)];
const stepUp = (t: Tier): Tier => TIER_ORDER[Math.max(rank(t) - 1, 0)];

export type GpuClass = "discrete" | "integrated" | "software" | "unknown";

/** Classify a WebGL renderer string (UNMASKED_RENDERER_WEBGL or RENDERER). */
export function gpuClass(name: string | null | undefined): GpuClass {
  const s = (name ?? "").toLowerCase();
  if (!s.trim()) return "unknown";
  if (/swiftshader|llvmpipe|softpipe|microsoft basic render|software/.test(s)) return "software";
  if (/geforce|rtx|gtx|quadro|radeon\s*(rx|pro|r9|r7|hd\s*[5-9]\d{3})|radeon\(tm\)\s*rx|arc\(tm\)\s*a\d|intel.*arc\s*a\d/.test(s)) return "discrete";
  if (/intel|uhd|iris|hd graphics|radeon\(tm\)\s*graphics|radeon graphics|vega \d+ graphics|adreno|mali|apple m\d|powervr/.test(s)) return "integrated";
  return "unknown";
}

/** The tier to start at before anything has been measured. */
export function firstGuess(gpu: string | null | undefined): { tier: Tier; reason: string } {
  const c = gpuClass(gpu);
  const name = (gpu ?? "").trim() || "hidden by the driver";
  if (c === "software") return { tier: "low", reason: `first guess: software rendering (${name})` };
  if (c === "integrated") return { tier: "balanced", reason: `first guess: integrated graphics (${name})` };
  if (c === "discrete") return { tier: "high", reason: `first guess: dedicated graphics (${name})` };
  return { tier: "balanced", reason: `first guess: unknown GPU (${name}), the warm-up decides` };
}

export interface PerfContext {
  /** Drawing into the game overlay window. */
  overlay: boolean;
  /** Laptop running on battery (navigator.getBattery, not charging). */
  onBattery: boolean;
  /** Window not focused and she isn't talking. */
  idle: boolean;
}
export const NO_CONTEXT: PerfContext = { overlay: false, onBattery: false, idle: false };

/** The best tier the situation allows, and why (null = no limit). */
export function ceilingFor(ctx: PerfContext): { tier: Tier; reason: string | null } {
  if (ctx.onBattery) return { tier: "battery", reason: "on battery" };
  if (ctx.overlay) return { tier: "low", reason: "game overlay: leaving the GPU to the game" };
  return { tier: "high", reason: null };
}

/** Frame cap for a tier in a context. `baseCap` is a page's own cap (0 = none), e.g. the desk overlay's 30. */
export function frameCapFor(tier: Tier, ctx: PerfContext, baseCap = 0): number {
  const s = TIERS[tier];
  let cap = ctx.idle ? Math.min(s.idleFps, s.fps) : s.fps;
  if (baseCap > 0) cap = Math.min(cap, baseCap);
  return cap;
}

// thresholds (seconds / ratios), exported for tests and the debug panel
export const SLOW_RATIO = 1.25;      // interval this much over the cap's budget = "under the cap"
export const STEADY_RATIO = 1.1;     // within this = "steady at the cap"
export const DOWN_AFTER = 6;
export const UP_AFTER = 30;
export const MIN_GAP = 20;
export const WARMUP = 5;
export const WARMUP_SKIP = 1;        // first second has shader compiles: ignore it
export const MAX_UP_WAIT = 600;

export interface PerfChange { tier: Tier; reason: string }

export interface GovernorOpts {
  /** Manual choice or "auto". */
  choice: GraphicsChoice;
  /** Auto: where to start (a remembered result, or firstGuess). */
  start: Tier;
  startReason?: string;
  /** Auto without a remembered result: run the 5-second warm-up. */
  warmup?: boolean;
}

/**
 * Feed it one frame interval at a time; it returns a change when the tier should move.
 * `learned` is what this PC can do; the tier shown is the lower of that and the context ceiling.
 */
export class PerfGovernor {
  readonly choice: GraphicsChoice;
  /** What the hardware keeps up with (auto) or the manual choice. */
  learned: Tier;
  /** Tier in use now (learned, capped by the context). */
  tier: Tier;
  reason: string;
  /** Smoothed frame interval, ms. */
  avgMs = 16.7;
  private warming: boolean;
  private warmSum = 0;
  private warmN = 0;
  private start = -1;
  private slowSince: number | null = null;
  private steadySince: number | null = null;
  private lastChange = -Infinity;
  private lastUp = -Infinity;
  private upWait = UP_AFTER;
  private ceilingReason: string | null = null;
  private ceil: Tier = "high";
  private failedUps = new Map<Tier, number>();

  constructor(opts: GovernorOpts) {
    this.choice = opts.choice;
    const auto = opts.choice === "auto";
    this.learned = auto ? opts.start : (opts.choice as Tier);
    this.tier = this.learned;
    this.reason = auto ? (opts.startReason ?? "remembered from last time") : "manual choice";
    this.warming = auto && !!opts.warmup;
  }

  get auto() { return this.choice === "auto"; }
  get warmingUp() { return this.warming; }

  /**
   * One frame. `ms` = time since the last drawn frame, `now` = seconds, `cap` = the frame cap in
   * force (0 = none, then 60 is the target), `atMinRes`/`atMaxRes` = the resolution is at the
   * tier's lowest/highest (resolution moves first; the tier only moves once it can't).
   */
  sample(ms: number, now: number, ctx: PerfContext, cap: number, atMinRes = true, atMaxRes = true): PerfChange | null {
    if (this.start < 0) this.start = now;
    ms = Math.min(Math.max(ms, 1), 250);   // a stalled tab or a debugger pause isn't a frame time
    this.avgMs += (ms - this.avgMs) * 0.08;

    // context: applied at once, both ways (they are events, not measurements)
    const ceil = ceilingFor(ctx);
    this.ceil = ceil.tier;
    const wanted = lowerOf(this.learned, ceil.tier);
    if (wanted !== this.tier) {
      const why = rank(wanted) > rank(this.learned) ? (ceil.reason ?? "context") : (this.ceilingReason ? `${this.ceilingReason} ended` : "context ended");
      this.ceilingReason = ceil.reason;
      return this.set(wanted, why, now, false);
    }
    this.ceilingReason = ceil.reason;
    if (!this.auto) return null;

    const budget = 1000 / (cap > 0 ? cap : 60);

    if (this.warming) {
      const age = now - this.start;
      if (age >= WARMUP_SKIP) { this.warmSum += ms; this.warmN++; }
      if (age < WARMUP) return null;
      this.warming = false;
      const mean = this.warmN ? this.warmSum / this.warmN : this.avgMs;
      this.avgMs = mean;
      const fps = Math.round(1000 / mean);
      if (mean > budget * 2 && rank(this.learned) < rank("low")) return this.learn(stepDown(stepDown(this.learned)), `warm-up: ${fps} fps, well under ${Math.round(1000 / budget)}`, now);
      if (mean > budget * SLOW_RATIO) return this.learn(stepDown(this.learned), `warm-up: ${fps} fps, under ${Math.round(1000 / budget)}`, now);
      this.reason = `warm-up: ${fps} fps at ${TIERS[this.tier].label}`;
      return { tier: this.tier, reason: this.reason };   // "no change" but worth remembering
    }

    const slow = this.avgMs > budget * SLOW_RATIO;
    const steady = this.avgMs <= budget * STEADY_RATIO;
    this.slowSince = slow ? (this.slowSince ?? now) : null;
    this.steadySince = steady ? (this.steadySince ?? now) : null;
    const gapOk = now - this.lastChange >= MIN_GAP;

    // a step up that doesn't hold is undone without waiting out the 20 s gap
    const undoing = this.lastUp === this.lastChange && now - this.lastUp < UP_AFTER * 2;
    if (slow && atMinRes && this.slowSince !== null && now - this.slowSince >= DOWN_AFTER && (gapOk || undoing)
        && rank(this.learned) < TIER_ORDER.length - 1) {
      if (undoing) {
        // wait longer before the next try, and give up on a tier that failed twice
        this.upWait = Math.min(this.upWait * 2, MAX_UP_WAIT);
        this.failedUps.set(this.learned, (this.failedUps.get(this.learned) ?? 0) + 1);
      }
      return this.learn(stepDown(this.learned), `under ${Math.round(1000 / budget)} fps for ${DOWN_AFTER} s`, now);
    }
    // only step up when the context isn't what's holding it down
    const up = stepUp(this.learned);
    if (!slow && steady && atMaxRes && this.steadySince !== null && now - this.steadySince >= this.upWait && gapOk
        && rank(this.learned) > 0 && this.tier === this.learned && (this.failedUps.get(up) ?? 0) < 2) {
      this.lastUp = now;
      return this.learn(up, `steady at ${Math.round(1000 / budget)} fps for ${Math.round(this.upWait)} s`, now);
    }
    return null;
  }

  private learn(t: Tier, why: string, now: number): PerfChange | null {
    this.learned = t;
    return this.set(lowerOf(t, this.ceil), why, now, true);
  }

  private set(t: Tier, why: string, now: number, measured: boolean): PerfChange {
    this.tier = t;
    this.reason = why;
    this.slowSince = null;
    this.steadySince = null;
    if (measured) this.lastChange = now;
    return { tier: t, reason: why };
  }
}

// ---- saved choice ------------------------------------------------------------

export const GRAPHICS_KEY = "nami.graphics";
export const LEARNED_KEY = "nami.graphics.auto";

/** Settings value. Old saves: "high" (the old default, which already auto-lowered) = Auto, "low" stays Low. */
export function parseChoice(v: string | null | undefined): GraphicsChoice {
  if (v === "balanced" || v === "low" || v === "battery") return v;
  return "auto";   // null, "auto", the old "high"
}

export interface Learned { tier: Tier; gpu: string; at: number }

/** A remembered auto result, valid only on the same GPU. */
export function parseLearned(raw: string | null | undefined, gpu: string): Learned | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Learned>;
    if (!v || typeof v.tier !== "string" || !TIER_ORDER.includes(v.tier as Tier)) return null;
    if ((v.gpu ?? "") !== gpu) return null;
    return { tier: v.tier as Tier, gpu, at: Number(v.at) || 0 };
  } catch { return null; }
}
