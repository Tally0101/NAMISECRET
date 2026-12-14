/**
 * Timed visemes for replies we synthesise (Piper, ElevenLabs): the backend says which mouth
 * shape each moment of the audio needs (backend/nami/voice/visemes.py); this plays them back
 * against the audio clock. Pure and tested.
 *
 * Coarticulation: each sound starts shaping the lips a little before it's heard and lets go a
 * little after, so neighbouring shapes cross-fade instead of snapping. Openness still comes from
 * the audio's loudness, so a quiet syllable stays small whatever the track says.
 */
import { CLOSED, type MouthShape } from "./lipsync";

export const VOWELS = ["aa", "ih", "ou", "ee", "oh"] as const;
export type Vowel = (typeof VOWELS)[number];
export type Viseme = Vowel | "mm" | "rest";
const ALL: readonly string[] = [...VOWELS, "mm", "rest"];

export interface VisemeSeg { t: number; d: number; v: Viseme; w: number }

/** Share of the loudness-driven opening kept even on a weak (consonant) sound. */
export const TRACK_FLOOR = 0.6;
/** Seconds a shape reaches into its neighbours (lead-in and let-go). */
export const BLEND_S = 0.07;

export interface TrackSample {
  /** 0..1: how open this moment allows (vowels ~1, consonants less, m/b/p and pauses ~0). */
  open: number;
  /** 0..1: lips pressed together (m, b, p). Already folded into `open`. */
  closed: number;
  /** Mix of the five vowel shapes, adding up to 1 (all 0 when nothing is open). */
  mix: Record<Vowel, number>;
}

/** Validate and sort what the backend sent; drops anything malformed. */
export function parseTrack(raw: unknown): VisemeSeg[] {
  if (!Array.isArray(raw)) return [];
  const out: VisemeSeg[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const { t, d, v, w } = r as Record<string, unknown>;
    if (typeof t !== "number" || typeof d !== "number" || typeof v !== "string" || !ALL.includes(v)) continue;
    if (!Number.isFinite(t) || !Number.isFinite(d) || d <= 0) continue;
    const ww = typeof w === "number" && Number.isFinite(w) ? Math.min(1, Math.max(0, w)) : 1;
    out.push({ t, d, v: v as Viseme, w: ww });
  }
  return out.sort((a, b) => a.t - b.t);
}

export class VisemeTrack {
  readonly segs: VisemeSeg[];
  constructor(segs: VisemeSeg[]) { this.segs = segs; }
  get end() { const s = this.segs[this.segs.length - 1]; return s ? s.t + s.d : 0; }
  get empty() { return this.segs.length === 0; }

  /** First segment that ends after t (binary search). */
  private index(t: number): number {
    let lo = 0, hi = this.segs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const s = this.segs[mid];
      if (s.t + s.d <= t) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  at(t: number): TrackSample {
    const mix: Record<Vowel, number> = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
    if (this.empty || t < -BLEND_S || t > this.end + BLEND_S) return { open: 0, closed: 0, mix };
    const i = this.index(t);
    let open = 0, total = 0, closed = 0;
    for (let j = Math.max(0, i - 3); j < Math.min(this.segs.length, i + 4); j++) {
      const s = this.segs[j];
      const before = s.t - t, after = t - (s.t + s.d);
      const k = before > 0 ? 1 - before / BLEND_S : after > 0 ? 1 - after / BLEND_S : 1;
      if (k <= 0) continue;
      const infl = k * k * (3 - 2 * k);   // smoothstep
      // lips together (m, b, p): a closure wins over its neighbours, or short m's never shut
      if (s.v === "mm") { closed = Math.max(closed, infl * s.w); continue; }
      total += infl;
      open += infl * s.w;
      if (s.v !== "rest") mix[s.v] += infl * s.w;
    }
    if (total <= 0) return { open: 0, closed, mix };
    const m = mix.aa + mix.ih + mix.ou + mix.ee + mix.oh;
    if (m > 0) for (const v of VOWELS) mix[v] /= m;
    return { open: Math.min(1, open / total) * (1 - closed), closed, mix };
  }
}

/**
 * The mouth for this moment: how open from the voice's loudness (`level`, 0..1) times what the
 * sound allows, in the shape the track names. Before the first vowel (only consonants so far)
 * it falls back to a soft "aa"/"oh" so the mouth never opens without a shape.
 */
export function mouthFromTrack(s: TrackSample, level: number): MouthShape {
  // Loudness leads (as before), the track shapes it: consonants still show some jaw, only a
  // closure (m/b/p) shuts the lips. Pauses are quiet, so the loudness closes those.
  const allows = (TRACK_FLOOR + (1 - TRACK_FLOOR) * Math.min(1, s.open / Math.max(1e-6, 1 - s.closed))) * (1 - s.closed);
  const open = Math.min(1, Math.max(0, level)) * allows;
  if (open <= 0.002) return CLOSED;
  const m = s.mix;
  const hasShape = m.aa + m.ih + m.ou + m.ee + m.oh > 0;
  const mix = hasShape ? m : { aa: 0.5, oh: 0.5, ih: 0, ou: 0, ee: 0 };
  return { open, aa: open * mix.aa, oh: open * mix.oh, ee: open * mix.ee, ih: open * mix.ih, ou: open * mix.ou };
}
