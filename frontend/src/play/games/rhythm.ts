/**
 * Neon Beat: a simple 4-lane rhythm game. Notes fall, press D F J K on the beat. The chart and
 * the little synth tune are generated from a seed (original, no licensed music). Nami plays the
 * same chart with her own (imperfect) timing, so you can compare scores. Pure logic, tested.
 */

export const LANES = 4;
export const KEYS = ["d", "f", "j", "k"];
export const PERFECT_MS = 50;
export const GOOD_MS = 120;
export const MISS_MS = 180;

export interface Note { t: number; lane: number; hit?: "perfect" | "good" | "miss" }
export interface Song { bpm: number; notes: Note[]; lengthMs: number; melody: number[] }
export type Level = "easy" | "normal" | "hard";

function rnd(seed: number) {
  let s = seed >>> 0 || 7;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** A ~45 s song: notes on beats (and some half beats on harder levels). */
export function makeSong(seed: number, level: Level = "normal", bars = 16): Song {
  const r = rnd(seed);
  const bpm = { easy: 96, normal: 112, hard: 128 }[level];
  const beat = 60000 / bpm;
  const density = { easy: 0.55, normal: 0.75, hard: 0.9 }[level];
  const halves = { easy: 0, normal: 0.15, hard: 0.35 }[level];
  const notes: Note[] = [];
  const lead = 2000;     // two seconds to get ready
  let lane = 0;
  for (let b = 0; b < bars * 4; b++) {
    const t = lead + b * beat;
    if (b % 4 === 0 || r() < density) {
      lane = (lane + 1 + Math.floor(r() * 3)) % LANES;
      notes.push({ t, lane });
    }
    if (r() < halves) notes.push({ t: t + beat / 2, lane: (lane + 2) % LANES });
  }
  // pentatonic melody, one note per beat (scale degrees, played by the synth)
  const scale = [0, 2, 4, 7, 9, 12];
  const melody = Array.from({ length: bars * 4 }, () => scale[Math.floor(r() * scale.length)]);
  return { bpm, notes, lengthMs: lead + bars * 4 * beat + 1500, melody };
}

export interface Score { score: number; combo: number; best: number; perfect: number; good: number; miss: number }
export const newScore = (): Score => ({ score: 0, combo: 0, best: 0, perfect: 0, good: 0, miss: 0 });

export function judge(offsetMs: number): "perfect" | "good" | null {
  const d = Math.abs(offsetMs);
  return d <= PERFECT_MS ? "perfect" : d <= GOOD_MS ? "good" : null;
}

function add(s: Score, hit: "perfect" | "good" | "miss") {
  if (hit === "miss") { s.miss++; s.combo = 0; return; }
  s[hit]++;
  s.combo++;
  s.best = Math.max(s.best, s.combo);
  s.score += (hit === "perfect" ? 300 : 100) * (1 + Math.min(s.combo, 50) / 50);
}

/** A key press at time `now` in `lane`: hits the nearest open note in that lane. */
export function press(song: Song, s: Score, lane: number, now: number): "perfect" | "good" | null {
  let best: Note | null = null;
  for (const n of song.notes) {
    if (n.hit || n.lane !== lane) continue;
    if (Math.abs(n.t - now) <= GOOD_MS && (!best || Math.abs(n.t - now) < Math.abs(best.t - now))) best = n;
  }
  if (!best) return null;
  const j = judge(best.t - now)!;
  best.hit = j;
  add(s, j);
  return j;
}

/** Notes that scrolled past without a press become misses. Returns how many. */
export function sweep(song: Song, s: Score, now: number): number {
  let n = 0;
  for (const note of song.notes) {
    if (!note.hit && now - note.t > MISS_MS) { note.hit = "miss"; add(s, "miss"); n++; }
  }
  return n;
}

export const accuracy = (s: Score) => {
  const total = s.perfect + s.good + s.miss;
  return total ? (s.perfect + 0.5 * s.good) / total : 0;
};

/** Nami plays the same chart: she's good but human (and a bit better on easy songs). */
export function namiPlays(song: Song, level: Level, seed: number): Score {
  const r = rnd(seed ^ 0x5eed);
  const s = newScore();
  const skill = { easy: [0.7, 0.25], normal: [0.55, 0.32], hard: [0.42, 0.36] }[level];
  for (let i = 0; i < song.notes.length; i++) {
    const x = r();
    add(s, x < skill[0] ? "perfect" : x < skill[0] + skill[1] ? "good" : "miss");
  }
  return s;
}

export const finished = (song: Song) => song.notes.every((n) => n.hit);
