/** Pure helpers for Chat vs Nami and the Minecraft challenges (tested in play.test.ts). */

/** Vote counts -> whole-number percentages that add up to 100 (0s when nobody voted). */
export function voteBars(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 0);
  const raw = counts.map((c) => (c * 100) / total);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; out[i]++; left--; }
  return out;
}

/** Seconds -> "1:05" or "1:02:03". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

const OUTCOME: Record<string, string> = {
  tally_won: "🏆 You won!", nami_won: "🎉 Nami won!", survived: "🌅 Survived!", failed: "💀 Didn't make it",
  finished: "🏁 Finished!", ended: "⏹ Ended",
};
export const outcomeText = (o: string) => OUTCOME[o] ?? o;
